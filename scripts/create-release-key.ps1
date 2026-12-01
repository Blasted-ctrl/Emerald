<#
  Creates Emerald's permanent Android release signing key.

  Every Emerald update must be signed with this same key, or Android refuses to
  install it over the existing app (which would mean uninstalling and losing
  your data). Back up the keystore file and remember the password.

  - The keystore is written outside the repository (never commit it).
  - The password is typed here and passed to keytool through an environment
    variable, so it does not appear on any command line.
  - The signing settings are added to your user-level Gradle properties
    (%USERPROFILE%\.gradle\gradle.properties), which Gradle reads when building
    a release. That file is not part of the repository.

  Usage:  powershell -ExecutionPolicy Bypass -File scripts\create-release-key.ps1
#>
param(
  [string]$Keystore = (Join-Path $env:USERPROFILE '.emerald\emerald-release.keystore'),
  [string]$Alias = 'emerald'
)
$ErrorActionPreference = 'Stop'

if (Test-Path $Keystore) {
  Write-Host "A keystore already exists at $Keystore. Refusing to overwrite it." -ForegroundColor Yellow
  Write-Host 'Replacing it would make future builds unable to update the installed app.'
  exit 1
}

$javaHome = [Environment]::GetEnvironmentVariable('JAVA_HOME', 'User')
if (-not $javaHome) { $javaHome = $env:JAVA_HOME }
$keytool = Join-Path $javaHome 'bin\keytool.exe'
if (-not (Test-Path $keytool)) { throw "keytool not found. Set JAVA_HOME to a JDK 17 installation." }

function Read-Secret([string]$prompt) {
  $secure = Read-Host -Prompt $prompt -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

Write-Host 'Choose a password for the Emerald signing key (at least 8 characters).'
$first = Read-Secret 'Password'
if ($first.Length -lt 8) { throw 'The password must be at least 8 characters.' }
# Gradle reads gradle.properties as ISO-8859-1, so keep to printable ASCII.
if ($first -match '[^\x20-\x7E]') { throw 'Use letters, digits and standard symbols only (no accents or emoji).' }
$second = Read-Secret 'Repeat password'
if ($first -ne $second) { throw 'The passwords do not match. Nothing was created.' }

New-Item -ItemType Directory -Force (Split-Path $Keystore) | Out-Null
$env:EMERALD_KS_PASS = $first
try {
  & $keytool -genkeypair -noprompt -storetype PKCS12 -keystore $Keystore -alias $Alias `
    -keyalg RSA -keysize 4096 -validity 36500 -dname 'CN=Emerald, O=Emerald' `
    -storepass:env EMERALD_KS_PASS -keypass:env EMERALD_KS_PASS | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'keytool failed to create the keystore.' }
} finally {
  Remove-Item Env:EMERALD_KS_PASS -ErrorAction SilentlyContinue
}

# .properties values treat backslash as an escape character.
function Escape-Property([string]$v) { $v.Replace('\', '\\') }
$gradleDir = Join-Path $env:USERPROFILE '.gradle'
New-Item -ItemType Directory -Force $gradleDir | Out-Null
$props = Join-Path $gradleDir 'gradle.properties'
$existing = if (Test-Path $props) { Get-Content $props | Where-Object { $_ -notmatch '^EMERALD_RELEASE_' } } else { @() }
$lines = @(
  '# Emerald release signing (written by scripts/create-release-key.ps1)',
  "EMERALD_RELEASE_STORE_FILE=$($Keystore.Replace('\', '/'))",
  "EMERALD_RELEASE_STORE_PASSWORD=$(Escape-Property $first)",
  "EMERALD_RELEASE_KEY_ALIAS=$Alias",
  "EMERALD_RELEASE_KEY_PASSWORD=$(Escape-Property $first)"
)
Set-Content -Path $props -Value ($existing + $lines) -Encoding ascii
$first = $null; $second = $null

Write-Host ''
Write-Host "Created $Keystore" -ForegroundColor Green
Write-Host "Signing settings saved to $props"
Write-Host 'Back up the keystore file and keep the password safe: every future Emerald update needs both.'
