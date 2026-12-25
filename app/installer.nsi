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

VIProductVersion "1.6.5.0"
VIAddVersionKey "ProductName" "Scarab Player"
VIAddVersionKey "FileDescription" "Scarab Player Setup"
VIAddVersionKey "FileVersion" "1.6.5.0"
VIAddVersionKey "CompanyName" "FeTTo94"

Section "Install"
  SetOutPath "$INSTDIR"
  File /r "dist\win-unpacked\*.*"
  File "build\icon.ico"
  File "build\icon.png"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\ScarabPlayer" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "DisplayName" "Scarab Player"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "DisplayVersion" "1.6.5"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "Publisher" "FeTTo94"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer" "NoRepair" 1

  CreateShortcut "$DESKTOP\Scarab Player.lnk" "$INSTDIR\Scarab Player.exe" "" "$INSTDIR\icon.ico" 0
  CreateDirectory "$SMPROGRAMS\Scarab Player"
  CreateShortcut "$SMPROGRAMS\Scarab Player\Scarab Player.lnk" "$INSTDIR\Scarab Player.exe" "" "$INSTDIR\icon.ico" 0
  CreateShortcut "$SMPROGRAMS\Scarab Player\Uninstall Scarab Player.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\icon.ico" 0

  ; Scarab Remote: allow the phone (Wi-Fi) to reach this PC (wired LAN, same
  ; router) on the fixed pairing port. Private profile only. Best effort:
  ; adding a rule needs admin, so this silently no-ops for a per-user install
  ; and the app dialog shows the manual hint instead.
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Scarab Player Remote"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="Scarab Player Remote" dir=in action=allow protocol=TCP localport=9334 profile=private'
  Pop $0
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
  Pop $0
  Delete "$DESKTOP\Scarab Player.lnk"
  RMDir /r "$SMPROGRAMS\Scarab Player"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ScarabPlayer"
  DeleteRegKey HKCU "Software\ScarabPlayer"
SectionEnd
