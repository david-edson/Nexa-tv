# 🚀 Deploy Automático Backend no Fly.io via GitHub Actions

## 1. Pré-requisitos (Uma vez)

### Fly.io Account & CLI
```bash
# Instalar Fly CLI
curl -L https://fly.io/install.sh | sh
fly auth login
```

### Criar App e Volume (Primeira vez)
```bash
# App principal (produção)
fly apps create nexa-tv-api --org personal --region gru
fly volumes create nexa_data --size 1 --region gru --app nexa-tv-api

# App staging (PRs)
fly apps create nexa-tv-api-staging --org personal --region gru
fly volumes create nexa_data --size 1 --region gru --app nexa-tv-api-staging
```

---

## 2. GitHub Secrets (Settings → Secrets and variables → Actions)

| Secret | Obrigatório? | Como obter |
|---|---|---|
| `FLY_API_TOKEN` | ✅ Sim | `fly auth token` (copie o token) |
| `TMDB_API_KEY` | ⚠️ Opcional | [TheMovieDB](https://www.themoviedb.org/settings/api) → API Key (v3 auth) |
| `TELEGRAM_BOT_TOKEN` | ⚠️ Opcional | @BotFather → `/newbot` → token |
| `TELEGRAM_CHAT_ID` | ⚠️ Opcional | Msg pro bot → `https://api.telegram.org/bot<TOKEN>/getUpdates` → `chat.id` |

> **Sem `FLY_API_TOKEN`** = deploy falha.  
> **Sem `TMDB_API_KEY`** = eventos/TMDB não funcionam (app roda normal).  
> **Sem Telegram** = deploy roda silencioso.

---

## 3. Como Funciona

### Deploy Produção (push para `main`)
```
push main → Actions "Deploy Backend to Fly.io" 
  → Build Docker → Deploy Fly.io (gru) 
  → Health check /api/health 
  → ✅ Notifica Telegram
  → ❌ Rollback automático + notifica
```

### Deploy Staging (Pull Request)
```
abre PR → Actions "Deploy Backend Staging"
  → Cria app staging se não existe
  → Deploy com 256MB (economiza créditos)
  → Comenta no PR com URL de teste
  → Fecha PR → Scale to 0 (grátis)
```

### Deploy Manual
```
Actions → "Deploy Backend to Fly.io" → Run workflow
Actions → "Deploy Backend Staging" → Run workflow
```

---

## 4. URLs Resultantes

| Ambiente | URL | Health Check |
|---|---|---|
| **Produção** | `https://nexa-tv-api.fly.dev` | `https://nexa-tv-api.fly.dev/api/health` |
| **Staging** | `https://nexa-tv-api-staging.fly.dev` | `https://nexa-tv-api-staging.fly.dev/api/health` |

---

## 5. Usar no Build dos APKs

Após deploy da produção, use a URL no build:

```powershell
# Local
.\build-apk-cloud.ps1 -ApiBaseUrl "https://nexa-tv-api.fly.dev"

# GitHub Actions (workflow_dispatch)
# Actions → "Build APKs" → Run workflow → api_base_url: https://nexa-tv-api.fly.dev
```

---

## 6. Monitoramento

```bash
# Logs em tempo real
fly logs -a nexa-tv-api

# Status
fly status -a nexa-tv-api

# Métricas
fly dashboard -a nexa-tv-api

# SSH no container (debug)
fly ssh console -a nexa-tv-api
```

---

## 7. Rollback Manual (se precisar)

```bash
# Listar releases
fly releases -a nexa-tv-api

# Voltar para versão anterior
fly releases rollback <VERSION> -a nexa-tv-api --yes

# Exemplo: rollback para v42
fly releases rollback 42 -a nexa-tv-api --yes
```

---

## 8. Custos (Plano Hobby - Grátis)

| Recurso | Limite Grátis | Seu Uso |
|---|---|---|
| **VMs** | 3 shared-cpu-1x (256MB cada) | Prod: 512MB + Staging: 256MB (scale 0) = ~1 VM ativa |
| **Volume** | 3 GB | 1 GB (prod) + 1 GB (staging) = 2 GB |
| **Bandwidth** | 160 GB/mês | Baixo (só API JSON + proxy HLS) |
| **Build** | Grátis (GitHub Actions) | ~5 min/build |

> **Staging scale to 0** no PR close economiza créditos.  
> **Auto-stop/start** no `fly.toml` (`auto_stop_machines = true`).

---

## 9. Troubleshooting

| Erro | Solução |
|---|---|
| `FLY_API_TOKEN invalid` | Re gere: `fly auth token` → atualize secret |
| `Volume not found` | `fly volumes create nexa_data --size 1 --region gru --app nexa-tv-api` |
| `Health check failed` | Verifique logs: `fly logs -a nexa-tv-api` |
| `Out of memory` | Aumente `--vm-memory 1024` no workflow |
| `Deploy timeout` | Aumente `timeout-minutes: 20` no job |

---

## 10. Próximos Passos Opcionais

- **Domínio próprio**: `fly certs add nexa.tv.seudominio.com`
- **Métricas Prometheus**: `fly metrics enable -a nexa-tv-api`
- **Alertas**: Configure no Fly Dashboard → Monitoring
- **Multi-região**: `fly scale count 2 --region gru,iad -a nexa-tv-api`

---

## ✅ Checklist Final

- [ ] `fly auth login` local
- [ ] `fly apps create nexa-tv-api` + volume
- [ ] `fly apps create nexa-tv-api-staging` + volume  
- [ ] GitHub Secrets: `FLY_API_TOKEN` (obrigatório)
- [ ] GitHub Secrets: `TMDB_API_KEY` (opcional)
- [ ] GitHub Secrets: `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` (opcional)
- [ ] Push para `main` → verifica Actions → Deploy produção
- [ ] Abre PR → verifica Actions → Deploy staging + comentário no PR
- [ ] Testa `https://nexa-tv-api.fly.dev/api/health`
- [ ] Build APKs com `https://nexa-tv-api.fly.dev`