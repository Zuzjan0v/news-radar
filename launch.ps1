param([switch]$Charts,[switch]$Sessions)
# Opens News Radar only through its own Electron EXE; the EXE starts the bundled runtime\node.exe collector.
$ErrorActionPreference = 'Stop'
$radarDesktop = Join-Path $PSScriptRoot 'DesktopApp/News Radar.exe'
if (-not (Test-Path -LiteralPath $radarDesktop)) { throw "News Radar.exe not found: $radarDesktop" }
$radarDesktopArgs = @()
if ($Charts) { $radarDesktopArgs += '--charts' }
if ($Sessions) { $radarDesktopArgs += '--sessions' }
if ($radarDesktopArgs.Count) { Start-Process -FilePath $radarDesktop -ArgumentList $radarDesktopArgs -WorkingDirectory $PSScriptRoot | Out-Null }
else { Start-Process -FilePath $radarDesktop -WorkingDirectory $PSScriptRoot | Out-Null }
