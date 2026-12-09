# APK «Acalud Ludoteca»: cómo compilar, firmar e instalar

La APK es la web de `apps/web` (export estático de Next) dentro de Capacitor 8. Solo lleva el **Módulo B** (Docente y Encargado de Ludoteca): la tienda y el Backoffice no están en el paquete (ADR-006, V99). Habla con la API de producción `https://acalud-api.onrender.com`.

| Dato | Valor |
|---|---|
| Paquete | `ar.acalud.app` |
| Versión | `versionName` 2.5.0, `versionCode` 4 (`android/app/build.gradle`) |
| Android | 10 o superior (minSdk 29), target 36 |
| Permisos | `INTERNET`, `ACCESS_NETWORK_STATE`, `CAMERA` |
| Peso del release | ≈ 15,6 MB (límite RNFM: 35 MB) |

## Requisitos

- **pnpm** (nunca npm) y las dependencias instaladas: `pnpm install` en la raíz del repo.
- **JDK 21.** Sirve el que trae Android Studio: `C:/Program Files/Android/Android Studio/jbr`. Gradle debe usar ese, así que exportá `JAVA_HOME` antes de compilar.
- **Android SDK** con la plataforma 36 y build-tools 36 (se instalan desde Android Studio, SDK Manager).

## 1. Armar el paquete web y copiarlo a Android

```bash
cd apps/web
pnpm apk:sync
```

Esto hace `next build` en modo móvil, borra de `out/` todo lo que no es del Módulo B (y falla si queda algo de la tienda o del Backoffice) y copia el resultado al proyecto Android con `cap sync`.

## 2. Firmar: el keystore

El release se firma con una clave que **nunca entra al repo**. `android/app/build.gradle` la busca así:

1. En `apps/web/android/keystore.properties` (está en `.gitignore`):

   ```properties
   storeFile=C:/ruta/fuera/del/repo/acalud-release.keystore
   storePassword=...
   keyAlias=acalud
   keyPassword=...
   ```

2. Si ese archivo no existe, en variables de entorno: `ACALUD_KEYSTORE`, `ACALUD_KEYSTORE_PASSWORD`, `ACALUD_KEY_ALIAS`, `ACALUD_KEY_PASSWORD`.

**No generes otro keystore si ya existe uno.** Android solo instala una versión nueva encima de la anterior si las dos están firmadas con la misma clave. Con otra clave hay que desinstalar la app primero. Si se pierde el keystore, se pierde también la posibilidad de actualizar: guardalo con copia de seguridad.

Para crear uno por primera vez (validez de 10.000 días):

```bash
"$JAVA_HOME/bin/keytool" -genkeypair -v -keystore acalud-release.keystore -alias acalud \
  -keyalg RSA -keysize 2048 -validity 10000
```

## 3. Compilar

```bash
cd apps/web/android
export JAVA_HOME="C:/Program Files/Android/Android Studio/jbr"
./gradlew.bat assembleRelease     # APK firmada: app/build/outputs/apk/release/app-release.apk
./gradlew.bat assembleDebug       # para desarrollo: app/build/outputs/apk/debug/app-debug.apk
```

| | Debug | Release |
|---|---|---|
| Firma | clave de depuración de Android | keystore de Acalud |
| R8 (achica y ofusca el código nativo) | no | sí, más recursos sin uso eliminados |
| Arquitecturas | todas (sirve en un emulador de PC) | solo ARM: `arm64-v8a` y `armeabi-v7a` (celulares reales) |
| Inspección del WebView desde `chrome://inspect` | sí | no |
| Peso | ≈ 64 MB | ≈ 15,6 MB |

## 4. Comprobar el APK antes de entregarlo

```bash
BT=$LOCALAPPDATA/Android/Sdk/build-tools/36.0.0
APK=app/build/outputs/apk/release/app-release.apk
"$BT/apksigner.bat" verify --print-certs "$APK"      # firma válida y huella del certificado
"$BT/aapt2.exe" dump permissions "$APK"              # solo INTERNET, ACCESS_NETWORK_STATE y CAMERA
```

`DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` también aparece en la lista: es interna de AndroidX, de nivel firma, y el usuario nunca la ve.

## 5. Instalar en un celular

**Por cable:** activá «Opciones de desarrollador» y «Depuración por USB» en el celular, y:

```bash
"$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe" install -r app/build/outputs/apk/release/app-release.apk
```

**Sin cable:** copiá `app-release.apk` al celular (por ejemplo, por Drive o por correo), abrilo y aceptá «Instalar apps desconocidas» para esa aplicación cuando Android lo pida.

## Qué protege el release

- **Sin copia de seguridad ni traspaso entre teléfonos** (`allowBackup="false"` y `data_extraction_rules.xml`). El token de sesión está en el Android Keystore, que no se copia. Al cambiar de teléfono se vuelve a iniciar sesión.
- **Solo HTTPS:** no hay `server.url` ni tráfico en texto plano, y Android 9+ lo bloquea por defecto.
- **Sin ubicación, contactos, micrófono ni galería.** La cámara se pide recién al abrir el escáner, y sin cámara queda el ingreso manual del código.

## Checklist para la defensa

1. Unos minutos antes, despertar la API (Render duerme el servicio gratuito): abrir `https://acalud-api.onrender.com/health` hasta que responda.
2. Tener a mano las cuentas de prueba de **Encargado** y de **Docente** de una escuela (ver el Excel de cuentas fuera del repo). Una cuenta solo compradora (B2C) **no** entra a la APK: muestra el mensaje de CU-02 A8, y eso también se puede mostrar.
3. Llevar impresa una hoja de etiquetas (en el Backoffice: Inventario, compras, etiquetas de un ingreso) para escanear una caja real.
4. Para mostrar RNFM-03, poner el celular en modo avión e intentar un préstamo: aparece «Se requiere conexión a internet para registrar préstamos físicos.».
