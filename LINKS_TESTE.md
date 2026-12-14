# 🔗 Links de Teste - NEXA TV

> **Substitua:** `SEU_USUARIO` → seu usuário GitHub  
> **Substitua:** `nexa-tv-api.fly.dev` → sua URL do backend (Fly.io/Railway/Render)  
> **Substitua:** `v2.1.0` → tag do release atual

---

## 📱 APKs Release (Instalação Direta no Celular/TV)

| Dispositivo | Link Direto | QR Code |
|---|---|---|
| **Mobile** (Android 7+) | `https://github.com/SEU_USUARIO/Nexa-tv-main/releases/download/v2.1.0/nexa-tv-mobile-release-v2.1.0.apk` | ![Mobile](https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=https%3A%2F%2Fgithub.com%2FSEU_USUARIO%2FNexa-tv-main%2Freleases%2Fdownload%2Fv2.1.0%2Fnexa-tv-mobile-release-v2.1.0.apk) |
| **TV Modern** (Android TV 7+) | `https://github.com/SEU_USUARIO/Nexa-tv-main/releases/download/v2.1.0/nexa-tv-tv-modern-release-v2.1.0.apk` | ![TV Modern](https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=https%3A%2F%2Fgithub.com%2FSEU_USUARIO%2FNexa-tv-main%2Freleases%2Fdownload%2Fv2.1.0%2Fnexa-tv-tv-modern-release-v2.1.0.apk) |

> **Como instalar:** Baixe o APK → abra no gerenciador de arquivos → "Instalar" → permita "Fontes desconhecidas"

---

## 🌐 Versões Web (Abre no Navegador - Qualquer Dispositivo)

| Versão | URL | Uso Recomendado |
|---|---|---|
| **Principal** | `https://nexa-tv-api.fly.dev/` | Desktop, Mobile, TV moderna |
| **TV Legacy** | `https://nexa-tv-api.fly.dev/tv-legacy/` | TV Box antiga, Android 5-6, navegadores antigos |
| **TV Lite** | `https://nexa-tv-api.fly.dev/tv-lite/` | Dispositivos com pouca RAM/CPU |
| **iPad / Tablet** | `https://nexa-tv-api.fly.dev/tv-ipad/` | iPad, tablets iOS (Safari) |

> **QR Codes Web:**
> - Principal: ![Web](https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=https%3A%2F%2Fnexa-tv-api.fly.dev%2F)
> - TV Legacy: ![TV Legacy](https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=https%3A%2F%2Fnexa-tv-api.fly.dev%2Ftv-legacy%2F)
> - TV Lite: ![TV Lite](https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=https%3A%2F%2Fnexa-tv-api.fly.dev%2Ftv-lite%2F)
> - iPad: ![iPad](https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=https%3A%2F%2Fnexa-tv-api.fly.dev%2Ftv-ipad%2F)

---

## 🔧 GitHub Actions & Releases

| Ação | Link |
|---|---|
| **Actions (Debug builds)** | `https://github.com/SEU_USUARIO/Nexa-tv-main/actions/workflows/build-apks-debug.yml` |
| **Release Latest** | `https://github.com/SEU_USUARIO/Nexa-tv-main/releases/latest` |
| **Release v2.1.0** | `https://github.com/SEU_USUARIO/Nexa-tv-main/releases/tag/v2.1.0` |
| **Trigger Manual Build** | `https://github.com/SEU_USUARIO/Nexa-tv-main/actions/workflows/build-apks.yml` → "Run workflow" |

---

## 🏥 Backend API (Health Checks)

| Endpoint | URL | Descrição |
|---|---|---|
| **Health** | `https://nexa-tv-api.fly.dev/api/health` | `{ "ok": true, "service": "NEXA TV API", "version": "2.0.0", "sessions": 0 }` |
| **Discovery (Eventos)** | `https://nexa-tv-api.fly.dev/api/discovery/today` | Jogos de futebol + trending TMDB |
| **Rádios Públicas BR** | `https://nexa-tv-api.fly.dev/api/radio/stations` | 100 rádios brasileiras |
| **Proxy M3U** | `https://nexa-tv-api.fly.dev/api/proxy/m3u?url=...` | Baixa M3U via backend (evita CORS) |
| **Proxy Live** | `https://nexa-tv-api.fly.dev/api/proxy/live?url=...` | Proxy HLS/TS com rewrite de playlists |

---

## 📋 Como Testar Tudo (Passo a Passo)

### 1. Deploy Backend (Fly.io - recomendado)
```bash
# Uma vez só
fly auth login
fly volumes create nexa_data --size 1 --region gru
fly deploy
# URL: https://nexa-tv-api.fly.dev
```

### 2. Build APKs (Local ou GitHub)

**Local (PowerShell):**
```powershell
.\build-apk-cloud.ps1 -ApiBaseUrl "https://nexa-tv-api.fly.dev"
# APKs em android-mobile/... e android-tv-modern/...
```

**GitHub Actions:**
1. Push para `main` → Actions → "Build Debug APKs" → Artifacts (14 dias)
2. Tag `v2.1.0` → Actions → "Build APKs" → GitHub Release com APKs assinados

### 3. Instalar e Testar

**Celular/TV Box:**
1. Abra `qr-codes.html` no PC → escaneie QR do **Mobile APK** ou **TV Modern APK**
2. Ou baixe direto do GitHub Release
3. Instale → Abra → Configure Xtream/M3U em **Ajustes → Minhas listas**

**Navegador (Qualquer dispositivo):**
1. Escaneie QR da **Web Principal** ou **TV Legacy**
2. Abre direto no Chrome/Safari/Firefox/TV Browser
3. Mesmo fluxo: Ajustes → Minhas listas → Adicionar

### 4. Verificar Backend
```bash
curl https://nexa-tv-api.fly.dev/api/health
# {"ok":true,"service":"NEXA TV API","version":"2.0.0","sessions":0}
```

---

## 📄 Arquivo Interativo (QR Codes + Links + Copiar)

Abra no navegador:
```
file:///C:/Users/david/Downloads/Nexa-tv-main/qr-codes.html
```

Ou hospede no GitHub Pages / Netlify / Vercel:
1. Commit `qr-codes.html` na branch `main`
2. Settings → Pages → Deploy from branch → `main` / `/root`
3. URL: `https://SEU_USUARIO.github.io/Nexa-tv-main/qr-codes.html`

---

## ⚡ Resumo Rápido (Copie e Cole)

```bash
# Backend (substitua pelo seu)
BACKEND="https://nexa-tv-api.fly.dev"
REPO="SEU_USUARIO/Nexa-tv-main"
TAG="v2.1.0"

# APKs
MOBILE_APK="https://github.com/$REPO/releases/download/$TAG/nexa-tv-mobile-release-$TAG.apk"
TV_APK="https://github.com/$REPO/releases/download/$TAG/nexa-tv-tv-modern-release-$TAG.apk"

# Web
WEB_MAIN="$BACKEND/"
WEB_LEGACY="$BACKEND/tv-legacy/"
WEB_LITE="$BACKEND/tv-lite/"
WEB_IPAD="$BACKEND/tv-ipad/"

# GitHub
ACTIONS="https://github.com/$REPO/actions"
RELEASES="https://github.com/$REPO/releases"
```