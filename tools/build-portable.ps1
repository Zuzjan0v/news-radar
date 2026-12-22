# Builds a portable Windows x64 ZIP for another person: app, bundled runtime, sources, production dependencies.
# Never includes data\ (database, profiles, logs, backups, encrypted key) or personal settings.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools\build-portable.ps1 [-OutDir <folder>]
# -StageOnly: stop after the checks and print the verified folder (used by build-installer.ps1).
param([string]$OutDir = (Join-Path (Split-Path $PSScriptRoot -Parent) 'dist'), [switch]$StageOnly)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$stamp = Get-Date -Format 'yyyy-MM-dd'
$stageRoot = Join-Path $env:TEMP "NewsRadar-portable-$(Get-Date -Format 'yyyyMMddHHmmss')"
$stage = Join-Path $stageRoot 'NewsRadar'
New-Item -ItemType Directory -Path $stage -Force | Out-Null

# 1. Copy an explicit allow-list: nothing personal can slip in through a forgotten folder.
$dirs = @('DesktopApp', 'runtime', 'node_modules', 'public', 'tests', 'tools')
# Every collector module in the root (*.mjs) ships, so a new module cannot be forgotten.
$files = @(Get-ChildItem -LiteralPath $root -Filter '*.mjs' -File | ForEach-Object Name) + @(
  'package.json', 'package-lock.json', 'README.md', 'README.ru.md',
  'START.cmd', 'RESTART.cmd', 'STOP.cmd', 'CHARTS.cmd', 'SESSIONS.cmd', 'launch.ps1', 'restart.ps1', 'stop.ps1')
foreach ($d in $dirs) { Copy-Item -LiteralPath (Join-Path $root $d) -Destination (Join-Path $stage $d) -Recurse }
foreach ($f in $files) { Copy-Item -LiteralPath (Join-Path $root $f) -Destination (Join-Path $stage $f) }
New-Item -ItemType Directory -Path (Join-Path $stage 'desktop') | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'desktop/main.cjs'), (Join-Path $root 'desktop/package.json'), (Join-Path $root 'desktop/tray.png'), (Join-Path $root 'desktop/tray@2x.png') -Destination (Join-Path $stage 'desktop')
@'
News Radar — переносная версия для Windows x64 (ZIP, не установщик; EXE не подписан сертификатом).

1. Распакуйте всю папку в удобное место (не запускайте из ZIP).
2. Запустите START.cmd или DesktopApp\News Radar.exe. Windows может предупредить о неизвестном издателе.
Установленные Chrome и Node.js не нужны: внутри есть Electron и runtime\node.exe.

Личных данных автора здесь нет: ни базы, ни настроек, ни профилей, ни логов, ни API-ключей.
При первом запуске создаётся своя папка data. Бесплатная RSS-лента работает без ключа.
Benzinga (поток и резерв News API) — только со своим ключом; резерв можно выключить в настройках.

Перевод: отдельно установите Ollama (https://ollama.com) и модель: ollama pull qwen3.5:9b (около 9 ГБ на диске).
Без Ollama лента, графики и календарь работают, перевод недоступен. Модель загружается только на время перевода.

Не запускайте две копии на одном ПК одновременно: обе используют порт 127.0.0.1:47835.
Остановить: STOP.cmd. Перезапустить: RESTART.cmd.
'@ | Set-Content -LiteralPath (Join-Path $stage 'ПРОЧИТАЙТЕ.txt') -Encoding UTF8

# 2. The package must work on its own: run its tests with its own bundled Node.
Push-Location $stage
try { & (Join-Path $stage 'runtime\node.exe') --test 'tests/*.test.mjs' | Out-Host; if ($LASTEXITCODE -ne 0) { throw 'Tests failed inside the package.' } }
finally { Pop-Location }

# tests/api.test.mjs uses data\test-run and deletes it; drop the empty folder it leaves behind.
$testData = Join-Path $stage 'data'
if ((Test-Path -LiteralPath $testData) -and -not (Get-ChildItem -LiteralPath $testData -Recurse -Force -File)) { Remove-Item -LiteralPath $testData -Recurse -Force }

# 3. Refuse to package anything that looks personal.
$forbidden = Get-ChildItem -LiteralPath $stage -Recurse -Force | Where-Object {
  $_.FullName.Substring($stage.Length) -match '(?i)\\data(\\|$)|\.dpapi$|\.sqlite|-profile(\\|$)|\\backups(\\|$)|\.log$|server\.pid$|control\.token$|\\dist(\\|$)|\.playwright-mcp'
}
if ($forbidden) { $forbidden | ForEach-Object { Write-Host "FORBIDDEN: $($_.FullName)" }; throw 'Personal or generated files found in the package. Nothing was written.' }
# Private words that must never ship are listed one per line in data\private-words.txt (local only, never packaged).
$wordsFile = Join-Path $root 'data\private-words.txt'
if (Test-Path -LiteralPath $wordsFile) {
  $privateWords = @(Get-Content -LiteralPath $wordsFile -Encoding UTF8 | ForEach-Object Trim | Where-Object { $_ })
  $ownTextFiles = Get-ChildItem -LiteralPath $stage -Recurse -File | Where-Object { $_.FullName.Substring($stage.Length) -notmatch '^\\(node_modules|DesktopApp|runtime)\\' -and $_.Extension -in '.mjs','.cjs','.js','.html','.css','.json','.md','.txt','.ps1','.cmd','.iss' }
  $found = if ($privateWords) { $ownTextFiles | Select-String -SimpleMatch -Pattern $privateWords -List }
  if ($found) { throw "Private words found in: $($found.Path -join ', ')" }
} else { Write-Warning 'data\private-words.txt not found: the private-word check was skipped.' }

if ($StageOnly) { Write-Output "STAGE=$stage"; exit 0 }

# 4. Zip.
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$zip = Join-Path $OutDir "NewsRadar-Portable-win-x64-$stamp.zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip }
Compress-Archive -Path $stage -DestinationPath $zip -CompressionLevel Optimal
Remove-Item -LiteralPath $stageRoot -Recurse -Force
$size = [math]::Round((Get-Item -LiteralPath $zip).Length / 1MB)
Write-Host "Portable ZIP: $zip ($size MB)"
