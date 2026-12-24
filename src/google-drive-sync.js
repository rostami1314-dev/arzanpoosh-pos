'use strict';

/**
 * Google Drive immutable operation-log transport.
 * This module only stores and retrieves journal entries. It deliberately does
 * not merge or apply them to the POS database.
 */
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_NAME = 'ArzanPoosh Sync';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const PREFIX = 'arzanpoosh-op-';

function assertToken(token) {
  if (typeof token !== 'string' || !token.trim()) throw new Error('Google Drive access token is required.');
}
function escapeQuery(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}
async function request(url, token, options = {}, fetchImpl = globalThis.fetch) {
  assertToken(token);
  if (typeof fetchImpl !== 'function') throw new Error('Fetch is unavailable.');
  const response = await fetchImpl(url, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: 'Bearer ' + token }
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error('Google Drive request failed (' + response.status + '): ' + detail.slice(0, 250));
  }
  return response;
}
async function listFiles(token, q, fetchImpl) {
  const all = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q, spaces: 'drive', pageSize: '100',
      fields: 'nextPageToken,files(id,name,mimeType,createdTime)'
    });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await (await request(API + '/files?' + params.toString(), token, {}, fetchImpl)).json();
    all.push(...(Array.isArray(data.files) ? data.files : []));
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return all;
}
function multipartBody(metadata, content, boundary) {
  return '--' + boundary + '\r\n' +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) + '\r\n' +
    '--' + boundary + '\r\n' +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(content) + '\r\n' +
    '--' + boundary + '--';
}
async function createJsonFile(token, metadata, content, fetchImpl) {
  const boundary = '----ArzanPooshSync' + Math.random().toString(16).slice(2);
  const response = await request(UPLOAD + '?uploadType=multipart&fields=id,name,createdTime',
    token, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body: multipartBody(metadata, content, boundary)
    }, fetchImpl);
  return response.json();
}
async function ensureFolder(token, fetchImpl = globalThis.fetch) {
  const q = "name = '" + escapeQuery(FOLDER_NAME) + "' and mimeType = '" + FOLDER_MIME + "' and trashed = false";
  const found = await listFiles(token, q, fetchImpl);
  if (found.length) return found.sort((a,b) => String(a.createdTime).localeCompare(String(b.createdTime)))[0].id;
  const created = await request(API + '/files?fields=id,name', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME })
  }, fetchImpl);
  const folder = await created.json();
  if (!folder.id) throw new Error('Google Drive did not return a sync-folder ID.');
  return folder.id;
}
function validateEntry(entry) {
  if (!entry || entry.format !== 'arzanpoosh-local-journal-entry-v1' ||
      typeof entry.operationId !== 'string' || !entry.operationId ||
      typeof entry.deviceId !== 'string' || !entry.deviceId ||
      !Number.isSafeInteger(entry.sequence) || entry.sequence < 1 ||
      !entry.delta || entry.delta.format !== 'arzanpoosh-local-delta-v1' ||
      !entry.delta.collections || typeof entry.delta.collections !== 'object' || Array.isArray(entry.delta.collections) ||
      !entry.delta.rootChanges || typeof entry.delta.rootChanges !== 'object' || Array.isArray(entry.delta.rootChanges) ||
      !Array.isArray(entry.delta.deletedRootKeys) ||
      !Object.values(entry.delta.collections).every(change => change && typeof change === 'object' &&
        (change.mode === 'replace' ? Array.isArray(change.items) :
         change.mode === 'by-id' && Array.isArray(change.upsert) && Array.isArray(change.deleteIds)))) {
    throw new Error('Invalid ArzanPoosh journal entry.');
  }
}
async function pushEntry(token, folderId, entry, fetchImpl = globalThis.fetch) {
  assertToken(token);
  if (!folderId) throw new Error('Google Drive sync folder ID is required.');
  validateEntry(entry);
  const name = PREFIX + encodeURIComponent(entry.operationId) + '.json';
  const q = "'" + escapeQuery(folderId) + "' in parents and name = '" + escapeQuery(name) + "' and trashed = false";
  const existing = await listFiles(token, q, fetchImpl);
  if (existing.length) return { uploaded: false, duplicate: true, fileId: existing[0].id };
  const file = await createJsonFile(token, { name, mimeType: 'application/json', parents: [folderId] }, entry, fetchImpl);
  if (!file.id) throw new Error('Google Drive did not confirm the uploaded operation.');
  return { uploaded: true, duplicate: false, fileId: file.id };
}
async function pullEntries(token, folderId, fetchImpl = globalThis.fetch) {
  assertToken(token);
  if (!folderId) throw new Error('Google Drive sync folder ID is required.');
  const q = "'" + escapeQuery(folderId) + "' in parents and name contains '" + PREFIX + "' and trashed = false";
  const files = await listFiles(token, q, fetchImpl);
  const byOperation = new Map();
  for (const file of files) {
    const entry = await (await request(API + '/files/' + encodeURIComponent(file.id) + '?alt=media',
      token, {}, fetchImpl)).json();
    validateEntry(entry);
    const prior = byOperation.get(entry.operationId);
    if (!prior || String(file.createdTime) < String(prior.createdTime)) {
      byOperation.set(entry.operationId, { ...entry, _driveFileId: file.id, _driveCreatedTime: file.createdTime || '' });
    }
  }
  return Array.from(byOperation.values()).sort((a,b) =>
    String(a.deviceId).localeCompare(String(b.deviceId)) || a.sequence - b.sequence);
}
const api = { ensureFolder, pushEntry, pullEntries, validateEntry };
if (typeof module === 'object' && module.exports) module.exports = api;
if (typeof globalThis !== 'undefined') globalThis.ArzanPooshGoogleDriveSync = api;
