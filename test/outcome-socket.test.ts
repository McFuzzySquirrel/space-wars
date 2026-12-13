import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import WebSocket from 'ws';
import { personalOutcome } from '../public/audio.js';
import { startHost } from '../src/host.js';

const source = readFileSync(new URL('../public/client.js', import.meta.url), 'utf8');
const section = (start: string, end: string) => {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `Missing client section: ${start}`);
  return source.slice(first, last);
};

async function waitFor(predicate: () => boolean, description: string) {
  const deadline = Date.now() + 8000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${description}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test('eliminated client reconnects publicly after 4002 and receives the final outcome', { timeout: 20000 }, async (t) => {
  const saveDir = join(process.cwd(), `.outcome-socket-test-${randomUUID()}`);
  const host = await startHost({ port: 0, host: '127.0.0.1', randomIndex: (upper) => upper - 1, saveDir });
  const sockets: WebSocket[] = [];
  let stopClient = () => {};
  t.after(async () => {
    stopClient();
    for (const socket of sockets) socket.terminate();
    await host.close();
    await rm(saveDir, { recursive: true, force: true });
  });
  const url = `ws://127.0.0.1:${host.port}/lobby`;
  async function peer() {
    const socket = new WebSocket(url);
    sockets.push(socket);
    const messages: any[] = [];
    socket.on('message', (data) => messages.push(JSON.parse(data.toString())));
    await once(socket, 'open');
    return {
      socket, messages,
      send: (value: object) => socket.send(JSON.stringify(value)),
      async next(type: string, predicate: (value: any) => boolean = () => true) {
        await waitFor(() => messages.some((value) => value.type === type && predicate(value)), type);
        return messages.splice(messages.findIndex((value) => value.type === type && predicate(value)), 1)[0];
      },
    };
  }
  const control = await peer();
  control.send({ type: 'host', token: host.controlToken });
  const identity = await control.next('host');
  assert.ok(identity.seat && identity.code);

  const sent: { socket: WebSocket; value: any }[] = [];
  const received: { socket: WebSocket; value: any }[] = [];
  const closes: number[] = [];
  class ClientSocket extends WebSocket {
    constructor(address: string) {
      super(address);
      sockets.push(this);
      this.on('close', (code) => closes.push(code));
      this.on('message', (data) => received.push({ socket: this, value: JSON.parse(data.toString()) }));
    }
    send(data: any) {
      sent.push({ socket: this, value: JSON.parse(data.toString()) });
      return super.send(data);
    }
  }
  const nodes = new Map<string, any>();
  const node = (selector: string) => {
    if (!nodes.has(selector)) {
      const listeners = new Map<string, () => void>();
      nodes.set(selector, {
        dataset: {}, textContent: '', hidden: false, value: '', open: false,
        addEventListener(type: string, listener: () => void) { listeners.set(type, listener); },
        showModal() { this.open = true; },
        close() { this.open = false; listeners.get('close')?.(); },
      });
    }
    return nodes.get(selector);
  };
  const storage = () => {
    const values = new Map<string, string>();
    return { getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key) };
  };
  const context: any = {
    $: node, message: node('#message'), status: node('#status'), count: node('#count'),
    personalOutcome, spectatorEntry: false, watching: false, state: undefined,
    credentials: { name: identity.seat.name, code: identity.code },
    playerSocket: undefined, playerRetry: undefined, seatConnected: false, exitPending: false,
    historySeats: [], historyComplete: true, battleLog: [], matchLog: [],
    location: { protocol: 'http:', host: `127.0.0.1:${host.port}` },
    WebSocket: ClientSocket, sessionStorage: storage(), localStorage: storage(),
    setTimeout, clearTimeout, gameAudio: { play() {} }, stellarMap: { clearEffects() {} },
    render() {}, renderLog() {}, battleEventText() { return ''; }, recordMatchEvent() {},
    shouldWatchAfterTurn() { return false; }, setWatching() {}, resetForLobby() {}, finishExit() {},
  };
  const code = [
    section("const outcomeKey =", "$('#end-turn-button')"),
    section('function send(socket, value)', 'function button('),
    section('function receiveState(data)', "for (const control of [$('#watch-battle')"),
    section('function socketUrl()', 'function resetForLobby('),
    section('function connectPlayer()', 'function connectControl('),
    '({ connectPlayer, socket: () => playerSocket, stop: () => { clearTimeout(playerRetry); playerSocket = undefined; } })',
  ].join('\n');
  const client = runInNewContext(code, context);
  stopClient = client.stop;
  client.connectPlayer();
  await waitFor(() => context.seatConnected, 'host seat reclaim');

  const players = [await peer(), await peer()];
  for (const [index, player] of players.entries()) {
    player.send({ type: 'request', name: `Player ${index + 2}` });
    const request = await player.next('requested');
    control.send({ type: 'approve', id: request.id });
    await player.next('identity');
  }
  control.send({ type: 'start' });
  let selection = await control.next('state', (value) => value.match?.stage === 'selection');
  const seats = selection.seats as { id: string; name: string }[];
  const socketById = new Map<string, WebSocket>([[identity.seat.id, client.socket()]]);
  for (const [index, player] of players.entries()) {
    const seat = seats.find((entry) => entry.name === `Player ${index + 2}`);
    assert.ok(seat);
    socketById.set(seat.id, player.socket);
  }
  for (const planet of ['Endor', 'Hermes', 'Arak']) {
    const socket = socketById.get(selection.match.choosing);
    assert.ok(socket);
    socket.send(JSON.stringify({ type: 'choose-planet', planet }));
    selection = await control.next('state', (value) =>
      value.match?.stage === 'ready' || (value.match?.stage === 'selection' && value.match.choosing !== selection.match.choosing));
  }
  await waitFor(() => context.state?.match?.stage === 'ready' && context.state.match.viewerId === identity.seat.id, 'private ready state');

  control.send({ type: 'forfeit', id: identity.seat.id });
  await waitFor(() => node('#outcome-dialog').open && closes.includes(4002), 'loss and 4002 close');
  assert.equal(node('#outcome-title').textContent, 'Defeat');
  assert.equal(node('#outcome-phase').textContent, 'Eliminated');
  node('#outcome-dialog').close();
  const originalSocket = client.socket();
  await waitFor(() => client.socket() !== originalSocket && client.socket().readyState === WebSocket.OPEN,
    'public reconnection');
  await waitFor(() => received.some((entry) => entry.socket === client.socket() && entry.value.type === 'state' &&
    entry.value.match?.players.some((player: any) => player.id === identity.seat.id && player.forfeited)),
    'public state');
  assert.equal(context.state.match.viewerId, undefined);
  assert.equal(context.state.match.hand, undefined);
  assert.equal(sent.some((entry) => entry.socket === client.socket() && entry.value.type === 'reclaim'), false);
  await waitFor(() => received.some((entry) => entry.socket === client.socket() &&
    entry.value.type === 'battle-history'), 'public history');

  const remaining = seats.filter((seat) => seat.id !== identity.seat.id);
  control.send({ type: 'forfeit', id: remaining[0].id });
  await waitFor(() => context.state?.match?.stage === 'finished' && node('#outcome-dialog').open, 'final outcome');
  assert.equal(node('#outcome-phase').textContent, 'Match complete');
  assert.equal(node('#outcome-title').textContent, 'Defeat');
  node('#outcome-dialog').close();
  assert.equal(node('#outcome-dialog').open, false);
  const publicStates = received.filter((entry) => entry.socket === client.socket() && entry.value.type === 'state').length;
  await peer();
  await waitFor(() => received.filter((entry) =>
    entry.socket === client.socket() && entry.value.type === 'state').length > publicStates, 'repeated final state');
  assert.equal(node('#outcome-dialog').open, false);

  client.socket().send(JSON.stringify({ type: 'reclaim', name: identity.seat.name, code: identity.code }));
  await waitFor(() => /Invalid name or reconnect code/.test(context.message.textContent), 'reclaim rejection');
});
