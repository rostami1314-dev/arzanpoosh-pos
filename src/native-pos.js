import { registerPlugin } from '@capacitor/core';

const PosConnection = registerPlugin('ArzanPooshPosConnection');

function requireAndroid() {
  if (!window.Capacitor?.isNativePlatform?.()) {
    throw new Error('ارتباط کارت‌خوان فقط در نسخه Android در دسترس است.');
  }
}

window.ArzanPooshPos = {
  async testConnection({ host, port }) {
    requireAndroid();
    return PosConnection.testConnection({ host: String(host || ''), port: Number(port) });
  },
  async discoverSsp1126Port({ host }) {
    requireAndroid();
    return PosConnection.discoverSsp1126Port({ host: String(host || '') });
  },
  async authorizedOperations({ host, port }) {
    requireAndroid();
    return PosConnection.authorizedOperations({ host: String(host || ''), port: Number(port) });
  },
  async ssp1126ConnectionTest({ host, port }) {
    requireAndroid();
    return PosConnection.ssp1126ConnectionTest({ host: String(host || ''), port: Number(port) });
  },
  async purchase({ host, port, amountRials, referenceData, terminalId }) {
    try {
      requireAndroid();
      return await PosConnection.purchase({
        host: String(host || ''),
        port: Number(port),
        amountRials: Number(amountRials),
        referenceData: String(referenceData || ''),
        terminalId: String(terminalId || '')
      });
    } catch (error) {
      // A rejected Capacitor bridge call is conservatively treated as unknown.
      const diagnostic = new Error(error?.message || 'خطای پل ارتباطی اندروید با ماژول کارت‌خوان');
      diagnostic.stage = 'capacitor_bridge_rejected';
      diagnostic.outcomeUnknown = true;
      diagnostic.requestSent = 'unknown';
      diagnostic.exceptionType = error?.name || 'Error';
      throw diagnostic;
    }
  }
};
