<#
.SYNOPSIS
    Gera QR codes para instalação dos APKs e acesso às versões Web
.DESCRIPTION
    Cria imagens PNG de QR codes no diretório qr-codes/
    Requer: npm i -g qrcode-terminal (para terminal) ou usa API online
#>

param(
    [string]$RepoOwner = "SEU_USUARIO",
    [string]$RepoName = "Nexa-tv-main",
    [string]$BackendUrl = "https://nexa-tv-api.fly.dev",
    [string]$LatestTag = "v2.1.0"
)

$BaseUrl = "https://github.com/$RepoOwner/$RepoName"
$QrDir = "qr-codes"
$ApiQr = "https://api.qrserver.com/v1/create-qr-code/?size=300x300&data="

if (-not (Test-Path $QrDir)) { New-Item -ItemType Directory -Path $QrDir | Out-Null }

Write-Host "=== Gerando QR Codes para NEXA TV ===" -ForegroundColor Cyan
Write-Host "Repo: $RepoOwner/$RepoName" -ForegroundColor Gray
Write-Host "Backend: $BackendUrl" -ForegroundColor Gray
Write-Host "Tag: $LatestTag`n" -ForegroundColor Gray

$Links = @{
    # GitHub Actions (debug - push to main)
    "Actions Debug (main)" = "$BaseUrl/actions/workflows/build-apks-debug.yml"
    
    # GitHub Releases (tagged versions)
    "Release Latest" = "$BaseUrl/releases/latest"
    "Release $LatestTag" = "$BaseUrl/releases/tag/$LatestTag"
    
    # APKs diretos do Release (substitua pela tag real)
    "Mobile APK Release" = "$BaseUrl/releases/download/$LatestTag/nexa-tv-mobile-release-$LatestTag.apk"
    "TV Modern APK Release" = "$BaseUrl/releases/download/$LatestTag/nexa-tv-tv-modern-release-$LatestTag.apk"
    
    # Web Versions (deploy no Render/Vercel/Netlify/Fly.io)
    "Web Main (Vite dev)" = "$BackendUrl"  # Backend serve o front-end em / 
    "Web TV Legacy" = "$BackendUrl/tv-legacy/"
    "Web TV Lite" = "$BackendUrl/tv-lite/"
    "Web iPad" = "$BackendUrl/tv-ipad/"
    
    # Backend Health
    "Backend Health" = "$BackendUrl/api/health"
    "Backend Discovery" = "$BackendUrl/api/discovery/today"
}

foreach ($entry in $Links.GetEnumerator()) {
    $name = $entry.Key
    $url = $entry.Value
    $safeName = $name -replace '[^a-zA-Z0-9_-]', '_'
    $qrUrl = "$ApiqUrl([System.Web.HttpUtility]::UrlEncode($url))"
    $outFile = Join-Path $QrDir "$safeName.png"
    
    Write-Host "`n$name" -ForegroundColor Yellow
    Write-Host "  URL: $url" -ForegroundColor Gray
    Write-Host "  QR:  $outFile" -ForegroundColor Green
    
    try {
        Invoke-WebRequest -Uri $qrUrl -OutFile $outFile -UseBasicParsing
        Write-Host "  ✅ Salvo" -ForegroundColor Green
    } catch {
        Write-Host "  ❌ Erro: $($_.Exception.Message)" -ForegroundColor Red
    }
}

# Index HTML para visualizar todos
$html = @"
<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <title>NEXA TV - QR Codes</title>
    <style>
        body { font-family: system-ui, sans-serif; max-width: 900px; margin: 40px auto; padding: 0 20px; background: #080b12; color: #eef5fb; }
        h1 { color: #28b4ff; text-align: center; }
        .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 24px; }
        .card { background: #111827; border-radius: 12px; padding: 16px; text-align: center; border: 1px solid #1f2a3a; }
        .card img { width: 200px; height: 200px; image-rendering: pixelated; border: 1px solid #28b4ff; border-radius: 8px; margin-bottom: 12px; }
        .card h3 { margin: 8px 0 4px; font-size: 14px; color: #28b4ff; }
        .card a { color: #8da3b8; font-size: 12px; word-break: break-all; text-decoration: none; }
        .card a:hover { color: #28b4ff; }
        .section { margin-top: 40px; }
    </style>
</head>
<body>
    <h1>📱 NEXA TV - QR Codes para Instalação</h1>
    <p style="text-align:center;color:#8da3b8">Backend: <code>$BackendUrl</code> | Repo: <code>$RepoOwner/$RepoName</code></p>
"@

$sections = @{
    "📦 GitHub Actions & Releases" = @("Actions Debug (main)", "Release Latest", "Release $LatestTag")
    "📱 APKs Release (instalação direta)" = @("Mobile APK Release", "TV Modern APK Release")
    "🌐 Versões Web (abre no navegador)" = @("Web Main (Vite dev)", "Web TV Legacy", "Web TV Lite", "Web iPad")
    "🔧 Backend API" = @("Backend Health", "Backend Discovery")
}

foreach ($section in $sections.GetEnumerator()) {
    $html += "<div class='section'><h2>$($section.Key)</h2><div class='grid'>"
    foreach ($name in $section.Value) {
        if ($Links.ContainsKey($name)) {
            $url = $Links[$name]
            $safeName = $name -replace '[^a-zA-Z0-9_-]', '_'
            $qrFile = "$safeName.png"
            $html += @"
                <div class='card'>
                    <img src='$qrFile' alt='$name QR Code' loading='lazy'>
                    <h3>$name</h3>
                    <a href='$url' target='_blank'>$url</a>
                </div>
"@
        }
    }
    $html += "</div></div>"
}

$html += @"
    <hr style='margin:40px 0;border-color:#1f2a3a'>
    <p style='text-align:center;color:#6b7d8d;font-size:12px'>
        Gerado em $(Get-Date -Format 'dd/MM/yyyy HH:mm') | 
        <a href='$BaseUrl/actions' style='color:#28b4ff' target='_blank'>Ver Actions</a> | 
        <a href='$BaseUrl/releases' style='color:#28b4ff' target='_blank'>Ver Releases</a>
    </p>
</body>
</html>
"@

$htmlPath = Join-Path $QrDir "index.html"
Set-Content -Path $htmlPath -Value $html -Encoding UTF8

Write-Host "`n=== Index HTML gerado: $htmlPath ===" -ForegroundColor Cyan
Write-Host "Abra no navegador: file://$((Resolve-Path $htmlPath).Path)" -ForegroundColor Yellow

# Mostra no terminal também (se tiver qrcode-terminal)
if (Get-Command qrcode-terminal -ErrorAction SilentlyContinue) {
    Write-Host "`n=== QR Codes no Terminal ===" -ForegroundColor Cyan
    foreach ($entry in $Links.GetEnumerator()) {
        if ($entry.Key -in @("Mobile APK Release", "TV Modern APK Release", "Web Main (Vite dev)")) {
            Write-Host "`n$($entry.Key):" -ForegroundColor Yellow
            qrcode-terminal $entry.Value
        }
    }
}