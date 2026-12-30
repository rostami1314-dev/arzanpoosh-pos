import { registerPlugin } from '@capacitor/core';

const PosConnection = registerPlugin('ArzanPooshPosConnection');

window.ArzanPooshPos = {
  async testConnection({ host, port }) {
    if (!window.Capacitor?.isNativePlatform?.()) {
      throw new Error('آزمون اتصال فقط در نسخه Android در دسترس است.');
    }
    return PosConnection.testConnection({ host: String(host || ''), port: Number(port) });
  }
};
