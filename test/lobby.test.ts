import { once } from 'node:events';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startHost } from '../src/host.js';

type Message = {
  type: string;
  token?: string;
  name?: string;
  code?: string;
  id?: string;
  message?: string;
  seat?: { id: string; name: string };
  requests?: { id: string; name: string }[];
  seats?: { id: string; name: string; connected: boolean }[];
  phase?: string;
};

async function setup() {
  const host = await startHost({ port: 0, host: '127.0.0.1' });
  const clients: WebSocket[] = [];
  after(async () => {
    clients.forEach((client) => client.terminate());
    await host.close();
  });
  async function connect() {
    const socket = new WebSocket(`ws://127.0.0.1:${host.port}/lobby`);
    clients.push(socket);
    const queue: Message[] = [];
    let notify = () => {};
    socket.on('message', (data) => {
      queue.push(JSON.parse(data.toString()));
      notify();
    });
    await once(socket, 'open');
    return {
      socket,
      send: (message: Message) => socket.send(JSON.stringify(message)),
      async next(type: string, predicate: (message: Message) => boolean = () => true): Promise<Message> {
        while (true) {
          const index = queue.findIndex((message) => message.type === type && predicate(message));
          if (index >= 0) return queue.splice(index, 1)[0];
          await new Promise<void>((resolve) => { notify = resolve; });
        }
      },
    };
  }
  return { host, connect };
}

test('the local host control has a reserved host seat and private code', { timeout: 5000 }, async () => {
  const { host, connect } = await setup();
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  assert.equal(welcome.seat?.name, 'Host');
  assert.ok(welcome.code);
  const player = await connect();
  player.send({ type: 'reclaim', name: ' host ', code: welcome.code });
  assert.equal((await player.next('identity')).name, 'Host');
});

test('disconnected lobby seats remain reserved until host removal, and old codes cannot reclaim them', { timeout: 5000 }, async () => {
  const { host, connect } = await setup();
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  const hostPlayer = await connect();
  hostPlayer.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await hostPlayer.next('identity');
  const player = await connect();
  player.send({ type: 'request', name: 'Alice' });
  const request = await player.next('requested');
  control.send({ type: 'approve', id: request.id });
  const identity = await player.next('identity');
  const roster = await control.next('state', (state) => state.seats?.some((seat) => seat.name === 'Alice') === true);
  const seat = roster.seats?.find((entry) => entry.name === 'Alice');
  assert.ok(seat);
  assert.ok(!JSON.stringify(roster).includes(identity.code ?? 'missing'));
  player.socket.close();
  await control.next('state', (state) => state.seats?.some((entry) => entry.id === seat.id && !entry.connected) === true);
  control.send({ type: 'start' });
  assert.match((await control.next('error')).message ?? '', /connect/i);
  control.send({ type: 'remove', id: seat.id });
  await control.next('state', (state) => state.seats?.length === 1);
  const returning = await connect();
  returning.send({ type: 'reclaim', name: 'Alice', code: identity.code });
  assert.match((await returning.next('error')).message ?? '', /invalid/i);
  returning.send({ type: 'request', name: ' ALICE ' });
  const again = await returning.next('requested');
  control.send({ type: 'approve', id: again.id });
  assert.notEqual((await returning.next('identity')).code, identity.code);
});

test('a started roster is locked, codes can be reset and a reclaim replaces the old connection', { timeout: 5000 }, async () => {
  const { host, connect } = await setup();
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  const hostPlayer = await connect();
  hostPlayer.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await hostPlayer.next('identity');
  const player = await connect();
  player.send({ type: 'request', name: 'Bob' });
  const request = await player.next('requested');
  control.send({ type: 'approve', id: request.id });
  const identity = await player.next('identity');
  const roster = await control.next('state', (state) => state.seats?.some((seat) => seat.name === 'Bob') === true);
  const seat = roster.seats?.find((entry) => entry.name === 'Bob');
  assert.ok(seat);
  control.send({ type: 'start' });
  await control.next('state', (state) => state.phase === 'match');
  const outsider = await connect();
  outsider.send({ type: 'request', name: 'Charlie' });
  assert.match((await outsider.next('error')).message ?? '', /locked/i);
  control.send({ type: 'reset', id: seat.id });
  const reset = await control.next('reset');
  assert.equal((await player.next('code-reset')).message, 'Your reconnect code was reset. Ask the Host for the new code.');
  assert.notEqual(reset.code, identity.code);
  outsider.send({ type: 'reclaim', name: 'bob', code: identity.code });
  assert.match((await outsider.next('error')).message ?? '', /invalid/i);
  const closed = once(player.socket, 'close');
  outsider.send({ type: 'reclaim', name: ' bob ', code: reset.code });
  assert.equal((await outsider.next('identity')).name, 'Bob');
  assert.equal((await closed)[0], 4001);
  hostPlayer.socket.close();
  await control.next('state', (state) => state.phase === 'match' && state.seats?.some((entry) => entry.name === 'Host' && !entry.connected) === true);
  control.send({ type: 'reset', id: welcome.seat?.id });
  assert.ok((await control.next('reset')).code);
});

test('a disconnected lobby Player can reclaim their reserved Seat without reapproval', { timeout: 5000 }, async () => {
  const { host, connect } = await setup();
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  await control.next('host');
  const first = await connect();
  first.send({ type: 'request', name: 'Scout' });
  const request = await first.next('requested');
  control.send({ type: 'approve', id: request.id });
  const identity = await first.next('identity');
  const roster = await control.next('state', (state) => state.seats?.some((seat) => seat.name === 'Scout') === true);
  const seat = roster.seats?.find((entry) => entry.name === 'Scout');
  assert.ok(seat);
  first.socket.close();
  await control.next('state', (state) => state.seats?.some((entry) => entry.id === seat.id && !entry.connected) === true);
  const returning = await connect();
  returning.send({ type: 'reclaim', name: ' scout ', code: identity.code });
  assert.equal((await returning.next('identity')).name, 'Scout');
  const reconnected = await control.next('state', (state) => state.seats?.some((entry) => entry.id === seat.id && entry.connected) === true);
  assert.equal(reconnected.seats?.length, 2);
});

test('host rejects and approves requests, and duplicate pending names cannot both be approved', { timeout: 5000 }, async () => {
  const { host, connect } = await setup();
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  await control.next('host');
  const first = await connect();
  const second = await connect();
  first.send({ type: 'request', name: '  Alice  ' });
  const firstRequest = await first.next('requested');
  second.send({ type: 'request', name: 'alice' });
  const secondRequest = await second.next('requested');
  control.send({ type: 'reject', id: firstRequest.id });
  assert.equal((await first.next('rejected')).type, 'rejected');
  first.send({ type: 'request', name: ' Alice ' });
  const resubmitted = await first.next('requested');
  control.send({ type: 'approve', id: secondRequest.id });
  const identity = await second.next('identity');
  assert.equal(identity.name, 'alice');
  assert.ok(identity.code);
  control.send({ type: 'approve', id: resubmitted.id });
  assert.match((await control.next('error')).message ?? '', /name/i);
});

test('only local host control can manage at most four seats and start a connected roster', { timeout: 5000 }, async () => {
  const { host, connect } = await setup();
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  control.send({ type: 'start' });
  assert.match((await control.next('error')).message ?? '', /2–4/);
  const hostPlayer = await connect();
  hostPlayer.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await hostPlayer.next('identity');
  const codes = new Set([welcome.code]);
  for (const name of ['One', 'Two', 'Three']) {
    const player = await connect();
    player.send({ type: 'request', name });
    const request = await player.next('requested');
    player.send({ type: 'approve', id: request.id });
    assert.match((await player.next('error')).message ?? '', /authorized/i);
    control.send({ type: 'approve', id: request.id });
    const identity = await player.next('identity');
    assert.ok(identity.code && !codes.has(identity.code));
    codes.add(identity.code);
  }
  const extra = await connect();
  extra.send({ type: 'request', name: 'Four' });
  const request = await extra.next('requested');
  control.send({ type: 'approve', id: request.id });
  assert.match((await control.next('error')).message ?? '', /reserved/i);
  control.send({ type: 'start' });
  const started = await extra.next('state', (state) => state.phase === 'match');
  assert.equal(started.seats?.length, 4);
  assert.equal((await extra.next('rejected')).type, 'rejected');
});

test('host can choose a trimmed name without taking another reserved name', { timeout: 5000 }, async () => {
  const { host, connect } = await setup();
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  const hostPlayer = await connect();
  hostPlayer.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await hostPlayer.next('identity');
  const player = await connect();
  player.send({ type: 'request', name: 'Alice' });
  const request = await player.next('requested');
  control.send({ type: 'approve', id: request.id });
  await player.next('identity');
  control.send({ type: 'rename', name: ' ALICE ' });
  assert.match((await control.next('error')).message ?? '', /name/i);
  control.send({ type: 'rename', name: '  Captain  ' });
  assert.equal((await hostPlayer.next('identity')).name, 'Captain');
  hostPlayer.socket.close();
  await control.next('state', (state) => state.seats?.some((seat) => seat.name === 'Captain' && !seat.connected) === true);
  const returning = await connect();
  returning.send({ type: 'reclaim', name: ' captain ', code: welcome.code });
  assert.equal((await returning.next('identity')).name, 'Captain');
});
