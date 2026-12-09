import { once } from 'node:events';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startHost } from '../src/host.js';

type PlayerState = {
  id: string;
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
  message?: string;
  seat?: { id: string; name: string };
  phase?: string;
  planet?: string;
  structure?: string;
  location?: number;
  resources?: number[];
  credits?: number;
  index?: number;
  target?: string;
  targetLocation?: number;
  seats?: { id: string; name: string }[];
  weaponLocation?: number;
  match?: {
    stage: string;
    order: string[];
    choosing: string | null;
    currentTurn: string | null;
    mainActionTaken: boolean;
    powerPlayed: boolean;
    winner: string | null;
    players: PlayerState[];
    hand?: { resources: string[]; credits: number };
    supply: { name: string; available: number }[];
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
) {
  const host = await startHost({ port: 0, host: '127.0.0.1', randomIndex });
  const sockets: WebSocket[] = [];
  after(async () => {
    sockets.forEach((socket) => socket.terminate());
    await host.close();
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
      async next(type: string, predicate: (message: Message) => boolean = () => true): Promise<Message> {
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
  const hostWelcome = await control.next('host');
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
    await player.next('identity');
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
  const planets = ['Endor', 'Hermes', 'Arak', 'Gem'];
  for (let index = 0; index < order.length; index++) {
    const chooser = playersById.get(order[index]);
    assert.ok(chooser);
    chooser.send({ type: 'choose-planet', planet: planets[index] });
    if (index + 1 < order.length) {
      await players[0].next('state', (state) => state.match?.choosing === order[index + 1]);
    }
  }
  const firstTurn = await players[0].next('state', (state) => state.match?.stage === 'ready');
  return { host, control, players, order, firstTurn };
}

test('Surface damage respects Defense, Shield duration, and Main-action validation', { timeout: 5000 }, async () => {
  const host = await startHost({
    port: 0,
    host: '127.0.0.1',
    randomIndex: scriptedShuffle(
      ['Overcharge', 'Shield', 'Metal', 'Energy', 'Energy', 'Metal', 'Energy'],
      [10, 10, 10, 10, 10, 10, 10],
    ),
  });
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
  assert.equal(firstTurn.match?.currentTurn, firstId);
  const metal = firstTurn.match?.hand?.resources.indexOf('Metal') ?? -1;
  assert.ok(metal >= 0);
  first.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [metal], credits: 3 });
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
  assert.equal(shieldedSurface.match?.supply.find((structure) => structure.name === 'Ablative Plating')?.available, 1);
  first.send({ type: 'end-turn' });
  const secondTurnAgain = await second.next('state', (state) =>
    state.match?.currentTurn === secondId && !state.match.mainActionTaken);
  assert.equal(secondTurnAgain.match?.players.find((player) => player.id === secondId)?.shielded, false);
  second.send({ type: 'draw' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
  second.send({ type: 'end-turn' });
  await first.next('state', (state) => state.match?.currentTurn === firstId && !state.match.mainActionTaken);
  first.send({ type: 'attack', weaponLocation: 0, target: secondId, targetLocation: 0 });
  const destroyed = await first.next('state', (state) =>
    state.match?.currentTurn === firstId && state.match.mainActionTaken &&
    state.match.players.find((player) => player.id === secondId)?.buildLocations[0] === null);
  assert.equal(destroyed.match?.players.find((player) => player.id === secondId)?.life, 3);
  assert.equal(destroyed.match?.supply.find((structure) => structure.name === 'Ablative Plating')?.available, 2);
  first.send({ type: 'end-turn' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken);
  second.send({ type: 'draw' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
  second.send({ type: 'end-turn' });
  const attackingTurn = await first.next('state', (state) =>
    state.match?.currentTurn === firstId && !state.match.mainActionTaken);

  first.send({ type: 'attack', weaponLocation: 0, target: 'not-a-seat' });
  const rejected = await first.next('error');
  assert.match(rejected.message ?? '', /target|living|Planet/i);

  const overcharge = attackingTurn.match?.hand?.resources.indexOf('Overcharge') ?? -1;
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
  const { players, order, firstTurn } = await setupMatch(2, scriptedShuffle(
    ['Breach', 'Energy', 'Energy', 'Energy', 'Crystal', 'Metal', 'Energy'],
    [10, 10, 10, 10, 10, 10, 10],
  ));
  const attacker = players[0];
  const defender = players[1];
  const attackerId = order[0];
  const defenderId = order[1];
  const resources = firstTurn.match?.hand?.resources ?? [];
  const missilePayment = [resources.indexOf('Energy'), resources.indexOf('Crystal'),
    resources.lastIndexOf('Energy')].sort((a, b) => a - b);
  assert.ok(missilePayment.every((index) => index >= 0));
  attacker.send({ type: 'build', structure: 'Attack Missile', location: 0, resources: missilePayment, credits: 10 });
  await attacker.next('state', (state) =>
    state.match?.players.find((player) => player.id === attackerId)?.buildLocations[0] === 'Attack Missile');
  attacker.send({ type: 'end-turn' });
  const defenderTurn = await defender.next('state', (state) =>
    state.match?.currentTurn === defenderId && !state.match.mainActionTaken);
  assert.ok(defenderTurn.match);
  defender.send({ type: 'draw' });
  await defender.next('state', (state) => state.match?.currentTurn === defenderId && state.match.mainActionTaken);
  defender.send({ type: 'end-turn' });
  await attacker.next('state', (state) => state.match?.currentTurn === attackerId && !state.match.mainActionTaken);
  const breach = firstTurn.match?.hand?.resources.indexOf('Breach') ?? -1;
  assert.ok(breach >= 0);
  attacker.send({ type: 'play-power', index: breach });
  await attacker.next('state', (state) => state.match?.currentTurn === attackerId && state.match.powerPlayed);
  attacker.send({ type: 'attack', weaponLocation: 0, target: defenderId });
  const launched = await attacker.next('state', (state) =>
    state.match?.currentTurn === attackerId && state.match.mainActionTaken);
  assert.equal(launched.match?.players.find((player) => player.id === defenderId)?.life, 3);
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
  assert.equal(resolved.match?.supply.find((structure) => structure.name === 'Ablative Plating')?.available, 2);
});

test('launched strikes resolve at an eliminated attacker seat slot', { timeout: 5000 }, async () => {
  const { control, players, order, firstTurn } = await setupMatch(3, scriptedShuffle(
    ['Energy', 'Energy', 'Energy', 'Energy', 'Crystal', 'Metal', 'Crystal', 'Crystal', 'Metal', 'Energy'],
    [10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
    [2, 1],
  ));
  const attacker = players[0];
  const defender = players[1];
  const third = players[2];
  const [attackerId, defenderId, thirdId] = order;
  const resources = firstTurn.match?.hand?.resources ?? [];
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
  defender.send({ type: 'build', structure: 'Ablative Plating', location: 0, resources: [energy], credits: 3 });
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
  control.send({ type: 'forfeit', id: attackerId });
  const forfeited = await defender.next('state', (state) =>
    state.match?.currentTurn === defenderId &&
    state.match.players.find((player) => player.id === attackerId)?.forfeited === true);
  assert.equal(forfeited.match?.supply.find((structure) => structure.name === 'Attack Missile')?.available, 2);
  assert.ok(forfeited.match?.players.find((player) => player.id === attackerId)?.buildLocations.every((site) => site === null));
  defender.send({ type: 'draw' });
  await defender.next('state', (state) => state.match?.currentTurn === defenderId && state.match.mainActionTaken);
  defender.send({ type: 'end-turn' });
  await third.next('state', (state) => state.match?.currentTurn === thirdId && !state.match.mainActionTaken);
  third.send({ type: 'draw' });
  await third.next('state', (state) => state.match?.currentTurn === thirdId && state.match.mainActionTaken);
  third.send({ type: 'end-turn' });
  const attackerSlot = await defender.next('state', (state) =>
    state.match?.currentTurn === defenderId && !state.match.mainActionTaken &&
    state.match.players.find((player) => player.id === defenderId)?.life === 1);
  assert.equal(attackerSlot.match?.stage, 'ready');
  assert.equal(attackerSlot.match?.players.find((player) => player.id === attackerId)?.forfeited, true);
});

test('Deflector Array redirects a Planet attack to an adjacent living Player', { timeout: 5000 }, async () => {
  const { players, order, firstTurn } = await setupMatch(3, scriptedShuffle(
    ['Metal', 'Metal', 'Energy', 'Energy', 'Crystal', 'Crystal', 'Crystal', 'Crystal', 'Metal', 'Energy'],
    Array(12).fill(10),
    [2, 1],
  ));
  const attacker = players[0];
  const defender = players[1];
  const third = players[2];
  const [attackerId, defenderId, thirdId] = order;
  const cannonResource = firstTurn.match?.hand?.resources.indexOf('Metal') ?? -1;
  assert.ok(cannonResource >= 0);
  attacker.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [cannonResource], credits: 3 });
  await attacker.next('state', (state) =>
    state.match?.players.find((player) => player.id === attackerId)?.buildLocations[0] === 'Pulse Cannon');
  attacker.send({ type: 'end-turn' });
  const defenderTurn = await defender.next('state', (state) =>
    state.match?.currentTurn === defenderId && !state.match.mainActionTaken);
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
  assert.equal(redirected.match?.players.find((player) => player.id === defenderId)?.buildLocations[0], null);
  assert.equal(redirected.match?.supply.find((structure) => structure.name === 'Deflector Array')?.available, 2);
});

test('a delayed strike fizzles when its locked target is eliminated before impact', { timeout: 5000 }, async () => {
  const { control, players, order, firstTurn } = await setupMatch(3, scriptedShuffle(
    ['Energy', 'Energy', 'Energy', 'Energy', 'Crystal', 'Metal', 'Crystal', 'Crystal', 'Metal', 'Energy'],
    Array(12).fill(10),
    [2, 1],
  ));
  const attacker = players[0];
  const defender = players[1];
  const third = players[2];
  const [attackerId, defenderId, thirdId] = order;
  const resources = firstTurn.match?.hand?.resources ?? [];
  const missilePayment = [resources.indexOf('Energy'), resources.lastIndexOf('Energy'), resources.indexOf('Crystal')]
    .sort((a, b) => a - b);
  assert.ok(missilePayment.every((index) => index >= 0));
  attacker.send({ type: 'build', structure: 'Attack Missile', location: 0, resources: missilePayment, credits: 10 });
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
  players[1].send({ type: 'forfeit' });
  const result = await players[0].next('state', (state) =>
    state.match?.stage === 'finished' && state.match.players.find((player) => player.id === order[1])?.forfeited === true);
  assert.equal(result.match?.winner, order[0]);
  assert.equal(result.match?.players.find((player) => player.id === order[1])?.life, 0);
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
  attacker.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [metal], credits: 3 });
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
