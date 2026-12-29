import { registerPlugin } from '@capacitor/core';

const NativeBiometric = registerPlugin('ArzanPooshBiometric');

window.ArzanPooshBiometric = {
  isAvailable: async () => {
    try {
      if (!window.Capacitor?.isNativePlatform?.()) return false;
      const result = await NativeBiometric.availability();
      return result?.available === true;
    } catch (error) {
      console.warn('Biometric availability check failed; PIN fallback remains active.', error);
      return false;
    }
  },
  authenticate: async () => {
    try {
      if (!window.Capacitor?.isNativePlatform?.()) return { success: false, fallback: true };
      const result = await NativeBiometric.authenticate();
      return result || { success: false, fallback: true };
    } catch (error) {
      console.warn('Biometric authentication failed; falling back to app PIN.', error);
      return { success: false, fallback: true, message: error?.message || '' };
    }
  }
};
