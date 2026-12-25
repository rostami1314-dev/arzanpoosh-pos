import { registerPlugin } from '@capacitor/core';

const GoogleDrive = registerPlugin('GoogleDrive');

window.ArzanPooshGoogleDrive = {
  authorize() {
    return GoogleDrive.authorize();
  }
};

// Android WebView must not call the Drive REST API through browser fetch.
// Route every Drive request through the native HTTPS client to avoid WebView
// CORS/network restrictions and keep transport behavior consistent.
window.ArzanPooshGoogleDriveSync = {
  async ensureFolder(accessToken) {
    const result = await GoogleDrive.ensureFolder({ accessToken });
    if (!result || typeof result.folderId !== 'string' || !result.folderId) {
      throw new Error('شناسه پوشه همگام‌سازی از Google Drive دریافت نشد.');
    }
    return result.folderId;
  },
  async pushEntry(accessToken, folderId, entry) {
    return GoogleDrive.pushEntry({ accessToken, folderId, entry });
  },
  async pullEntries(accessToken, folderId) {
    const result = await GoogleDrive.pullEntries({ accessToken, folderId });
    if (!result || !Array.isArray(result.entries)) {
      throw new Error('پاسخ بومی Google Drive ساختار فهرست عملیات ندارد.');
    }
    return result.entries;
  }
};
