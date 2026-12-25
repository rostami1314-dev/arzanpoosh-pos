import { registerPlugin } from '@capacitor/core';

const BiometricAuth = registerPlugin('BiometricAuth');

window.ArzanPooshBiometric = {
  authenticate() {
    return BiometricAuth.authenticate();
  }
};
