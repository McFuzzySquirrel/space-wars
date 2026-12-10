import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startHost } from '../src/host.js';

type MatchView = {
  stage: string;
  order: string[];
  choosing: string | null;
  currentTurn: string | null;
  paused: boolean;
  mainActionTaken: boolean;
  winner: string | null;
  viewerId?: string;
  hand?: { resources: string[]; credits: number };
  players: { id: string; planet: string | null; life: number | null; forfeited: boolean }[];
};

type Message = {
  type: string;
  message?: string;
  event?: { kind: string };
  id?: string;
  code?: string;
  name?: string;
  token?: string;
  planet?: string;
  seat?: { id: string; name: string };
  seats?: { id: string; name: string }[];
  match?: MatchView;
  saves?: { id: string; lastCompletedTurn: string | null }[];
};

test('four Players can join, reclaim, observe private state, and finish a Match', { timeout: 10000 }, async (t) => {
  const saveDir = await mkdtemp(join(tmpdir(), 'space-wars-acceptance-'));
  let host = await startHost({
    port: 0,
    host: '127.0.0.1',
    randomIndex: (upper) => upper - 1,
    saveDir,
  });
  const sockets: WebSocket[] = [];
  t.after(async () => {
    sockets.forEach((socket) => socket.terminate());
    await host.close();
    await rm(saveDir, { recursive: true, force: true });
  });

  const joinInfo = await fetch(`http://127.0.0.1:${host.port}/join.json`);
  assert.equal(joinInfo.status, 200);
  const joinEntries = await joinInfo.json() as { url: string; qr: string }[];
  assert.equal(joinEntries.length, 1);
  assert.equal(joinEntries[0].url, `http://127.0.0.1:${host.port}/`);
  assert.match(joinEntries[0].qr, /^data:image\/png;base64,/);
  const [page, clientSource] = await Promise.all([
    fetch(`http://127.0.0.1:${host.port}/`).then((response) => response.text()),
    fetch(`http://127.0.0.1:${host.port}/client.js`).then((response) => response.text()),
  ]);
  assert.match(page, /<script type="module" src="\/client\.js"/);
  assert.doesNotMatch(page, /(?:src|href)="https?:\/\//);
  assert.doesNotMatch(clientSource, /https?:\/\//);

  async function connect() {
    const socket = new WebSocket(`ws://127.0.0.1:${host.port}/lobby`);
    sockets.push(socket);
    const queue: Message[] = [];
    let notify = () => {};
    socket.on('message', (data) => {
      queue.push(JSON.parse(data.toString()));
      notify();
    });
    await once(socket, 'open');
    return {
      socket,
      messages: queue,
      send: (message: Message) => socket.send(JSON.stringify(message)),
      async next(type: string, predicate: (message: Message) => boolean = () => true) {
        while (true) {
          const index = queue.findIndex((message) => message.type === type && predicate(message));
          if (index >= 0) return queue.splice(index, 1)[0];
          await new Promise<void>((resolve) => { notify = resolve; });
        }
      },
    };
  }

  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const hostIdentity = await control.next('host');
  assert.ok(hostIdentity.seat);
  const names = ['Host', 'Alice', 'Bob', 'Carol'];
  const credentials = new Map<string, string>();
  const players = [await connect()];
  players[0].send({ type: 'reclaim', name: names[0], code: hostIdentity.code });
  const reclaimedHost = await players[0].next('identity');
  assert.equal(reclaimedHost.name, names[0]);
  assert.ok(reclaimedHost.code);
  credentials.set(names[0], hostIdentity.code!);

  for (const name of names.slice(1)) {
    const player = await connect();
    players.push(player);
    player.send({ type: 'request', name });
    const request = await player.next('requested');
    assert.ok(request.id);
    control.send({ type: 'approve', id: request.id });
    const identity = await player.next('identity');
    assert.ok(identity.code);
    credentials.set(name, identity.code);
  }

  control.send({ type: 'start' });
  const selection = await players[0].next('state', (message) => message.match?.stage === 'selection');
  const order = selection.match?.order;
  assert.equal(order?.length, 4);
  const seatIdsByName = new Map(selection.seats?.map((seat) => [seat.name, seat.id]));
  const playersById = new Map(players.map((player, index) => [
    selection.seats?.find((seat) => seat.name === names[index])?.id ?? '',
    player,
  ]));
  for (let index = 0; index < order!.length; index++) {
    const player = playersById.get(order![index]);
    assert.ok(player);
    player.send({ type: 'choose-planet', planet: ['Endor', 'Hermes', 'Arak', 'Gem'][index] });
    if (index + 1 < order!.length) {
      await players[0].next('state', (message) => message.match?.choosing === order![index + 1]);
    }
  }

  const initialViews = await Promise.all(players.map((player) =>
    player.next('state', (message) => message.match?.stage === 'ready')));
  const publicPlayers = initialViews[0].match?.players;
  assert.equal(publicPlayers?.length, 4);
  for (const [index, view] of initialViews.entries()) {
    assert.deepEqual(view.match?.players, publicPlayers);
    assert.equal(view.match?.viewerId, seatIdsByName.get(names[index]));
    assert.ok(view.match?.hand);
  }
  const spectator = await connect();
  const spectatorView = await spectator.next('state', (message) => message.match?.stage === 'ready');
  assert.deepEqual(spectatorView.match?.players, publicPlayers);
  assert.equal(spectatorView.match?.viewerId, undefined);
  assert.equal(spectatorView.match?.hand, undefined);
  assert.equal('trades' in spectatorView.match!, false);
  assert.equal('surveyCandidates' in spectatorView.match!, false);
  spectator.send({ type: 'draw' });
  assert.match((await spectator.next('error')).message ?? '', /Seat|authorized/i);

  const activeId = initialViews[0].match?.currentTurn;
  assert.ok(activeId);
  const activeIndex = order!.indexOf(activeId);
  const witness = players[(activeIndex + 1) % players.length];
  const waitingState = witness.next('state', (message) => message.match?.paused === true);
  players[activeIndex].socket.close();
  const paused = await waitingState;
  assert.equal(paused.match?.currentTurn, activeId);

  const returning = await connect();
  const activeName = names.find((name) => seatIdsByName.get(name) === activeId);
  assert.ok(activeName);
  returning.send({ type: 'reclaim', name: activeName, code: credentials.get(activeName)! });
  assert.equal((await returning.next('identity')).name, activeName);
  players[activeIndex] = returning;
  const resumed = await returning.next('state', (message) => message.match?.paused === false);
  assert.equal(resumed.match?.viewerId, activeId);
  assert.ok(resumed.match?.hand);
  const activeView = resumed;
  returning.send({ type: 'draw' });
  const acted = await returning.next('state', (message) =>
    message.match?.currentTurn === activeId && message.match.mainActionTaken);
  assert.notDeepEqual(acted.match?.hand, activeView.match?.hand);
  await spectator.next('state', (message) => !!message.match?.mainActionTaken);
  spectator.send({ type: 'draw' });
  await spectator.next('error');
  assert.equal(spectator.messages.some((message) => message.type === 'match-event' && message.event?.kind === 'draw'), false);
  returning.send({ type: 'end-turn' });
  await returning.next('state', (message) =>
    message.match?.currentTurn !== activeId && message.match?.stage === 'ready');
  control.send({ type: 'list-saves' });
  const saves = await control.next('saves', (message) =>
    message.saves?.length === 1 && message.saves[0].lastCompletedTurn !== null);
  assert.equal(saves.saves?.length, 1);

  const winnerId = order![0];
  for (const id of order!.filter((playerId) => playerId !== winnerId)) {
    control.send({ type: 'forfeit', id });
  }
  const finished = await control.next('state', (message) => message.match?.stage === 'finished');
  assert.equal(finished.match?.winner, winnerId);
  assert.equal(finished.match?.players.filter((player) => !player.forfeited).length, 1);
});
