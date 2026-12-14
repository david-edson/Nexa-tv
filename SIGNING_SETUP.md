# 📋 Configuração Completa de Assinatura (Code Signing)

## ✅ Checklist de Secrets no GitHub

Vá em: **Settings → Secrets and variables → Actions → New repository secret**

| Secret | Obrigatório | Onde obter | Exemplo |
|--------|-------------|------------|---------|
| `APPLE_TEAM_ID` | iOS | [developer.apple.com/account](https://developer.apple.com/account/#/membership) | `ABC123DEFG` |
| `APPLE_CERTIFICATE` | iOS | `base64 -i Certificates.p12 \| pbcopy` | `MIIJ...` (base64) |
| `APPLE_CERTIFICATE_PASSWORD` | iOS | Senha do `.p12` | `minhasenha123` |
| `APPLE_PROVISIONING_PROFILE` | iOS | `base64 -i Profile.mobileprovision \| pbcopy` | `MIIJ...` (base64) |

---

## 🍎 iOS - Gerar Certificado e Profile

### 1. Certificado (.p12)
```bash
# No Mac: Keychain Access → My Certificates → Right-click → Export
# Salva como: Certificates.p12 (marca "Private Key")
# Define senha: ex: "minhasenha123"
```

### 2. Provisioning Profile
```bash
# Apple Developer → Certificates, Identifiers & Profiles → Profiles
# + → iOS App Development (ou Distribution para Ad-Hoc/App Store)
# App ID: com.nexatv.app
# Seleciona certificado criado acima
# Baixa: Profile.mobileprovision
```

### 3. Converter para Base64
```bash
# Terminal no Mac:
base64 -i Certificates.p12 | pbcopy
# Cole no secret: APPLE_CERTIFICATE

base64 -i Profile.mobileprovision | pbcopy
# Cole no secret: APPLE_PROVISIONING_PROFILE
```

---

## 🪟 Windows - Assinatura (Opcional)

Para assinar o `.exe` (evita "Windows protected your PC"):

| Secret | Como obter |
|--------|------------|
| `WINDOWS_CERTIFICATE` | `base64 -i cert.pfx \| pbcopy` (certificado EV ou Standard da Microsoft/sectigo) |
| `WINDOWS_CERTIFICATE_PASSWORD` | Senha do `.pfx` |

**Workflow já suporta** - adicione no `build-windows.yml`:
```yaml
env:
  CSC_LINK: ${{ secrets.WINDOWS_CERTIFICATE }}
  CSC_KEY_PASSWORD: ${{ secrets.WINDOWS_CERTIFICATE_PASSWORD }}
```

---

## 🤖 Android - Assinatura (Release)

Para Play Store / distribuição oficial:

```bash
# Gerar keystore:
keytool -genkey -v -keystore nexa-tv-release.keystore -alias nexa-tv -keyalg RSA -keysize 2048 -validity 10000
```

| Secret | Valor |
|--------|-------|
| `ANDROID_KEYSTORE` | `base64 -i nexa-tv-release.keystore \| pbcopy` |
| `ANDROID_KEYSTORE_PASSWORD` | Senha do keystore |
| `ANDROID_KEY_ALIAS` | `nexa-tv` |
| `ANDROID_KEY_PASSWORD` | Senha da chave |

**No `build-apk.yml`**, adicione antes do `gradlew assembleRelease`:
```yaml
- name: Decode Keystore
  run: echo "$ANDROID_KEYSTORE" | base64 --decode > android/keystore.jks
- name: Set Gradle Properties
  run: |
    echo "storeFile=../keystore.jks" >> android/keystore.properties
    echo "storePassword=$ANDROID_KEYSTORE_PASSWORD" >> android/keystore.properties
    echo "keyAlias=$ANDROID_KEY_ALIAS" >> android/keystore.properties
    echo "keyPassword=$ANDROID_KEY_PASSWORD" >> android/keystore.properties
```

---

## 🔄 Fluxo Completo

```bash
# 1. Configurar TODOS os secrets no GitHub (acima)

# 2. Atualizar exportOptions.plist para App Store (se quiser TestFlight):
# method: "app-store"  (em vez de "development")

# 3. Criar tag e push:
git tag v1.0.2
git push --tags

# 4. GitHub Actions roda 4 workflows paralelos:
#    ├─ build-apk.yml      → 2 APKs (TV Box + Mobile)
#    ├─ build-windows.yml  → Installer + Portable (.exe)
#    ├─ build-ios.yml      → IPA assinado
#    └─ build-apps.yml     → Web builds

# 5. Release automática em:
#    https://github.com/david-edson/Nexa-tv/releases/tag/v1.0.2
```

---

## 📱 Tipos de Build iOS

| `method` no exportOptions.plist | Uso | Profile necessário |
|----------------------------------|-----|-------------------|
| `development` | Testes internos (até 100 devices) | iOS App Development |
| `ad-hoc` | Distribuição interna (até 100 devices) | Ad Hoc |
| `app-store` | TestFlight / App Store | App Store Distribution |
| `enterprise` | Distribuição empresarial | Enterprise |

**Para TestFlight:** Use `app-store` + profile **App Store Distribution**.

---

## ⚠️ Problemas Comuns

| Erro | Solução |
|------|---------|
| `No signing certificate found` | Verifique `APPLE_CERTIFICATE` e senha |
| `Provisioning profile doesn't match` | Bundle ID deve ser `com.nexatv.app` no profile |
| `Team ID mismatch` | `APPLE_TEAM_ID` deve ser o mesmo do certificado |
| `Certificate expired` | Renove no Apple Developer e gere novo `.p12` |
| `IPA não instala no iPhone` | Use `development` ou `ad-hoc` + adicione UDID do device no profile |

---

## 🎯 Status Atual

| Plataforma | Assinatura | Secrets Configurados |
|------------|------------|---------------------|
| Android (TV Box) | Debug | ❌ (precisa keystore para Release) |
| Android (Mobile) | Debug | ❌ (precisa keystore para Release) |
| Windows | Não assinado | ❌ (precisa cert EV para assinar) |
| iOS | **Configurado para secrets** | ✅ Workflow pronto - **falta adicionar secrets** |

**Próximo passo:** Adicione os 4 secrets iOS no GitHub e rode `git tag v1.0.2 && git push --tags`