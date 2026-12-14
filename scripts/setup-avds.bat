@echo off
REM ==========================================
REM NEXA TV - AVD Setup Script (Windows)
REM Creates 3 emulators for testing
REM ==========================================

setlocal enabledelayedexpansion

echo ==========================================
echo NEXA TV - AVD Setup
echo ==========================================
echo.

REM Check ANDROID_SDK_ROOT
if "%ANDROID_SDK_ROOT%"=="" (
    echo ERROR: ANDROID_SDK_ROOT not set!
    echo Set it to your Android SDK path, e.g.:
    echo   setx ANDROID_SDK_ROOT "C:\Users\%USERNAME%\AppData\Local\Android\Sdk"
    pause
    exit /b 1
)

echo Using SDK: %ANDROID_SDK_ROOT%
echo.

REM Paths
set AVDMANAGER=%ANDROID_SDK_ROOT%\cmdline-tools\latest\bin\avdmanager.bat
set SDKMANAGER=%ANDROID_SDK_ROOT%\cmdline-tools\latest\bin\sdkmanager.bat

if not exist "%AVDMANAGER%" (
    set AVDMANAGER=%ANDROID_SDK_ROOT%\tools\bin\avdmanager.bat
    set SDKMANAGER=%ANDROID_SDK_ROOT%\tools\bin\sdkmanager.bat
)

if not exist "%AVDMANAGER%" (
    echo ERROR: avdmanager not found!
    echo Install "Android SDK Command-line Tools" in Android Studio
    pause
    exit /b 1
)

echo Installing system images...
call "%SDKMANAGER%" "system-images;android-34;google_apis;x86_64" "system-images;android-23;android-tv;x86" "system-images;android-28;android-tv;x86" "platforms;android-34" "platforms;android-23" "platforms;android-28"

echo.
echo Creating AVDs...
echo.

REM 1. Mobile - Pixel 7 API 34 (Android 14)
echo [1/3] Creating pixel_7_api_34 (Mobile Android 14)...
"%AVDMANAGER%" delete avd -n pixel_7_api_34 2>nul
"%AVDMANAGER%" create avd -n pixel_7_api_34 -k "system-images;android-34;google_apis;x86_64" --device pixel_7 --tag google_apis --abi x86_64 --sdcard 512M --force

REM 2. TV Box Legacy - API 23 (Android 6)
echo [2/3] Creating tv_1080p_api_23 (TV Box Android 6)...
"%AVDMANAGER%" delete avd -n tv_1080p_api_23 2>nul
"%AVDMANAGER%" create avd -n tv_1080p_api_23 -k "system-images;android-23;android-tv;x86" --device tv_1080p --tag android-tv --abi x86 --sdcard 512M --force

REM 3. TV Modern - API 28 (Android 9)
echo [3/3] Creating tv_1080p_api_28 (TV Modern Android 9)...
"%AVDMANAGER%" delete avd -n tv_1080p_api_28 2>nul
"%AVDMANAGER%" create avd -n tv_1080p_api_28 -k "system-images;android-28;android-tv;x86" --device tv_1080p --tag android-tv --abi x86 --sdcard 512M --force

echo.
echo Configuring hardware acceleration...

REM Configure all AVDs for GPU acceleration
for %%A in (pixel_7_api_34 tv_1080p_api_23 tv_1080p_api_28) do (
    set AVD_CONFIG=%USERPROFILE%\.android\avd\%%A.avd\config.ini
    if exist "!AVD_CONFIG!" (
        echo hw.keyboard=yes >> "!AVD_CONFIG!"
        echo hw.gpu.enabled=yes >> "!AVD_CONFIG!"
        echo hw.gpu.mode=host >> "!AVD_CONFIG!"
        echo vm.heapSize=256 >> "!AVD_CONFIG!"
    )
)

echo.
echo ==========================================
echo AVDs Created Successfully!
echo ==========================================
echo.
emulator -list-avds
echo.
echo To start emulators:
echo   Mobile (Android 14):    emulator -avd pixel_7_api_34
echo   TV Box Legacy (Android 6): emulator -avd tv_1080p_api_23
echo   TV Modern (Android 9):   emulator -avd tv_1080p_api_28
echo.
pause