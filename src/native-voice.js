import { SpeechRecognition } from '@capacitor-community/speech-recognition';

let partialHandle = null;
let stateHandle = null;

window.ArzanPooshSpeech = {
  async available() {
    try { return (await SpeechRecognition.available()).available === true; }
    catch (_) { return false; }
  },
  async start(language, onText, onState) {
    await this.stop();
    const permission = await SpeechRecognition.requestPermissions();
    if (permission?.speechRecognition !== 'granted') throw new Error('مجوز تشخیص گفتار داده نشده است.');
    partialHandle = await SpeechRecognition.addListener('partialResults', data => {
      const text = Array.isArray(data?.matches) ? (data.matches[0] || '') : '';
      if (text) onText(text);
    });
    stateHandle = await SpeechRecognition.addListener('listeningState', data => onState(data?.status || ''));
    await SpeechRecognition.start({
      language: language || 'fa-IR',
      maxResults: 1,
      partialResults: true,
      popup: false
    });
  },
  async stop() {
    try { await SpeechRecognition.stop(); } catch (_) {}
    try { await partialHandle?.remove(); } catch (_) {}
    try { await stateHandle?.remove(); } catch (_) {}
    partialHandle = null;
    stateHandle = null;
  }
};
