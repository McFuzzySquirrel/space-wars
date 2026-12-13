import { once } from 'node:events';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import WebSocket from 'ws';
import { startHost } from '../src/host.js';
import { createVerifier } from '../src/credentials.js';
import { Match } from '../src/match.js';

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
  const spectatorPage = await fetch(`${origin}/?view=spectator`);
  assert.equal(spectatorPage.status, 200);
  assert.equal(await spectatorPage.text(), pageSource);
  assert.equal((await fetch(`${origin}/?host=private`)).status, 404);
  const spectatorModule = await fetch(`${origin}/spectator.js`);
  assert.equal(spectatorModule.status, 200);
  assert.match(spectatorModule.headers.get('content-type') ?? '', /javascript/);
  assert.match(await spectatorModule.text(), /export function spectatorUrl/);
  assert.match(pageSource, /Space Wars/);
  assert.match(pageSource, /<dialog id="guide-dialog" aria-labelledby="guide-title">/);
  assert.equal((pageSource.match(/data-open-guide/g) ?? []).length, 2);
  assert.equal((pageSource.match(/data-audio-enabled/g) ?? []).length, 3);
  const client = await fetch(`${origin}/client.js`);
  assert.equal(client.status, 200);
  const clientSource = await client.text();
  assert.match(clientSource, /Draw one additional Resource\/Power card on each even-numbered own Turn/);
  assert.match(clientSource, /Each weapon strike rolls 1–100; 1–40 ignores one chosen Defense/);
  assert.match(clientSource, /card\.buildCredits/);
  const stellarBoard = await fetch(`${origin}/stellar-board.js`);
  assert.equal(stellarBoard.status, 200);
  assert.match(stellarBoard.headers.get('content-type') ?? '', /javascript/);
  const stellarBoardSource = await stellarBoard.text();
  assert.match(stellarBoardSource, /export class StellarBoard/);
  assert.match(stellarBoardSource, /from '\/vendor\/three\.module\.js'/);
  const stellarBoardState = await fetch(`${origin}/stellar-board-state.js`);
  assert.equal(stellarBoardState.status, 200);
  assert.match(stellarBoardState.headers.get('content-type') ?? '', /javascript/);
  assert.match(await stellarBoardState.text(), /export function getStellarWorlds/);
  const threeModule = await fetch(`${origin}/vendor/three.module.js`);
  assert.equal(threeModule.status, 200);
  assert.match(threeModule.headers.get('content-type') ?? '', /javascript/);
  assert.match(await threeModule.text(), /from '\.\/three\.core\.js'/);
  const threeCore = await fetch(`${origin}/vendor/three.core.js`);
  assert.equal(threeCore.status, 200);
  assert.match(threeCore.headers.get('content-type') ?? '', /javascript/);
  const paymentModule = await fetch(`${origin}/build-payment.js`);
  assert.equal(paymentModule.status, 200);
  assert.match(paymentModule.headers.get('content-type') ?? '', /javascript/);
  assert.match(await paymentModule.text(), /export function buildPayment/);
  const turnModule = await fetch(`${origin}/turn-controls.js`);
  assert.equal(turnModule.status, 200);
  assert.match(turnModule.headers.get('content-type') ?? '', /javascript/);
  assert.match(await turnModule.text(), /export function endTurnState/);
  const battleModule = await fetch(`${origin}/battle-view.js`);
  assert.equal(battleModule.status, 200);
  assert.match(battleModule.headers.get('content-type') ?? '', /javascript/);
  const audioModule = await fetch(`${origin}/audio.js`);
  assert.equal(audioModule.status, 200);
  assert.match(audioModule.headers.get('content-type') ?? '', /javascript/);
  assert.match(await audioModule.text(), /export class GameAudio/);
  const music = await fetch(`${origin}/audio/ambient-loop.wav`);
  assert.equal(music.status, 200);
  assert.match(music.headers.get('content-type') ?? '', /audio\/wav/);
  assert.equal(music.headers.get('accept-ranges'), 'bytes');
  const musicBytes = Buffer.from(await music.arrayBuffer());
  assert.deepEqual(musicBytes, readFileSync(new URL('../public/audio/ambient-loop.wav', import.meta.url)));
  for (const [range, start, end] of [
    ['bytes=0-1', 0, 1],
    ['bytes=44-', 44, musicBytes.length - 1],
    ['bytes=-10', musicBytes.length - 10, musicBytes.length - 1],
    ['bytes=0-999999999', 0, musicBytes.length - 1],
  ] as const) {
    const partial = await fetch(`${origin}/audio/ambient-loop.wav`, { headers: { Range: range } });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get('content-range'), `bytes ${start}-${end}/${musicBytes.length}`);
    assert.equal(partial.headers.get('content-length'), String(end - start + 1));
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), musicBytes.subarray(start, end + 1));
  }
  const invalidRange = await fetch(`${origin}/audio/ambient-loop.wav`, { headers: { Range: `bytes=${musicBytes.length}-` } });
  assert.equal(invalidRange.status, 416);
  assert.equal(invalidRange.headers.get('content-range'), `bytes */${musicBytes.length}`);
  const emptySuffix = await fetch(`${origin}/audio/ambient-loop.wav`, { headers: { Range: 'bytes=-0' } });
  assert.equal(emptySuffix.status, 416);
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

test('advertised URL rejects non-origin or non-web addresses', async () => {
  for (const advertisedUrl of ['not a URL', 'ftp://example.com/', 'http://example.com/path',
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
  assert.match((await guest.next('host-auth-error')).message ?? '', /invalid/i);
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

type HostingMessage = {
  type: string;
  token: string;
  message: string;
  id: string;
  code: string;
  name: string;
  phase: string;
  seat: { id: string; name: string };
  count?: number;
  saves: { id: string; lastCompletedTurn?: string | null }[];
  seats: { id: string; name: string; computer: boolean; connected: boolean }[];
  match?: { stage: string; choosing: string | null; players: { id: string; forfeited?: boolean }[];
    currentTurn?: string | null; paused?: boolean; turnStarted?: boolean; mainActionTaken?: boolean };
};

async function hostingFixture(t: TestContext, passwordVerifier?: string, advertisedUrl?: string) {
  const saveDir = mkdtempSync(join(tmpdir(), 'space-wars-hosting-'));
  const host = await startHost({ port: 0, host: '127.0.0.1', saveDir, passwordVerifier, advertisedUrl,
    randomIndex: (upper) => upper - 1 });
  const sockets: WebSocket[] = [];
  t.after(async () => {
    sockets.forEach((socket) => socket.terminate());
    await host.close();
    rmSync(saveDir, { recursive: true, force: true });
  });
  async function connect(origin?: string) {
    const socket = new WebSocket(`ws://127.0.0.1:${host.port}/lobby`, origin ? { origin } : {});
    sockets.push(socket);
    const messages: HostingMessage[] = [];
    let notify = () => {};
    socket.on('message', (data) => { messages.push(JSON.parse(data.toString())); notify(); });
    await once(socket, 'open');
    return {
      socket,
      send: (value: object) => socket.send(JSON.stringify(value)),
      next: async (type: string, predicate: (value: HostingMessage) => boolean = () => true) => {
        while (true) {
          const index = messages.findIndex((value) => value.type === type && predicate(value));
          if (index >= 0) return messages.splice(index, 1)[0];
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${type} message.`)), 5000);
            notify = () => {
              clearTimeout(timer);
              resolve();
            };
          });
        }
      },
    };
  }
  return { host, connect, saveDir };
}

test('ordinary URL password login grants reconnectable controls without exposing credentials publicly', { timeout: 10000 }, async (t) => {
  const password = 'a private host password';
  const verifier = await createVerifier(password);
  const { host, connect } = await hostingFixture(t, verifier);
  const url = `http://127.0.0.1:${host.port}`;
  assert.deepEqual(await fetch(`${url}/hosting.json`).then((response) => response.json()), { passwordEnabled: true });
  const guest = await connect();
  guest.send({ type: 'new-game' });
  assert.match((await guest.next('error')).message, /not authorized/i);
  guest.send({ type: 'host-password', password: 'a wrong host password' });
  assert.match((await guest.next('host-auth-error')).message, /invalid/i);
  guest.send({ type: 'start' });
  assert.match((await guest.next('error')).message, /not authorized/i);
  const control = await connect();
  control.send({ type: 'host-password', password });
  const welcome = await control.next('host');
  assert.equal(welcome.token, host.controlToken);
  control.socket.close();
  const returning = await connect();
  returning.send({ type: 'host', token: welcome.token });
  assert.equal((await returning.next('host')).seat.id, welcome.seat.id);
  const otherHost = await connect();
  otherHost.send({ type: 'host-password', password });
  assert.equal((await otherHost.next('host')).seat.id, welcome.seat.id);
  returning.send({ type: 'rename', name: 'Captain' });
  await returning.next('renamed');
  const publicState = JSON.stringify(await guest.next('state', (value) => value.seats.some((seat) => seat.name === 'Captain')));
  const invites = await fetch(`${url}/join.json`).then((response) => response.text());
  for (const secret of [password, verifier, welcome.token, welcome.code]) {
    assert.ok(!publicState.includes(secret));
    assert.ok(!invites.includes(secret));
  }
});

test('host password attempts are limited across fresh socket connections', { timeout: 10000 }, async (t) => {
  const password = 'a private host password';
  const { connect } = await hostingFixture(t, await createVerifier(password));
  for (let index = 0; index < 5; index++) {
    const client = await connect();
    client.send({ type: 'host-password', password: 'incorrect password' });
    assert.match((await client.next('host-auth-error')).message, /invalid/i);
    client.socket.close();
  }
  const client = await connect();
  client.send({ type: 'host-password', password });
  assert.match((await client.next('host-auth-error')).message, /too many/i);
  client.send({ type: 'new-game' });
  assert.match((await client.next('error')).message, /not authorized/i);
});

test('the Host can release its Lobby Seat and load a Match without a Host player', { timeout: 10000 }, async (t) => {
  const { host, connect } = await hostingFixture(t);
  const control = await connect();
  const otherControl = await connect();
  for (const socket of [control, otherControl]) socket.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  await otherControl.next('host');
  const hostPlayer = await connect();
  hostPlayer.send({ type: 'reclaim', name: welcome.seat.name, code: welcome.code });
  await hostPlayer.next('identity');
  hostPlayer.send({ type: 'leave-seat' });
  await hostPlayer.next('seat-left');
  await control.next('host', (message) => message.seat === null);
  await otherControl.next('host', (message) => message.seat === null);
  hostPlayer.send({ type: 'reclaim', name: welcome.seat.name, code: welcome.code });
  assert.match((await hostPlayer.next('error')).message, /invalid/i);
  const guests = [];
  for (const name of ['Alice', 'Bob', 'Carol', 'Dave']) {
    const guest = await connect();
    guest.send({ type: 'request', name });
    control.send({ type: 'approve', id: (await guest.next('requested')).id });
    await guest.next('identity');
    guests.push(guest);
  }
  await control.next('state', (message) => message.seats.length === 4);
  control.send({ type: 'join-host-seat' });
  assert.match((await control.next('error')).message, /full/i);
  control.send({ type: 'start' });
  const selection = await guests[0].next('state', (message) => message.match?.stage === 'selection');
  assert.equal(selection.seats.length, 4);
  const saves = await control.next('saves', (message) => message.saves.length === 1);
  control.send({ type: 'new-game' });
  await control.next('host', (message) => message.seat !== null);
  control.send({ type: 'load-save', id: saves.saves[0].id });
  await control.next('host', (message) => message.seat === null);
  const restored = await control.next('state', (message) => message.match?.stage === 'selection');
  assert.equal(restored.seats.length, 4);
});

test('the Host can rejoin a released Seat without moving other control sessions', { timeout: 5000 }, async (t) => {
  const { host, connect } = await hostingFixture(t);
  const control = await connect();
  const otherControl = await connect();
  for (const socket of [control, otherControl]) socket.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  await otherControl.next('host');
  const hostPlayer = await connect();
  hostPlayer.send({ type: 'reclaim', name: welcome.seat.name, code: welcome.code });
  await hostPlayer.next('identity');
  hostPlayer.send({ type: 'leave-seat' });
  await hostPlayer.next('seat-left');
  await control.next('host', (message) => message.seat === null);
  await otherControl.next('host', (message) => message.seat === null);
  control.send({ type: 'join-host-seat' });
  const joined = await control.next('host', (message) => message.seat !== null && message.seat.id !== welcome.seat.id);
  const other = await otherControl.next('host', (message) => message.seat !== null && message.seat.id === joined.seat.id);
  assert.equal((joined as HostingMessage & { claimSeat: boolean }).claimSeat, true);
  assert.equal((other as HostingMessage & { claimSeat: boolean }).claimSeat, false);
  assert.notEqual(joined.code, welcome.code);
  hostPlayer.send({ type: 'reclaim', name: joined.seat.name, code: joined.code });
  await hostPlayer.next('identity');
});

test('HTTPS advertisement supports matching browser origins and rejects cross-origin controls', { timeout: 5000 }, async (t) => {
  const { host, connect } = await hostingFixture(t, undefined, 'https://game.example.test:8443');
  assert.deepEqual(host.urls, ['https://game.example.test:8443/']);
  const client = await connect('https://game.example.test:8443');
  client.send({ type: 'host', token: host.controlToken });

  await client.next('host');
  await assert.rejects(connect('https://attacker.example.test'), /401/);
  await assert.rejects(startHost({ port: 0, host: '127.0.0.1', passwordVerifier: 'bad' }), /verifier/);
});

test('only the Host can configure computer Seats and the count cannot displace humans', { timeout: 5000 }, async (t) => {
  const { host, connect } = await hostingFixture(t);
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  const guest = await connect();
  guest.send({ type: 'set-computers', count: 1 });
  assert.match((await guest.next('error')).message, /only the host/i);

  control.send({ type: 'set-computers', count: 2 });
  assert.equal((await control.next('computers-updated')).count, 2);
  const twoComputers = await control.next('state', (message) => message.seats.length === 3);
  assert.equal(twoComputers.seats.filter((seat) => seat.computer).length, 2);
  assert.ok(twoComputers.seats.filter((seat) => seat.computer).every((seat) => !seat.connected));
  control.send({ type: 'set-computers', count: 4 });
  assert.match((await control.next('error')).message, /0–3/i);
  control.send({ type: 'set-computers', count: 1 });
  await control.next('computers-updated');

  guest.send({ type: 'request', name: 'Alice' });
  control.send({ type: 'approve', id: (await guest.next('requested')).id });
  await guest.next('identity');
  control.send({ type: 'set-computers', count: 3 });
  assert.match((await control.next('error')).message, /open seats/i);
  control.send({ type: 'set-computers', count: 1 });
  const finalRoster = await control.next('state', (message) => message.seats.length === 3);
  assert.equal(finalRoster.seats.find((seat) => seat.id === welcome.seat.id)?.computer, false);
  assert.equal(finalRoster.seats.find((seat) => seat.name === 'Alice')?.computer, false);
  assert.equal(finalRoster.seats.filter((seat) => seat.computer).length, 1);
});

test('computer Seats choose Planets, take asynchronous Turns, and persist their identity', { timeout: 10000 }, async (t) => {
  const { host, connect, saveDir } = await hostingFixture(t);
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  const player = await connect();
  player.send({ type: 'reclaim', name: welcome.seat.name, code: welcome.code });
  await player.next('identity');
  control.send({ type: 'set-computers', count: 1 });
  await control.next('computers-updated');
  const lobby = await control.next('state', (message) => message.seats.some((seat) => seat.computer));
  const computer = lobby.seats.find((seat) => seat.computer);
  assert.ok(computer);
  assert.equal('code' in computer, false);

  control.send({ type: 'start' });
  const selection = await player.next('state', (message) => message.match?.stage === 'selection');
  assert.equal(selection.match?.choosing, welcome.seat.id);
  player.send({ type: 'choose-planet', planet: 'Endor' });
  const ready = await player.next('state', (message) => message.match?.stage === 'ready');
  assert.equal(ready.match?.players.find((entry) => entry.id === computer.id)?.forfeited, false);
  assert.equal(ready.match?.paused, false);
  const saved = JSON.parse(readFileSync(join(saveDir, readdirSync(saveDir).find((name) => name.endsWith('.json'))!), 'utf8'));
  const computerCode = saved.roster.find((seat: { id: string }) => seat.id === computer.id)?.code;
  assert.equal(computerCode, undefined);
  assert.equal(JSON.stringify(ready.seats).includes('code'), false);
  player.send({ type: 'reclaim', name: computer.name, code: '0'.repeat(32) });
  assert.match((await player.next('error')).message, /invalid name or reconnect code/i);

  player.send({ type: 'draw' });
  await player.next('state', (message) => message.match?.currentTurn === welcome.seat.id &&
    message.match.mainActionTaken === true);
  player.send({ type: 'end-turn' });
  const firstComputerCompletion = await control.next('saves', (message) => message.saves.length === 1 &&
    message.saves[0]?.lastCompletedTurn?.startsWith(`${computer.name} — Turn `) === true);
  const matchState = await player.next('state', (message) => message.match?.currentTurn === welcome.seat.id &&
    message.match.stage === 'ready' && message.match.turnStarted === true);
  assert.equal(matchState.match?.paused, false);
  assert.equal(saved.roster.find((seat: { id: string }) => seat.id === computer.id)?.computer, true);

  control.send({ type: 'new-game' });
  await control.next('host', (message) => message.seat.id !== welcome.seat.id);
  await player.next('new-lobby');
  control.send({ type: 'load-save', id: saved.id });
  const recovered = await player.next('state', (message) => message.match?.stage === 'ready' &&
    message.seats.some((seat) => seat.id === computer.id && seat.computer));
  assert.equal(recovered.match?.stage, 'ready');
  player.send({ type: 'reclaim', name: welcome.seat.name, code: welcome.code });
  await player.next('identity');
  await player.next('state', (message) => message.match?.currentTurn === welcome.seat.id &&
    message.match.turnStarted === true && message.match.paused === false);
  player.send({ type: 'draw' });
  await player.next('state', (message) => message.match?.currentTurn === welcome.seat.id &&
    message.match.mainActionTaken === true);
  player.send({ type: 'end-turn' });
  await control.next('saves', (message) => message.saves[0]?.lastCompletedTurn?.startsWith(`${computer.name} — Turn `) === true &&
    message.saves[0]?.lastCompletedTurn !== firstComputerCompletion.saves[0]?.lastCompletedTurn);

  const impostor = await connect();
  impostor.send({ type: 'reclaim', name: computer.name, code: '0'.repeat(32) });
  assert.ok((await impostor.next('error')).message);
});

test('a disconnected human still pauses before a later computer Seat', { timeout: 10000 }, async (t) => {
  const { host, connect } = await hostingFixture(t);
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  const player = await connect();
  player.send({ type: 'reclaim', name: welcome.seat.name, code: welcome.code });
  await player.next('identity');
  const guest = await connect();
  guest.send({ type: 'request', name: 'Alice' });
  control.send({ type: 'approve', id: (await guest.next('requested')).id });
  const alice = await guest.next('identity');
  control.send({ type: 'set-computers', count: 1 });
  await control.next('computers-updated');
  const roster = await control.next('state', (message) => message.seats.some((seat) => seat.name === 'Alice') &&
    message.seats.some((seat) => seat.computer));
  const aliceId = roster.seats.find((seat) => seat.name === 'Alice')?.id;
  assert.ok(aliceId);

  control.send({ type: 'start' });
  await player.next('state', (message) => message.match?.stage === 'selection');
  player.send({ type: 'choose-planet', planet: 'Endor' });
  await guest.next('state', (message) => message.match?.choosing === aliceId);
  guest.send({ type: 'choose-planet', planet: 'Hermes' });
  await player.next('state', (message) => message.match?.stage === 'ready');
  const disconnected = once(guest.socket, 'close');
  guest.socket.close();
  await disconnected;
  player.send({ type: 'draw' });
  await player.next('state', (message) => message.match?.mainActionTaken === true);
  player.send({ type: 'end-turn' });
  const paused = await player.next('state', (message) => message.match?.paused === true);
  assert.equal(paused.match?.currentTurn, aliceId);
  assert.equal(paused.seats.find((seat) => seat.name === 'Computer 1')?.computer, true);
  assert.equal(paused.seats.find((seat) => seat.name === 'Computer 1')?.connected, false);

  const returning = await connect();
  returning.send({ type: 'reclaim', name: 'Alice', code: alice.code });
  await returning.next('identity');
  const resumed = await returning.next('state', (message) => message.match?.currentTurn === aliceId &&
    message.match.turnStarted === true);
  assert.equal(resumed.match?.paused, false);
});

test('several computer Seats take consecutive turns without blocking Host actions', { timeout: 10000 }, async (t) => {
  const { host, connect } = await hostingFixture(t);
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  const player = await connect();
  player.send({ type: 'reclaim', name: welcome.seat.name, code: welcome.code });
  await player.next('identity');
  control.send({ type: 'set-computers', count: 2 });
  await control.next('computers-updated');

  control.send({ type: 'start' });
  await player.next('state', (message) => message.match?.stage === 'selection');
  player.send({ type: 'choose-planet', planet: 'Endor' });
  await player.next('state', (message) => message.match?.stage === 'ready');
  player.send({ type: 'draw' });
  await player.next('state', (message) => message.match?.mainActionTaken === true);
  player.send({ type: 'end-turn' });
  const completed = await control.next('saves', (message) => message.saves[0]?.lastCompletedTurn
    ?.startsWith('Computer 2 — Turn ') === true);
  assert.match(completed.saves[0]?.lastCompletedTurn ?? '', /^Computer 2 — Turn \d+$/);
});

test('intermediate computer Planet choices are checkpointed during setup', { timeout: 10000 }, async (t) => {
  const { host, connect, saveDir } = await hostingFixture(t);
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  const guest = await connect();
  guest.send({ type: 'reclaim', name: welcome.seat.name, code: welcome.code });
  await guest.next('identity');
  guest.send({ type: 'leave-seat' });
  await guest.next('seat-left');

  control.send({ type: 'set-computers', count: 1 });
  await control.next('computers-updated');
  guest.send({ type: 'request', name: 'Alice' });
  control.send({ type: 'approve', id: (await guest.next('requested')).id });
  const alice = await guest.next('identity');
  const roster = await control.next('state', (message) => message.seats.length === 2);
  const bots = roster.seats.filter((seat) => seat.computer);
  const aliceId = roster.seats.find((seat) => seat.name === 'Alice')?.id;
  assert.equal(bots.length, 1);
  assert.ok(aliceId);

  control.send({ type: 'start' });
  const intermediate = await guest.next('state', (message) => message.match?.stage === 'selection' &&
    message.match.choosing === aliceId);
  assert.equal(intermediate.match?.choosing, aliceId);
  const saved = JSON.parse(readFileSync(join(saveDir, readdirSync(saveDir).find((name) => name.endsWith('.json'))!), 'utf8'));
  const recovered = Match.restore(saved.checkpoint, (upper) => upper - 1);
  assert.equal(recovered.choosing, aliceId);
  assert.ok(recovered.players.find((player) => player.id === bots[0]?.id)?.planet);
  guest.send({ type: 'choose-planet', planet: 'Endor' });
  await guest.next('state', (message) => message.match?.stage === 'ready');
  assert.equal(typeof alice.code, 'string');
});

test('unexpected computer action failures are sent to connected clients', { timeout: 10000 }, async (t) => {
  const originalComputerStep = Match.prototype.computerStep;
  t.after(() => { Match.prototype.computerStep = originalComputerStep; });
  Match.prototype.computerStep = function (id, connected) {
    if (this.currentTurn === id && this.turnStarted) throw new Error('injected computer failure');
    return originalComputerStep.call(this, id, connected);
  };

  const { host, connect } = await hostingFixture(t);
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  const player = await connect();
  player.send({ type: 'reclaim', name: welcome.seat.name, code: welcome.code });
  await player.next('identity');
  control.send({ type: 'set-computers', count: 1 });
  await control.next('computers-updated');
  control.send({ type: 'start' });
  await player.next('state', (message) => message.match?.stage === 'selection');
  player.send({ type: 'choose-planet', planet: 'Endor' });
  await player.next('state', (message) => message.match?.stage === 'ready');
  player.send({ type: 'draw' });
  await player.next('state', (message) => message.match?.mainActionTaken === true);
  player.send({ type: 'end-turn' });
  const surfaced = await player.next('error', (message) => message.message.includes('Computer 1') &&
    message.message.includes('injected computer failure'));
  assert.match(surfaced.message, /could not complete its action/i);
  const hostNotice = await control.next('error', (message) => message.message.includes('injected computer failure'));
  assert.equal(hostNotice.message, surfaced.message);
});

for (const stage of ['selection', 'ready', 'finished']) {
  test(`new Lobby from ${stage} resets every Seat, preserves saves and supports another Match`, { timeout: 10000 }, async (t) => {
    const { host, connect, saveDir } = await hostingFixture(t);
    const control = await connect();
    const otherControl = await connect();
    for (const connection of [control, otherControl]) connection.send({ type: 'host', token: host.controlToken });
    const welcome = await control.next('host');
    await otherControl.next('host');
    const player = await connect();
    player.send({ type: 'reclaim', name: 'Host', code: welcome.code });
    await player.next('identity');
    let guest = await connect();
    guest.send({ type: 'request', name: 'Alice' });
    control.send({ type: 'approve', id: (await guest.next('requested')).id });
    const alice = await guest.next('identity');
    control.send({ type: 'start' });
    const selection = await player.next('state', (value) => value.match?.stage === 'selection');
    const saves = await control.next('saves', (value) => value.saves.length === 1);
    if (stage !== 'selection') {
      player.send({ type: 'choose-planet', planet: 'Endor' });
      await guest.next('state', (value) => !!value.match && value.match.choosing !== welcome.seat.id);
      guest.send({ type: 'choose-planet', planet: 'Hermes' });
      await player.next('state', (value) => value.match?.stage === 'ready');
    }
    if (stage === 'finished') {
      const aliceId = selection.seats.find((seat) => seat.name === 'Alice')?.id;
      control.send({ type: 'forfeit', id: aliceId });
      await player.next('state', (value) => value.match?.stage === 'finished');
      guest = await connect();
    }
    const files = readdirSync(saveDir);
    const originalSave = readFileSync(join(saveDir, files[0]), 'utf8');
    control.send({ type: 'new-game' });
    await player.next('new-lobby');
    const fresh = await control.next('host', (value) => value.seat.id !== welcome.seat.id);
    const otherFresh = await otherControl.next('host', (value) => value.seat.id !== welcome.seat.id);
    assert.equal(otherFresh.seat.id, fresh.seat.id);
    const lobby = await player.next('state', (value) => value.phase === 'lobby' && value.seats[0]?.id === fresh.seat.id);
    assert.equal(lobby.match, undefined);
    assert.deepEqual(lobby.seats.map((seat) => seat.id), [fresh.seat.id]);
    assert.equal(readFileSync(join(saveDir, files[0]), 'utf8'), originalSave);
    guest.send({ type: 'reclaim', name: 'Alice', code: alice.code });
    assert.match((await guest.next('error')).message, /invalid/i);
    player.send({ type: 'reclaim', name: fresh.seat.name, code: fresh.code });
    await player.next('identity');
    guest.send({ type: 'request', name: 'Bob' });
    control.send({ type: 'approve', id: (await guest.next('requested')).id });
    await guest.next('identity');
    otherControl.send({ type: 'start' });
    await player.next('state', (value) => value.match?.stage === 'selection' && value.seats[0]?.id === fresh.seat.id);
    assert.equal(readdirSync(saveDir).length, 2);
    control.send({ type: 'new-game' });
    await control.next('host', (value) => value.seat.id !== fresh.seat.id);
    control.send({ type: 'load-save', id: saves.saves[0].id });
    assert.equal((await control.next('host', (value) => value.seat.id === welcome.seat.id)).seat.id, welcome.seat.id);
    assert.equal((await otherControl.next('host', (value) => value.seat.id === welcome.seat.id)).seat.id, welcome.seat.id);
  });
}
