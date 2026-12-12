import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const portText = process.env.PROTOTYPE_PORT ?? '4174';
const port = Number(portText);
if (!/^\d+$/.test(portText) || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PROTOTYPE_PORT must be an integer between 1 and 65535.');
}

const files = new Map([
  ['/three-board-prototype.html', ['three-board-prototype.html', 'text/html; charset=utf-8']],
  ['/three-board-prototype.css', ['three-board-prototype.css', 'text/css; charset=utf-8']],
  ['/three-board-prototype.js', ['three-board-prototype.js', 'text/javascript; charset=utf-8']],
]);
const assets = new Map(await Promise.all([...files].map(async ([route, [file, type]]) => [
  route,
  { content: await readFile(new URL(`../public/${file}`, import.meta.url)), type },
])));

const server = createServer((request, response) => {
  if (request.method !== 'GET') {
    response.writeHead(405, { Allow: 'GET' }).end('Method not allowed');
    return;
  }
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  const route = pathname === '/' ? '/three-board-prototype.html' : pathname;
  const asset = assets.get(route);
  if (!asset) {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(200, {
    'Content-Type': asset.type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(asset.content);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Three.js board prototype: http://127.0.0.1:${port}/?variant=tabletop`);
});
