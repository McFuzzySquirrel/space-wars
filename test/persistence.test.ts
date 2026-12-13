import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { SaveStore } from '../src/saves.js';

type Message = {
  type: string;
  code: string;
  id: string;
  seat: { id: string; name: string };
  saves: { id: string; label: string; roster: string[]; lastSaved: string; lastCompletedTurn: string | null }[];
  match?: { stage: string; order: string[]; choosing: string | null; currentTurn: string | null;
    turnStarted: boolean; paused: boolean; mainActionTaken: boolean; hand?: { resources: string[]; credits: number };
    players: { id: string; forfeited: boolean }[] };
};

test('human-only saved rosters remain valid after adding optional computer identity', { timeout: 5000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'space-wars-legacy-save-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const id = 'a'.repeat(32);
  const roster = ['b', 'c'].map((letter, index) => ({
    id: letter.repeat(32), name: `Player ${index + 1}`, code: String.fromCharCode(letter.charCodeAt(0) + 1).repeat(32),
    host: index === 0, forfeited: false,
  }));
  await writeFile(join(directory, `${id}.json`), JSON.stringify({
    version: 1, id, label: 'Legacy Match', roster, lastSaved: new Date().toISOString(),
    lastCompletedTurn: null, checkpointNumber: 0, checkpoint: 'YQ==',
  }));
  const saved = new SaveStore(directory).read(id);
  assert.equal(saved.roster[0]?.computer, undefined);
  assert.equal(saved.roster[1]?.computer, undefined);
});

test('a completed Turn survives host restart, but the next incomplete Turn does not', { timeout: 10000 }, async (t) => {
  const saveDir = await mkdtemp(join(tmpdir(), 'space-wars-test-'));
  t.after(() => rm(saveDir, { recursive: true, force: true }));
  const hosts: { port: number; controlToken: string; close: () => Promise<void> }[] = [];
  const sockets: WebSocket[] = [];
  t.after(async () => {
    sockets.forEach((socket) => socket.terminate());
    for (const host of hosts) await host.close();
  });
  const start = async () => {
    const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
      import { startHost } from './src/host.ts';
      const host = await startHost({ port: 0, host: '127.0.0.1', saveDir: process.env.TEST_SAVE_DIR,
        randomIndex: (upper) => upper - 1 });
      console.log(JSON.stringify({ port: host.port, controlToken: host.controlToken }));
    `], { env: { ...process.env, TEST_SAVE_DIR: saveDir }, stdio: ['ignore', 'pipe', 'pipe'] });
    let errors = '';
    child.stderr.on('data', (data) => { errors += data.toString(); });
    const output = createInterface({ input: child.stdout });
    const line = await Promise.race([
      once(output, 'line').then(([value]) => String(value)),
      once(child, 'exit').then(() => { throw new Error(`Host exited before starting: ${errors}`); }),
    ]);
    const info = JSON.parse(line) as { port: number; controlToken: string };
    const host = { ...info, close: async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, 'exit');
      child.kill('SIGKILL');
      await exited;
      output.close();
    } };
    hosts.push(host);
    return host;
  };
  const connect = async (port: number) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/lobby`);
    sockets.push(socket);
    const queue: Message[] = [];
    let notify = () => {};
    socket.on('message', (data) => { queue.push(JSON.parse(data.toString())); notify(); });
    await once(socket, 'open');
    return {
      send: (message: object) => socket.send(JSON.stringify(message)),
      next: async (type: string, predicate: (message: Message) => boolean = () => true) => {
        while (true) {
          const index = queue.findIndex((entry) => entry.type === type && predicate(entry));
          if (index >= 0) return queue.splice(index, 1)[0];
          await new Promise<void>((resolve) => { notify = resolve; });
        }
      },
    };
  };
  const host = await start();
  const control = await connect(host.port);
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  const first = await connect(host.port);
  first.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await first.next('identity');
  const second = await connect(host.port);
  second.send({ type: 'request', name: 'Alice' });
  const request = await second.next('requested');
  control.send({ type: 'approve', id: request.id });
  const alice = await second.next('identity');
  const third = await connect(host.port);
  third.send({ type: 'request', name: 'Bob' });
  const bobRequest = await third.next('requested');
  control.send({ type: 'approve', id: bobRequest.id });
  const bob = await third.next('identity');
  control.send({ type: 'start' });
  const selection = await first.next('state', (state) => state.match?.stage === 'selection');
  assert.ok(selection.match);
  first.send({ type: 'list-saves' });
  await first.next('error');
  control.send({ type: 'list-saves' });
  const initialList = await control.next('saves', (message) => message.saves.length === 1);
  control.send({ type: 'rename-save', id: initialList.saves[0].id, name: 'Rematch' });
  await control.next('saves', (message) => message.saves[0]?.label === 'Rematch');
  const bobId = selection.match.order[2];
  first.send({ type: 'choose-planet', planet: 'Endor' });
  await second.next('state', (state) => state.match?.choosing !== welcome.seat.id);
  second.send({ type: 'choose-planet', planet: 'Hermes' });
  await third.next('state', (state) => state.match?.choosing === bobId);
  third.send({ type: 'choose-planet', planet: 'Arak' });
  await first.next('state', (state) => state.match?.turnStarted === true);
  first.send({ type: 'draw' });
  const completed = await first.next('state', (state) => state.match?.mainActionTaken === true);
  first.send({ type: 'end-turn' });
  await second.next('state', (state) => state.match?.currentTurn !== welcome.seat.id && state.match?.turnStarted === true);
  control.send({ type: 'reset', id: (await second.next('state', (state) => !!state.match?.order)).match?.order[1] });
  const replacement = await control.next('reset');
  second.send({ type: 'draw' });
  await second.next('state', (state) => state.match?.mainActionTaken === true);
  control.send({ type: 'forfeit', id: bobId });
  await first.next('state', (state) => state.match?.players.some((player) => player.id === bobId && player.forfeited) === true);
  await host.close();
  hosts.splice(hosts.indexOf(host), 1);

  const restarted = await start();
  const admin = await connect(restarted.port);
  const lobby = await admin.next('state');
  assert.equal(lobby.match, undefined);
  admin.send({ type: 'host', token: restarted.controlToken });
  await admin.next('host');
  const list = await admin.next('saves', (message) => message.saves.length === 1);
  assert.deepEqual(list.saves[0].roster, ['Host', 'Alice', 'Bob']);
  assert.ok(list.saves[0].lastSaved);
  assert.equal(list.saves[0].lastCompletedTurn, 'Host — Turn 1');
  assert.equal(list.saves[0].label, 'Rematch');
  admin.send({ type: 'load-save', id: list.saves[0].id });
  await admin.next('state', (state) => state.match?.stage === 'ready');
  const restoredFirst = await connect(restarted.port);
  restoredFirst.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await restoredFirst.next('identity');
  const restored = await restoredFirst.next('state', (state) => state.match?.stage === 'ready' && !!state.match.hand);
  assert.deepEqual(restored.match?.hand, completed.match?.hand);
  assert.equal(restored.match?.players.find((player) => player.id === bobId)?.forfeited, true);
  assert.equal(restored.match?.mainActionTaken, false);
  assert.equal(restored.match?.paused, true);
  const restoredThird = await connect(restarted.port);
  restoredThird.send({ type: 'reclaim', name: 'Bob', code: bob.code });
  await restoredThird.next('error');
  const restoredSecond = await connect(restarted.port);
  restoredSecond.send({ type: 'reclaim', name: 'Alice', code: alice.code });
  await restoredSecond.next('error');
  restoredSecond.send({ type: 'reclaim', name: 'Alice', code: replacement.code });
  await restoredSecond.next('identity');
  const resumed = await restoredSecond.next('state', (state) => state.match?.turnStarted === true);
  assert.equal(resumed.match?.mainActionTaken, false);
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    restoredSecond.send({ type: 'draw' });
    await restoredSecond.next('state', (state) => state.match?.mainActionTaken === true);
    await chmod(saveDir, 0o500);
    try {
      restoredSecond.send({ type: 'end-turn' });
      await restoredSecond.next('error');
    } finally {
      await chmod(saveDir, 0o700);
    }
    await restarted.close();
    hosts.splice(hosts.indexOf(restarted), 1);
    const retried = await start();
    const retryAdmin = await connect(retried.port);
    retryAdmin.send({ type: 'host', token: retried.controlToken });
    await retryAdmin.next('host');
    const previous = await retryAdmin.next('saves', (message) => message.saves.length === 1);
    assert.equal(previous.saves[0].lastCompletedTurn, 'Host — Turn 1');
    retryAdmin.send({ type: 'load-save', id: previous.saves[0].id });
    await retryAdmin.next('state', (state) => state.match?.stage === 'ready');
    const retryAlice = await connect(retried.port);
    retryAlice.send({ type: 'reclaim', name: 'Alice', code: replacement.code });
    await retryAlice.next('identity');
    const retryTurn = await retryAlice.next('state', (state) => state.match?.turnStarted === true && !!state.match.hand);
    assert.deepEqual(retryTurn.match?.hand, resumed.match?.hand);
    assert.equal(retryTurn.match?.mainActionTaken, false);
  }
});
