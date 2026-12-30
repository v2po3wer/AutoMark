;; Package the curated Windows application and guide from distribute.py.
;; A standard per-user installation. No administrator account or network is needed.
Target amd64-unicode
Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetDatablockOptimize on
CRCCheck on

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "WinVer.nsh"
!include "..\.tmp\version.nsh"
!define MENUFOLDER "$SMPROGRAMS\AutoMark Community 2.3"
!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AutoMark.Community.23"
!define OPENKEY "AutoMark.Community.23.Project"
!define MUI_ICON "..\desktop\icon.ico"
!define MUI_UNICON "..\desktop\icon.ico"
Name "AutoMark Community 2.3"
Caption "AutoMark Community"
BrandingText "AutoMark Community  ${VERSION}  ·  Windows x64"
OutFile "..\release\AutoMark-Community-Setup-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\AutoMark Community 2.3"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "AutoMark Community"
VIAddVersionKey /LANG=1033 "FileDescription" "AutoMark Community Windows x64 setup"
VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "LegalCopyright" "AutoMark contributors"
VIAddVersionKey /LANG=1033 "OriginalFilename" "AutoMark-Community-Setup-x64.exe"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install AutoMark Community 2.3"
!define MUI_WELCOMEPAGE_TEXT "Create competitions, print answer sheets and mark scanned papers on this computer.$\r$\n$\r$\nTry the included demo or create your own papers. A pupil register is optional. Handwriting suggestions run offline.$\r$\n$\r$\nClose AutoMark Community before installing. Use a new folder for 2.3. Setup adds shortcuts to your Start menu and installs only for your Windows account."
!insertmacro MUI_PAGE_WELCOME
!define MUI_DIRECTORYPAGE_TEXT_TOP "Choose a private location. Keep project backups outside this program folder."
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\AutoMark.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open AutoMark Community"
!define MUI_FINISHPAGE_TEXT "Select Open demo to explore the app. You can find the offline guide in the Start menu."
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Close AutoMark Community before continuing. This removes program files. The local project library and separately exported files are kept."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  SetShellVarContext current
  SetRegView 64
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "AutoMark Community requires Windows 10 or later on a 64-bit PC."
    Abort
  ${EndIf}
FunctionEnd

Function un.onInit
  SetShellVarContext current
  SetRegView 64
FunctionEnd

Section "AutoMark Community"
  SetOutPath "$INSTDIR"
  ; Only update a folder previously installed by this edition of the 2.x installer.
  IfFileExists "$INSTDIR\AutoMark.exe" 0 safe
  ReadRegStr $0 HKCU "${APPKEY}" "InstallLocation"
  StrCmp $0 "$INSTDIR" safe
  MessageBox MB_OK|MB_ICONSTOP "This folder already contains a different copy of the app. Choose an empty folder for version 2.3." /SD IDOK
  SetErrorLevel 2
  Abort
  safe:
  !include "..\.tmp\install.nsh"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "${MENUFOLDER}"
  CreateShortcut "${MENUFOLDER}\AutoMark Community 2.3.lnk" "$INSTDIR\AutoMark.exe"
  CreateShortcut "${MENUFOLDER}\AutoMark Community guide.lnk" "$INSTDIR\README.pdf" "" "$INSTDIR\AutoMark.exe" 0
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "AutoMark Community 2.3"
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${APPKEY}" "Publisher" "AutoMark Community"
  WriteRegStr HKCU "${APPKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\AutoMark.exe"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${APPKEY}" "EstimatedSize" ${KILOBYTES}
  WriteRegDWORD HKCU "${APPKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${APPKEY}" "NoModify" 1
  ; Offer this edition in Open with without changing an existing program choice.
  WriteRegStr HKCU "Software\Classes\${OPENKEY}" "" "AutoMark Community 2.3 project"
  WriteRegStr HKCU "Software\Classes\${OPENKEY}" "FriendlyAppName" "AutoMark Community 2.3"
  WriteRegStr HKCU "Software\Classes\${OPENKEY}\DefaultIcon" "" '"$INSTDIR\AutoMark.exe",0'
  WriteRegStr HKCU "Software\Classes\${OPENKEY}\shell\open\command" "" '"$INSTDIR\AutoMark.exe" --open-project "%1"'
  WriteRegStr HKCU "Software\Classes\.amproj\OpenWithProgids" "${OPENKEY}" ""
  WriteRegStr HKCU "Software\Classes\.amsecure\OpenWithProgids" "${OPENKEY}" ""
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)' 
SectionEnd

Section "Uninstall"
  Delete "${MENUFOLDER}\AutoMark Community 2.3.lnk"
  Delete "${MENUFOLDER}\AutoMark Community guide.lnk"
  RMDir "${MENUFOLDER}"
  ;; Delete only the explicit files in this build's manifest. Keep user projects.
  !include "..\.tmp\uninstall.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  ReadRegStr $0 HKCU "${APPKEY}" "InstallLocation"
  ${If} $0 == "$INSTDIR"
    DeleteRegValue HKCU "Software\Classes\.amproj\OpenWithProgids" "${OPENKEY}"
    DeleteRegValue HKCU "Software\Classes\.amsecure\OpenWithProgids" "${OPENKEY}"
    DeleteRegKey HKCU "Software\Classes\${OPENKEY}"
    DeleteRegKey HKCU "${APPKEY}"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${EndIf}
SectionEnd

