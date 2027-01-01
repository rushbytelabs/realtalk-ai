; RealTalk AI - Inno Setup 6 installer script (per-user, no admin prompt)
;
; Compile:
;   ISCC.exe "RealTalkAI.iss"
; Paths below are relative to this script. Output goes to ..\release.
;
; What must exist before compiling:
;   ..\release\win-unpacked   Electron shell + bundled app-server (built by `npm run package:win`)
;   ..\build\icon.ico         setup, uninstall and app icon
;   ..\build\wizard-image*.bmp and wizard-small*.bmp   branded wizard art for every DPI size
;
; The installer is unsigned (no code-signing certificate). Windows SmartScreen may warn
; on first run; publish the SHA-256 of the built setup alongside each release.
;
; Per-user install: PrivilegesRequired=lowest installs under %LOCALAPPDATA%\Programs by default,
; creates Start Menu and optional Desktop shortcuts, and leaves user data in %APPDATA%\RealTalk AI
; untouched on uninstall. AppVersion can be overridden with /DAppVersion=x.y.z.
;
; Silent install / uninstall:
;   "RealTalk AI-Setup-1.0.0.exe" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART
; Uninstalling removes the program only; delete %APPDATA%\RealTalk AI by hand for a full reset.

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#define AppName "RealTalk AI"
#define AppPublisher "RushByte"
#define AppExeName "RealTalk AI.exe"
#define AppURL "https://github.com/rushbytelabs/realtalk-ai"

[Setup]
AppId={{E6D262C2-3B0C-5A38-B06E-1CE58194ECF5}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
AppCopyright=Copyright (c) 2027 RushByte
AppPublisherURL={#AppURL}
AppSupportURL={#AppURL}/issues
AppUpdatesURL={#AppURL}/releases/latest
AppComments=A desktop AI companion with a blunt, animated 3D avatar. Bundles its own server and database.
AppReadmeFile={app}\README.md
VersionInfoVersion={#AppVersion}
VersionInfoCompany={#AppPublisher}
VersionInfoCopyright=Copyright (c) 2027 RushByte
VersionInfoDescription={#AppName} Setup
VersionInfoProductName={#AppName}
VersionInfoProductVersion={#AppVersion}
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableWelcomePage=no
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
WizardImageFile=..\build\wizard-image.bmp,..\build\wizard-image@150.bmp,..\build\wizard-image@200.bmp
WizardSmallImageFile=..\build\wizard-small@100.bmp,..\build\wizard-small@125.bmp,..\build\wizard-small.bmp,..\build\wizard-small@175.bmp,..\build\wizard-small@200.bmp,..\build\wizard-small@225.bmp,..\build\wizard-small@250.bmp
WizardImageStretch=no
SetupIconFile=..\build\icon.ico
UninstallDisplayIcon={app}\{#AppExeName}
UninstallDisplayName={#AppName}
OutputDir=..\release
OutputBaseFilename={#AppName}-Setup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
SetupLogging=yes
MinVersion=10.0

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[InstallDelete]
; Drop the previous bundled server first so upgrades do not leave stale Next.js chunks behind.
Type: filesandordirs; Name: "{app}\resources\app-server"

[Files]
; Application payload: Electron shell, bundled Next.js server and embedded PostgreSQL runtime.
Source: "..\release\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "*.pdb,*.map,*.log,.env*,*.tmp"
; Licence and documentation travel with the install and back the Apps & features Readme link.
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\README.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExeName}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(AppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
