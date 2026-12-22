import { mkdir, copyFile, access } from 'node:fs/promises';
import { constants } from 'node:fs';

const files = ['index.html', 'manifest.json', 'service-worker.js'];
await mkdir('www', { recursive: true });
for (const file of files) {
  await access(file, constants.R_OK);
  await copyFile(file, `www/${file}`);
}
console.log('ArzanPoosh web assets prepared for Android.');
