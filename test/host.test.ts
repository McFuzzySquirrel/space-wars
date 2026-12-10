import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import WebSocket from 'ws';
import { startHost } from '../src/host.js';

test('connected browsers receive the same authoritative Lobby connectivity', { timeout: 5000 }, async () => {
  const host = await startHost({ port: 0, host: '127.0.0.1' });
  after(() => host.close());
  const clients: WebSocket[] = [];
  after(() => clients.forEach((client) => client.terminate()));
  const connect = async () => {
    const client = new WebSocket(`ws://127.0.0.1:${host.port}/lobby`);
    clients.push(client);
    const messages: unknown[] = [];
    let waiting: ((message: unknown) => void) | undefined;
    client.on('message', (message) => {
      const value: unknown = JSON.parse(message.toString());
      if (typeof value !== 'object' || value === null || !('type' in value) || value.type !== 'lobby') return;
      if (waiting) {
        const resolve = waiting;
        waiting = undefined;
        resolve(value);
      } else {
        messages.push(value);
      }
    });
    await once(client, 'open');
    return {
      client,
      snapshot: () => messages.length
        ? Promise.resolve(messages.shift())
        : new Promise<unknown>((resolve) => { waiting = resolve; }),
    };
  };

  const first = await connect();
  const firstInitial = await first.snapshot();
  assert.deepEqual(firstInitial, { type: 'lobby', connectedClients: 1 });
  const firstUpdate = first.snapshot();
  const second = await connect();
  const secondInitial = await second.snapshot();
  assert.deepEqual(await firstUpdate, { type: 'lobby', connectedClients: 2 });
  assert.deepEqual(secondInitial, { type: 'lobby', connectedClients: 2 });

  const afterDisconnect = first.snapshot();
  second.client.close();
  assert.deepEqual(await afterDisconnect, { type: 'lobby', connectedClients: 1 });

  first.client.send(JSON.stringify({ type: 'lobby', connectedClients: 99 }));
  const afterReconnect = first.snapshot();
  const returning = await connect();
  assert.deepEqual(await afterReconnect, { type: 'lobby', connectedClients: 2 });
  assert.deepEqual(await returning.snapshot(), { type: 'lobby', connectedClients: 2 });
});

test('the host serves a self-contained client and scannable joining information', { timeout: 5000 }, async () => {
  const host = await startHost({ port: 0, host: '127.0.0.1' });
  after(() => host.close());
  const origin = `http://127.0.0.1:${host.port}`;
  const page = await fetch(origin);
  assert.equal(page.status, 200);
  const pageSource = await page.text();
  assert.match(pageSource, /Space Wars/);
  assert.match(pageSource, /<dialog id="guide-dialog" aria-labelledby="guide-title">/);
  assert.equal((pageSource.match(/data-open-guide/g) ?? []).length, 2);
  const client = await fetch(`${origin}/client.js`);
  assert.equal(client.status, 200);
  const clientSource = await client.text();
  assert.match(clientSource, /Draw one additional Resource\/Power card on each even-numbered own Turn/);
  assert.match(clientSource, /Each weapon strike rolls 1–100; 1–40 ignores one chosen Defense/);
  assert.match(clientSource, /card\.buildCredits/);
  const paymentModule = await fetch(`${origin}/build-payment.js`);
  assert.equal(paymentModule.status, 200);
  assert.match(paymentModule.headers.get('content-type') ?? '', /javascript/);
  assert.match(await paymentModule.text(), /export function buildPayment/);
  const battleModule = await fetch(`${origin}/battle-view.js`);
  assert.equal(battleModule.status, 200);
  assert.match(battleModule.headers.get('content-type') ?? '', /javascript/);
  const join = await fetch(`${origin}/join.json`);
  assert.equal(join.status, 200);
  const entries: unknown = await join.json();
  assert.ok(Array.isArray(entries));
  assert.ok(entries.length > 0);
  for (const entry of entries) {
    assert.equal(new URL(entry.url).port, String(host.port));
    assert.match(entry.qr, /^data:image\/png;base64,/);
  }
});

test('advertised URL supplies reachable player and private host links', async (t) => {
  const host = await startHost({ port: 0, host: '127.0.0.1', advertisedUrl: 'http://192.168.1.50:4321' });
  t.after(() => host.close());
  assert.deepEqual(host.urls, ['http://192.168.1.50:4321/']);
  const entries = await fetch(`http://127.0.0.1:${host.port}/join.json`).then((response) => response.json()) as { url: string }[];
  assert.equal(entries[0].url, 'http://192.168.1.50:4321/');
  const control = new WebSocket(`ws://127.0.0.1:${host.port}/lobby`);
  t.after(() => control.terminate());
  await once(control, 'open');
  const received = new Promise<{ hostEntries: { url: string }[] }>((resolve) => {
    control.on('message', (data) => {
      const message = JSON.parse(data.toString());
      if (message.type === 'host') resolve(message);
    });
  });
  control.send(JSON.stringify({ type: 'host', token: host.controlToken }));
  const message = await received;
  assert.equal(message.hostEntries[0].url, `http://192.168.1.50:4321/#host=${host.controlToken}`);
});

test('advertised URL rejects non-origin or non-HTTP addresses', async () => {
  for (const advertisedUrl of ['not a URL', 'https://example.com/', 'http://example.com/path',
    'http://example.com/?token=secret', 'http://user:pass@example.com/']) {
    await assert.rejects(startHost({ port: 0, host: '127.0.0.1', advertisedUrl }), /SPACE_WARS_URL/);
  }
});

test('a remote host can reclaim its Seat and manage the Lobby with a private link', { timeout: 10000 }, async (t) => {
  const address = Object.values(networkInterfaces()).flatMap((entries) => entries ?? [])
    .find((entry) => entry.family === 'IPv4' && !entry.internal)?.address;
  if (!address) {
    t.skip('No non-loopback IPv4 address is available.');
    return;
  }
  const saveDir = mkdtempSync(join(tmpdir(), 'space-wars-remote-host-'));
  const clients: WebSocket[] = [];
  let closeHost: (() => Promise<void>) | undefined;
  t.after(async () => {
    clients.forEach((client) => client.terminate());
    await closeHost?.();
    rmSync(saveDir, { recursive: true, force: true });
  });
  const host = await startHost({ port: 0, host: '0.0.0.0', saveDir });
  closeHost = host.close;
  type Message = {
    type: string;
    message?: string;
    seat?: { id: string; name: string };
    code?: string;
    id?: string;
    hostEntries?: { url: string; qr: string }[];
    seats?: { id: string; name: string; connected: boolean }[];
  };
  const connect = async (target = address) => {
    const socket = new WebSocket(`ws://${target}:${host.port}/lobby`);
    clients.push(socket);
    const messages: Message[] = [];
    let notify = () => {};
    socket.on('message', (data) => { messages.push(JSON.parse(data.toString())); notify(); });
    await once(socket, 'open');
    return {
      socket,
      send: (value: object) => socket.send(JSON.stringify(value)),
      next: async (type: string, predicate: (value: Message) => boolean = () => true) => {
        while (true) {
          const index = messages.findIndex((value) => value.type === type && predicate(value));
          if (index >= 0) return messages.splice(index, 1)[0];
          await new Promise<void>((resolve) => { notify = resolve; });
        }
      },
    };
  };

  const joinResponse = await fetch(`http://${address}:${host.port}/join.json`);
  assert.equal(joinResponse.status, 200);
  assert.doesNotMatch(await joinResponse.text(), new RegExp(host.controlToken));
  const guest = await connect();
  const guestState = await guest.next('state');
  assert.doesNotMatch(JSON.stringify(guestState), new RegExp(host.controlToken));
  guest.send({ type: 'host', token: 'wrong-token' });
  assert.match((await guest.next('error')).message ?? '', /not authorized/i);
  guest.send({ type: 'start' });
  assert.match((await guest.next('error')).message ?? '', /not authorized/i);

  const localControl = await connect('127.0.0.1');
  localControl.send({ type: 'host', token: host.controlToken });
  const localWelcome = await localControl.next('host');
  assert.ok(localWelcome.seat && localWelcome.code);
  const originalPlayer = await connect('127.0.0.1');
  originalPlayer.send({ type: 'reclaim', name: localWelcome.seat.name, code: localWelcome.code });
  await originalPlayer.next('identity');
  const originalPlayerClosed = once(originalPlayer.socket, 'close');

  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  assert.ok(welcome.seat && welcome.code && welcome.hostEntries);
  assert.equal(welcome.seat.id, localWelcome.seat.id);
  assert.equal(welcome.code, localWelcome.code);
  const hostLink = welcome.hostEntries.find((entry) => new URL(entry.url).hostname === address);
  assert.ok(hostLink);
  assert.equal(new URL(hostLink.url).hash, `#host=${host.controlToken}`);
  assert.equal(hostLink.qr, await QRCode.toDataURL(hostLink.url));

  const player = await connect();
  player.send({ type: 'reclaim', name: welcome.seat.name, code: welcome.code });
  await player.next('identity');
  assert.equal((await originalPlayerClosed)[0], 4001);
  guest.send({ type: 'request', name: 'Alice' });
  const request = await guest.next('requested');
  control.send({ type: 'approve', id: request.id });
  await guest.next('identity');
  control.send({ type: 'rename', name: 'Captain' });
  await control.next('renamed');
  await player.next('state', (state) => !!state.seats?.some((seat) => seat.name === 'Captain' && seat.connected));
  control.send({ type: 'start' });
  await player.next('state', (state) => 'match' in state);
});

test('stopping the host notifies connected Players before disconnecting them', { timeout: 5000 }, async () => {
  const host = await startHost({ port: 0, host: '127.0.0.1' });
  const client = new WebSocket(`ws://127.0.0.1:${host.port}/lobby`);
  const messages: { type: string; message?: string }[] = [];
  client.on('message', (data) => messages.push(JSON.parse(data.toString())));
  await once(client, 'open');
  const closed = once(client, 'close');
  await host.close();
  await closed;
  assert.ok(messages.some((message) => message.type === 'host-stopping' && /paused/i.test(message.message ?? '')));
});
