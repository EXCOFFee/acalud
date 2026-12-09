import type { CapacitorConfig } from '@capacitor/cli';

// Empaquetado de la APK (ADR-001 / 5.3 §3): `next build` genera `out/`, luego
// `cap sync android` copia ese bundle al proyecto Android nativo para el build local.
const config: CapacitorConfig = {
  appId: 'ar.acalud.app',
  appName: 'Acalud',
  webDir: 'out',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    // Capacitor 8 (V95): con target 36, Android 15+ es edge-to-edge. 'native' deja que el WebView
    // respete las barras del sistema (la web no usa viewport-fit=cover), sin tocar el CSS.
    SystemBars: { insetsHandling: 'native' },
  },
};

export default config;
