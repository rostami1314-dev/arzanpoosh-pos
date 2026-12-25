'use strict';

const os = require('os');
const path = require('path');
const { createWebHostServer } = require('./web-host-server.cjs');

const ROOT = path.resolve(__dirname, '..');
const HOST = '127.0.0.1';
const PORT = Number(process.env.ARZANPOOSH_WEB_PORT || 41739);

function start() {
  const web = createWebHostServer({ root: ROOT, host: HOST, port: PORT });
  return web.start().then(address => {
    const actualPort = address.port;
    process.stdout.write('\nارزان‌پوش برای ویندوز آماده اجراست.\n');
    process.stdout.write('مرورگر همین کامپیوتر: http://' + HOST + ':' + actualPort + '\n');
    process.stdout.write('وضعیت سرویس: http://' + HOST + ':' + actualPort + '/healthz\n');
    process.stdout.write('این مرحله فقط میزبان رابط وب است؛ همگام‌سازی LAN هنوز فعال نشده است.\n');
    process.stdout.write('برای خروج، پنجره را ببندید یا Ctrl+C بزنید.\n\n');
    return web;
  });
}

start().then(web => {
  const stop = () => web.stop().then(() => process.exit(0), () => process.exit(1));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}).catch(error => {
  process.stderr.write('شروع میزبان وب ارزان‌پوش ناموفق بود: ' + (error.message || error) + '\n');
  process.exitCode = 1;
});
