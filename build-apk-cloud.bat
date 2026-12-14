@echo off
REM ============================================
REM NEXA TV - Build APK para backend na nuvem
REM Uso: build-apk-cloud.bat "https://sua-api.onrender.com"
REM ============================================

if "%~1"=="" (
    echo.
    echo Uso: build-apk-cloud.bat "https://SEU-BACKEND.onrender.com"
    echo Exemplo: build-apk-cloud.bat "https://nexa-tv-api.onrender.com"
    echo.
    echo Obtenha a URL apos fazer deploy do server/index.mjs no Render/Railway/Fly.io
    echo.
    pause
    exit /b 1
)

set "API_BASE_URL=%~1"
set "API_BASE_URL=%API_BASE_URL:/=%"
REM Remove trailing slash se houver
if "%API_BASE_URL:~-1%"=="/" set "API_BASE_URL=%API_BASE_URL:~0,-1%"

echo.
echo ============================================
echo  NEXA TV - Build APK Cloud
echo ============================================
echo Backend: %API_BASE_URL%
echo.

set "VITE_API_BASE_URL=%API_BASE_URL%"

echo [1/4] Build web assets...
npm run build:app
if errorlevel 1 (echo ERRO no build:app & pause & exit /b 1)

echo.
echo [2/4] Build mobile APK...
npm run android:sync:mobile
if errorlevel 1 (echo ERRO no sync:mobile & pause & exit /b 1)
npm run android:apk:mobile
if errorlevel 1 (echo ERRO no apk:mobile & pause & exit /b 1)

echo.
echo [3/4] Build TV Modern APK...
npm run android:sync:tv-modern
if errorlevel 1 (echo ERRO no sync:tv-modern & pause & exit /b 1)
npm run android:apk:tv-modern
if errorlevel 1 (echo ERRO no apk:tv-modern & pause & exit /b 1)

echo.
echo ============================================
echo BUILD CONCLUIDO COM SUCESSO
echo ============================================
echo.
echo APKs gerados:
echo   Mobile:      android-mobile\app\build\outputs\apk\debug\app-debug.apk
echo   TV Modern:   android-tv-modern\app\build\outputs\apk\debug\app-debug.apk
echo.
echo Instale no dispositivo (mesmo rede ou 4G/5G).
echo O app conecta em %API_BASE_URL%/api/... de qualquer lugar.
echo.
pause