<#
.SYNOPSIS
    Creates AVDs (Android Virtual Devices) for NEXA TV testing
    Run in PowerShell as Administrator

.DESCRIPTION
    Creates 3 emulators:
    1. pixel_7_api_34 - Mobile (Android 14, API 34)
    2. tv_1080p_api_23 - TV Box Legacy (Android 6.0, API 23)
    3. tv_1080p_api_28 - Google TV / Android TV Modern (Android 9, API 28)

.PREREQUISITES
    - Android Studio installed with SDK
    - ANDROID_SDK_ROOT environment variable set
    - Run: sdkmanager "system-images;android-34;google_apis;x86_64" "system-images;android-23;android-tv;x86" "system-images;android-28;android-tv;x86"
#>

$ErrorActionPreference = "Stop"

# Android SDK path
$sdkRoot = $env:ANDROID_SDK_ROOT
if (-not $sdkRoot) {
    Write-Error "ANDROID_SDK_ROOT not set. Set it to your Android SDK path (e.g., C:\Users\$env:USERNAME\AppData\Local\Android\Sdk)"
    exit 1
}

$avdManager = Join-Path $sdkRoot "cmdline-tools\latest\bin\avdmanager.bat"
$emulator = Join-Path $sdkRoot "emulator\emulator.exe"

if (-not (Test-Path $avdManager)) {
    # Try alternative location
    $avdManager = Join-Path $sdkRoot "tools\bin\avdmanager.bat"
}
if (-not (Test-Path $avdManager)) {
    Write-Error "avdmanager not found. Install Android SDK Command-line Tools in Android Studio."
    exit 1
}

Write-Host "=== NEXA TV AVD Setup ===" -ForegroundColor Cyan

# Install required system images
Write-Host "`nInstalling system images..." -ForegroundColor Yellow
$sdkmanager = Join-Path $sdkRoot "cmdline-tools\latest\bin\sdkmanager.bat"
if (-not (Test-Path $sdkmanager)) {
    $sdkmanager = Join-Path $sdkRoot "tools\bin\sdkmanager.bat"
}

& $sdkmanager --install "system-images;android-34;google_apis;x86_64" "system-images;android-23;android-tv;x86" "system-images;android-28;android-tv;x86" "platforms;android-34" "platforms;android-23" "platforms;android-28"

# Create AVDs
$avds = @(
    @{
        Name = "pixel_7_api_34"
        Package = "system-images;android-34;google_apis;x86_64"
        Device = "pixel_7"
        Tag = "google_apis"
        ABI = "x86_64"
        Skin = "pixel_7"
        SdCard = "512M"
    }
    @{
        Name = "tv_1080p_api_23"
        Package = "system-images;android-23;android-tv;x86"
        Device = "tv_1080p"
        Tag = "android-tv"
        ABI = "x86"
        Skin = "tv_1080p"
        SdCard = "512M"
    }
    @{
        Name = "tv_1080p_api_28"
        Package = "system-images;android-28;android-tv;x86"
        Device = "tv_1080p"
        Tag = "android-tv"
        ABI = "x86"
        Skin = "tv_1080p"
        SdCard = "512M"
    }
)

foreach ($avd in $avds) {
    Write-Host "`nCreating AVD: $($avd.Name)..." -ForegroundColor Yellow
    
    # Delete existing if present
    & $avdManager delete avd -n $avd.Name 2>$null
    
    # Create new
    $cmd = "& `"$avdManager`" create avd -n `"$($avd.Name)`" -k `"$($avd.Package)`" --device `"$($avd.Device)`" --tag `"$($avd.Tag)`" --abi `"$($avd.ABI)`" --sdcard $($avd.SdCard) --force"
    Invoke-Expression $cmd
    
    # Configure hardware
    $avdPath = Join-Path $env:USERPROFILE ".android\avd\$($avd.Name).avd\config.ini"
    if (Test-Path $avdPath) {
        $config = Get-Content $avdPath
        $config = $config -replace 'hw.keyboard=.*', 'hw.keyboard=yes'
        $config = $config -replace 'hw.gpu.enabled=.*', 'hw.gpu.enabled=yes'
        $config = $config -replace 'hw.gpu.mode=.*', 'hw.gpu.mode=host'
        $config = $config -replace 'vm.heapSize=.*', 'vm.heapSize=256'
        $config = $config -replace 'skin.name=.*', "skin.name=$($avd.Skin)"
        $config = $config -replace 'skin.path=.*', "skin.path=$($avd.Skin)"
        $config | Set-Content $avdPath
    }
}

Write-Host "`n=== AVDs Created Successfully ===" -ForegroundColor Green
Write-Host "List AVDs: emulator -list-avds" -ForegroundColor Cyan
Write-Host "Start Mobile:    emulator -avd pixel_7_api_34" -ForegroundColor Cyan
Write-Host "Start TV Legacy: emulator -avd tv_1080p_api_23" -ForegroundColor Cyan
Write-Host "Start TV Modern: emulator -avd tv_1080p_api_28" -ForegroundColor Cyan

# Verify
Write-Host "`nVerifying AVDs..."
& $avdManager list avd