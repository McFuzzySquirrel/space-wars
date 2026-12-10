import QRCode from 'qrcode';
import { startHost } from './host.js';

const portText = process.env.PORT ?? '3000';
const port = Number(portText);
if (!/^\d+$/.test(portText) || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

const host = await startHost({ port, host: '0.0.0.0', advertisedUrl: process.env.SPACE_WARS_URL });
const localPort = process.env.SPACE_WARS_URL ? new URL(process.env.SPACE_WARS_URL).port || '80' : String(host.port);
console.log(`Space Wars is running. Open this private host-only link on this computer:\nhttp://localhost:${localPort}/#host=${host.controlToken}\nUse Host controls to move to another device.`);
for (const url of host.urls) {
  if (url.includes('127.0.0.1')) {
    console.log('No LAN IPv4 address was found. Connect to a local network and restart the host.');
  } else {
    console.log(`\nShare this LAN URL: ${url}`);
    console.log(await QRCode.toString(url, { type: 'terminal', small: true }));
  }
}

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  console.log('\nStopping the host...');
  await host.close();
}
process.on('SIGINT', () => { void stop(); });
process.on('SIGTERM', () => { void stop(); });
