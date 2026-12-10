import QRCode from 'qrcode';
import { startHost } from './host.js';
import { readFile } from 'node:fs/promises';

const portText = process.env.PORT ?? '3000';
const port = Number(portText);
if (!/^\d+$/.test(portText) || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

const passwordVerifier = process.env.SPACE_WARS_HOST_PASSWORD_FILE === undefined ? undefined :
  await readFile(process.env.SPACE_WARS_HOST_PASSWORD_FILE, 'utf8');
const host = await startHost({ port, host: '0.0.0.0', advertisedUrl: process.env.SPACE_WARS_URL, passwordVerifier });
if (passwordVerifier) {
  console.log('Space Wars is running. Open the player URL and select Host controls to enter your password.');
} else {
  const controlOrigin = process.env.SPACE_WARS_URL ? new URL(process.env.SPACE_WARS_URL).origin : `http://localhost:${host.port}`;
  console.log(`Space Wars is running. Open this private host-only link:\n${controlOrigin}/#host=${host.controlToken}\nUse Host controls to move to another device.`);
}
for (const url of host.urls) {
  if (!process.env.SPACE_WARS_URL && url.includes('127.0.0.1')) {
    console.log('No LAN IPv4 address was found. Connect to a local network and restart the host.');
  } else {
    console.log(`\nShare this player URL: ${url}`);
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
