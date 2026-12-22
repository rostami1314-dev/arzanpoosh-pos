import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ir.arzanpoosh.store',
  appName: 'ارزان‌پوش',
  webDir: '.',
  bundledWebRuntime: false,
  android: {
    allowMixedContent: false
  }
};

export default config;
