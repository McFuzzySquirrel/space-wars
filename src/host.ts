import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { readFile } from 'node:fs/promises';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';

export async function startHost(options: { port: number; host: string }) {
  const files = await Promise.all(['index.html', 'client.js', 'style.css'].map((name) =>
    readFile(new URL(`../public/${name}`, import.meta.url))));
  const assets = new Map([
    ['/', { content: files[0], type: 'text/html; charset=utf-8' }],
    ['/client.js', { content: files[1], type: 'text/javascript; charset=utf-8' }],
    ['/style.css', { content: files[2], type: 'text/css; charset=utf-8' }],
  ]);
  let joinEntries: { url: string; qr: string }[] = [];
  const server = createServer((request, response) => {
    if (request.method !== 'GET') {
      response.writeHead(405, { Allow: 'GET' }).end('Method not allowed');
      return;
    }
    if (request.url === '/join.json') {
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(joinEntries));
      return;
    }
    const asset = assets.get(request.url ?? '');
    if (!asset) {
      response.writeHead(404).end('Not found');
      return;
    }
    response.writeHead(200, { 'Content-Type': asset.type });
    response.end(asset.content);
  });
  const sockets = new WebSocketServer({ server, path: '/lobby', maxPayload: 4096 });

  function broadcast() {
    const snapshot = JSON.stringify({ type: 'lobby', connectedClients: sockets.clients.size });
    for (const client of sockets.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(snapshot);
    }
  }

  sockets.on('connection', (client) => {
    client.on('error', (error) => console.error('Lobby connection error:', error.message));
    broadcast();
    client.on('close', broadcast);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const port = (server.address() as AddressInfo).port;
  const addresses = options.host === '0.0.0.0'
    ? Object.values(networkInterfaces()).flatMap((interfaces) =>
      (interfaces ?? []).filter((address) => address.family === 'IPv4' && !address.internal)
        .map((address) => address.address))
    : [options.host];
  const urls = [...new Set(addresses)].map((address) => `http://${address}:${port}/`);
  if (urls.length === 0) urls.push(`http://127.0.0.1:${port}/`);
  try {
    joinEntries = await Promise.all(urls.map(async (url) => ({ url, qr: await QRCode.toDataURL(url) })));
  } catch (error) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw error;
  }
  return {
    port,
    urls,
    close: async () => {
      for (const client of sockets.clients) client.terminate();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    },
  };
}
