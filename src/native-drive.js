import { registerPlugin } from '@capacitor/core';

const GoogleDrive = registerPlugin('GoogleDrive');

window.ArzanPooshGoogleDrive = {
  authorize() {
    return GoogleDrive.authorize();
  }
};
