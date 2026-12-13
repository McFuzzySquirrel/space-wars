import { once } from 'node:events';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startHost } from '../src/host.js';
import { Match } from '../src/match.js';

type PlayerState = {
  id: string;
  planet: string | null;
  life: number | null;
  forfeited: boolean;
  shielded: boolean;
  buildLocations: (string | null)[];
};
type Message = {
  type: string;
  token?: string;
  name?: string;
  code?: string;
  id?: string;
  to?: string;
  tradeId?: string;
  message?: string;
  seat?: { id: string; name: string };
  phase?: string;
  planet?: string;
  structure?: string;
  location?: number;
  resources?: (number | string)[];
  credits?: number;
  index?: number;
  target?: string;
  targetLocation?: number;
  seats?: { id: string; name: string }[];
  saves?: { id: string; lastCompletedTurn: string | null }[];
  weaponLocation?: number;
  targetDefense?: number | 'shield';
  defense?: number | 'shield';
  event?: { kind: string; player: string; target?: string; from?: string; delayed?: boolean; damage?: number; structure?: string; flightId?: number };
  events?: { kind: string; player?: string; winner?: string | null }[];
  complete?: boolean;
  offer?: { resources: string[]; credits: number; structure?: { location: number; destination: number } };
  request?: { resources: string[]; credits: number; structure?: { location: number; destination: number } };
  match?: {
    stage: string;
    order: string[];
    choosing: string | null;
    currentTurn: string | null;
    turnStarted: boolean;
    mainActionTaken: boolean;
    powerPlayed: boolean;
    flights: { id: number; player: string; target: string; location?: number; awaitingDefense: boolean }[];
    surveyCandidates?: string[];
    defenseChoice?: { attacker: string; target: string; options: (number | 'shield')[] };
    winner: string | null;
    players: PlayerState[];
    hand?: { resources: string[]; credits: number };
    trades?: { id: string }[];
    supply: { name: string; available: number; credits?: number; buildCredits?: number }[];
  };
};

function scriptedShuffle(
  resourceDraws: string[],
  creditDraws: number[],
  seatOrder: number[] = [1],
): (upper: number) => number {
  const resources = [
    ...Array(20).fill('Metal'), ...Array(20).fill('Energy'), ...Array(20).fill('Crystal'),
    ...Array(4).fill('Supply Cache'), ...Array(4).fill('Overcharge'),
    ...Array(4).fill('Breach'), ...Array(4).fill('Shield'),
  ];
  const credits = [...Array(12).fill(1), ...Array(12).fill(5), ...Array(12).fill(10)];
  function script<T>(deck: T[], draws: T[]): number[] {
    const choices: number[] = [];
    for (let i = deck.length - 1; i > 0; i--) {
      const desired = draws[deck.length - 1 - i];
      const index = desired === undefined ? i : deck.indexOf(desired);
      assert.ok(index >= 0 && index <= i);
      choices.push(index);
      [deck[i], deck[index]] = [deck[index], deck[i]];
    }
    return choices;
  }
  const choices = [...seatOrder, ...script(resources, resourceDraws), ...script(credits, creditDraws)];
  return (upper) => choices.shift() ?? upper - 1;
}

async function setupMatch(
  playerCount: number,
  randomIndex: (upper: number) => number,
  planetChoices: string[] = ['Endor', 'Hermes', 'Arak', 'Gem'],
) {
  const saveDir = mkdtempSync(join(tmpdir(), 'space-wars-test-'));
  let host = await startHost({ port: 0, host: '127.0.0.1', randomIndex, saveDir });
  const sockets: WebSocket[] = [];
  after(async () => {
    sockets.forEach((socket) => socket.terminate());
    await host.close();
    rmSync(saveDir, { recursive: true, force: true });
  });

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
      send: (message: Message) => socket.send(JSON.stringify(message)),
      closed: () => once(socket, 'close'),
      disconnect: () => socket.close(),
      clearStates: () => {
        for (let index = queue.length - 1; index >= 0; index--) {
          if (queue[index].type === 'state') queue.splice(index, 1);
        }
      },
      takeEvents: () => {
        const events = queue.filter((message) => message.type === 'match-event');
        for (let index = queue.length - 1; index >= 0; index--) {
          if (queue[index].type === 'match-event') queue.splice(index, 1);
        }
        return events.map((message) => message.event);
      },
      async next(type: string, predicate: (message: Message) => boolean = () => true): Promise<Message> {
        while (true) {
          const index = queue.findIndex((message) => message.type === type && predicate(message));
          if (index >= 0) return queue.splice(index, 1)[0];
          const errorIndex = type === 'error' ? -1 : queue.findIndex((message) => message.type === 'error');
          if (errorIndex >= 0) throw new Error(queue.splice(errorIndex, 1)[0].message ?? 'Unexpected server error.');
          await new Promise<void>((resolve) => { notify = resolve; });
        }
      },
      async nextResult(predicate: (message: Message) => boolean): Promise<Message> {
        while (true) {
          const index = queue.findIndex((message) => message.type === 'error' ||
            (message.type === 'state' && predicate(message)));
          if (index >= 0) return queue.splice(index, 1)[0];
          await new Promise<void>((resolve) => { notify = resolve; });
        }
      },
    };
  }

  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const hostWelcome = await control.next('host');
  const credentials = [{ name: 'Host', code: hostWelcome.code }];
  const players = [await connect()];
  players[0].send({ type: 'reclaim', name: 'Host', code: hostWelcome.code });
  await players[0].next('identity');
  const names = ['Host', 'Alice', 'Bob', 'Carol'];
  for (let index = 1; index < playerCount; index++) {
    const player = await connect();
    players.push(player);
    player.send({ type: 'request', name: names[index] });
    const request = await player.next('requested');
    control.send({ type: 'approve', id: request.id });
    const identity = await player.next('identity');
    credentials.push({ name: names[index], code: identity.code });
  }
  control.send({ type: 'start' });
  const selection = await players[0].next('state', (state) => state.match?.stage === 'selection');
  const order = selection.match?.order;
  assert.ok(order);
  const stateSeats = selection.seats ?? [];
  const playersById = new Map(players.map((player, index) => [
    stateSeats.find((seat) => seat.name === names[index])?.id ?? '',
    player,
  ]));
  for (let index = 0; index < order.length; index++) {
    const chooser = playersById.get(order[index]);
    assert.ok(chooser);
    chooser.send({ type: 'choose-planet', planet: planetChoices[index] });
    if (index + 1 < order.length) {
      await players[0].next('state', (state) => state.match?.choosing === order[index + 1]);
    }
  }
  const firstTurn = await players[0].next('state', (state) => state.match?.stage === 'ready');
  const restart = async () => {
    await host.close();
    host = await startHost({ port: 0, host: '127.0.0.1', randomIndex, saveDir });
    const admin = await connect();
    admin.send({ type: 'host', token: host.controlToken });
    await admin.next('host');
    const list = await admin.next('saves');
    assert.ok(list.saves?.length === 1);
    admin.send({ type: 'load-save', id: list.saves[0].id });
    await admin.next('state', (state) => state.match?.stage === 'ready');
    const restored = await Promise.all(credentials.map(async (identity) => {
      const player = await connect();
      player.send({ type: 'reclaim', name: identity.name, code: identity.code });
      return player;
    }));
    return { admin, restored, saves: list.saves };
  };
  const reconnect = async (index: number) => {
    const closed = players[index].closed();
    players[index].disconnect();
    await closed;
    const player = await connect();
    player.send({ type: 'reclaim', name: credentials[index].name, code: credentials[index].code });
    await player.next('identity');
    return player;
  };
  return { host, control, players, playersById, order, firstTurn, restart, reconnect, connect, saveDir };
}

async function fundPlayer(
  setup: Awaited<ReturnType<typeof setupMatch>>,
  playerId: string,
  minimum: number,
  requiredResources: string[] = [],
): Promise<Message> {
  const active = setup.playersById.get(playerId);
  const activeIndex = setup.order.indexOf(playerId);
  assert.ok(active && activeIndex >= 0);
  let turn = setup.firstTurn.match?.currentTurn === playerId
    ? setup.firstTurn
    : await active.next('state', (state) =>
      state.match?.currentTurn === playerId && !state.match.mainActionTaken);
  const requiredCounts = new Map<string, number>();
  for (const resource of requiredResources) {
    requiredCounts.set(resource, (requiredCounts.get(resource) ?? 0) + 1);
  }
  const missingRequiredResource = () => {
    const resources = turn.match?.hand?.resources ?? [];
    return [...requiredCounts].some(([required, count]) =>
      resources.filter((card) => card === required).length < count);
  };
  while ((turn.match?.hand?.credits ?? 0) < minimum || missingRequiredResource()) {
    const remaining = new Map<string, number>();
    for (const resource of requiredResources) remaining.set(resource, (remaining.get(resource) ?? 0) + 1);
    let exchangeIndex = -1;
    for (const [index, card] of (turn.match?.hand?.resources ?? []).entries()) {
      if (!['Metal', 'Energy', 'Crystal'].includes(card)) continue;
      const required = remaining.get(card) ?? 0;
      if (required) remaining.set(card, required - 1);
      else {
        exchangeIndex = index;
        break;
      }
    }
    if (exchangeIndex >= 0) active.send({ type: 'exchange', index: exchangeIndex });
    else active.send({ type: 'draw' });
    await active.next('state', (state) =>
      state.match?.currentTurn === playerId && state.match.mainActionTaken);
    active.send({ type: 'end-turn' });

    for (let offset = 1; offset < setup.order.length; offset++) {
      const nextId = setup.order[(activeIndex + offset) % setup.order.length];
      const next = setup.playersById.get(nextId);
      assert.ok(next);
      next.clearStates();
      await next.next('state', (state) =>
        state.match?.currentTurn === nextId && !state.match.mainActionTaken);
      next.send({ type: 'draw' });
      await next.next('state', (state) =>
        state.match?.currentTurn === nextId && state.match.mainActionTaken);
      next.send({ type: 'end-turn' });
    }
    active.clearStates();
    turn = await active.next('state', (state) =>
      state.match?.currentTurn === playerId && !state.match.mainActionTaken);
  }
  return turn;
}

test('live events describe successful public actions without exposing private draws or replaying on reconnect', { timeout: 5000 }, async () => {
  const { players, control, order, firstTurn, reconnect } = await setupMatch(2, scriptedShuffle(
    ['Metal', 'Energy', 'Metal', 'Energy', 'Crystal', 'Crystal', 'Metal'],
    Array(8).fill(10),
  ));
  const [first, second] = players;
  await first.next('match-event', (message) => message.event?.kind === 'draw');
  second.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [0], credits: 3 });
  await second.next('error');
  assert.ok(second.takeEvents().every((event) => event?.kind !== 'draw'));
  control.takeEvents();

  first.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [], credits: 3 });
  await first.next('error');
  assert.ok(first.takeEvents().every((event) => event?.kind !== 'build'));
  first.send({ type: 'build', structure: 'Pulse Cannon', location: 0,
    resources: [firstTurn.match!.hand!.resources.indexOf('Metal')], credits: 4 });
  const built = await first.next('match-event', (message) => message.event?.kind === 'build');
  assert.deepEqual(built.event, { kind: 'build', player: order[0], structure: 'Pulse Cannon', location: 0 });
  const seen = await second.next('match-event', (message) => message.event?.kind === 'build');
  assert.deepEqual(seen.event, built.event);
  assert.ok(control.takeEvents().every((event) => event?.kind !== 'draw'));

  const returned = await reconnect(0);
  const history = await returned.next('battle-history', (message) => message.events?.some((event) => event.kind === 'build') === true);
  assert.equal(history.complete, true);
  assert.ok(history.events?.every((event) => event.kind !== 'draw'));
  returned.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [], credits: 3 });
  await returned.next('error');
  assert.deepEqual(returned.takeEvents(), []);
});

test('public battle history survives reconnect and the Lobby until a new Match starts', { timeout: 10000 }, async () => {
  const { control, players, order, reconnect, connect } = await setupMatch(2, scriptedShuffle(
    Array(20).fill('Metal'), Array(12).fill(10),
  ));
  for (let turn = 0; turn < 8; turn++) {
    const active = players[turn % 2];
    active.send({ type: 'draw' });
    await active.next('state', (message) => message.match?.currentTurn === order[turn % 2] && message.match.mainActionTaken);
    active.send({ type: 'end-turn' });
    await active.next('state', (message) => message.match?.currentTurn === order[(turn + 1) % 2]);
  }
  const returned = await reconnect(0);
  const history = await returned.next('battle-history', (message) => (message.events?.length ?? 0) > 8);
  assert.deepEqual(history.events?.slice(0, 3).map((event) => event.kind), ['planet', 'planet', 'turn']);
  assert.ok(history.events?.every((event) => event.kind !== 'draw'));
  control.send({ type: 'forfeit', id: order[1] });
  const result = await returned.next('match-event', (message) => message.event?.kind === 'result');
  assert.equal((result.event as { winner?: string }).winner, order[0]);
  control.send({ type: 'new-game' });
  await control.next('state', (message) => message.phase === 'lobby');
  const spectator = await connect();
  const previous = await spectator.next('battle-history', (message) => message.events?.some((event) => event.kind === 'result') === true);
  assert.equal(previous.complete, true);
  assert.ok((previous.events?.length ?? 0) > 8);
  assert.deepEqual(previous.events?.at(-1), { kind: 'result', winner: order[0] });
  const newHost = await control.next('host', (message) => message.seat?.id !== order[0]);
  const hostPlayer = await connect();
  hostPlayer.send({ type: 'reclaim', name: newHost.seat?.name, code: newHost.code });
  await hostPlayer.next('identity');
  spectator.send({ type: 'request', name: 'New guest' });
  const request = await spectator.next('requested');
  control.send({ type: 'approve', id: request.id });
  await spectator.next('identity');
  control.send({ type: 'start' });
  const fresh = await spectator.next('battle-history', (message) => message.complete === true && message.events?.length === 0);
  assert.deepEqual(fresh.events, []);
});

test('live events are not saved or replayed when a match is restored', () => {
  const match = new Match(['one', 'two'], (upper) => upper - 1);
  assert.equal(match.choose('one', 'Endor'), null);
  assert.equal(match.choose('two', 'Gem'), null);
  assert.ok(match.takeEvents().some((event) => event.kind === 'planet'));
  assert.equal(match.drawAction('one'), null);
  const restored = Match.restore(match.save(), (upper) => upper - 1);
  assert.deepEqual(restored.takeEvents(), []);
  assert.ok(match.takeEvents().some((event) => event.kind === 'draw'));
});

test('loading a saved Match starts a clearly incomplete public history', { timeout: 5000 }, async () => {
  const { restart } = await setupMatch(2, scriptedShuffle(
    ['Metal', 'Energy', 'Metal', 'Energy', 'Crystal', 'Crystal', 'Metal'], Array(8).fill(10),
  ));
  const { restored } = await restart();
  const history = await restored[0].next('battle-history', (message) => message.complete === false);
  assert.deepEqual(history.events, []);
});

test('public events distinguish forfeits and conceal played Power card identities', () => {
  const match = new Match(['one', 'two'], (upper) => upper - 1);
  assert.equal(match.choose('one', 'Endor'), null);
  assert.equal(match.choose('two', 'Gem'), null);
  match.takeEvents();
  match.players[0].resources.push('Breach');
  assert.equal(match.playPower('one', match.players[0].resources.length - 1), null);
  assert.deepEqual(match.takeEvents(), [{ kind: 'power', player: 'one' }]);
  assert.equal(match.forfeit('two', () => true), null);
  assert.deepEqual(match.takeEvents(), [{ kind: 'forfeit', player: 'two' }]);
});

test('public flight routes survive recovery without revealing attack modifiers and disappear when their target forfeits', () => {
  const match = new Match(['one', 'two', 'three'], (upper) => upper - 1);
  match.choose('one', 'Endor');
  match.choose('two', 'Gem');
  match.choose('three', 'Hermes');
  match.players[0].locations[0] = { name: 'Attack Missile', resources: [], creditCost: 10 };
  match.players[0].resources.push('Energy');
  match.players[0].overcharge = true;
  assert.equal(match.attack('one', 0, 'two', 1, () => true), null);
  const expected = [{ id: 0, player: 'one', target: 'two', location: 1, awaitingDefense: false }];
  const spectator = match.snapshot(undefined, false);
  assert.deepEqual(spectator.flights, expected);
  assert.equal('hand' in spectator, false);
  const restored = Match.restore(match.save(), (upper) => upper - 1);
  assert.deepEqual(restored.snapshot(undefined, false).flights, expected);
  assert.deepEqual(restored.takeEvents(), []);
  assert.equal(restored.forfeit('two', () => true), null);
  assert.deepEqual(restored.snapshot(undefined, false).flights, []);
  assert.ok(restored.takeEvents().some((event) => event.kind === 'forfeit' && event.player === 'two'));
});

test('played tactical Power cards return to the deck when it is exhausted', { timeout: 15000 }, async () => {
  const { players, order } = await setupMatch(2, scriptedShuffle(
    ['Overcharge', 'Metal', 'Breach', 'Energy', 'Shield', 'Crystal', 'Metal'],
    Array(8).fill(10),
  ), ['Endor', 'Gem']);
  const handSizes = [0, 0];
  for (let turn = 0; turn < 80; turn++) {
    const active = players[turn % 2];
    const next = players[(turn + 1) % 2];
    active.clearStates();
    active.send({ type: 'draw' });
    const acted = await active.next('state', (state) => state.match?.currentTurn === order[turn % 2] && state.match.mainActionTaken);
    handSizes[turn % 2] = acted.match?.hand?.resources.length ?? 0;
    next.clearStates();
    active.send({ type: 'end-turn' });
    await next.next('state', (state) => state.match?.currentTurn === order[(turn + 1) % 2] && !state.match.mainActionTaken);
  }
  for (const card of ['Overcharge', 'Breach', 'Shield']) {
    const active = players[0];
    active.clearStates();
    active.send({ type: 'offer-trade', to: order[1], offer: { resources: [], credits: 0 },
      request: { resources: [], credits: 0 } });
    const state = await active.next('state', (message) => (message.match?.trades?.length ?? 0) > 0);
    const hand = state.match?.hand?.resources ?? [];
    const index = hand.indexOf(card);
    assert.ok(index >= 0, `expected ${card} in hand`);
    active.send({ type: 'play-power', index });
    await active.next('state', (message) => message.match?.powerPlayed === true);
    active.send({ type: 'draw' });
    const drawn = await active.next('state', (message) => message.match?.mainActionTaken === true);
    assert.equal(drawn.match?.hand?.resources.at(-1), card);
    players[1].clearStates();
    active.send({ type: 'end-turn' });
    const otherTurn = await players[1].next('state', (message) =>
      message.match?.currentTurn === order[1] && !message.match.mainActionTaken);
    assert.equal(otherTurn.match?.hand?.resources.length, handSizes[1]);
    players[1].send({ type: 'draw' });
    const otherDraw = await players[1].next('state', (message) =>
      message.match?.currentTurn === order[1] && message.match.mainActionTaken);
    assert.equal(otherDraw.match?.hand?.resources.length, handSizes[1]);
    active.clearStates();
    players[1].send({ type: 'end-turn' });
    await active.next('state', (message) => message.match?.currentTurn === order[0] && !message.match.mainActionTaken);
  }
});

test('forfeiting during a Survey Array choice returns both candidates to the next Player', { timeout: 5000 }, async () => {
  const { control, players, order, firstTurn } = await setupMatch(3, scriptedShuffle(
    ['Crystal', 'Energy', 'Metal', 'Metal', 'Energy', 'Crystal', 'Energy', 'Metal', 'Crystal',
      'Metal', 'Energy', 'Crystal', 'Metal', 'Energy', 'Shield', 'Breach'],
    Array(12).fill(10), [2, 1],
  ), ['Endor', 'Gem', 'Arak']);
  const crystal = firstTurn.match?.hand?.resources.indexOf('Crystal') ?? -1;
  assert.ok(crystal >= 0);
  players[0].send({ type: 'build', structure: 'Survey Array', location: 0, resources: [crystal], credits: 4 });
  await players[0].next('state', (state) =>
    state.match?.players.find((player) => player.id === order[0])?.buildLocations[0] === 'Survey Array');
  players[0].send({ type: 'end-turn' });
  for (const index of [1, 2]) {
    await players[index].next('state', (state) => state.match?.currentTurn === order[index] && !state.match.mainActionTaken);
    players[index].send({ type: 'draw' });
    await players[index].next('state', (state) => state.match?.currentTurn === order[index] && state.match.mainActionTaken);
    players[(index + 1) % 3].clearStates();
    players[index].send({ type: 'end-turn' });
  }
  const survey = await players[0].next('state', (state) => state.match?.surveyCandidates?.length === 2);
  const candidates = survey.match?.surveyCandidates;
  assert.ok(candidates);
  players[1].clearStates();
  control.send({ type: 'forfeit', id: order[0] });
  const next = await players[1].next('state', (state) =>
    state.match?.currentTurn === order[1] && state.match.players.find((player) => player.id === order[0])?.forfeited === true);
  assert.equal(next.match?.hand?.resources.at(-1), candidates[0]);
  players[1].send({ type: 'draw' });
  const drawn = await players[1].next('state', (state) => state.match?.currentTurn === order[1] && state.match.mainActionTaken);
  assert.equal(drawn.match?.hand?.resources.at(-1), candidates[1]);
});

async function arakStrikeResult(roll: number, forfeitWhileChoosing?: 'attacker' | 'target') {
  const shuffled = scriptedShuffle(
    ['Metal', 'Energy', 'Energy', 'Energy', 'Overcharge', 'Crystal', 'Crystal', 'Energy'],
    Array(10).fill(10),
  );
  const { control, players, order, firstTurn } = await setupMatch(2,
    (upper) => upper === 100 ? roll - 1 : shuffled(upper), ['Arak', 'Endor']);
  const attacker = players[0];
  const defender = players[1];
  const [attackerId, defenderId] = order;
  const metal = firstTurn.match?.hand?.resources.indexOf('Metal') ?? -1;
  assert.ok(metal >= 0);
  attacker.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [metal], credits: 3 });
  await attacker.next('state', (state) =>
    state.match?.players.find((player) => player.id === attackerId)?.buildLocations[0] === 'Pulse Cannon');
  attacker.send({ type: 'end-turn' });
  const defenderTurn = await defender.next('state', (state) =>
    state.match?.currentTurn === defenderId && !state.match.mainActionTaken);
  const energy = defenderTurn.match?.hand?.resources.indexOf('Energy') ?? -1;
  assert.ok(energy >= 0);
  defender.send({ type: 'build', structure: 'Ablative Plating', location: 0, resources: [energy], credits: 4 });
  await defender.next('state', (state) =>
    state.match?.players.find((player) => player.id === defenderId)?.buildLocations[0] === 'Ablative Plating');
  defender.send({ type: 'end-turn' });
  const arakTurn = await attacker.next('state', (state) =>
    state.match?.currentTurn === attackerId && !state.match.mainActionTaken);
  const overcharge = arakTurn.match?.hand?.resources.indexOf('Overcharge') ?? -1;
  assert.ok(overcharge >= 0);
  attacker.send({ type: 'play-power', index: overcharge });
  await attacker.next('state', (state) => state.match?.currentTurn === attackerId && state.match.powerPlayed);
  attacker.send({ type: 'attack', weaponLocation: 0, target: defenderId, targetDefense: 0 });
  assert.match((await attacker.next('error')).message ?? '', /only when the strike resolves/i);
  attacker.send({ type: 'attack', weaponLocation: 0, target: defenderId });
  let resolved = await attacker.nextResult((state) =>
    state.match?.stage === 'finished' ||
    (state.match?.currentTurn === attackerId && state.match.mainActionTaken));
  assert.equal(resolved.type, 'state');
  if (roll <= 40) {
    assert.deepEqual(resolved.match?.defenseChoice, { attacker: attackerId, target: defenderId, options: [0] });
    assert.equal(resolved.match?.players.find((player) => player.id === defenderId)?.life, 3);
    attacker.send({ type: 'end-turn' });
    assert.match((await attacker.next('error')).message ?? '', /pending Defense/i);
    if (forfeitWhileChoosing) {
      control.send({ type: 'forfeit', id: forfeitWhileChoosing === 'attacker' ? attackerId : defenderId });
      const observer = forfeitWhileChoosing === 'attacker' ? defender : attacker;
      resolved = await observer.nextResult((state) => state.match?.stage === 'finished');
    } else {
      attacker.send({ type: 'choose-defense', defense: 0 });
      resolved = await attacker.nextResult((state) => state.match?.stage === 'finished');
    }
    assert.equal(resolved.type, 'state');
    assert.equal(resolved.match?.defenseChoice, undefined);
  }
  return {
    life: resolved.match?.players.find((player) => player.id === defenderId)?.life,
    winner: resolved.match?.winner,
  };
}

test('Surface damage respects Defense, Shield duration, and Main-action validation', { timeout: 5000 }, async () => {
  const saveDir = mkdtempSync(join(tmpdir(), 'space-wars-test-'));
  const host = await startHost({
    port: 0,
    host: '127.0.0.1',
    saveDir,
    randomIndex: scriptedShuffle(
      ['Overcharge', 'Shield', 'Metal', 'Energy', 'Energy', 'Metal', 'Energy'],
      [10, 10, 10, 10, 10, 10, 10],
    ),
  });
  const clients: WebSocket[] = [];
  after(async () => {
    clients.forEach((client) => client.terminate());
    await host.close();
    rmSync(saveDir, { recursive: true, force: true });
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
      send: (message: Message) => socket.send(JSON.stringify(message)),
      async next(type: string, predicate: (message: Message) => boolean = () => true): Promise<Message> {
        while (true) {
          const index = queue.findIndex((message) => message.type === type && predicate(message));
          if (index >= 0) return queue.splice(index, 1)[0];
          const errorIndex = type === 'error' ? -1 : queue.findIndex((message) => message.type === 'error');
          if (errorIndex >= 0) throw new Error(queue.splice(errorIndex, 1)[0].message ?? 'Unexpected server error.');
          await new Promise<void>((resolve) => { notify = resolve; });
        }
      },
    };
  }

  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  assert.ok(welcome.seat);
  const first = await connect();
  first.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await first.next('identity');
  const second = await connect();
  second.send({ type: 'request', name: 'Alice' });
  const request = await second.next('requested');
  assert.ok(request.id);
  control.send({ type: 'approve', id: request.id });
  await second.next('identity');
  control.send({ type: 'start' });
  const selection = await first.next('state', (state) => state.match?.stage === 'selection');
  assert.ok(welcome.seat);
  assert.ok(selection.match);
  first.send({ type: 'choose-planet', planet: 'Endor' });
  assert.ok(selection.match.order[0]);
  await first.next('state', (state) => state.match?.choosing === selection.match?.order[1]);
  second.send({ type: 'choose-planet', planet: 'Hermes' });
  const firstTurn = await first.next('state', (state) => state.match?.stage === 'ready');
  const firstId = selection.match.order[0];
  const secondId = selection.match.order[1];
  async function rechargeUntilEnergy(turn: Message): Promise<Message> {
    while (!turn.match?.hand?.resources.includes('Energy')) {
      first.send({ type: 'draw' });
      await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.mainActionTaken);
      first.send({ type: 'end-turn' });
      await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken);
      second.send({ type: 'draw' });
      await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
      second.send({ type: 'end-turn' });
      turn = await first.next('state', (state) =>
        state.match?.currentTurn === firstId && !state.match.mainActionTaken);
    }
    return turn;
  }
  assert.equal(firstTurn.match?.currentTurn, firstId);
  const metal = firstTurn.match?.hand?.resources.indexOf('Metal') ?? -1;
  assert.ok(metal >= 0);
  first.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [metal], credits: 4 });
  await first.next('state', (state) =>
    state.match?.players.find((player) => player.id === firstId)?.buildLocations[0] === 'Pulse Cannon');
  first.send({ type: 'end-turn' });
  const secondTurn = await second.next('state', (state) =>
    state.match?.currentTurn === secondId && !state.match.mainActionTaken);
  const shield = secondTurn.match?.hand?.resources.indexOf('Shield') ?? -1;
  assert.ok(shield >= 0);
  second.send({ type: 'play-power', index: shield });
  const shieldedTurn = await second.next('state', (state) =>
    state.match?.currentTurn === secondId && state.match.powerPlayed);
  assert.equal(shieldedTurn.match?.players.find((player) => player.id === secondId)?.shielded, true);
  const energy = shieldedTurn.match?.hand?.resources.indexOf('Energy') ?? -1;
  assert.ok(energy >= 0);
  second.send({ type: 'build', structure: 'Ablative Plating', location: 0, resources: [energy], credits: 3 });
  await second.next('state', (state) =>
    state.match?.players.find((player) => player.id === secondId)?.buildLocations[0] === 'Ablative Plating');
  second.send({ type: 'end-turn' });
  const protectedTurn = await first.next('state', (state) =>
    state.match?.currentTurn === firstId && !state.match.mainActionTaken);
  assert.equal(protectedTurn.match?.players.find((player) => player.id === secondId)?.shielded, true);
  first.send({ type: 'attack', weaponLocation: 0, target: secondId, targetLocation: 0 });
  const shieldedSurface = await first.next('state', (state) =>
    state.match?.currentTurn === firstId && state.match.mainActionTaken);
  assert.equal(shieldedSurface.match?.players.find((player) => player.id === secondId)?.life, 3);
  assert.equal(shieldedSurface.match?.players.find((player) => player.id === secondId)?.buildLocations[0], 'Ablative Plating');
  assert.equal(shieldedSurface.match?.supply.find((structure) => structure.name === 'Ablative Plating')?.available, 3);
  first.send({ type: 'end-turn' });
  const secondTurnAgain = await second.next('state', (state) =>
    state.match?.currentTurn === secondId && !state.match.mainActionTaken);
  assert.equal(secondTurnAgain.match?.players.find((player) => player.id === secondId)?.shielded, false);
  second.send({ type: 'draw' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
  second.send({ type: 'end-turn' });
  const rechargeTurn = await first.next('state', (state) =>
    state.match?.currentTurn === firstId && !state.match.mainActionTaken);
  const attackingTurn = await rechargeUntilEnergy(rechargeTurn);
  assert.ok(attackingTurn.match?.hand?.resources.includes('Energy'));
  first.send({ type: 'attack', weaponLocation: 0, target: secondId, targetLocation: 0 });
  const destroyed = await first.next('state', (state) =>
    state.match?.currentTurn === firstId && state.match.mainActionTaken &&
    state.match.players.find((player) => player.id === secondId)?.buildLocations[0] === null);
  assert.equal(destroyed.match?.players.find((player) => player.id === secondId)?.life, 3);
  assert.equal(destroyed.match?.supply.find((structure) => structure.name === 'Ablative Plating')?.available, 4);
  first.send({ type: 'end-turn' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken);
  second.send({ type: 'draw' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
  second.send({ type: 'end-turn' });
  const finalAttackTurn = await rechargeUntilEnergy(await first.next('state', (state) =>
    state.match?.currentTurn === firstId && !state.match.mainActionTaken));
  assert.ok(finalAttackTurn.match?.hand?.resources.includes('Energy'));
  first.send({ type: 'attack', weaponLocation: 0, target: 'not-a-seat' });
  const rejected = await first.next('error');
  assert.match(rejected.message ?? '', /target|living|Planet/i);

  const overcharge = finalAttackTurn.match?.hand?.resources.indexOf('Overcharge') ?? -1;
  assert.ok(overcharge >= 0);
  first.send({ type: 'play-power', index: overcharge });
  await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.powerPlayed);
  first.send({ type: 'attack', weaponLocation: 0, target: secondId });
  const resolved = await first.next('state', (state) =>
    state.match?.stage === 'finished' && state.match.players.find((player) => player.id === secondId)?.life === 0);
  assert.equal(resolved.match?.winner, firstId);
  assert.equal(resolved.match?.players.find((player) => player.id === secondId)?.forfeited, true);
});

test('Attack Missile waits for the next attacker Turn and applies Breach at resolution', { timeout: 5000 }, async () => {
  const setup = await setupMatch(2, scriptedShuffle(
    ['Breach', 'Energy', 'Energy', 'Energy', 'Crystal', 'Metal', 'Energy'],
    [10, 10, 10, 10, 10, 10, 10],
  ));
  const { players, order } = setup;
  const attacker = players[0];
  const defender = players[1];
  const attackerId = order[0];
  const defenderId = order[1];
  const fundedTurn = await fundPlayer(setup, attackerId, 13, ['Energy', 'Energy', 'Energy', 'Energy', 'Crystal']);
  const resources = fundedTurn.match?.hand?.resources ?? [];
  assert.ok(resources.filter((card) => card === 'Energy').length >= 3);
  const missilePayment = [resources.indexOf('Energy'), resources.indexOf('Crystal'),
    resources.lastIndexOf('Energy')].sort((a, b) => a - b);
  assert.ok(missilePayment.every((index) => index >= 0));
  attacker.send({ type: 'build', structure: 'Attack Missile', location: 0, resources: missilePayment, credits: 13 });
  const builtMissile = await attacker.next('state', (state) =>
    state.match?.players.find((player) => player.id === attackerId)?.buildLocations[0] === 'Attack Missile');
  assert.ok(builtMissile.match?.hand?.resources.includes('Energy'));
  attacker.send({ type: 'end-turn' });
  const defenderTurn = await defender.next('state', (state) =>
    state.match?.currentTurn === defenderId && !state.match.mainActionTaken);
  assert.ok(defenderTurn.match);
  defender.send({ type: 'draw' });
  await defender.next('state', (state) => state.match?.currentTurn === defenderId && state.match.mainActionTaken);
  defender.send({ type: 'end-turn' });
  const attackingTurn = await attacker.next('state', (state) =>
    state.match?.currentTurn === attackerId && !state.match.mainActionTaken);
  assert.ok(attackingTurn.match?.hand?.resources.includes('Energy'));
  const breach = attackingTurn.match?.hand?.resources.indexOf('Breach') ?? -1;
  assert.ok(breach >= 0);
  attacker.send({ type: 'play-power', index: breach });
  await attacker.next('state', (state) => state.match?.currentTurn === attackerId && state.match.powerPlayed);
  attacker.send({ type: 'attack', weaponLocation: 0, target: defenderId });
  const launched = await attacker.next('state', (state) =>
    state.match?.currentTurn === attackerId && state.match.mainActionTaken);
  assert.equal(launched.match?.players.find((player) => player.id === defenderId)?.life, 3);
  const launch = await attacker.next('match-event', (message) => message.event?.kind === 'launch');
  assert.deepEqual(launch.event, { kind: 'launch', player: attackerId, target: defenderId, delayed: true, flightId: 0 });
  assert.deepEqual(launched.match?.flights, [{ id: 0, player: attackerId, target: defenderId, awaitingDefense: false }]);
  attacker.send({ type: 'end-turn' });
  const defenderSetupTurn = await defender.next('state', (state) =>
    state.match?.currentTurn === defenderId && !state.match.mainActionTaken);
  const energy = defenderSetupTurn.match?.hand?.resources.indexOf('Energy') ?? -1;
  assert.ok(energy >= 0);
  defender.send({ type: 'build', structure: 'Ablative Plating', location: 0, resources: [energy], credits: 3 });
  await defender.next('state', (state) =>
    state.match?.players.find((player) => player.id === defenderId)?.buildLocations[0] === 'Ablative Plating');
  defender.send({ type: 'end-turn' });
  const resolved = await attacker.next('state', (state) =>
    state.match?.stage === 'finished' && state.match.players.find((player) => player.id === defenderId)?.life === 0);
  assert.equal(resolved.match?.winner, attackerId);
  const impact = await attacker.next('match-event', (message) => message.event?.kind === 'strike');
  assert.deepEqual(impact.event, { kind: 'strike', player: attackerId, target: defenderId, damage: 3, flightId: 0 });
  assert.deepEqual(resolved.match?.flights, []);
  assert.equal(resolved.match?.supply.find((structure) => structure.name === 'Ablative Plating')?.available, 4);
});

test('a successful Arak strike from an eliminated attacker does not bypass Defense', { timeout: 5000 }, async () => {
  const shuffled = scriptedShuffle(
    ['Energy', 'Energy', 'Energy', 'Energy', 'Crystal', 'Metal', 'Crystal', 'Crystal', 'Metal', 'Energy'],
    [10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
    [2, 1],
  );
  let faultPath = '';
  let failOnStrike = false;
  let rolls = 0;
  const setup = await setupMatch(3, (upper) => {
    if (upper === 100) {
      rolls++;
      if (failOnStrike) {
        failOnStrike = false;
        chmodSync(faultPath, 0o500);
      }
      return 0;
    }
    return shuffled(upper);
  }, ['Arak', 'Endor', 'Hermes']);
  const { control, players, order, restart, saveDir } = setup;
  faultPath = saveDir;
  const attacker = players[0];
  const defender = players[1];
  const third = players[2];
  const [attackerId, defenderId, thirdId] = order;
  const fundedTurn = await fundPlayer(setup, attackerId, 10, ['Energy', 'Energy', 'Energy', 'Crystal']);
  const resources = fundedTurn.match?.hand?.resources ?? [];
  const missilePayment = [resources.indexOf('Energy'), resources.lastIndexOf('Energy'), resources.indexOf('Crystal')]
    .sort((a, b) => a - b);
  assert.ok(missilePayment.every((index) => index >= 0));
  attacker.send({ type: 'build', structure: 'Attack Missile', location: 0, resources: missilePayment, credits: 10 });
  await attacker.next('state', (state) =>
    state.match?.players.find((player) => player.id === attackerId)?.buildLocations[0] === 'Attack Missile');
  attacker.send({ type: 'end-turn' });
  const defenderTurn = await defender.next('state', (state) =>
    state.match?.currentTurn === defenderId && !state.match.mainActionTaken);
  const energy = defenderTurn.match?.hand?.resources.indexOf('Energy') ?? -1;
  assert.ok(energy >= 0);
  defender.send({ type: 'build', structure: 'Ablative Plating', location: 0, resources: [energy], credits: 4 });
  await defender.next('state', (state) =>
    state.match?.players.find((player) => player.id === defenderId)?.buildLocations[0] === 'Ablative Plating');
  defender.send({ type: 'end-turn' });
  const thirdTurn = await third.next('state', (state) => state.match?.currentTurn === thirdId && !state.match.mainActionTaken);
  assert.ok(thirdTurn.match);
  third.send({ type: 'draw' });
  await third.next('state', (state) => state.match?.currentTurn === thirdId && state.match.mainActionTaken);
  third.send({ type: 'end-turn' });
  await attacker.next('state', (state) => state.match?.currentTurn === attackerId && !state.match.mainActionTaken);
  attacker.send({ type: 'attack', weaponLocation: 0, target: defenderId });
  const launched = await attacker.next('state', (state) =>
    state.match?.currentTurn === attackerId && state.match.mainActionTaken);
  assert.equal(launched.match?.players.find((player) => player.id === defenderId)?.life, 3);
  attacker.send({ type: 'end-turn' });
  await defender.next('state', (state) => state.match?.currentTurn === defenderId && !state.match.mainActionTaken);
  defender.send({ type: 'draw' });
  await defender.next('state', (state) => state.match?.currentTurn === defenderId && state.match.mainActionTaken);
  defender.send({ type: 'end-turn' });
  await third.next('state', (state) => state.match?.currentTurn === thirdId && !state.match.mainActionTaken);
  third.send({ type: 'draw' });
  await third.next('state', (state) => state.match?.currentTurn === thirdId && state.match.mainActionTaken);
  const disconnected = attacker.closed();
  attacker.disconnect();
  await disconnected;
  defender.clearStates();
  third.send({ type: 'end-turn' });
  await defender.next('state', (state) =>
    state.match?.currentTurn === attackerId && !state.match.turnStarted);
  const injectFailure = process.platform !== 'win32' && process.getuid?.() !== 0;
  failOnStrike = injectFailure;
  control.send({ type: 'forfeit', id: attackerId });
  if (injectFailure) {
    try {
      await third.next('error');
    } finally {
      chmodSync(saveDir, 0o700);
    }
  } else {
    const attackerSlot = await defender.next('state', (state) =>
      state.match?.currentTurn === defenderId && !state.match.mainActionTaken &&
      state.match.players.find((player) => player.id === defenderId)?.life === 1);
    assert.equal(attackerSlot.match?.stage, 'ready');
    assert.equal(attackerSlot.match?.players.find((player) => player.id === attackerId)?.forfeited, true);
  }
  const recovered = await restart();
  assert.equal(recovered.saves[0].lastCompletedTurn, injectFailure ? 'Bob — Turn 12' : 'Host — Seat slot 7');
  if (injectFailure) {
    const afterSlot = await recovered.admin.next('saves', (state) => state.saves?.[0].lastCompletedTurn === 'Host — Seat slot 13');
    assert.equal(afterSlot.saves?.[0].lastCompletedTurn, 'Host — Seat slot 13');
  }
  const recoveredSlot = await recovered.restored[1].next('state', (state) =>
    state.match?.currentTurn === defenderId &&
    state.match.players.find((player) => player.id === defenderId)?.life === 1);
  assert.equal(recoveredSlot.match?.players.find((player) => player.id === attackerId)?.forfeited, true);
  assert.ok(rolls >= 1);
});

test('Arak chooses a Defense on the Deflector Array redirect target, not the declared target', { timeout: 5000 }, async () => {
  const shuffled = scriptedShuffle(
    ['Metal', 'Metal', 'Energy', 'Energy', 'Crystal', 'Crystal', 'Crystal', 'Crystal', 'Metal', 'Energy'],
    Array(12).fill(10), [2, 1],
  );
  const setup = await setupMatch(3,
    (upper) => upper === 100 ? 0 : shuffled(upper), ['Arak', 'Endor', 'Gem']);
  const { players, order, firstTurn } = setup;
  const [attacker, defender, redirected] = players;
  const [attackerId, defenderId, redirectedId] = order;
  const metal = firstTurn.match?.hand?.resources.indexOf('Metal') ?? -1;
  assert.ok(metal >= 0);
  attacker.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [metal], credits: 3 });
  await attacker.next('state', (state) =>
    state.match?.players.find((player) => player.id === attackerId)?.buildLocations[0] === 'Pulse Cannon');
  attacker.send({ type: 'end-turn' });
  const defenderTurn = await fundPlayer(setup, defenderId, 16, ['Metal', 'Crystal', 'Crystal']);
  const resources = defenderTurn.match?.hand?.resources ?? [];
  const payment = [resources.indexOf('Metal'), resources.indexOf('Crystal'), resources.lastIndexOf('Crystal')];
  assert.ok(payment.every((index) => index >= 0));
  defender.send({ type: 'build', structure: 'Deflector Array', location: 0, resources: payment, credits: 16 });
  await defender.next('state', (state) =>
    state.match?.players.find((player) => player.id === defenderId)?.buildLocations[0] === 'Deflector Array');
  defender.send({ type: 'end-turn' });
  const thirdTurn = await redirected.next('state', (state) =>
    state.match?.currentTurn === redirectedId && !state.match.mainActionTaken);
  const energy = thirdTurn.match?.hand?.resources.indexOf('Energy') ?? -1;
  assert.ok(energy >= 0);
  redirected.send({ type: 'build', structure: 'Ablative Plating', location: 1, resources: [energy], credits: 2 });
  await redirected.next('state', (state) =>
    state.match?.players.find((player) => player.id === redirectedId)?.buildLocations[1] === 'Ablative Plating');
  redirected.send({ type: 'end-turn' });
  await attacker.next('state', (state) => state.match?.currentTurn === attackerId && !state.match.mainActionTaken);
  attacker.clearStates();
  attacker.send({ type: 'attack', weaponLocation: 0, target: defenderId });
  const pending = await attacker.nextResult((state) => !!state.match?.defenseChoice || state.match?.mainActionTaken === true);
  assert.equal(pending.type, 'state');
  assert.deepEqual(pending.match?.defenseChoice, { attacker: attackerId, target: redirectedId, options: [1] });
  assert.deepEqual(pending.match?.flights, [{ id: 0, player: attackerId, target: redirectedId, awaitingDefense: true }]);
  assert.equal(pending.match?.players.find((player) => player.id === defenderId)?.buildLocations[0], null);
  attacker.send({ type: 'choose-defense', defense: 1 });
  const resolved = await attacker.next('state', (state) =>
    !state.match?.defenseChoice && state.match?.players.find((player) => player.id === redirectedId)?.life === 1);
  assert.deepEqual(resolved.match?.flights, []);
  assert.equal(resolved.match?.players.find((player) => player.id === defenderId)?.life, 3);
});

test('Deflector Array redirects a Planet attack to an adjacent living Player', { timeout: 5000 }, async () => {
  const setup = await setupMatch(3, scriptedShuffle(
    ['Metal', 'Metal', 'Energy', 'Energy', 'Crystal', 'Crystal', 'Crystal', 'Crystal', 'Metal', 'Energy'],
    Array(12).fill(10),
    [2, 1],
  ));
  const { players, order, firstTurn } = setup;
  const attacker = players[0];
  const defender = players[1];
  const third = players[2];
  const [attackerId, defenderId, thirdId] = order;
  const cannonResource = firstTurn.match?.hand?.resources.indexOf('Metal') ?? -1;
  assert.ok(cannonResource >= 0);
  attacker.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [cannonResource], credits: 4 });
  await attacker.next('state', (state) =>
    state.match?.players.find((player) => player.id === attackerId)?.buildLocations[0] === 'Pulse Cannon');
  attacker.send({ type: 'end-turn' });
  const defenderTurn = await fundPlayer(setup, defenderId, 10, ['Metal', 'Crystal', 'Crystal']);
  const resources = defenderTurn.match?.hand?.resources ?? [];
  const deflectorPayment = [resources.indexOf('Metal'), resources.indexOf('Crystal'), resources.lastIndexOf('Crystal')]
    .sort((a, b) => a - b);
  assert.ok(deflectorPayment.every((index) => index >= 0));
  defender.send({ type: 'build', structure: 'Deflector Array', location: 0, resources: deflectorPayment, credits: 10 });
  await defender.next('state', (state) =>
    state.match?.players.find((player) => player.id === defenderId)?.buildLocations[0] === 'Deflector Array');
  defender.send({ type: 'end-turn' });
  const thirdTurn = await third.next('state', (state) =>
    state.match?.currentTurn === thirdId && !state.match.mainActionTaken);
  assert.ok(thirdTurn.match);
  third.send({ type: 'draw' });
  await third.next('state', (state) => state.match?.currentTurn === thirdId && state.match.mainActionTaken);
  third.send({ type: 'end-turn' });
  await attacker.next('state', (state) => state.match?.currentTurn === attackerId && !state.match.mainActionTaken);
  attacker.send({ type: 'attack', weaponLocation: 0, target: defenderId });
  const redirected = await attacker.next('state', (state) =>
    state.match?.currentTurn === attackerId && state.match.mainActionTaken &&
    state.match.players.find((player) => player.id === thirdId)?.life === 1);
  assert.equal(redirected.match?.players.find((player) => player.id === defenderId)?.life, 3);
  const redirect = await attacker.next('match-event', (message) => message.event?.kind === 'redirect');
  assert.deepEqual(redirect.event, { kind: 'redirect', player: attackerId, from: defenderId, target: thirdId, flightId: 0 });
  const impact = await attacker.next('match-event', (message) => message.event?.kind === 'strike');
  assert.deepEqual(impact.event, { kind: 'strike', player: attackerId, target: thirdId, damage: 2, flightId: 0 });
  assert.equal(redirected.match?.players.find((player) => player.id === defenderId)?.buildLocations[0], null);
  assert.equal(redirected.match?.supply.find((structure) => structure.name === 'Deflector Array')?.available, 4);
});

test('a delayed strike fizzles when its locked target is eliminated before impact', { timeout: 5000 }, async () => {
  const setup = await setupMatch(3, scriptedShuffle(
    ['Energy', 'Energy', 'Energy', 'Energy', 'Crystal', 'Metal', 'Crystal', 'Crystal', 'Metal', 'Energy'],
    Array(12).fill(10),
    [2, 1],
  ));
  const { control, players, order } = setup;
  const attacker = players[0];
  const defender = players[1];
  const third = players[2];
  const [attackerId, defenderId, thirdId] = order;
  const fundedTurn = await fundPlayer(setup, attackerId, 13, ['Energy', 'Energy', 'Energy', 'Crystal']);
  const resources = fundedTurn.match?.hand?.resources ?? [];
  const missilePayment = [resources.indexOf('Energy'), resources.lastIndexOf('Energy'), resources.indexOf('Crystal')]
    .sort((a, b) => a - b);
  assert.ok(missilePayment.every((index) => index >= 0));
  attacker.send({ type: 'build', structure: 'Attack Missile', location: 0, resources: missilePayment, credits: 13 });
  await attacker.next('state', (state) =>
    state.match?.players.find((player) => player.id === attackerId)?.buildLocations[0] === 'Attack Missile');
  attacker.send({ type: 'end-turn' });
  const defenderTurn = await defender.next('state', (state) =>
    state.match?.currentTurn === defenderId && !state.match.mainActionTaken);
  assert.ok(defenderTurn.match);
  defender.send({ type: 'draw' });
  await defender.next('state', (state) => state.match?.currentTurn === defenderId && state.match.mainActionTaken);
  defender.send({ type: 'end-turn' });
  const thirdTurn = await third.next('state', (state) =>
    state.match?.currentTurn === thirdId && !state.match.mainActionTaken);
  assert.ok(thirdTurn.match);
  third.send({ type: 'draw' });
  await third.next('state', (state) => state.match?.currentTurn === thirdId && state.match.mainActionTaken);
  third.send({ type: 'end-turn' });
  await attacker.next('state', (state) => state.match?.currentTurn === attackerId && !state.match.mainActionTaken);
  attacker.send({ type: 'attack', weaponLocation: 0, target: defenderId });
  await attacker.next('state', (state) => state.match?.currentTurn === attackerId && state.match.mainActionTaken);
  control.send({ type: 'forfeit', id: defenderId });
  const eliminated = await attacker.next('state', (state) =>
    state.match?.currentTurn === attackerId &&
    state.match.players.find((player) => player.id === defenderId)?.forfeited === true);
  assert.equal(eliminated.match?.players.find((player) => player.id === defenderId)?.life, 0);
  attacker.send({ type: 'end-turn' });
  await third.next('state', (state) => state.match?.currentTurn === thirdId && !state.match.mainActionTaken);
  third.send({ type: 'draw' });
  await third.next('state', (state) => state.match?.currentTurn === thirdId && state.match.mainActionTaken);
  third.send({ type: 'end-turn' });
  const impact = await attacker.next('state', (state) =>
    state.match?.stage === 'ready' && state.match.currentTurn === attackerId && !state.match.mainActionTaken);
  assert.equal(impact.match?.players.find((player) => player.id === thirdId)?.life, 3);
  assert.equal(impact.match?.players.find((player) => player.id === attackerId)?.life, 3);
  assert.equal(impact.match?.winner, null);
});

test('a Player can forfeit during a live Match and award the remaining Player the win', { timeout: 5000 }, async () => {
  const { players, order } = await setupMatch(2, scriptedShuffle(
    ['Metal', 'Energy', 'Metal', 'Energy', 'Crystal', 'Metal', 'Energy'],
    Array(8).fill(10),
  ));
  const eliminatedClose = players[1].closed();
  players[1].send({ type: 'forfeit' });
  const result = await players[0].next('state', (state) =>
    state.match?.stage === 'finished' && state.match.players.find((player) => player.id === order[1])?.forfeited === true);
  const eliminatedView = await players[1].next('state', (state) =>
    state.match?.stage === 'finished' && state.match.players.find((player) => player.id === order[1])?.forfeited === true);
  const [closeCode] = await eliminatedClose;
  assert.equal(result.match?.winner, order[0]);
  assert.equal(result.match?.players.find((player) => player.id === order[1])?.life, 0);
  assert.equal(eliminatedView.match?.winner, order[0]);
  assert.equal(eliminatedView.match?.hand, undefined);
  assert.equal(closeCode, 4002);
});

test('Attack range skips to adjacent living Seats and rejects the opposite Planet', { timeout: 5000 }, async () => {
  const { players, order, firstTurn } = await setupMatch(4, scriptedShuffle(
    ['Metal', 'Energy', 'Energy', 'Crystal', 'Metal', 'Energy', 'Crystal', 'Metal', 'Energy', 'Crystal', 'Metal', 'Energy', 'Metal'],
    [...Array(12).fill(10), ...Array(4).fill(5)],
    [3, 2, 1],
  ));
  const attacker = players[0];
  const firstNeighbor = players[1];
  const secondPlayer = players[2];
  const fourthPlayer = players[3];
  const [attackerId, firstNeighborId, oppositeId, fourthId] = order;
  const metal = firstTurn.match?.hand?.resources.indexOf('Metal') ?? -1;
  assert.ok(metal >= 0);
  attacker.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [metal], credits: 4 });
  await attacker.next('state', (state) =>
    state.match?.players.find((player) => player.id === attackerId)?.buildLocations[0] === 'Pulse Cannon');
  attacker.send({ type: 'end-turn' });
  for (const [player, playerId] of [[firstNeighbor, firstNeighborId], [secondPlayer, oppositeId], [fourthPlayer, fourthId]] as const) {
    await player.next('state', (state) => state.match?.currentTurn === playerId && !state.match.mainActionTaken);
    player.send({ type: 'draw' });
    await player.next('state', (state) => state.match?.currentTurn === playerId && state.match.mainActionTaken);
    player.send({ type: 'end-turn' });
  }
  await attacker.next('state', (state) => state.match?.currentTurn === attackerId && !state.match.mainActionTaken);
  attacker.send({ type: 'attack', weaponLocation: 0, target: oppositeId });
  assert.match((await attacker.next('error')).message ?? '', /out of range/i);
  attacker.send({ type: 'attack', weaponLocation: 0, target: firstNeighborId });
  const resolved = await attacker.next('state', (state) =>
    state.match?.currentTurn === attackerId && state.match.mainActionTaken &&
    state.match.players.find((player) => player.id === firstNeighborId)?.life === 1);
  assert.equal(resolved.match?.players.find((player) => player.id === oppositeId)?.life, 3);
});

test('Gem builds a Structure for the rounded-up 65% printed Space-credit cost', { timeout: 5000 }, async () => {
  const { players, order, firstTurn } = await setupMatch(2, scriptedShuffle(
    ['Metal', 'Energy', 'Crystal', 'Energy', 'Overcharge', 'Crystal', 'Energy'],
    Array(8).fill(10),
  ), ['Gem', 'Hermes']);
  const builder = players[0];
  const builderId = order[0];
  assert.equal(firstTurn.match?.players.find((player) => player.id === builderId)?.planet, 'Gem');
  assert.equal(firstTurn.match?.supply.find((structure) => structure.name === 'Pulse Cannon')?.buildCredits, 2);
  const metal = firstTurn.match?.hand?.resources.indexOf('Metal') ?? -1;
  assert.ok(metal >= 0);

  builder.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [metal], credits: 2 });
  const built = await builder.nextResult((state) =>
    state.match?.players.find((player) => player.id === builderId)?.buildLocations[0] === 'Pulse Cannon');
  assert.equal(built.type, 'state');
  assert.equal(built.match?.hand?.credits, (firstTurn.match?.hand?.credits ?? 0) - 2);
});

test('Arak pays 160% rounded up for defensive Structures only', { timeout: 5000 }, async () => {
  const { players, order, firstTurn } = await setupMatch(2, scriptedShuffle(
    ['Energy', 'Metal', 'Crystal', 'Energy', 'Overcharge', 'Crystal', 'Energy'],
    Array(8).fill(10),
  ), ['Arak', 'Endor']);
  const builder = players[0];
  const builderId = order[0];
  assert.equal(firstTurn.match?.supply.find((structure) => structure.name === 'Ablative Plating')?.buildCredits, 5);
  assert.equal(firstTurn.match?.supply.find((structure) => structure.name === 'Pulse Cannon')?.buildCredits, 3);
  const energy = firstTurn.match?.hand?.resources.indexOf('Energy') ?? -1;
  assert.ok(energy >= 0);

  builder.send({ type: 'build', structure: 'Ablative Plating', location: 0, resources: [energy], credits: 4 });
  assert.equal((await builder.nextResult(() => false)).type, 'error');
  builder.send({ type: 'build', structure: 'Ablative Plating', location: 0, resources: [energy], credits: 5 });
  const built = await builder.nextResult((state) =>
    state.match?.players.find((player) => player.id === builderId)?.buildLocations[0] === 'Ablative Plating');
  assert.equal(built.type, 'state');
  assert.equal(built.match?.hand?.credits, (firstTurn.match?.hand?.credits ?? 0) - 5);
});

test('Endor starts with five Build locations and pays 130% of printed Structure prices', { timeout: 5000 }, async () => {
  const { players, order, firstTurn } = await setupMatch(2, scriptedShuffle(
    ['Metal', 'Energy', 'Crystal', 'Energy', 'Overcharge', 'Crystal', 'Energy'],
    Array(8).fill(10),
  ), ['Endor', 'Hermes']);
  const builder = players[0];
  const builderId = order[0];
  const endor = firstTurn.match?.players.find((player) => player.id === builderId);
  assert.equal(endor?.planet, 'Endor');
  assert.equal(endor?.buildLocations.length, 5);
  assert.equal(firstTurn.match?.supply.find((structure) => structure.name === 'Pulse Cannon')?.buildCredits, 4);
  const metal = firstTurn.match?.hand?.resources.indexOf('Metal') ?? -1;
  assert.ok(metal >= 0);

  builder.send({ type: 'build', structure: 'Pulse Cannon', location: 4, resources: [metal], credits: 4 });
  const built = await builder.next('state', (state) =>
    state.match?.players.find((player) => player.id === builderId)?.buildLocations[4] === 'Pulse Cannon');
  assert.equal(built.type, 'state');
});

test('a discounted Structure carries its Resource escrow through trade, restart, and printed-cost Salvage', { timeout: 5000 }, async () => {
  const setup = await setupMatch(2, scriptedShuffle(
    ['Metal', 'Energy', 'Crystal', 'Metal', 'Crystal', 'Energy', 'Energy', 'Crystal'],
    [10, 10, 10, 10, 1, 1, 1, 5, 10, 10],
  ), ['Gem', 'Endor']);
  const { players, order, restart } = setup;
  const gem = players[0];
  const endor = players[1];
  const [gemId, endorId] = order;
  const gemTurn = await fundPlayer(setup, gemId, 7, ['Metal', 'Crystal', 'Crystal']);
  const resources = gemTurn.match?.hand?.resources ?? [];
  const deflectorPayment = [resources.indexOf('Metal'), resources.indexOf('Crystal'), resources.lastIndexOf('Crystal')]
    .sort((a, b) => a - b);
  assert.ok(deflectorPayment.every((index) => index >= 0));
  gem.send({ type: 'build', structure: 'Deflector Array', location: 0, resources: deflectorPayment, credits: 7 });
  const built = await gem.next('state', (state) =>
    state.match?.players.find((player) => player.id === gemId)?.buildLocations[0] === 'Deflector Array');
  const creditsBeforeBuild = gemTurn.match?.hand?.credits ?? 0;
  assert.equal(built.match?.hand?.credits, creditsBeforeBuild - 7);
  gem.send({ type: 'end-turn' });
  const endorTurn = await endor.next('state', (state) =>
    state.match?.currentTurn === endorId && !state.match.mainActionTaken);
  assert.ok(endorTurn.match);
  endor.send({ type: 'draw' });
  await endor.next('state', (state) => state.match?.currentTurn === endorId && state.match.mainActionTaken);
  endor.send({ type: 'end-turn' });
  await gem.next('state', (state) => state.match?.currentTurn === gemId && !state.match.mainActionTaken);
  gem.send({
    type: 'offer-trade',
    to: endorId,
    offer: { resources: [], credits: 0, structure: { location: 0, destination: 0 } },
    request: { resources: [], credits: 0 },
  });
  const proposal = await gem.next('state', (state) => (state.match?.trades?.length ?? 0) > 0);
  const tradeId = proposal.match?.trades?.[0]?.id;
  assert.ok(tradeId);
  endor.send({ type: 'accept-trade', tradeId });
  const transferred = await endor.next('state', (state) =>
    state.match?.players.find((player) => player.id === endorId)?.buildLocations[0] === 'Deflector Array');
  assert.equal(transferred.match?.hand?.credits, endorTurn.match?.hand?.credits);
  gem.send({ type: 'end-turn' });
  await endor.next('state', (state) =>
    state.match?.currentTurn === endorId && !state.match.mainActionTaken);
  const recovered = await restart();
  const recoveredEndor = recovered.restored[1];
  const endorSalvageTurn = await recoveredEndor.next('state', (state) =>
    state.match?.currentTurn === endorId && state.match.turnStarted && !!state.match.hand && !state.match.mainActionTaken);
  const creditsBeforeSalvage = endorSalvageTurn.match?.hand?.credits ?? 0;
  const resourcesBeforeSalvage = endorSalvageTurn.match?.hand?.resources.length ?? 0;
  recoveredEndor.send({ type: 'salvage', location: 0, resources: ['Crystal'] });
  const salvaged = await recoveredEndor.next('state', (state) =>
    state.match?.currentTurn === endorId && state.match.mainActionTaken &&
    state.match.players.find((player) => player.id === endorId)?.buildLocations[0] === null);
  assert.equal(salvaged.match?.hand?.credits, creditsBeforeSalvage + 5);
  assert.equal(salvaged.match?.hand?.resources.length, resourcesBeforeSalvage + 1);
  assert.ok(salvaged.match?.hand?.resources.includes('Crystal'));
  assert.equal(salvaged.match?.supply.find((structure) => structure.name === 'Deflector Array')?.available, 4);
});

test('Hermes gets no setup or optional-draw bonus and adds one draw on its even Turns', { timeout: 5000 }, async () => {
  const { players, order, firstTurn } = await setupMatch(2, scriptedShuffle(
    ['Metal', 'Energy', 'Crystal', 'Energy', 'Overcharge', 'Crystal', 'Energy', 'Metal', 'Crystal'],
    Array(10).fill(10),
  ), ['Hermes', 'Endor']);
  const hermes = players[0];
  const hermesId = order[0];
  const initialHandSize = firstTurn.match?.hand?.resources.length ?? 0;
  assert.equal(initialHandSize, 4);

  hermes.send({ type: 'draw' });
  const optionalDraw = await hermes.next('state', (state) =>
    state.match?.currentTurn === hermesId && state.match.mainActionTaken);
  assert.equal(optionalDraw.match?.hand?.resources.length, initialHandSize + 1);
  hermes.send({ type: 'end-turn' });
  const endorTurn = await players[1].next('state', (state) =>
    state.match?.currentTurn === order[1] && !state.match.mainActionTaken);
  assert.ok(endorTurn.match);
  players[1].send({ type: 'draw' });
  await players[1].next('state', (state) => state.match?.currentTurn === order[1] && state.match.mainActionTaken);
  players[1].send({ type: 'end-turn' });
  const evenTurn = await hermes.next('state', (state) =>
    state.match?.currentTurn === hermesId && !state.match.mainActionTaken);
  assert.equal(evenTurn.match?.hand?.resources.length, initialHandSize + 3);
});

test('Hermes draws separately from Survey Array candidates on even Turns', { timeout: 5000 }, async () => {
  const { players, order, firstTurn } = await setupMatch(2, scriptedShuffle(
    ['Crystal', 'Energy', 'Metal', 'Energy', 'Overcharge', 'Crystal', 'Energy', 'Metal', 'Crystal'],
    Array(10).fill(10),
  ), ['Hermes', 'Arak']);
  const hermes = players[0];
  const hermesId = order[0];
  const crystal = firstTurn.match?.hand?.resources.indexOf('Crystal') ?? -1;
  assert.ok(crystal >= 0);
  hermes.send({ type: 'build', structure: 'Survey Array', location: 0, resources: [crystal], credits: 3 });
  const built = await hermes.next('state', (state) =>
    state.match?.players.find((player) => player.id === hermesId)?.buildLocations[0] === 'Survey Array');
  const handAfterBuild = built.match?.hand?.resources.length ?? 0;
  hermes.send({ type: 'end-turn' });
  const otherTurn = await players[1].next('state', (state) =>
    state.match?.currentTurn === order[1] && !state.match.mainActionTaken);
  assert.ok(otherTurn.match);
  players[1].send({ type: 'draw' });
  await players[1].next('state', (state) => state.match?.currentTurn === order[1] && state.match.mainActionTaken);
  players[1].send({ type: 'end-turn' });
  const secondHermesTurn = await hermes.next('state', (state) =>
    state.match?.currentTurn === hermesId && !state.match.mainActionTaken &&
    state.match.surveyCandidates?.length === 2);
  assert.equal(secondHermesTurn.match?.hand?.resources.length, handAfterBuild + 1);
  hermes.send({ type: 'choose-survey', index: 0 });
  const selected = await hermes.next('state', (state) =>
    state.match?.currentTurn === hermesId && state.match.surveyCandidates?.length === 0);
  assert.equal(selected.match?.hand?.resources.length, handAfterBuild + 2);
});

test('Gem gains one fixed credit per Turn while Credit Foundry still draws a card', { timeout: 5000 }, async () => {
  const setup = await setupMatch(2, scriptedShuffle(
    ['Crystal', 'Metal', 'Energy', 'Energy', 'Metal', 'Crystal', 'Energy'],
    [10, 10, 10, 10, 1, 1, 1, 5, 10, 10],
  ), ['Gem', 'Endor']);
  const { players, order, firstTurn } = setup;
  const gem = players[0];
  const gemId = order[0];
  assert.equal(firstTurn.match?.hand?.credits, 6);
  assert.equal(firstTurn.match?.supply.find((structure) => structure.name === 'Credit Foundry')?.buildCredits, 10);
  const foundryTurn = await fundPlayer(setup, gemId, 10, ['Crystal', 'Energy']);
  const resources = foundryTurn.match?.hand?.resources ?? [];
  const payment = [resources.indexOf('Crystal'), resources.indexOf('Energy')].sort((a, b) => a - b);
  assert.ok(payment.every((index) => index >= 0));

  gem.send({ type: 'build', structure: 'Credit Foundry', location: 0, resources: payment, credits: 10 });
  const built = await gem.next('state', (state) =>
    state.match?.players.find((player) => player.id === gemId)?.buildLocations[0] === 'Credit Foundry');
  assert.equal(built.match?.hand?.credits, (foundryTurn.match?.hand?.credits ?? 0) - 10);
  gem.send({ type: 'end-turn' });
  const otherTurn = await players[1].next('state', (state) =>
    state.match?.currentTurn === order[1] && !state.match.mainActionTaken);
  assert.ok(otherTurn.match);
  players[1].send({ type: 'draw' });
  await players[1].next('state', (state) => state.match?.currentTurn === order[1] && state.match.mainActionTaken);
  players[1].send({ type: 'end-turn' });
  const secondGemTurn = await gem.next('state', (state) =>
    state.match?.currentTurn === gemId && !state.match.mainActionTaken);
  assert.equal(secondGemTurn.match?.hand?.credits,
    (built.match?.hand?.credits ?? 0) + 1 + 10);
});

test('Arak succeeds on rolls 1 and 40', { timeout: 10000 }, async () => {
  for (const roll of [1, 40]) {
    const result = await arakStrikeResult(roll);
    assert.equal(result.life, 0, `roll ${roll} should ignore the chosen Defense`);
  }
});

test('Arak fails on rolls 41 and 100', { timeout: 10000 }, async () => {
  for (const roll of [41, 100]) {
    const result = await arakStrikeResult(roll);
    assert.equal(result.life, 1, `roll ${roll} should leave the chosen Defense effective`);
    assert.equal(result.winner, null);
  }
});

test('forfeiting while an Arak choice is pending resolves the strike without a bypass', { timeout: 5000 }, async () => {
  const result = await arakStrikeResult(1, 'attacker');
  assert.equal(result.life, 1);
  assert.ok(result.winner);
});

test('a pending Arak strike fizzles if its target forfeits before the choice', { timeout: 5000 }, async () => {
  const result = await arakStrikeResult(1, 'target');
  assert.equal(result.life, 0);
  assert.ok(result.winner);
});

test('a successful Arak strike resolves immediately when the target has no Defense', { timeout: 5000 }, async () => {
  const shuffled = scriptedShuffle(
    ['Metal', 'Energy', 'Energy', 'Energy', 'Crystal', 'Crystal', 'Metal'],
    Array(10).fill(10),
  );
  const { players, order, firstTurn } = await setupMatch(2,
    (upper) => upper === 100 ? 0 : shuffled(upper), ['Arak', 'Endor']);
  const metal = firstTurn.match?.hand?.resources.indexOf('Metal') ?? -1;
  assert.ok(metal >= 0);
  players[0].send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [metal], credits: 3 });
  await players[0].next('state', (state) =>
    state.match?.players.find((player) => player.id === order[0])?.buildLocations[0] === 'Pulse Cannon');
  players[0].send({ type: 'end-turn' });
  await players[1].next('state', (state) => state.match?.currentTurn === order[1] && !state.match.mainActionTaken);
  players[1].send({ type: 'draw' });
  await players[1].next('state', (state) => state.match?.currentTurn === order[1] && state.match.mainActionTaken);
  players[1].send({ type: 'end-turn' });
  await players[0].next('state', (state) => state.match?.currentTurn === order[0] && !state.match.mainActionTaken);
  players[0].clearStates();
  players[0].send({ type: 'attack', weaponLocation: 0, target: order[1] });
  const result = await players[0].next('state', (state) => state.match?.mainActionTaken === true);
  assert.equal(result.match?.defenseChoice, undefined);
  assert.equal(result.match?.players.find((player) => player.id === order[1])?.life, 1);
});

test('Arak chooses a newly installed Defense at Missile impact and can reconnect or recover before choosing', { timeout: 10000 }, async () => {
  const shuffled = scriptedShuffle(
    ['Energy', 'Energy', 'Energy', 'Energy', 'Crystal', 'Crystal', 'Overcharge', 'Energy', 'Shield'],
    Array(10).fill(10),
  );
  let rolls = 0;
  const randomIndex = (upper: number) => {
    if (upper === 100) {
      rolls++;
      return 39;
    }
    return shuffled(upper);
  };
  const setup = await setupMatch(2, randomIndex, ['Arak', 'Endor']);
  const { players, order, reconnect, restart } = setup;
  const attacker = players[0];
  const defender = players[1];
  const [attackerId, defenderId] = order;
  const fundedTurn = await fundPlayer(setup, attackerId, 10, ['Energy', 'Energy', 'Energy', 'Crystal']);
  const resources = fundedTurn.match?.hand?.resources ?? [];
  const missilePayment = [resources.indexOf('Energy'), resources.lastIndexOf('Energy'), resources.indexOf('Crystal')]
    .sort((a, b) => a - b);
  assert.ok(missilePayment.every((index) => index >= 0));
  attacker.send({ type: 'build', structure: 'Attack Missile', location: 0, resources: missilePayment, credits: 10 });
  await attacker.next('state', (state) =>
    state.match?.players.find((player) => player.id === attackerId)?.buildLocations[0] === 'Attack Missile');
  attacker.send({ type: 'end-turn' });
  await defender.next('state', (state) =>
    state.match?.currentTurn === defenderId && !state.match.mainActionTaken);
  defender.send({ type: 'draw' });
  await defender.next('state', (state) => state.match?.currentTurn === defenderId && state.match.mainActionTaken);
  defender.send({ type: 'end-turn' });
  await attacker.next('state', (state) => state.match?.currentTurn === attackerId && !state.match.mainActionTaken);
  attacker.send({ type: 'attack', weaponLocation: 0, target: defenderId });
  const launched = await attacker.next('state', (state) =>
    state.match?.currentTurn === attackerId && state.match.mainActionTaken);
  assert.equal(launched.match?.players.find((player) => player.id === defenderId)?.life, 3);
  assert.equal(rolls, 0);

  attacker.send({ type: 'end-turn' });
  const defenderTurn = await defender.next('state', (state) => state.match?.currentTurn === defenderId && !state.match.mainActionTaken);
  const energy = defenderTurn.match?.hand?.resources.indexOf('Energy') ?? -1;
  const shield = defenderTurn.match?.hand?.resources.indexOf('Shield') ?? -1;
  assert.ok(energy >= 0);
  assert.ok(shield >= 0);
  defender.send({ type: 'play-power', index: shield });
  const shielded = await defender.next('state', (state) => state.match?.currentTurn === defenderId && state.match.powerPlayed);
  const paidEnergy = shielded.match?.hand?.resources.indexOf('Energy') ?? -1;
  assert.ok(paidEnergy >= 0);
  defender.send({ type: 'build', structure: 'Ablative Plating', location: 0, resources: [paidEnergy], credits: 4 });
  await defender.next('state', (state) =>
    state.match?.players.find((player) => player.id === defenderId)?.buildLocations[0] === 'Ablative Plating');
  defender.send({ type: 'end-turn' });
  const waiting = await attacker.next('state', (state) => !!state.match?.defenseChoice);
  assert.deepEqual(waiting.match?.defenseChoice, { attacker: attackerId, target: defenderId, options: [0, 'shield'] });
  assert.equal(waiting.match?.players.find((player) => player.id === defenderId)?.life, 3);
  assert.equal(waiting.match?.turnStarted, false);
  defender.send({ type: 'choose-defense', defense: 0 });
  assert.match((await defender.next('error')).message ?? '', /choice/i);
  const returning = await reconnect(0);
  const reconnected = await returning.next('state', (state) => !!state.match?.defenseChoice);
  assert.deepEqual(reconnected.match?.defenseChoice, waiting.match?.defenseChoice);
  returning.send({ type: 'choose-defense', defense: 2 });
  assert.match((await returning.next('error')).message ?? '', /active Defense/i);
  const recovered = await restart();
  const restored = recovered.restored[0];
  const replayed = await restored.next('state', (state) => !!state.match?.defenseChoice);
  assert.deepEqual(replayed.match?.defenseChoice, waiting.match?.defenseChoice);
  restored.send({ type: 'choose-defense', defense: 'shield' });
  const impact = await restored.next('state', (state) =>
    state.match?.currentTurn === attackerId && state.match.turnStarted && !state.match.defenseChoice);
  assert.equal(impact.match?.players.find((player) => player.id === defenderId)?.life, 1);
  assert.equal(impact.match?.hand?.resources.length, (launched.match?.hand?.resources.length ?? 0) + 1);
  assert.equal(rolls, 2);
});
