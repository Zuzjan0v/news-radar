param([switch]$IncludeWindows)
# Stops only processes that provably belong to this folder: never "all node.exe" or other Electron apps.
$ErrorActionPreference = 'Stop'
$radarPort = if ($env:NR_PORT -match '^\d{4,5}$') { $env:NR_PORT } else { '47835' }
if ($IncludeWindows) {
  $radarExe = (Join-Path $PSScriptRoot 'DesktopApp\News Radar.exe').ToLowerInvariant()
  $radarWindows = Get-CimInstance Win32_Process -Filter "Name = 'News Radar.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.ToLowerInvariant() -eq $radarExe -and $_.CommandLine -notmatch '--type=' }
  foreach ($radarWindow in $radarWindows) {
    $radarApp = Get-Process -Id $radarWindow.ProcessId -ErrorAction SilentlyContinue
    # The window may be hidden in the tray, so closing it is not enough: end the app after a short wait.
    if ($radarApp) { [void]$radarApp.CloseMainWindow(); if (-not $radarApp.WaitForExit(1500)) { Stop-Process -Id $radarApp.Id -ErrorAction SilentlyContinue } }
  }
  if ($radarWindows) { Write-Host 'News Radar windows closed.' }
}
$radarPidFile = Join-Path $PSScriptRoot 'data/server.pid'
if (-not (Test-Path -LiteralPath $radarPidFile)) { Write-Host 'News Radar collector is already stopped.'; exit }
$radarPidValue = [int](Get-Content -LiteralPath $radarPidFile -Raw)
$radarProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $radarPidValue" -ErrorAction Stop
$radarServer = Join-Path $PSScriptRoot 'server.mjs'
$radarOwnsServer = $false
if ($radarProcess -and $radarProcess.Name -eq 'node.exe') {
  $radarCommand = [string]$radarProcess.CommandLine
  $radarOwnsServer = $radarCommand.Replace('/', '\').ToLowerInvariant().Contains($radarServer.Replace('/', '\').ToLowerInvariant())
}
if ($radarOwnsServer) {
  # Clean shutdown first: the collector finishes writes, closes the database and removes its files.
  $radarTokenFile = Join-Path $PSScriptRoot 'data/control.token'
  if (Test-Path -LiteralPath $radarTokenFile) {
    try { $null = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$radarPort/api/shutdown" -Headers @{ 'x-control-token' = (Get-Content -LiteralPath $radarTokenFile -Raw).Trim() } -TimeoutSec 3 } catch { }
  }
  Wait-Process -Id $radarPidValue -Timeout 20 -ErrorAction SilentlyContinue
  if (Get-Process -Id $radarPidValue -ErrorAction SilentlyContinue) {
    Stop-Process -Id $radarPidValue -ErrorAction SilentlyContinue
    Wait-Process -Id $radarPidValue -Timeout 10 -ErrorAction SilentlyContinue
    Write-Host 'News Radar collector did not exit cleanly and was terminated.'
  } else { Write-Host 'News Radar collector stopped.' }
  if (Test-Path -LiteralPath $radarPidFile) { Remove-Item -LiteralPath $radarPidFile -Force }
} elseif (-not $radarProcess) {
  Remove-Item -LiteralPath $radarPidFile -Force
  Write-Host 'News Radar collector is already stopped.'
} else { throw 'The PID file points to a process that is not this News Radar collector. Nothing was stopped.' }
