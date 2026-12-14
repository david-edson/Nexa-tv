<#
.SYNOPSIS
    Build APKs apontando para backend na nuvem (Render/Railway/Fly.io)
.DESCRIPTION
    Gera APKs mobile e TV que funcionam em qualquer rede, sem depender do PC local.
.PARAMETER ApiBaseUrl
    URL do backend deployado (ex: https://nexa-tv-api.onrender.com)
.EXAMPLE
    .\build-apk-cloud.ps1 -ApiBaseUrl "https://nexa-tv-api.onrender.com"
.EXAMPLE
    .\build-apk-cloud.ps1 -ApiBaseUrl "https://minha-api.railway.app" -BuildMobile -BuildTvModern
#>

param(
    [Parameter(Mandatory=$true)]
    [string]$ApiBaseUrl,

    [switch]$BuildMobile = $true,
    [switch]$BuildTvModern = $true,
    [switch]$BuildLegacy = $false
)

# Remove trailing slash
$ApiBaseUrl = $ApiBaseUrl.TrimEnd('/')

Write-Host "=== NEXA TV - Build APK Cloud ===" -ForegroundColor Cyan
Write-Host "Backend: $ApiBaseUrl" -ForegroundColor Yellow
Write-Host "Mobile: $BuildMobile | TV Modern: $BuildTvModern | Legacy: $BuildLegacy" -ForegroundColor Yellow

$env:VITE_API_BASE_URL = $ApiBaseUrl

function Invoke-Build {
    param([string]$Name, [string]$Script)
    Write-Host "`n--- $Name ---" -ForegroundColor Green
    try {
        & npm run $Script
        Write-Host "✅ $Name concluído" -ForegroundColor Green
    } catch {
        Write-Host "❌ Falha em $Name: $_" -ForegroundColor Red
        exit 1
    }
}

# 1. Build web assets (com VITE_API_BASE_URL injetado)
Invoke-Build "Build Web (app)" "build:app"

if ($BuildMobile) {
    Invoke-Build "Sync Mobile" "android:sync:mobile"
    Invoke-Build "APK Mobile" "android:apk:mobile"
}

if ($BuildTvModern) {
    Invoke-Build "Sync TV Modern" "android:sync:tv-modern"
    Invoke-Build "APK TV Modern" "android:apk:tv-modern"
}

if ($BuildLegacy) {
    Invoke-Build "Build Legacy Web" "build:legacy-web"
    # android legado usa pasta android/ (não tem script sync separado)
    Invoke-Build "APK Legacy" "android:apk"
}

Write-Host "`n=== Build finalizado ===" -ForegroundColor Cyan
Write-Host "APKs em:" -ForegroundColor Yellow
if ($BuildMobile) { Write-Host "  android-mobile/app/build/outputs/apk/debug/app-debug.apk" }
if ($BuildTvModern) { Write-Host "  android-tv-modern/app/build/outputs/apk/debug/app-debug.apk" }
if ($BuildLegacy) { Write-Host "  android/app/build/outputs/apk/debug/app-debug.apk" }
Write-Host "`nInstale no dispositivo -> abra -> configure sua lista Xtream/M3U" -ForegroundColor Yellow
Write-Host "O app vai chamar $ApiBaseUrl/api/... de qualquer rede" -ForegroundColor Gray