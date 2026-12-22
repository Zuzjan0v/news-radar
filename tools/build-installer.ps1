# Builds NewsRadar-Setup-<version>.exe (Inno Setup 6) into dist\ from the verified portable stage folder.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools\build-installer.ps1 [-Version 1.7.0]
param([string]$Version = '1.7.0', [string]$OutDir = (Join-Path (Split-Path $PSScriptRoot -Parent) 'dist'))
$ErrorActionPreference = 'Stop'
$iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup 6 not found. Install it: winget install JRSoftware.InnoSetup --scope user' }

# Same allow-list, privacy checks and in-package tests as the portable ZIP.
$output = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'build-portable.ps1') -StageOnly
if ($LASTEXITCODE -ne 0) { $output | Out-Host; throw 'Stage build or its checks failed.' }
$stage = ($output | Where-Object { $_ -like 'STAGE=*' } | Select-Object -Last 1) -replace '^STAGE=', ''
if (-not $stage -or -not (Test-Path -LiteralPath $stage)) { throw 'Stage folder was not produced.' }
try {
  New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
  & $iscc "/DStage=$stage" "/DAppVersion=$Version" "/O$OutDir" /Q (Join-Path $PSScriptRoot 'installer.iss')
  if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed with code $LASTEXITCODE" }
} finally {
  Remove-Item -LiteralPath (Split-Path $stage -Parent) -Recurse -Force -ErrorAction SilentlyContinue
}
$setup = Join-Path $OutDir "NewsRadar-Setup-$Version.exe"
Write-Host "Installer: $setup ($([math]::Round((Get-Item -LiteralPath $setup).Length / 1MB)) MB)"
