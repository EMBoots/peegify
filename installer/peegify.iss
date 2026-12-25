; Peegify installer (Inno Setup 6). Built by .github/workflows/release.yml:
;   iscc /DAppVersion=0.1.0 installer\peegify.iss
;
; Installs per user (no admin prompt) to %LOCALAPPDATA%\Programs\Peegify. Updates run this same installer silently
; (/VERYSILENT /PEEGIFYRESTART=1), so it must leave the user's data alone.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef BinDir
  #define BinDir "..\dist\Peegify"
#endif
#define AppName "Peegify"
#define AppId "EMBoots.Peegify"

[Setup]
AppId={{B2D7C5F1-7A54-4C0E-9C1B-6E1D3F0A8E27}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=EMBoots
AppPublisherURL=https://github.com/EMBoots/peegify
AppSupportURL=https://github.com/EMBoots/peegify/issues
AppUpdatesURL=https://github.com/EMBoots/peegify/releases
DefaultDirName={localappdata}\Programs\{#AppName}
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=Output
OutputBaseFilename=Peegify-{#AppVersion}-setup
SetupIconFile=..\src\host\peegify.ico
UninstallDisplayIcon={app}\Peegify.exe
UninstallDisplayName={#AppName}
WizardStyle=modern
WizardSmallImageFile=small.bmp,small-2x.bmp
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
VersionInfoVersion={#AppVersion}
VersionInfoProductName={#AppName}

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Shortcuts:"

[InstallDelete]
; files a new version no longer has must not stay behind
Type: filesandordirs; Name: "{app}\ui"

[Files]
Source: "{#BinDir}\*"; DestDir: "{app}"; Excludes: "\data"; Flags: ignoreversion recursesubdirs
Source: "..\README.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\Peegify.exe"; AppUserModelID: "{#AppId}"; Comment: "Spotify, Peeg style"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\Peegify.exe"; AppUserModelID: "{#AppId}"; Tasks: desktopicon

[Run]
Filename: "{app}\Peegify.exe"; Description: "Start Peegify"; Flags: nowait postinstall skipifsilent
; Updates (silent): start Peegify again when the Update button asked for it.
Filename: "{app}\Peegify.exe"; Flags: nowait; Check: RestartAfterUpdate

[Code]
function RestartAfterUpdate: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:PEEGIFYRESTART|0}') = '1');
end;

{ Peegify starts this installer just before it closes, so give it a moment to be gone. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  I, Tries: Integer;
begin
  Result := '';
  if WizardSilent then Tries := 80 else Tries := 4;
  for I := 1 to Tries do begin
    if not CheckForMutexes('Peegify.SingleInstance') then Exit;
    Sleep(250);
  end;
  Result := 'Peegify is still open. Close it, then try again.';
end;

function InitializeUninstall: Boolean;
begin
  Result := True;
  while Result and CheckForMutexes('Peegify.SingleInstance') do
    Result := SuppressibleMsgBox('Peegify is open. Close it, then choose OK.', mbInformation, MB_OKCANCEL, IDCANCEL) = IDOK;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep = usPostUninstall) and DirExists(ExpandConstant('{localappdata}\Peegify')) then
    if SuppressibleMsgBox('Also delete your Peegify settings? Your Spotify library and playlists are not affected.' + #13#10#13#10 +
         ExpandConstant('{localappdata}\Peegify'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
      DelTree(ExpandConstant('{localappdata}\Peegify'), True, True, True);
end;
