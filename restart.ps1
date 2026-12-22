# Restarts only this installation: its own Electron window and its own verified collector process.
$ErrorActionPreference = 'Stop'
$radarPort = if ($env:NR_PORT -match '^\d{4,5}$') { $env:NR_PORT } else { '47835' }
$radarHealthUrl = "http://127.0.0.1:$radarPort/api/health"
& (Join-Path $PSScriptRoot 'stop.ps1') -IncludeWindows
for ($radarWait=0; $radarWait -lt 40; $radarWait++) {
  try { $null = Invoke-RestMethod -Uri $radarHealthUrl -TimeoutSec 1; Start-Sleep -Milliseconds 250 }
  catch { break }
}
$radarStillUp = $false
try { $null = Invoke-RestMethod -Uri $radarHealthUrl -TimeoutSec 1; $radarStillUp = $true } catch { }
if ($radarStillUp) { throw "Port $radarPort is still answering. Another News Radar copy may be running." }
& (Join-Path $PSScriptRoot 'launch.ps1')
for ($radarBoot=0; $radarBoot -lt 80; $radarBoot++) {
  try { $radarHealth = Invoke-RestMethod -Uri $radarHealthUrl -TimeoutSec 1; if ($radarHealth.app -eq 'personal-news-radar') { Write-Host 'News Radar restarted.'; exit 0 } } catch { }
  Start-Sleep -Milliseconds 250
}
throw 'News Radar did not start within 20 seconds. See data/server-error.log.'
