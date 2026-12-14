# Assinatura de Release (Play Store / Distribuição)

APKs de release **precisam ser assinados** para instalação em dispositivos sem "Fontes desconhecidas" e para publicar na Play Store.

---

## 1. Gerar Keystore (uma vez)

```bash
keytool -genkeypair \
  -alias nexa-tv \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -keystore nexa-tv-release.keystore \
  -storepass SUA_SENHA_FORTE \
  -keypass SUA_SENHA_FORTE \
  -dname "CN=NEXA TV, OU=Mobile, O=NEXA TV, L=Sao Paulo, ST=SP, C=BR"
```

**Guarde este arquivo e as senhas com segurança!** Perder = não consegue atualizar o app na Play Store.

---

## 2. Configurar no GitHub (Secrets)

No repo GitHub → **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
|---|---|
| `KEYSTORE_BASE64` | `cat nexa-tv-release.keystore \| base64 -w0` |
| `KEYSTORE_PASSWORD` | `SUA_SENHA_FORTE` |
| `KEY_ALIAS` | `nexa-tv` |
| `KEY_PASSWORD` | `SUA_SENHA_FORTE` |

---

## 3. Adicionar step de assinatura no workflow

Edite `.github/workflows/build-apks.yml` na seção `build-mobile` e `build-tv-modern` (antes do upload de release):

```yaml
      - name: Sign Release APK (mobile)
        if: startsWith(github.ref, 'refs/tags/v')
        uses: r0adkll/sign-android-release@v1
        id: sign_mobile
        with:
          releaseDirectory: android-mobile/app/build/outputs/apk/release
          signingKeyBase64: ${{ secrets.KEYSTORE_BASE64 }}
          alias: ${{ secrets.KEY_ALIAS }}
          keyStorePassword: ${{ secrets.KEYSTORE_PASSWORD }}
          keyPassword: ${{ secrets.KEY_PASSWORD }}
      
      - name: Upload Signed Mobile APK
        if: startsWith(github.ref, 'refs/tags/v')
        uses: actions/upload-artifact@v4
        with:
          name: nexa-tv-mobile-release-${{ github.ref_name }}
          path: ${{ steps.sign_mobile.outputs.signedReleaseFile }}
          retention-days: 90
```

Repita para `android-tv-modern` (mude `releaseDirectory`).

---

## 4. Configurar Gradle (opcional, para builds locais)

`android-mobile/app/build.gradle` (ou `android-tv-modern/app/build.gradle`):

```gradle
android {
    ...
    signingConfigs {
        release {
            storeFile file("../nexa-tv-release.keystore")
            storePassword System.getenv("KEYSTORE_PASSWORD") ?: "debug"
            keyAlias System.getenv("KEY_ALIAS") ?: "nexa-tv"
            keyPassword System.getenv("KEY_PASSWORD") ?: "debug"
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release
            minifyEnabled false
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
        }
    }
}
```

---

## 5. Verificar assinatura

```bash
apksigner verify --print-certs android-mobile/app/build/outputs/apk/release/app-release.apk
```

---

## ⚠️ Importante

- **Debug APKs** (do workflow `build-apks-debug.yml`) são assinados com chave de debug do Android Studio — funcionam para teste, mas **não servem para Play Store**
- **Release APKs** precisam da assinatura acima
- Mantenha o keystore em backup seguro (Google Drive criptografado, 1Password, etc.)
- Use a **mesma chave** para Mobile e TV Modern se quiser que sejam tratados como mesmo app (package name diferente evita conflito)