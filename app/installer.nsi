Unicode True
!include "MUI2.nsh"
!include "FileFunc.nsh"

Name "Scarab Player"
OutFile "..\ScarabPlayer-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Scarab Player"
InstallDirRegKey HKCU "Software\ScarabPlayer" "InstallDir"
RequestExecutionLevel user
SetCompressor zlib
BrandingText "Scarab Player"

!define MUI_ICON "build\icon.ico"
!define MUI_UNICON "build\icon.ico"
!define MUI_ABORTWARNING
; Black Basalt / Gold theme for welcome + finish pages
!define MUI_BGCOLOR "0D0B08"
!define MUI_TEXTCOLOR "F5EAD2"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Scarab Player.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Run Scarab Player"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

VIProductVersion "1.6.8.0"
VIAddVersionKey "ProductName" "Scarab Player"
VIAddVersionKey "FileDescription" "Scarab Player Setup"
VIAddVersionKey "FileVersion" "1.6.8.0"
VIAddVersionKey "CompanyName" "FeTTo94"

Section "Install"
  SetOutPath "$INSTDIR"
  File /r "dist\win-unpacked\*.*"
  File "build\icon.ico"
  File "build\icon.png"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\ScarabPlayer" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "DisplayName" "Scarab Player"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "DisplayVersion" "1.6.8"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "Publisher" "FeTTo94"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "NoRepair" 1

  CreateShortcut "$DESKTOP\Scarab Player.lnk" "$INSTDIR\Scarab Player.exe" "" "$INSTDIR\icon.ico" 0
  CreateDirectory "$SMPROGRAMS\Scarab Player"
  CreateShortcut "$SMPROGRAMS\Scarab Player\Scarab Player.lnk" "$INSTDIR\Scarab Player.exe" "" "$INSTDIR\icon.ico" 0
  CreateShortcut "$SMPROGRAMS\Scarab Player\Uninstall Scarab Player.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\icon.ico" 0

  ; Scarab Remote firewall: users must NEVER configure this manually.
  ; Add inbound rules for the program itself AND the pairing port range,
  ; on Private + Public profiles. Try silently first (already admin);
  ; if the rules are still missing, elevate ONCE via UAC (install/update).
  nsExec::ExecToStack 'netsh advfirewall firewall show rule name="Scarab Player Remote"'
  Pop $0
  Pop $1
  StrCmp $0 "0" fw_done
  FileOpen $2 "$TEMP\scarab-firewall.bat" w
  FileWrite $2 "@echo off$\r$\n"
  FileWrite $2 'netsh advfirewall firewall delete rule name="Scarab Player Remote" >nul 2>&1$\r$\n'
  FileWrite $2 'netsh advfirewall firewall delete rule name="Scarab Player Remote App" >nul 2>&1$\r$\n'
  FileWrite $2 'netsh advfirewall firewall add rule name="Scarab Player Remote" dir=in action=allow protocol=TCP localport=9334-9340 profile=private,public$\r$\n'
  FileWrite $2 'netsh advfirewall firewall add rule name="Scarab Player Remote App" dir=in action=allow program="$INSTDIR\Scarab Player.exe" profile=private,public enable=yes$\r$\n'
  FileClose $2
  ; silent attempt (works if installer already elevated)
  nsExec::ExecToLog '"$TEMP\scarab-firewall.bat"'
  Pop $0
  nsExec::ExecToStack 'netsh advfirewall firewall show rule name="Scarab Player Remote"'
  Pop $0
  Pop $1
  StrCmp $0 "0" fw_done
  ; one UAC prompt, waits for completion; declined = app Fix button can retry
  nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath \'$TEMP\scarab-firewall.bat\' -Verb RunAs -Wait"'
  Pop $0
  fw_done:
  Delete "$TEMP\scarab-firewall.bat"
SectionEnd

Function .onInstSuccess
  ; electron-updater quitAndInstall passes --force-run; relaunch after silent update
  ${GetParameters} $R0
  ${GetOptions} $R0 "--force-run" $R1
  IfErrors +2
    Exec '"$INSTDIR\Scarab Player.exe"'
FunctionEnd

Section "Uninstall"
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Scarab Player Remote"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Scarab Player Remote App"'
  Pop $0
  Delete "$DESKTOP\Scarab Player.lnk"
  RMDir /r "$SMPROGRAMS\Scarab Player"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer"
  DeleteRegKey HKCU "Software\ScarabPlayer"
SectionEnd
