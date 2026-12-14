# 🎮 NEXA TV - Emulator Setup Guide (VS Code)

## 📋 Prerequisites (One-time setup)

### 1. Install Android Studio
- Download: https://developer.android.com/studio
- During install: ✅ Android SDK, ✅ Android SDK Platform-Tools, ✅ Android Emulator
- **Important**: In Android Studio → Settings → Appearance → System Settings → Android SDK → SDK Tools:
  - ✅ Android SDK Command-line Tools (latest)
  - ✅ Android Emulator
  - ✅ Android SDK Platform-Tools

### 2. Set Environment Variable
```powershell
# Run in PowerShell as Admin
setx ANDROID_SDK_ROOT "C:\Users\SEU_USUARIO\AppData\Local\Android\Sdk"
```
Reinicie o VS Code após isso.

---

## 🚀 Quick Start (3 comandos)

### Opção A: Script Automático (Recomendado)
```bash
# 1. Cria os 3 emuladores
scripts\setup-avds.bat

# 2. Inicia os emuladores (em terminais separados)
emulator -avd pixel_7_api_34      # Mobile Android 14
emulator -avd tv_1080p_api_23     # TV Box Android 6
emulator -avd tv_1080p_api_28     # TV Modern Android 9

# 3. Build + Install tudo
scripts\test-all.bat
```

### Opção B: VS Code Tasks (Ctrl+Shift+P → Tasks)
- `Build All APKs` - Compila os 3 APKs
- `Install Mobile APK` - Instala no device/emulator conectado
- `Install TV Box APK` - Instala no device/emulator conectado
- `Install TV Modern APK` - Instala no device/emulator conectado
- `Start Emulator Mobile` - Inicia pixel_7_api_34
- `Start Emulator TV Box` - Inicia tv_1080p_api_23
- `Start Emulator TV Modern` - Inicia tv_1080p_api_28

---

## 📱 3 Emuladores Criados

| Nome | Tipo | Android | API | Uso |
|------|------|---------|-----|-----|
| `pixel_7_api_34` | 📱 Mobile | 14 | 34 | App mobile (celular) |
| `tv_1080p_api_23` | 📺 TV Box | 6.0 | 23 | TV Box antiga |
| `tv_1080p_api_28` | 🎮 TV Modern | 9 | 28 | Google TV, Shield, Android TV novo |

---

## 🐛 Debug no VS Code

### Configurações de Launch (F5)
1. **📱 Mobile Debug** - Anexar no `com.nexatv.app.mobile`
2. **📺 TV Box Legacy Debug** - Anexar no `com.nexatv.app`
3. **🎮 TV Modern Debug** - Anexar no `com.nexatv.app.tv`
4. **🚀 All Emulators** - Inicia os 3 juntos

### Logs em Tempo Real
```bash
# Terminal VS Code (Ctrl+`)
# Mobile:
adb logcat -s "NEXA TV:*" "chromium:*" "System.err:*" "*:E"

# TV:
adb logcat -s "NEXA TV:*" "chromium:*" "System.err:*" "*:E"
```
Ou use Tasks: `Logcat Mobile` / `Logcat TV`

---

## 🔧 Troubleshooting

### Emulador não inicia / tela preta
```bash
# Cold boot (limpa snapshot)
emulator -avd pixel_7_api_34 -no-snapshot-load

# Verifica aceleração GPU
emulator -avd pixel_7_api_34 -gpu host
```

### ADB não conecta
```bash
adb kill-server
adb start-server
adb devices
```

### APK não instala (versão conflitante)
```bash
adb uninstall com.nexatv.app.mobile
adb install -r releases/nexa-tv-android6-mobile-debug.apk
```

### Build falha
```bash
# Limpa tudo
cd android && gradlew.bat clean
cd ../android-mobile && gradlew.bat clean
cd ../android-tv-modern && gradlew.bat clean
cd ..
scripts\test-all.bat
```

---

## 📦 APKs Gerados

| APK | Package | minSdk | Pasta |
|-----|---------|--------|-------|
| `nexa-tv-android6-mobile-debug.apk` | `com.nexatv.app.mobile` | 24 (Android 7) | `android-mobile/` |
| `nexa-tv-android6-tvbox-debug.apk` | `com.nexatv.app` | 23 (Android 6) | `android/` |
| `nexa-tv-android-tv-modern-debug.apk` | `com.nexatv.app.tv` | 28 (Android 9) | `android-tv-modern/` |

**Todos podem coexistir** no mesmo dispositivo/emulator (packages diferentes).

---

## ⌨️ Atalhos Úteis VS Code

| Ação | Atalho |
|------|--------|
| Abrir Terminal | `Ctrl + \`` |
| Tasks | `Ctrl + Shift + P` → "Tasks: Run Task" |
| Debug | `F5` |
| Command Palette | `Ctrl + Shift + P` |
| Abrir settings.json | `Ctrl + ,` |

---

## 📁 Estrutura do Projeto

```
Nexa-tv-main/
├── android/                 # TV Box Legacy (Android 6+)
├── android-mobile/          # Mobile (Android 7+)
├── android-tv-modern/       # Google TV / Android TV Modern (Android 9+)
├── scripts/
│   ├── setup-avds.bat       # Cria emuladores
│   ├── test-all.bat         # Build + Install tudo
│   ├── sync-mobile.mjs      # Sync mobile
│   └── sync-tv-modern.mjs   # Sync TV modern
├── releases/                # APKs gerados
└── .vscode/
    ├── launch.json          # Debug configs
    ├── tasks.json           # Build/Install tasks
    ├── settings.json        # Workspace settings
    └── extensions.json      # Extensões recomendadas
```