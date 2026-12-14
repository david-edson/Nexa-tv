<#
.SYNOPSIS
    Deploy backend NEXA TV para Railway, Fly.io ou Render
.DESCRIPTION
    Cria/atualiza o serviço de backend na nuvem. Railway e Fly.io não têm cold start no plano grátis.
.PARAMETER Provider
    'railway' (recomendado), 'fly', ou 'render'
.PARAMETER ServiceName
    Nome do serviço (padrão: nexa-tv-api)
#>

param(
    [ValidateSet('railway', 'fly', 'render')]
    [string]$Provider = 'railway',
    
    [string]$ServiceName = 'nexa-tv-api'
)

Write-Host "=== Deploy Backend NEXA TV -> $Provider ===" -ForegroundColor Cyan

switch ($Provider) {
    'railway' {
        Write-Host "`n📦 Railway - Deploy rápido, sem cold start, $5/mês grátis" -ForegroundColor Yellow
        Write-Host "`nPré-requisitos:" -ForegroundColor Gray
        Write-Host "  1. npm i -g @railway/cli" -ForegroundColor Gray
        Write-Host "  2. railway login" -ForegroundColor Gray
        Write-Host "  3. railway link (ou railway init)" -ForegroundColor Gray
        Write-Host "`nDeploy:" -ForegroundColor Green
        Write-Host "  railway up --detach" -ForegroundColor Gray
        Write-Host "`nVariáveis de ambiente (railway variables):" -ForegroundColor Yellow
        @(
            "PORT=8787",
            "NEXA_DATA_DIR=/data",
            "STRICT_TLS=0",
            "IPTV_USER_AGENT=IPTVSmartersPro",
            "# TMDB_API_KEY=your_key_here  (opcional, para Eventos)"
        ) | ForEach-Object { Write-Host "  railway variables set $_" -ForegroundColor Gray }
        Write-Host "`nURL final: https://$ServiceName.up.railway.app" -ForegroundColor Cyan
    }
    
    'fly' {
        Write-Host "`n🚀 Fly.io - Always-on, global, grátis (3 VMs shared-cpu-1x)" -ForegroundColor Yellow
        Write-Host "`nPré-requisitos:" -ForegroundColor Gray
        Write-Host "  1. curl -L https://fly.io/install.sh | sh" -ForegroundColor Gray
        Write-Host "  2. fly auth login" -ForegroundColor Gray
        Write-Host "`n1. Crie fly.toml:" -ForegroundColor Green
        
        $flyToml = @"
app = "$ServiceName"
primary_region = "gru"  # São Paulo

[build]
  dockerfile = "Dockerfile"

[env]
  PORT = "8787"
  NEXA_DATA_DIR = "/data"
  STRICT_TLS = "0"
  IPTV_USER_AGENT = "IPTVSmartersPro"
  # TMDB_API_KEY = "your_key_here"

[mounts]
  source = "nexa_data"
  destination = "/data"

[[services]]
  internal_port = 8787
  protocol = "tcp"
  auto_stop_machines = true
  auto_start_machines = true
  min_machines_running = 0

  [[services.ports]]
    port = 80
    handlers = ["http"]
  [[services.ports]]
    port = 443
    handlers = ["tls", "http"]
"@
        Write-Host $flyToml -ForegroundColor Gray
        Write-Host "`n2. Crie Dockerfile:" -ForegroundColor Green
        
        $dockerfile = @"
FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server/ ./server/
COPY public/ ./public/
EXPOSE 8787
CMD ["node", "server/index.mjs"]
"@
        Write-Host $dockerfile -ForegroundColor Gray
        Write-Host "`n3. Deploy:" -ForegroundColor Green
        Write-Host "  fly volumes create nexa_data --size 1" -ForegroundColor Gray
        Write-Host "  fly deploy" -ForegroundColor Gray
        Write-Host "`nURL final: https://$ServiceName.fly.dev" -ForegroundColor Cyan
    }
    
    'render' {
        Write-Host "`n🌐 Render - Fácil, mas tem cold start no plano grátis" -ForegroundColor Yellow
        Write-Host "`nVia Dashboard (recomendado):" -ForegroundColor Green
        Write-Host "  1. render.com → New → Web Service → Connect GitHub" -ForegroundColor Gray
        Write-Host "  2. Build: npm ci" -ForegroundColor Gray
        Write-Host "  3. Start: node server/index.mjs" -ForegroundColor Gray
        Write-Host "  4. Env vars:" -ForegroundColor Gray
        @(
            "NODE_VERSION=22",
            "PORT=8787",
            "NEXA_DATA_DIR=/var/data",
            "STRICT_TLS=0",
            "IPTV_USER_AGENT=IPTVSmartersPro"
        ) | ForEach-Object { Write-Host "     $_" -ForegroundColor Gray }
        Write-Host "`nURL final: https://$ServiceName.onrender.com" -ForegroundColor Cyan
    }
}

Write-Host "`n=== Próximo passo ===" -ForegroundColor Cyan
Write-Host "Copie a URL gerada e use no build do APK:" -ForegroundColor Yellow
Write-Host "  .\build-apk-cloud.ps1 -ApiBaseUrl `"https://SEU-BACKEND.url`"" -ForegroundColor Green