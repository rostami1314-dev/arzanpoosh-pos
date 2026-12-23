import { SpeechRecognition } from '@capacitor-community/speech-recognition';

let partialHandle = null;
let stateHandle = null;
let starting = false;
let active = false;

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function within(promise, ms, message) {
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))
  ]);
}

async function removeListeners() {
  const handles = [partialHandle, stateHandle];
  partialHandle = null;
  stateHandle = null;
  await Promise.all(handles.map(async handle => {
    try { await handle?.remove(); } catch (_) {}
  }));
}

window.ArzanPooshSpeech = {
  async available() {
    try { return (await SpeechRecognition.available()).available === true; }
    catch (_) { return false; }
  },

  async start(language, onText, onState) {
    if (starting) throw new Error('دستیار صوتی در حال آماده‌سازی است؛ چند لحظه صبر کنید.');
    starting = true;
    try {
      // The Android plugin's stop() can remain pending even when no session exists.
      // Do not call stop() during the first start; only stop a session we know is active.
      if (active) await this.stop();
      await removeListeners();

      const permission = await within(
        SpeechRecognition.requestPermissions(),
        12000,
        'پاسخ سرویس مجوز میکروفون دریافت نشد؛ دوباره تلاش کنید.'
      );
      if (permission?.speechRecognition !== 'granted') {
        throw new Error('مجوز تشخیص گفتار داده نشده است.');
      }

      partialHandle = await SpeechRecognition.addListener('partialResults', data => {
        const value = Array.isArray(data?.matches) ? (data.matches[0] || '') : '';
        if (value && typeof onText === 'function') onText(value);
      });

      stateHandle = await SpeechRecognition.addListener('listeningState', data => {
        const status = data?.status || '';
        if (status === 'stopped') active = false;
        if (status === 'started') active = true;
        if (typeof onState === 'function') onState(status);
      });

      await within(
        SpeechRecognition.start({
          language: language || 'fa-IR',
          maxResults: 1,
          partialResults: true,
          popup: false
        }),
        12000,
        'سرویس تشخیص گفتار اندروید پاسخ نداد؛ اتصال اینترنت و سرویس گفتار گوشی را بررسی کنید.'
      );
      active = true;
    } catch (error) {
      active = false;
      await removeListeners();
      throw error;
    } finally {
      starting = false;
    }
  },

  async stop() {
    // Android plugin 6.x may never resolve stop(); bound the wait so the UI cannot freeze.
    try {
      await Promise.race([SpeechRecognition.stop(), delay(1200)]);
    } catch (_) {}
    active = false;
    await removeListeners();
    // Give Android's recognizer a moment to release the audio session before a restart.
    await delay(300);
  }
};
