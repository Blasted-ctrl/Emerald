<#
  Builds a signed, installable Emerald APK locally.

  Prerequisites: JDK 17 (JAVA_HOME), Android SDK (ANDROID_HOME), and the
  release key from scripts/create-release-key.ps1.

  Usage:  powershell -ExecutionPolicy Bypass -File scripts\build-apk.ps1
  Output: dist\Emerald-<version>-<versionCode>.apk

  The APK contains code for ARM tablets/phones (arm64-v8a) and for the x86_64
  emulator. Remember to raise ANDROID_VERSION_CODE in app.config.ts before
  building an update you will install over an older APK.
#>
param([string]$Abis = 'arm64-v8a,x86_64')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

$props = Join-Path $env:USERPROFILE '.gradle\gradle.properties'
if (-not ((Test-Path $props) -and (Select-String -Path $props -Pattern '^EMERALD_RELEASE_STORE_FILE=' -Quiet))) {
  throw 'Release signing is not set up. Run scripts\create-release-key.ps1 first.'
}

Write-Host 'Generating the Android project (expo prebuild)...'
$env:CI = '1'
npx expo prebuild --platform android --no-install | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'expo prebuild failed' }

Write-Host 'Building the release APK (first build takes several minutes)...'
Push-Location (Join-Path $root 'android')
try {
  # Gradle writes warnings to stderr. With output redirected, Windows PowerShell
  # turns each stderr line into an error record, which 'Stop' would treat as
  # fatal; the exit code is the real signal.
  $ErrorActionPreference = 'Continue'
  & .\gradlew.bat assembleRelease "-PreactNativeArchitectures=$Abis" --console=plain 2>&1 | Out-Host
  $gradleExit = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($gradleExit -ne 0) { throw 'Gradle build failed' }
} finally {
  Pop-Location
}

$config = Get-Content (Join-Path $root 'app.config.ts') -Raw
$version = [regex]::Match($config, "version:\s*'([^']+)'").Groups[1].Value
$code = [regex]::Match($config, 'ANDROID_VERSION_CODE\s*=\s*(\d+)').Groups[1].Value
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$out = Join-Path $dist "Emerald-$version-$code.apk"
Copy-Item (Join-Path $root 'android\app\build\outputs\apk\release\app-release.apk') $out -Force
Write-Host "APK ready: $out" -ForegroundColor Green
