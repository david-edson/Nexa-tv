# NEXA TV v2.0.0 — Player IPTV

Aplicação web (React + Vite + TypeScript) com backend proxy local (Node) para listas M3U e Xtream Codes.
Esta versão **unifica** todas as versões anteriores (Projeto Inicial → Xtream → Backend Integrado/CORS → Otimizado → v1.9.9).

> O projeto não fornece canais, filmes, séries ou listas. Use apenas fontes que você tem autorização para usar.

## Como rodar no VS Code

Requisitos: **Node.js 22.12+** e npm.

```bash
npm install
npm run dev
```

Abra **http://127.0.0.1:5173** (o Vite sobe a interface e o backend na porta 8787, juntos).

## Publicar no Render

Configure o serviço Web usando a raiz do repositório (deixe **Root Directory** vazio; `package.json` fica na própria raiz):

- **Build Command:** `npm ci && npm run build:web`
- **Start Command:** `npm start`

O site publicado em HTTPS pode ser instalado como PWA pelo navegador. O app shell e os ícones ficam disponíveis offline; catálogos, autenticação e reprodução continuam dependendo do backend e da internet.

O build Android inclui uma saída JavaScript legada e polyfills para WebViews antigos, mantendo compatibilidade com aparelhos a partir do Android 6 (minSdk 23), incluindo Android 7.1.2.

O comando `start` inicia o backend, que também serve os arquivos de `dist/` e usa a porta `PORT` definida pelo Render.

### Compatibilidade com dispositivos antigos

`npm run build:web` gera quatro endereços web: a versão completa na raiz, a compatível em `/tv-legacy/`, a ultraleve em `/tv-lite/` e a versão dedicada ao iPad em `/tv-ipad/`. As versões compartilham catálogo e recursos. A versão do iPad é otimizada para uso em paisagem e mostra uma orientação de rotação quando aberta em retrato.

Endereços de produção:

- Completa: https://nexa-tv.onrender.com/
- Compatível: https://nexa-tv.onrender.com/tv-legacy/
- Leve: https://nexa-tv.onrender.com/tv-lite/
- iPad na horizontal: https://nexa-tv.onrender.com/tv-ipad/

Em Android TV, Google TV e TV Boxes Android em modo paisagem, a grade reduz a largura máxima das capas e mostra mais itens por linha sem alterar o layout de celulares.

Na paginação Xtream, o catálogo completo fica temporariamente no backend e as páginas são carregadas conforme a navegação. Se a sessão do serviço reiniciar ou o catálogo ficar inativo por 30 minutos, reconecte a lista para recarregar o catálogo.

Para desenvolvimento local, execute `npm run build:web` e `npm start`; acesse `http://localhost:8787/`, `http://localhost:8787/tv-legacy/`, `http://localhost:8787/tv-lite/` ou `http://localhost:8787/tv-ipad/`.

## Aplicativos para Android, Windows e iOS

O projeto usa Capacitor para Android/iOS e Electron para Windows. O workflow gratuito do GitHub Actions gera o APK, o instalador EXE e um IPA iOS sem assinatura. O APK é para instalação manual (sem Play Store); o EXE não tem certificado comercial e pode exibir o aviso do SmartScreen.

O logo oficial está em `public/icons/nexa-tv-logo.svg`; os ícones derivados são usados no PWA, Android, iOS e Windows.
A abertura do app reproduz o vídeo `public/media/nexa-tv-opening.mp4` até o fim; usuários que preferem movimento reduzido não veem a abertura animada.

O APK e o app iOS usam o backend Render `https://nexa-tv.onrender.com`. No painel Render, configure `CORS_ORIGINS=https://localhost,capacitor://localhost` e faça um deploy. Preserve outras origens necessárias, separando-as por vírgula.

O workflow gera um IPA **não assinado** (`nexa-tv-ios-ipa-unsigned`) na aba **Actions** do GitHub. Ele serve como artefato de build, mas não pode ser instalado diretamente em um iPhone. Instalação em dispositivo/TestFlight e distribuição pela App Store exigem macOS/Xcode, assinatura e provisionamento Apple.

Para gerar o APK localmente no Windows, instale JDK 21 e Android SDK (Android Studio gratuito), depois execute:

```bash
npm ci
npm run android:apk
```

O APK de depuração fica em `android/app/build/outputs/apk/debug/app-debug.apk`. Para o instalador Windows:

```bash
npm run windows:installer
```

O EXE fica em `release/`. Para gerar APK, EXE e IPA sem instalar os SDKs localmente, abra a execução **Build Android, Windows, and iOS apps** na aba **Actions** do GitHub e baixe os artefatos do workflow.

O instalador Windows inicia um backend local em `127.0.0.1:18787`; sessões e credenciais Xtream ficam no perfil local do usuário. O APK precisa de internet e do backend Render ativo.

## Perfis e apoio

Ao abrir, o app pergunta quem está assistindo. É possível criar até 10 perfis; favoritos e conteúdos recentes são separados por perfil, enquanto listas e configurações continuam compartilhadas neste dispositivo. O modo Kids exibe somente filmes e séries com classificação indicativa explícita de até 12 anos; canais ao vivo e conteúdos sem classificação confiável ficam ocultos. Notas numéricas ambíguas (como notas IMDb) não são tratadas como classificação etária.

A página **Apoiar NEXA TV** está disponível no menu. O botão de contribuição via Pix permanece desativado até que a chave oficial seja configurada.

| Comando | O que faz |
|---|---|
| `npm run dev` | Backend (8787) + interface (5173) |
| `npm run build` | Build do site moderno e das duas versões completas para dispositivos antigos |
| `npm run build:app` | Checagem de tipos + build moderno usado por Android, iOS e Windows |
| `npm run build:web` | Build das quatro versões web |
| `npm run build:ipad-web` | Build do site dedicado ao iPad em `/tv-ipad/` |
| `npm run build:legacy-web` | Build completo compatível com navegadores antigos |
| `npm run build:lite-web` | Build completo sem polyfills para dispositivos modestos mais recentes |
| `npm run preview` | Backend + build de produção em http://127.0.0.1:4173 |
| `npm run typecheck` | Só TypeScript |
| `npm test` | Testes do parser M3U, perfis/Kids e backend (com provedor IPTV simulado) |
| `npm run server` | Só o backend |

No VS Code há também `.vscode/launch.json` para depurar o backend (F5).

## Estrutura

```
server/index.mjs        Backend: Xtream, proxy de mídia (TS/MP4/HLS), proxy de listas M3U
src/App.tsx             Interface principal (navegação, busca, listas e perfis)
src/legacy-main.tsx     Entrada completa compatível com navegadores antigos
src/ipad-main.tsx       Entrada otimizada para iPad na horizontal
src/lite-main.tsx       Entrada completa otimizada para navegadores modernos
vite.legacy.config.ts   Builds separados das versões web adicionais
src/components/Player   Player (HLS.js + MPEG-TS.js + nativo) com fallback automático
src/components/SeriesModal  Temporadas e episódios
src/components/ProfileSwitcher.tsx  Seletor e gerenciamento de perfis
src/components/SupportPage.tsx      Página de apoio via Pix
src/lib/profiles.ts     Persistência de perfis e regras conservadoras do modo Kids
src/lib/m3u.ts          Parser M3U + classificação (canal/filme/série/etária) + agrupamento de episódios
src/lib/xtream.ts       Cliente do backend (conexão, séries, sessão, M3U por URL)
src/lib/storage.ts      IndexedDB (listas) e localStorage (favoritos)
scripts/                Testes automatizados
```

## Variáveis de ambiente (opcionais)

| Variável | Padrão | Uso |
|---|---|---|
| `API_PORT` | `8787` | Porta do backend (o Vite acompanha) |
| `API_HOST` | `127.0.0.1` | Interface de rede do backend |
| `IPTV_USER_AGENT` | `IPTVSmartersPro` | User-Agent enviado ao provedor |
| `STRICT_TLS` | desligado | `1` = exigir certificado válido do provedor |
| `CORS_ORIGINS` | — | Origens extras permitidas, separadas por vírgula |
| `NEXA_DATA_DIR` | `server/data` | Onde ficam as sessões Xtream |

No Windows (PowerShell): `$env:API_PORT=8788; npm run dev`.

## Segurança

- As credenciais Xtream ficam no backend configurado: na pasta de dados local do instalador Windows ou no serviço Render para o APK. Ao excluir a lista, a sessão é removida.
- O backend só aceita requisições da própria interface, dos WebViews locais do app (`https://localhost` e `capacitor://localhost`) e das origens explicitamente configuradas em `CORS_ORIGINS`; só faz proxy de `http`/`https`.
- Por padrão aceita certificados inválidos de provedores (comum em IPTV). Use `STRICT_TLS=1` para exigir certificado válido.
- Não publique `server/data/` nem credenciais em repositórios.

## Solução de problemas

- **"Porta 8787 já está em uso"**: feche o processo antigo ou use `API_PORT=8788`.
- **"Sessão Xtream expirada"**: reconecte a lista em *Minhas listas* (a sessão é reaproveitada, então as listas antigas voltam a funcionar).
- **Xtream autentica, mas não carrega a lista**: informe o endereço base do provedor (por exemplo, `http://servidor:porta`) e confira o aviso exibido abaixo do botão. Endpoints indisponíveis agora são informados; se só parte do catálogo responder, a lista parcial é mantida com um aviso.
- **Canal não abre**: o player tenta `.ts` → `.m3u8` → direto. Se todos falharem, o canal está offline ou o provedor limita conexões simultâneas.
- **Filme em MKV/AVI sem imagem**: navegadores não decodificam todos os codecs; prefira MP4/HLS.

## Changelog 2.0.0 (unificação e correções)

**Backend**
- HLS: playlists `.m3u8` agora são reescritas (segmentos, chaves e mapas passam pelo proxy) — antes o `.m3u8` quebrava.
- Redirecionamentos com limite (antes, loop infinito possível) e timeouts de conexão.
- Corrigido cancelamento do stream ao fechar o player (usava `req.close`, que dispara cedo no Node ≥ 16).
- Corrigido erro `ERR_HTTP_HEADERS_SENT` no fallback e erros engolidos silenciosamente (`uncaughtException` agora é registrado).
- Sessões Xtream persistidas em disco e **reutilizadas** por conta (reiniciar o servidor não invalida mais as listas salvas).
- Detalhes de série completos (sinopse, elenco, nota, capa, duração e sinopse de episódios) e validade da conta.
- Respostas grandes com gzip; validação de entrada; mensagens de erro claras (DNS, conexão recusada, porta em uso).
- Novas rotas: `GET /api/proxy/m3u` (importar M3U por URL sem CORS), `DELETE /api/xtream/session/:id`.
- Proteção contra uso do proxy por sites externos (cross-site/CORS `*` removido).

**Interface**
- Player: tentativa alternativa agora de fato usa `.m3u8` (antes repetia a mesma URL); falhas contadas uma única vez; sem tentativa "fantasma" ao trocar de canal; Esc fecha; erro de autoplay não derruba o canal.
- Busca funciona a partir do Início/Minhas listas (resultados de todos os tipos).
- Importar M3U por URL via backend (com plano B direto); selecionar o mesmo arquivo duas vezes agora funciona.
- Avisos (toast) visíveis em qualquer tela; `crypto.randomUUID` com fallback (quebrava em http://IP-da-rede).
- Filmes/episódios externos também passam pelo proxy (UA, redirects, Range).

**Parser M3U**
- Nomes com vírgula, grupos com `|` e `#EXTGRP` tratados corretamente.
- Canais em grupos como "CANAIS | FILMES E SÉRIES" ou "SERIES 24H" deixam de virar filme/série.
- Itens Xtream mantêm o tipo do servidor; ids de séries únicos entre listas; ~10× mais rápido em listas grandes.

**Projeto**
- Removidos BOM e CRLF dos arquivos; `preview` com proxy; porta configurável; `.gitignore`; scripts de teste; versão única.
