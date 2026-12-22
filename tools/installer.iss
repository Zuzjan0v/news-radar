; News Radar installer (Inno Setup 6). Built by tools\build-installer.ps1 from the same verified folder as the
; portable ZIP, so it never contains the owner's data, keys or settings.
; Per-user install: no administrator rights, %LOCALAPPDATA%\Programs\News Radar.
#ifndef Stage
  #error Stage is not defined; run tools\build-installer.ps1
#endif
#ifndef AppVersion
  #define AppVersion "1.7.0"
#endif

[Setup]
AppId={{8E6A4F2B-3C1D-4E5F-9A7B-NEWSRADAR0001}
AppName=News Radar
AppVersion={#AppVersion}
AppVerName=News Radar {#AppVersion}
AppPublisher=News Radar (личная сборка)
DefaultDirName={localappdata}\Programs\News Radar
DefaultGroupName=News Radar
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=NewsRadar-Setup-{#AppVersion}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName=News Radar
UninstallDisplayIcon={app}\DesktopApp\News Radar.exe
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"

[Tasks]
Name: "desktopicon"; Description: "Ярлык на рабочем столе"; GroupDescription: "Дополнительно:"

[Files]
; Everything from the verified stage folder. data\ is never in it; the app creates its own on first start.
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
; The Start Menu shortcut carries the app's AppUserModelID: Windows shows notifications only with it.
Name: "{userprograms}\News Radar"; Filename: "{app}\DesktopApp\News Radar.exe"; WorkingDir: "{app}"; AppUserModelID: "NewsRadar.Desktop"; Comment: "Личный новостной терминал"
Name: "{userdesktop}\News Radar"; Filename: "{app}\DesktopApp\News Radar.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\DesktopApp\News Radar.exe"; Description: "Запустить News Radar"; Flags: nowait postinstall skipifsilent

[Code]
// Stop a running copy (windows and its collector) before files are replaced or removed.
procedure StopRunningCopy(const Dir: String);
var ResultCode: Integer;
begin
  if FileExists(Dir + '\stop.ps1') then
    Exec('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -File "' + Dir + '\stop.ps1" -IncludeWindows', Dir, SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopRunningCopy(ExpandConstant('{app}'));
  Result := '';
end;

function InitializeUninstall(): Boolean;
begin
  StopRunningCopy(ExpandConstant('{app}'));
  Result := True;
end;

// Personal data (news, settings, encrypted keys) is kept unless the user explicitly chooses to delete it.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var DataDir: String;
begin
  if CurUninstallStep = usPostUninstall then begin
    DataDir := ExpandConstant('{app}\data');
    if DirExists(DataDir) then
      if SuppressibleMsgBox('Удалить и ваши данные News Radar — сохранённые новости, настройки и зашифрованные ключи?' + #13#10#13#10 +
         'Нет — данные останутся в папке программы и вернутся при повторной установке.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
        DelTree(DataDir, True, True, True);
  end;
end;
