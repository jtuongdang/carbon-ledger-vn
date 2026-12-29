Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!define PRODUCT "CarbonLedger VN"
Name "CarbonLedger VN (thử nghiệm)"
OutFile "../desktop/release/CarbonLedger-VN-${VERSION}-win-x64.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\CarbonLedger VN"
SetCompressor /SOLID zlib
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Vietnamese"
Section
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Ứng dụng cần Windows x64."
    Abort
  ${EndIf}
  SetShellVarContext current
  SetRegView 64
  ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Installed"
  StrCmp $0 1 ready
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "../.native/vc_redist.x64.exe"
  ExecWait '"$PLUGINSDIR\vc_redist.x64.exe" /install /passive /norestart' $0
  StrCmp $0 0 ready
  StrCmp $0 3010 restart
  StrCmp $0 1638 ready
  MessageBox MB_ICONSTOP "Không cài được Microsoft Visual C++ Runtime x64. Vui lòng kiểm tra quyền cài đặt."
  Abort
  restart:
    SetRebootFlag true
  ready:
  SetOutPath "$INSTDIR"
  File /r "../.native/pack-win/CarbonLedger VN-win32-x64/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\CarbonLedger VN.lnk" "$INSTDIR\CarbonLedger VN.exe"
  CreateShortcut "$SMPROGRAMS\CarbonLedger VN.lnk" "$INSTDIR\CarbonLedger VN.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CarbonLedgerVN" "DisplayName" "CarbonLedger VN"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CarbonLedgerVN" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CarbonLedgerVN" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  Delete "$DESKTOP\CarbonLedger VN.lnk"
  Delete "$SMPROGRAMS\CarbonLedger VN.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CarbonLedgerVN"
  !include "../.native/uninstall.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
