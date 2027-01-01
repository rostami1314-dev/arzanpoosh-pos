import { registerPlugin } from '@capacitor/core';

const TelegramSecret = registerPlugin('ArzanPooshTelegramSecret');

function requireAndroid() {
  if (!window.Capacitor?.isNativePlatform?.()) {
    throw new Error('ذخیره‌سازی امن کلید فقط در نسخه Android در دسترس است.');
  }
}

window.ArzanPooshTelegramSecret = {
  isAvailable() {
    return !!window.Capacitor?.isNativePlatform?.();
  },
  async get() {
    requireAndroid();
    return TelegramSecret.get();
  },
  async save(secret) {
    requireAndroid();
    const value = String(secret || '').trim();
    if (!value) throw new Error('کلید اتصال خالی است.');
    return TelegramSecret.save({ secret: value });
  },
  async clear() {
    requireAndroid();
    return TelegramSecret.clear();
  }
};
