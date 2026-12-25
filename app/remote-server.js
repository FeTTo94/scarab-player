// Scarab Remote server (protocol v1) — pure Node, no Electron imports, so it
// can be unit-tested with plain `node`. main.js wires in the approval dialog,
// trusted-device storage and status reporting.
//
// v1.6.5 pairing fixes (phone on Wi-Fi, PC on wired LAN, same router):
//  - Fixed port 9334 (random fallback only if busy) so the address the phone
//    saves stays valid across app restarts. Previously a random port meant
//    any restart silently invalidated the IP:port the user had typed/saved.
//  - LAN IP detection prefers a real private wired/Wi-Fi adapter and skips
//    virtual adapters (VMware/VirtualBox/Hyper-V/WSL/Tailscale/...).
//    Previously the FIRST non-internal IPv4 was shown, which on many PCs is
//    a virtual adapter (e.g. 192.168.56.1) the phone can never reach — the
//    phone then reports "Could not reach your PC. Same Wi-Fi?".
//  - info() is computed fresh on every call: the PIN/QR token rotate after a
//    successful pairing, and the old cached info kept showing the dead PIN.
//  - GET /api/ping is unauthenticated, for reachability diagnostics.
const http = require('http');
const os = require('os');
const crypto = require('crypto');

const REMOTE_PORT = 9334;

const VIRTUAL_RE = /vmware|virtualbox|hyper-?v|vethernet|wsl|tailscale|docker|loopback|bluetooth|zerotier|hamachi|npcap|vbox|virtual|vpn|\btap\b|\btun\b|wireguard|openvpn/i;
const WIRED_RE = /ethernet|\blan\b|realtek|gigabit|killer e|intel.*(ethernet|connection)/i;
const WIFI_RE = /wi-?fi|wireless|wlan|802\.11/i;

function isPrivate(ip) {
  const p = ip.split('.').map(Number);
  if (p[0] === 192 && p[1] === 168) return 3; // typical home router LAN
  if (p[0] === 10) return 2;
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return 1;
  return 0;
}

// Sorted candidate LAN addresses, best first: [{name, address, score}]
function lanCandidates(interfaces) {
  const ifs = interfaces || os.networkInterfaces();
  const out = [];
  for (const [name, list] of Object.entries(ifs)) {
    for (const i of list || []) {
      if (!i || i.family !== 'IPv4' || i.internal) continue;
      const ip = i.address;
      if (ip.startsWith('169.254.')) continue; // link-local: no router/DHCP
      let score = isPrivate(ip) * 100;
      if (score === 0) score -= 50; // public/CGNAT (e.g. Tailscale 100.x)
      if (VIRTUAL_RE.test(name)) score -= 1000;
      if (WIRED_RE.test(name)) score += 20;
      else if (WIFI_RE.test(name)) score += 10;
      out.push({ name, address: ip, score });
    }
  }
  out.sort((a, b) => b.score - a.score);
  // Dedupe by address, keep best-scored name.
  const seen = new Set();
  return out.filter(c => (seen.has(c.address) ? false : (seen.add(c.address), true)));
}

function newPairing() {
  return {
    token: crypto.randomBytes(16).toString('hex'),
    pin: String(Math.floor(100000 + Math.random() * 900000))
  };
}

// opts: { approve(name)->Promise<bool>, trustedLoad()->[], trustedSave(list),
//         getStatus()->obj, onCmd(cmd), version, log }
function createRemoteServer(opts) {
  const log = opts.log || (() => {});
  let pairing = newPairing(); // stable for the whole session until paired/regenerated
  let server = null;
  let port = 0;
  let fixedPort = false;
  let starting = null;
  let lastError = '';
  let selfTest = '';
  let startedAt = '';

  const page = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Scarab Remote</title>
<body style="font-family:sans-serif;background:#070605;color:#f5ead2;text-align:center;padding:24px">
<h2>Scarab Remote</h2><p>Install the Scarab Remote app and scan the QR code shown in Scarab Player, or enter the PIN.</p></body>`;

  async function handler(req, res) {
    const u = new URL(req.url, 'http://x');
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (u.pathname === '/api/ping') {
      return json(200, { ok: true, app: 'scarab-player', version: opts.version || '', port });
    }
    const body = await new Promise(r => {
      let d = ''; req.on('data', c => { d += c; if (d.length > 65536) req.destroy(); });
      req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch (e) { r({}); } });
      req.on('error', () => r({}));
    });
    if (u.pathname === '/api/pair' && req.method === 'POST') {
      const pinOk = body.pin !== undefined && body.pin !== null && String(body.pin).trim() === pairing.pin;
      const tokOk = typeof body.token === 'string' && body.token.length > 0 && body.token === pairing.token;
      if (!pinOk && !tokOk) { log('[remote] pair refused: bad PIN/token from ' + req.socket.remoteAddress); return json(403, { ok: false, error: 'invalid pairing code' }); }
      const name = String(body.deviceName || 'Phone').slice(0, 60);
      const allowed = await opts.approve(name);
      if (!allowed) return json(403, { ok: false, error: 'denied on PC' });
      const dev = { id: crypto.randomBytes(8).toString('hex'), name, token: crypto.randomBytes(24).toString('hex'), pairedAt: new Date().toISOString() };
      const list = opts.trustedLoad(); list.push(dev); opts.trustedSave(list);
      pairing = newPairing(); // rotate after success; info() reads it fresh
      log('[remote] paired "' + name + '" from ' + req.socket.remoteAddress);
      return json(200, { ok: true, deviceToken: dev.token, deviceId: dev.id });
    }
    if (u.pathname.startsWith('/api/')) {
      const tok = req.headers['x-scarab-token'] || u.searchParams.get('token');
      if (!opts.trustedLoad().some(d => d.token === tok)) return json(401, { ok: false, error: 'not paired' });
      const cmd = u.pathname.slice(5);
      if (cmd === 'status') return json(200, { ok: true, ...(opts.getStatus ? opts.getStatus() : {}) });
      if (opts.onCmd) opts.onCmd(cmd);
      return json(200, { ok: true, cmd });
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page);
  }

  function listen(p) {
    return new Promise((resolve, reject) => {
      const s = http.createServer((req, res) => { handler(req, res).catch(e => { log('[remote] handler error', e); try { res.writeHead(500); res.end('{}'); } catch (_) {} }); });
      s.once('error', reject);
      s.listen(p, '0.0.0.0', () => { s.removeListener('error', reject); resolve(s); });
    });
  }

  function selfCheck() {
    return new Promise(resolve => {
      const req = http.get({ host: '127.0.0.1', port, path: '/api/ping', timeout: 3000 }, res => {
        let d=''; res.on('data',c=>d+=c); res.on('end',()=>resolve(res.statusCode===200 && d.includes('scarab-player') ? 'ok' : 'bad response '+res.statusCode));
      });
      req.on('timeout',()=>{req.destroy();resolve('timeout');});
      req.on('error',e=>resolve('failed: '+(e.code||e.message)));
    });
  }

  async function startOnce() {
    if (server) return info();
    let lastErr=null;
    // Fixed port first, then nearby ports, then random. Actual port is
    // always reported in info()/QR/dialog — never assume 9334.
    for (const p of [REMOTE_PORT,9335,9336,9337,9338,9339,9340,0]) {
      try { server = await listen(p); fixedPort = (p===REMOTE_PORT); lastErr=null; break; }
      catch(e){ lastErr=e; log('[remote] listen '+p+' failed: '+(e.code||'')+' '+e.message); }
    }
    if (!server) { lastError = lastErr ? ((lastErr.code||'')+' '+lastErr.message).trim() : 'unknown listen error'; throw new Error('Remote server could not listen: '+lastError); }
    port = server.address().port;
    startedAt = new Date().toISOString();
    lastError='';
    server.on('error', e=>{ lastError=(e.code||'')+' '+e.message; log('[remote] server error',e); });
    selfTest = await selfCheck();
    const cands = lanCandidates();
    log('[remote] LISTENING 0.0.0.0:'+port+(fixedPort?' (fixed)':' (fallback)')+' selfTest='+selfTest+' candidates: '+(cands.map(c=>c.address+' ['+c.name+']').join(', ')||'none'));
    return info();
  }

  function start() {
    if (server) return Promise.resolve(info());
    if (!starting) starting = startOnce().finally(()=>{ starting=null; });
    return starting;
  }

  // Fresh every call: current PIN/token and current adapter addresses.
  function info() {
    const candidates = lanCandidates();
    const ip = candidates.length ? candidates[0].address : '127.0.0.1';
    return {
      url: 'http://' + ip + ':' + port + '/',
      ip, port, fixedPort, listening: !!server, error: lastError, selfTest, startedAt,
      pin: pairing.pin,
      candidates: candidates.map(c => ({ name: c.name, ip: c.address })),
      qrPayload: JSON.stringify({ app: 'scarab-remote', v: 1, ip, port, token: pairing.token, pin: pairing.pin })
    };
  }

  return {
    start, info,
    regeneratePin() { pairing = newPairing(); return info(); },
    get port() { return port; },
    close() { if (server) { server.close(); server = null; port=0; } }
  };
}

module.exports = { createRemoteServer, lanCandidates, REMOTE_PORT };
