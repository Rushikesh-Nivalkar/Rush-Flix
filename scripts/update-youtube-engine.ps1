# Rebuilds the YouTube engine (SmartTube's MediaServiceCore + SharedModules, MIT)
# and copies the .aar files into android/app/libs/youtube.
#
# Workspace: D:\dev\smarttube-engine\SmartTube (git clone with submodules).
# Needs Java 17 (D:\dev\tools\jdk-17*) — SmartTube builds with Gradle 7.5.
# Gradle's cache stays on D (D:\dev\gradle-home) so drive C doesn't fill up.
#
#   powershell -File scripts\update-youtube-engine.ps1            # latest SmartTube
#   powershell -File scripts\update-youtube-engine.ps1 -NoPull    # rebuild what's there
param([switch]$NoPull)
$ErrorActionPreference = "Stop"

$work = "D:\dev\smarttube-engine"
$st = Join-Path $work "SmartTube"
$jdk = Get-ChildItem "D:\dev\tools" -Directory -Filter "jdk-17*" | Select-Object -First 1
if (-not $jdk) { throw "Java 17 not found in D:\dev\tools" }
$dest = Join-Path $PSScriptRoot "..\android\app\libs\youtube"

if (-not (Test-Path $st)) {
  New-Item -ItemType Directory -Force $work | Out-Null
  git -C $work clone --depth 1 --recurse-submodules --shallow-submodules https://github.com/yuliskov/SmartTube.git
} elseif (-not $NoPull) {
  git -C $st pull --depth 1
  git -C $st submodule update --init --depth 1
}

$sdk = "D:\dev\android-sdk"   # moved off drive C (2026-12-07)
Set-Content (Join-Path $st "local.properties") ("sdk.dir=" + $sdk.Replace("\", "\\")) -Encoding ascii
$env:JAVA_HOME = $jdk.FullName
$env:GRADLE_USER_HOME = "D:\dev\gradle-home"
Push-Location $st
try {
  & .\gradlew.bat --no-daemon -q :mediaserviceinterfaces:assembleRelease :sharedutils:assembleRelease `
    :commons-io-2.8.0:assembleRelease :j2v8:assembleRelease :youtubeapi:assembleStstableRelease
  if ($LASTEXITCODE -ne 0) { throw "engine build failed" }
} finally { Pop-Location }

New-Item -ItemType Directory -Force $dest | Out-Null
$map = [ordered]@{
  "MediaServiceCore\mediaserviceinterfaces\build\outputs\aar\mediaserviceinterfaces-release.aar" = "mediaserviceinterfaces.aar"
  "MediaServiceCore\youtubeapi\build\outputs\aar\youtubeapi-ststable-release.aar"                 = "youtubeapi.aar"
  "SharedModules\sharedutils\build\outputs\aar\sharedutils-release.aar"                           = "sharedutils.aar"
  "SharedModules\commons-io-2.8.0\build\outputs\aar\commons-io-2.8.0-release.aar"                 = "commons-io.aar"
  "SharedModules\j2v8\build\outputs\aar\j2v8-release.aar"                                         = "j2v8.aar"
}
foreach ($k in $map.Keys) { Copy-Item (Join-Path $st $k) (Join-Path $dest $map[$k]) -Force }

$stc = git -C $st rev-parse HEAD
$msc = git -C (Join-Path $st "MediaServiceCore") rev-parse HEAD
$sm  = git -C (Join-Path $st "SharedModules") rev-parse HEAD
Set-Content (Join-Path $dest "ENGINE.txt") @"
YouTube engine for Rush Flix — built from SmartTube (MIT licence, (c) Yuriy Liskov)
https://github.com/yuliskov/SmartTube  (with its submodules MediaServiceCore + SharedModules)

SmartTube        $stc
MediaServiceCore $msc
SharedModules    $sm
Built            $(Get-Date -Format 'yyyy-MM-dd') with Java 17, Gradle 7.5 (SmartTube's own build), flavour "ststable"

Update: run scripts\update-youtube-engine.ps1 (rebuilds these .aar files from D:\dev\smarttube-engine).
"@ -Encoding utf8
Write-Host "YouTube engine updated: SmartTube $($stc.Substring(0,7)), MediaServiceCore $($msc.Substring(0,7))"
