@echo off
REM ==========================================
REM NEXA TV - Build & Test All APKs on Emulators
REM ==========================================

setlocal enabledelayedexpansion

echo ==========================================
echo NEXA TV - Build & Test All 3 APKs
echo ==========================================
echo.

REM 1. Build all APKs
echo [1/4] Building all APKs...
call npm run build:android:mobile
if errorlevel 1 (
    echo ERROR: Mobile build failed
    pause
    exit /b 1
)

call npm run android:sync
if errorlevel 1 (
    echo ERROR: TV Box sync failed
    pause
    exit /b 1
)

call npm run android:sync:tv-modern
if errorlevel 1 (
    echo ERROR: TV Modern sync failed
    pause
    exit /b 1
)

echo.
echo [2/4] Compiling APKs...
cd android
call gradlew.bat assembleDebug
if errorlevel 1 (
    echo ERROR: TV Box APK build failed
    pause
    exit /b 1
)
cd ..

cd android-mobile
call gradlew.bat assembleDebug
if errorlevel 1 (
    echo ERROR: Mobile APK build failed
    pause
    exit /b 1
)
cd ..

cd android-tv-modern
call gradlew.bat assembleDebug
if errorlevel 1 (
    echo ERROR: TV Modern APK build failed
    pause
    exit /b 1
)
cd ..

echo.
echo [3/4] Copying APKs to releases...
if not exist releases mkdir releases
copy /Y android\app\build\outputs\apk\debug\app-debug.apk releases\nexa-tv-android6-tvbox-debug.apk
copy /Y android-mobile\app\build\outputs\apk\debug\app-debug.apk releases\nexa-tv-android6-mobile-debug.apk
copy /Y android-tv-modern\app\build\outputs\apk\debug\app-debug.apk releases\nexa-tv-android-tv-modern-debug.apk

echo.
echo [4/4] Checking emulators and installing...
echo.

REM Check if emulators are running
echo Checking connected devices...
adb devices

echo.
echo Installing APKs (will install on all connected devices)...
adb install -r releases\nexa-tv-android6-tvbox-debug.apk
adb install -r releases\nexa-tv-android6-mobile-debug.apk
adb install -r releases\nexa-tv-android-tv-modern-debug.apk

echo.
echo ==========================================
echo DONE! APKs installed on all connected devices.
echo ==========================================
echo.
echo To view logs:
echo   Mobile:    adb logcat -s "NEXA TV:*" "chromium:*" "System.err:*" "*:E"
echo   TV:        adb logcat -s "NEXA TV:*" "chromium:*" "System.err:*" "*:E"
echo.
pause