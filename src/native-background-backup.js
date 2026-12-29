import { registerPlugin } from '@capacitor/core';

const BackgroundBackup = registerPlugin('BackgroundBackup');

window.ArzanPooshBackgroundBackup = {
  schedule() {
    return BackgroundBackup.schedule();
  },
  saveSnapshot(json) {
    return BackgroundBackup.saveSnapshot({ json });
  },
  getLatestBackup() {
    return BackgroundBackup.getLatestBackup();
  },
  exportLatestBackup() {
    return BackgroundBackup.exportLatestBackup();
  }
};
