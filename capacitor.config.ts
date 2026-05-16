import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.ionic.starter',
  appName: 'alala',
  webDir: 'www',
  android: {
    // Match default https scheme behavior; keeps asset/CORS expectations predictable vs web.
    allowMixedContent: false
  }
};

export default config;
