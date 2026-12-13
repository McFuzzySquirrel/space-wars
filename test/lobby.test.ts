import { once } from 'node:events';
import { randomInt } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  planet?: string;
  index?: number;
  structure?: string;
  location?: number;
  resources?: number[] | string[];
  credits?: number;
  to?: string;
  offer?: { resources: string[]; credits: number; structure?: { location: number; destination: number } };
  request?: { resources: string[]; credits: number; structure?: { location: number; destination: number } };
  tradeId?: string;
  match?: {
    stage: string;
    order: string[];
    choosing: string | null;
    currentTurn: string | null;
    turnStarted: boolean;
    mainActionTaken: boolean;
    surveyCandidates?: string[];
    powerPlayed?: boolean;
    trades?: { id: string; from: string; to: string }[];
    paused: boolean;
    winner: string | null;
    players: { id: string; planet: string | null; life: number | null; locations: number; buildLocations: (string | null)[] }[];
    hand?: { resources: string[]; credits: number };
    supply: { name: string; available: number }[];
  };
};

async function setup(randomIndex?: (upper: number) => number) {
  const saveDir = mkdtempSync(join(tmpdir(), 'space-wars-test-'));
  const host = await startHost({ port: 0, host: '127.0.0.1', randomIndex, saveDir });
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
      socket,
      send: (message: Message) => socket.send(JSON.stringify(message)),
      clearStates: () => { for (let i = queue.length - 1; i >= 0; i--) if (queue[i].type === 'state') queue.splice(i, 1); },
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
  return { host, connect };
}

function scriptedShuffle(resourceDraws: string[], creditDraws: number[]): (upper: number) => number {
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
  const choices = [1, ...script(resources, resourceDraws), ...script(credits, creditDraws)];
  return (upper) => choices.shift() ?? upper - 1;
}

for (const [structure, resources] of [
  ['Credit Foundry', ['Crystal', 'Energy']],
  ['Mine', ['Metal', 'Energy']],
] as const) {
  test(`two ${structure} copies stack their Turn-start draws`, { timeout: 5000 }, async () => {
    const draws = [resources[0], 'Metal', resources[1], 'Metal', resources[0], 'Metal', resources[1]];
    const { host, connect } = await setup(scriptedShuffle(draws, Array(12).fill(10)));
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
    control.send({ type: 'approve', id: request.id });
    await second.next('identity');
    control.send({ type: 'start' });
    const started = await first.next('state', (state) => state.match?.stage === 'selection');
    assert.equal(started.match?.order[0], welcome.seat.id);
    first.send({ type: 'choose-planet', planet: 'Endor' });
    await second.next('state', (state) => state.match?.choosing === started.match?.order[1]);
    second.send({ type: 'choose-planet', planet: 'Hermes' });
    let turn = await first.next('state', (state) => state.match?.stage === 'ready');
    const requiredResources = new Map<string, number>();
    for (const card of resources) requiredResources.set(card, (requiredResources.get(card) ?? 0) + 2);
    while ((turn.match?.hand?.credits ?? 0) < 40 ||
      [...requiredResources].some(([resource, count]) =>
        (turn.match?.hand?.resources.filter((card) => card === resource).length ?? 0) < count)) {
      let exchangeIndex = -1;
      for (const [index, card] of (turn.match?.hand?.resources ?? []).entries()) {
        if (!['Metal', 'Energy', 'Crystal'].includes(card)) continue;
        const required = requiredResources.get(card) ?? 0;
        const inHand = turn.match?.hand?.resources.filter((resource) => resource === card).length ?? 0;
        if (inHand > required) {
          exchangeIndex = index;
          break;
        }
      }
      if (exchangeIndex >= 0) first.send({ type: 'exchange', index: exchangeIndex });
      else first.send({ type: 'draw' });
      await first.next('state', (state) => state.match?.currentTurn === started.match?.order[0] && !!state.match?.mainActionTaken);
      first.send({ type: 'end-turn' });
      await second.next('state', (state) => state.match?.currentTurn === started.match?.order[1] && !state.match?.mainActionTaken);
      second.send({ type: 'draw' });
      await second.next('state', (state) => state.match?.currentTurn === started.match?.order[1] && !!state.match?.mainActionTaken);
      second.send({ type: 'end-turn' });
      first.clearStates();
      turn = await first.next('state', (state) =>
        state.match?.currentTurn === started.match?.order[0] && !state.match?.mainActionTaken);
    }
    for (let site = 0; site < 2; site++) {
      const hand = turn.match?.hand;
      assert.ok(hand);
      const payment = resources.map((card) => hand.resources.indexOf(card));
      if (site === 0) {
        first.send({ type: 'build', structure, location: site, resources: [0, 2], credits: 20 });
        assert.match((await first.next('error')).message ?? '', /resource/i);
        first.send({ type: 'build', structure, location: site, resources: payment, credits: 10 });
        assert.match((await first.next('error')).message ?? '', /credit/i);
        first.send({ type: 'build', structure, location: site, resources: payment, credits: hand.credits + 1 });
        assert.match((await first.next('error')).message ?? '', /credit/i);
      }
      first.send({ type: 'build', structure, location: site, resources: payment, credits: 20 });
      const built = await first.next('state', (state) => state.match?.players.find((player) => player.id === welcome.seat?.id)?.buildLocations[site] === structure);
      first.send({ type: 'end-turn' });
      await second.next('state', (state) => state.match?.currentTurn === started.match?.order[1] && !state.match?.mainActionTaken);
      second.send({ type: 'draw' });
      await second.next('state', (state) => state.match?.currentTurn === started.match?.order[1] && !!state.match?.mainActionTaken);
      second.send({ type: 'end-turn' });
      turn = await first.next('state', (state) => state.match?.currentTurn === welcome.seat?.id &&
        !!state.match?.turnStarted && !state.match?.mainActionTaken &&
        state.match?.players.find((player) => player.id === welcome.seat?.id)?.buildLocations[site] === structure);
      assert.equal(turn.match?.hand?.credits,
        (built.match?.hand?.credits ?? 0) + 2 + (structure === 'Credit Foundry' ? 10 * (site + 1) : 0));
      assert.equal(turn.match?.hand?.resources.length,
        (built.match?.hand?.resources.length ?? 0) + 1 + (structure === 'Mine' ? site + 1 : 0));
    }
  });
}

test('duplicate Survey Arrays add a candidate without exposing the choice to others', { timeout: 5000 }, async () => {
  const { host, connect } = await setup(scriptedShuffle(
    ['Crystal', 'Metal', 'Crystal', 'Metal', 'Energy', 'Metal', 'Energy'], [10, 1, 10, 1, 10]));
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
  control.send({ type: 'approve', id: request.id });
  await second.next('identity');
  control.send({ type: 'start' });
  const started = await first.next('state', (state) => state.match?.stage === 'selection');
  assert.equal(started.match?.order[0], welcome.seat.id);
  first.send({ type: 'choose-planet', planet: 'Endor' });
  await second.next('state', (state) => state.match?.choosing === started.match?.order[1]);
  second.send({ type: 'choose-planet', planet: 'Hermes' });
  let turn = await first.next('state', (state) => state.match?.stage === 'ready');
  for (let site = 0; site < 2; site++) {
    const crystal = turn.match?.hand?.resources.indexOf('Crystal') ?? -1;
    assert.ok(crystal >= 0);
    first.send({ type: 'build', structure: 'Survey Array', location: site, resources: [crystal], credits: 4 });
    await first.next('state', (state) => state.match?.players.find((p) => p.id === welcome.seat?.id)?.buildLocations[site] === 'Survey Array');
    first.send({ type: 'end-turn' });
    await second.next('state', (state) => state.match?.currentTurn === started.match?.order[1] && !state.match?.mainActionTaken);
    second.send({ type: 'draw' });
    await second.next('state', (state) => state.match?.currentTurn === started.match?.order[1] && !!state.match?.mainActionTaken);
    second.send({ type: 'end-turn' });
    const survey = await first.next('state', (state) => state.match?.currentTurn === welcome.seat?.id &&
      state.match?.surveyCandidates?.length === site + 2);
    const publicView = await second.next('state', (state) => state.match?.currentTurn === welcome.seat?.id &&
      state.match?.players.find((p) => p.id === welcome.seat?.id)?.buildLocations[site] === 'Survey Array');
    assert.equal(publicView.match?.surveyCandidates, undefined);
    first.send({ type: 'choose-survey', index: 0 });
    turn = await first.next('state', (state) => state.match?.currentTurn === welcome.seat?.id &&
      state.match?.surveyCandidates?.length === 0 && state.match?.hand?.resources.length === (survey.match?.hand?.resources.length ?? 0) + 1);
  }
});

test('Mine draws after Survey Array returns the unchosen card to the deck', { timeout: 5000 }, async () => {
  const { host, connect } = await setup(scriptedShuffle(
    ['Crystal', 'Metal', 'Metal', 'Metal', 'Energy', 'Metal', 'Energy', 'Metal', 'Metal', 'Metal', 'Crystal', 'Metal', 'Energy', 'Crystal'],
    [10, 1, 10, 1, 10, 1, 10, 10, 10]));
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
  control.send({ type: 'approve', id: request.id });
  await second.next('identity');
  control.send({ type: 'start' });
  const started = await first.next('state', (state) => state.match?.stage === 'selection');
  first.send({ type: 'choose-planet', planet: 'Endor' });
  await second.next('state', (state) => state.match?.choosing === started.match?.order[1]);
  second.send({ type: 'choose-planet', planet: 'Arak' });
  let turn = await first.next('state', (state) => state.match?.stage === 'ready');
  while ((turn.match?.hand?.credits ?? 0) < 25) {
    const hand = turn.match?.hand;
    assert.ok(hand);
    const resourceCounts = hand.resources.reduce<Record<string, number>>((counts, card) => {
      counts[card] = (counts[card] ?? 0) + 1;
      return counts;
    }, {});
    const spareResource = hand.resources.findIndex((card) =>
      (resourceCounts[card] ?? 0) > (['Crystal', 'Metal', 'Energy'].includes(card) ? 1 : 0));
    if (spareResource >= 0) first.send({ type: 'exchange', index: spareResource });
    else first.send({ type: 'draw' });
    await first.next('state', (state) => state.match?.currentTurn === welcome.seat?.id && !!state.match?.mainActionTaken);
    first.send({ type: 'end-turn' });
    await second.next('state', (state) => state.match?.currentTurn === started.match?.order[1] && !state.match?.mainActionTaken);
    second.send({ type: 'draw' });
    await second.next('state', (state) => state.match?.currentTurn === started.match?.order[1] && !!state.match?.mainActionTaken);
    second.send({ type: 'end-turn' });
    turn = await first.next('state', (state) => state.match?.currentTurn === welcome.seat?.id && !state.match?.mainActionTaken);
  }
  for (const [site, design, cost, creditCost] of [
    [0, 'Survey Array', ['Crystal'], 4], [1, 'Mine', ['Metal', 'Energy'], 20],
  ] as const) {
    const hand = turn.match?.hand;
    assert.ok(hand);
    first.send({ type: 'build', structure: design, location: site,
      resources: cost.map((card) => hand.resources.indexOf(card)), credits: creditCost });
    await first.next('state', (state) => state.match?.players.find((p) => p.id === welcome.seat?.id)?.buildLocations[site] === design);
    first.send({ type: 'end-turn' });
    await second.next('state', (state) => state.match?.currentTurn === started.match?.order[1] && !state.match?.mainActionTaken);
    second.send({ type: 'draw' });
    await second.next('state', (state) => state.match?.currentTurn === started.match?.order[1] && !!state.match?.mainActionTaken);
    second.send({ type: 'end-turn' });
    const survey = await first.next('state', (state) => state.match?.currentTurn === welcome.seat?.id &&
      state.match?.surveyCandidates?.length === 2 &&
      state.match?.players.find((p) => p.id === welcome.seat?.id)?.buildLocations[site] === design);
    const candidates = survey.match?.surveyCandidates ?? [];
    assert.equal(candidates.length, 2);
    first.clearStates();
    first.send({ type: 'choose-survey', index: 0 });
    turn = await first.next('state', (state) => state.match?.currentTurn === welcome.seat?.id && state.match?.surveyCandidates?.length === 0);
    const added = turn.match?.hand?.resources.slice(survey.match?.hand?.resources.length);
    assert.ok(added?.includes(candidates[0]));
    assert.equal(added?.length, site === 0 ? 1 : 2);
  }
});

test('Supply Cache is played at most once per Turn and immediately draws a card', { timeout: 5000 }, async () => {
  const { host, connect } = await setup((upper) => upper === 76 ? 60 : upper - 1);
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
  control.send({ type: 'approve', id: request.id });
  await second.next('identity');
  control.send({ type: 'start' });
  const started = await first.next('state', (state) => state.match?.stage === 'selection');
  assert.equal(started.match?.order[0], welcome.seat.id);
  first.send({ type: 'choose-planet', planet: 'Endor' });
  await second.next('state', (state) => state.match?.choosing === started.match?.order[1]);
  second.send({ type: 'choose-planet', planet: 'Hermes' });
  const ready = await first.next('state', (state) => state.match?.stage === 'ready');
  const index = ready.match?.hand?.resources.indexOf('Supply Cache') ?? -1;
  assert.ok(index >= 0);
  second.send({ type: 'play-power', index: 0 });
  assert.match((await second.next('error')).message ?? '', /turn/i);
  first.send({ type: 'play-power', index });
  const played = await first.next('state', (state) => state.match?.powerPlayed === true);
  assert.equal(played.match?.hand?.resources.length, ready.match?.hand?.resources.length);
  assert.equal(played.match?.mainActionTaken, false);
  first.send({ type: 'play-power', index: 0 });
  assert.match((await first.next('error')).message ?? '', /power/i);
});

test('credit ledger pays an exact build cost and returns exact Salvage value', { timeout: 5000 }, async () => {
  const { host, connect } = await setup(scriptedShuffle(
    ['Metal', 'Energy', 'Metal', 'Energy', 'Metal', 'Energy', 'Metal'],
    [10, 1, 10, 1, 10, 1, 10, 10]));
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
  control.send({ type: 'approve', id: request.id });
  await second.next('identity');
  control.send({ type: 'start' });
  const started = await first.next('state', (state) => state.match?.stage === 'selection');
  assert.ok(started.match);
  const [firstId, secondId] = started.match.order;
  assert.equal(firstId, welcome.seat.id);
  first.send({ type: 'choose-planet', planet: 'Endor' });
  await second.next('state', (state) => state.match?.choosing === secondId);
  second.send({ type: 'choose-planet', planet: 'Hermes' });
  const ready = await first.next('state', (state) => state.match?.stage === 'ready');
  assert.equal(ready.match?.hand?.credits, 7);
  first.send({ type: 'attack' });
  assert.match((await first.next('error')).message ?? '', /installed weapon/i);
  const metal = ready.match?.hand?.resources.indexOf('Metal');
  assert.notEqual(metal, undefined);
  first.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [metal!], credits: 4 });
  const built = await first.next('state', (state) => state.match?.players.find((player) => player.id === firstId)?.buildLocations[0] === 'Pulse Cannon');
  assert.equal(built.match?.hand?.credits, 3);
  first.send({ type: 'end-turn' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken);
  second.send({ type: 'draw' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
  second.send({ type: 'end-turn' });
  const next = await first.next('state', (state) => state.match?.currentTurn === firstId && !state.match.mainActionTaken &&
    state.match.players.find((player) => player.id === firstId)?.buildLocations[0] === 'Pulse Cannon');
  assert.equal(next.match?.hand?.credits, 5);
  first.send({ type: 'salvage', location: 0, resources: [] });
  const salvaged = await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.mainActionTaken &&
    state.match.players.find((player) => player.id === firstId)?.buildLocations[0] === null);
  assert.equal(salvaged.match?.hand?.credits, 6);
  assert.deepEqual(salvaged.match?.hand?.resources, next.match?.hand?.resources);
  assert.equal(salvaged.match?.supply.find((item) => item.name === 'Pulse Cannon')?.available, 2);
});

test('Structure trades carry Resource escrow and transfer exact credit amounts', { timeout: 5000 }, async () => {
  const { host, connect } = await setup(scriptedShuffle(
    ['Energy', 'Metal', 'Energy', 'Metal', 'Crystal', 'Metal', 'Metal', 'Metal', 'Metal', 'Metal'],
    [10, 1, 10, 1, 10, 1, 10, 10, 10]));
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
  control.send({ type: 'approve', id: request.id });
  await second.next('identity');
  control.send({ type: 'start' });
  const started = await first.next('state', (state) => state.match?.stage === 'selection');
  assert.ok(started.match);
  const [firstId, secondId] = started.match.order;
  assert.equal(firstId, welcome.seat.id);
  first.send({ type: 'choose-planet', planet: 'Endor' });
  await second.next('state', (state) => state.match?.choosing === secondId);
  second.send({ type: 'choose-planet', planet: 'Hermes' });
  let turn = await first.next('state', (state) => state.match?.stage === 'ready');
  assert.deepEqual(turn.match?.hand?.resources.slice(0, 3), ['Energy', 'Energy', 'Crystal']);
  while ((turn.match?.hand?.credits ?? 0) < 13) {
    const remaining = { Energy: 2, Crystal: 1 };
    let exchangeIndex = -1;
    for (const [index, card] of (turn.match?.hand?.resources ?? []).entries()) {
      if (card === 'Energy' && remaining.Energy > 0) remaining.Energy--;
      else if (card === 'Crystal' && remaining.Crystal > 0) remaining.Crystal--;
      else if (['Metal', 'Energy', 'Crystal'].includes(card)) {
        exchangeIndex = index;
        break;
      }
    }
    if (exchangeIndex >= 0) first.send({ type: 'exchange', index: exchangeIndex });
    else first.send({ type: 'draw' });
    await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.mainActionTaken);
    first.send({ type: 'end-turn' });
    await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken);
    second.send({ type: 'draw' });
    await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
    second.send({ type: 'end-turn' });
    first.clearStates();
    turn = await first.next('state', (state) => state.match?.currentTurn === firstId && !state.match.mainActionTaken);
  }
  const resources = turn.match?.hand?.resources ?? [];
  const payment = [resources.indexOf('Energy'), resources.indexOf('Crystal'), resources.lastIndexOf('Energy')]
    .sort((a, b) => a - b);
  assert.ok(payment.every((index) => index >= 0));
  first.send({ type: 'build', structure: 'Attack Missile', location: 0, resources: payment, credits: 13 });
  await first.next('state', (state) => state.match?.players.find((p) => p.id === firstId)?.buildLocations[0] === 'Attack Missile');
  first.send({ type: 'end-turn' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken);
  second.send({ type: 'draw' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
  second.send({ type: 'end-turn' });
  turn = await first.next('state', (state) => state.match?.currentTurn === firstId && !state.match.mainActionTaken &&
    state.match.players.find((p) => p.id === firstId)?.buildLocations[0] === 'Attack Missile');
  first.send({ type: 'offer-trade', to: secondId,
    offer: { resources: [], credits: 7, structure: { location: 0, destination: 0 } },
    request: { resources: [], credits: 1 } });
  const pending = await second.next('state', (state) => (state.match?.trades?.length ?? 0) > 0);
  assert.ok(pending.match?.hand);
  const proposal = pending.match.trades?.[0];
  assert.ok(proposal);
  second.send({ type: 'accept-trade', tradeId: proposal.id });
  const transferred = await first.next('state', (state) => state.match?.players.find((p) => p.id === secondId)?.buildLocations[0] === 'Attack Missile');
  assert.equal(transferred.match?.hand?.credits, (turn.match?.hand?.credits ?? 0) - 6);
  const accepted = await second.next('state', (state) => state.match?.players.find((p) => p.id === secondId)?.buildLocations[0] === 'Attack Missile');
  assert.equal(accepted.match?.hand?.credits, pending.match.hand.credits + 6);
  first.send({ type: 'end-turn' });
  const recipientTurn = await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken &&
    state.match.players.find((p) => p.id === secondId)?.buildLocations[0] === 'Attack Missile');
  assert.ok(recipientTurn.match?.hand);
  second.send({ type: 'salvage', location: 0, resources: ['Metal'] });
  assert.match((await second.next('error')).message ?? '', /refund/i);
  second.send({ type: 'salvage', location: 0, resources: ['Crystal'] });
  const salvaged = await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken &&
    state.match.players.find((p) => p.id === secondId)?.buildLocations[0] === null);
  assert.equal(salvaged.match?.hand?.credits, recipientTurn.match.hand.credits + 5);
  assert.deepEqual(salvaged.match?.hand?.resources, [...recipientTurn.match.hand.resources, 'Crystal']);
  assert.equal(salvaged.match?.supply.find((item) => item.name === 'Attack Missile')?.available, 2);
});

test('Recycling Centres stack on Salvage without exceeding the original Resource payment', { timeout: 5000 }, async () => {
  const { host, connect } = await setup(scriptedShuffle(
    ['Metal', 'Metal', 'Metal', 'Metal', 'Crystal', 'Metal', 'Metal', 'Metal', 'Metal', 'Metal',
      'Crystal', 'Energy', 'Metal', 'Metal', 'Energy', 'Crystal', ...Array(9).fill('Metal')],
    [10, 1, 10, 1, 10, 1, 10, 10, 10, 10, 10, 10, 10, 10, 10]));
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
  control.send({ type: 'approve', id: request.id });
  await second.next('identity');
  control.send({ type: 'start' });
  const started = await first.next('state', (state) => state.match?.stage === 'selection');
  assert.ok(started.match);
  const [firstId, secondId] = started.match.order;
  assert.equal(firstId, welcome.seat.id);
  first.send({ type: 'choose-planet', planet: 'Endor' });
  await second.next('state', (state) => state.match?.choosing === secondId);
  second.send({ type: 'choose-planet', planet: 'Arak' });
  let turn = await first.next('state', (state) => state.match?.stage === 'ready');
  async function nextTurn(): Promise<Message> {
    first.send({ type: 'end-turn' });
    await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken);
    second.send({ type: 'draw' });
    await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
    first.clearStates();
    second.send({ type: 'end-turn' });
    return first.next('state', (state) => state.match?.currentTurn === firstId && !state.match.mainActionTaken);
  }
  const requiredResources = new Map<string, number>([['Metal', 4], ['Crystal', 3], ['Energy', 2]]);
  while ((turn.match?.hand?.credits ?? 0) < 39 ||
    [...requiredResources].some(([resource, count]) =>
      (turn.match?.hand?.resources.filter((card) => card === resource).length ?? 0) < count)) {
    let exchangeIndex = -1;
    for (const [index, card] of (turn.match?.hand?.resources ?? []).entries()) {
      if (!['Metal', 'Energy', 'Crystal'].includes(card)) continue;
      const required = requiredResources.get(card) ?? 0;
      const inHand = turn.match?.hand?.resources.filter((resource) => resource === card).length ?? 0;
      if (inHand <= required) continue;
      else {
        exchangeIndex = index;
        break;
      }
    }
    if (exchangeIndex >= 0) first.send({ type: 'exchange', index: exchangeIndex });
    else first.send({ type: 'draw' });
    await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.mainActionTaken);
    turn = await nextTurn();
  }
  for (const [site, design, cost, credits] of [
    [0, 'Recycling Centre', ['Metal', 'Metal', 'Crystal'], 13],
    [1, 'Recycling Centre', ['Metal', 'Metal', 'Crystal'], 13],
    [2, 'Attack Missile', ['Energy', 'Energy', 'Crystal'], 13],
  ] as const) {
    const hand = turn.match?.hand;
    assert.ok(hand);
    const remaining = [...hand.resources];
    const payment = cost.map((card) => {
      const index = remaining.indexOf(card);
      assert.ok(index >= 0);
      remaining[index] = '';
      return index;
    });
    first.send({ type: 'build', structure: design, location: site, resources: payment, credits });
    await first.next('state', (state) => state.match?.players.find((p) => p.id === firstId)?.buildLocations[site] === design);
    turn = await nextTurn();
  }
  const before = turn.match?.hand;
  assert.ok(before);
  first.send({ type: 'salvage', location: 2, resources: ['Energy', 'Energy', 'Energy'] });
  assert.match((await first.next('error')).message ?? '', /refund/i);
  first.send({ type: 'salvage', location: 2, resources: ['Energy', 'Energy', 'Crystal'] });
  const salvaged = await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.mainActionTaken &&
    state.match.players.find((p) => p.id === firstId)?.buildLocations[2] === null);
  assert.deepEqual(salvaged.match?.hand?.resources, [...before.resources, 'Energy', 'Energy', 'Crystal']);
  assert.equal(salvaged.match?.hand?.credits, before.credits + 5);
  turn = await nextTurn();
  let metal = turn.match?.hand?.resources.indexOf('Metal') ?? -1;
  while (metal < 0) {
    first.send({ type: 'draw' });
    await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.mainActionTaken);
    turn = await nextTurn();
    metal = turn.match?.hand?.resources.indexOf('Metal') ?? -1;
  }
  assert.ok(metal >= 0);
  first.send({ type: 'build', structure: 'Pulse Cannon', location: 2, resources: [metal], credits: 4 });
  await first.next('state', (state) => state.match?.players.find((p) => p.id === firstId)?.buildLocations[2] === 'Pulse Cannon');
  turn = await nextTurn();
  const beforeSmall = turn.match?.hand;
  assert.ok(beforeSmall);
  first.send({ type: 'salvage', location: 2, resources: ['Metal', 'Metal'] });
  assert.match((await first.next('error')).message ?? '', /refund/i);
  first.send({ type: 'salvage', location: 2, resources: ['Metal'] });
  const capped = await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.mainActionTaken &&
    state.match.players.find((p) => p.id === firstId)?.buildLocations[2] === null);
  assert.deepEqual(capped.match?.hand?.resources, [...beforeSmall.resources, 'Metal']);
  assert.equal(capped.match?.hand?.credits, beforeSmall.credits + 1);
});

test('an exhausted Resource/Power deck skips draws and reshuffles discards', { timeout: 10000 }, async () => {
  const { host, connect } = await setup((upper) => upper - 1);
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
  control.send({ type: 'approve', id: request.id });
  await second.next('identity');
  control.send({ type: 'start' });
  const started = await first.next('state', (state) => state.match?.stage === 'selection');
  assert.ok(started.match);
  const [firstId, secondId] = started.match.order;
  assert.equal(firstId, welcome.seat.id);
  first.send({ type: 'choose-planet', planet: 'Endor' });
  await second.next('state', (state) => state.match?.choosing === secondId);
  second.send({ type: 'choose-planet', planet: 'Hermes' });
  await first.next('state', (state) => state.match?.stage === 'ready');
  const finalHands: { resources: string[]; credits: number }[] = [];
  for (let turn = 0; turn < 80; turn++) {
    const active = turn % 2 === 0 ? first : second;
    const next = turn % 2 === 0 ? second : first;
    const currentId = turn % 2 === 0 ? firstId : secondId;
    const nextId = turn % 2 === 0 ? secondId : firstId;
    active.clearStates();
    active.send({ type: 'draw' });
    const acted = await active.next('state', (state) => state.match?.currentTurn === currentId && state.match.mainActionTaken);
    assert.ok(acted.match?.hand);
    finalHands[turn % 2] = acted.match.hand;
    next.clearStates();
    active.send({ type: 'end-turn' });
    await next.next('state', (state) => state.match?.currentTurn === nextId && !state.match.mainActionTaken);
  }
  assert.equal(finalHands[0].resources.length + finalHands[1].resources.length, 76);
  assert.ok(finalHands[0].credits > 36 && finalHands[1].credits > 36);
  const index = finalHands[0].resources.findIndex((card) => ['Metal', 'Energy', 'Crystal'].includes(card));
  assert.ok(index >= 0);
  const discarded = finalHands[0].resources[index];
  first.clearStates();
  first.send({ type: 'exchange', index });
  const exchange = await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.mainActionTaken);
  assert.ok((exchange.match?.hand?.credits ?? 0) > finalHands[0].credits);
  second.clearStates();
  first.send({ type: 'end-turn' });
  const reshuffled = await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken);
  assert.equal(reshuffled.match?.hand?.resources.length, finalHands[1].resources.length + 1);
  assert.equal(reshuffled.match?.hand?.resources.at(-1), discarded);
  const secondHand = reshuffled.match?.hand;
  assert.ok(secondHand);
  const metal = secondHand.resources.indexOf('Metal');
  assert.ok(metal >= 0);
  second.send({ type: 'build', structure: 'Pulse Cannon', location: 0, resources: [metal], credits: 3 });
  const built = await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
  first.clearStates();
  second.send({ type: 'end-turn' });
  const empty = await first.next('state', (state) => state.match?.currentTurn === firstId && !state.match.mainActionTaken);
  assert.equal(empty.match?.hand?.resources.length, exchange.match?.hand?.resources.length);
  first.send({ type: 'draw' });
  await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.mainActionTaken);
  second.clearStates();
  first.send({ type: 'end-turn' });
  const beforeSalvage = await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken);
  assert.equal(beforeSalvage.match?.hand?.resources.length, built.match?.hand?.resources.length);
  second.send({ type: 'salvage', location: 0, resources: [] });
  await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken &&
    state.match.players.find((p) => p.id === secondId)?.buildLocations[0] === null);
  first.clearStates();
  second.send({ type: 'end-turn' });
  const afterSalvage = await first.next('state', (state) => state.match?.currentTurn === firstId && !state.match.mainActionTaken);
  assert.equal(afterSalvage.match?.hand?.resources.length, (empty.match?.hand?.resources.length ?? 0) + 1);
  assert.equal(afterSalvage.match?.hand?.resources.at(-1), 'Metal');
});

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

test('leaving the Lobby releases only the connected player Seat and invalidates its code', { timeout: 5000 }, async () => {
  const { host, connect } = await setup();
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  await control.next('host');
  const guest = await connect();
  guest.send({ type: 'request', name: 'Alice' });
  control.send({ type: 'approve', id: (await guest.next('requested')).id });
  const identity = await guest.next('identity');
  const outsider = await connect();
  outsider.send({ type: 'leave-seat' });
  assert.match((await outsider.next('error')).message ?? '', /no connected seat/i);
  guest.send({ type: 'leave-seat' });
  await guest.next('seat-left');
  await control.next('state', (state) => state.seats?.length === 1);
  guest.send({ type: 'reclaim', name: 'Alice', code: identity.code });
  assert.match((await guest.next('error')).message ?? '', /invalid/i);
  guest.send({ type: 'request', name: 'Alice' });
  control.send({ type: 'approve', id: (await guest.next('requested')).id });
  assert.notEqual((await guest.next('identity')).code, identity.code);
});

test('leaving a Match keeps the Seat and code, while forfeiting permanently eliminates it', { timeout: 5000 }, async () => {
  const { host, connect } = await setup((upper) => upper - 1);
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  const first = await connect();
  first.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await first.next('identity');
  const second = await connect();
  second.send({ type: 'request', name: 'Alice' });
  control.send({ type: 'approve', id: (await second.next('requested')).id });
  const alice = await second.next('identity');
  control.send({ type: 'start' });
  await first.next('state', (state) => state.match?.stage === 'selection');
  first.send({ type: 'leave-seat' });
  await first.next('seat-left');
  const paused = await second.next('state', (state) => state.match?.stage === 'selection' && state.match.paused);
  assert.equal(paused.seats?.find((seat) => seat.name === 'Host')?.connected, false);
  first.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await first.next('identity');
  second.send({ type: 'forfeit' });
  await second.next('forfeit-complete');
  await first.next('state', (state) => state.match?.stage === 'finished');
  const returning = await connect();
  returning.send({ type: 'reclaim', name: 'Alice', code: alice.code });
  assert.match((await returning.next('error')).message ?? '', /invalid/i);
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

test('only authenticated host control can manage at most four seats and start a connected roster', { timeout: 5000 }, async () => {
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

test('Players choose distinct Planets in the shared randomized order and see only their own opening hands', { timeout: 5000 }, async () => {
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
  const roster = await control.next('state', (state) => state.seats?.some((seat) => seat.name === 'Alice') === true);
  const alice = roster.seats?.find((seat) => seat.name === 'Alice');
  assert.ok(alice && welcome.seat);
  control.send({ type: 'start' });
  const started = await hostPlayer.next('state', (state) => state.match?.stage === 'selection');
  assert.ok(started.match);
  assert.equal(started.match.order.length, 2);
  const byId = new Map([[welcome.seat.id, hostPlayer], [alice.id, player]]);
  const first = byId.get(started.match.order[0]);
  const second = byId.get(started.match.order[1]);
  assert.ok(first && second);
  second.send({ type: 'choose-planet', planet: 'Endor' });
  assert.match((await second.next('error')).message ?? '', /turn/i);
  first.send({ type: 'choose-planet', planet: 'Endor' });
  await second.next('state', (state) => state.match?.choosing === started.match?.order[1]);
  second.send({ type: 'choose-planet', planet: 'Endor' });
  assert.match((await second.next('error')).message ?? '', /available/i);
  second.send({ type: 'choose-planet', planet: 'Hermes' });
  const finished = await second.next('state', (state) => state.match?.stage === 'ready');
  assert.equal(finished.match?.players.find((entry) => entry.planet === 'Endor')?.locations, 5);
  assert.equal(finished.match?.players.find((entry) => entry.planet === 'Hermes')?.locations, 4);
  assert.equal(finished.match?.hand?.resources.length, 3);
  assert.ok((finished.match?.hand?.credits ?? 0) >= 2);
  assert.ok(finished.match?.players.every((entry) => entry.life === 3));
  const firstView = await first.next('state', (state) => state.match?.stage === 'ready');
  const publicView = await control.next('state', (state) => state.match?.stage === 'ready');
  assert.equal(firstView.match?.hand?.resources.length, 4);
  assert.ok((firstView.match?.hand?.credits ?? 0) >= 3);
  assert.equal(firstView.match?.currentTurn, started.match.order[0]);
  assert.equal(publicView.match?.hand, undefined);
  assert.equal(finished.match?.supply.length, 9);
  assert.ok(finished.match?.supply.every((entry) => entry.available === 2));
  assert.ok(finished.match?.players.every((entry) => !('hand' in entry)));
});

test('disconnect pauses Planet selection; reconnect resumes it and a forfeit invalidates the Seat', { timeout: 5000 }, async () => {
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
  const alice = roster.seats?.find((seat) => seat.name === 'Alice');
  assert.ok(alice && welcome.seat);
  control.send({ type: 'start' });
  await hostPlayer.next('state', (state) => state.match?.stage === 'selection');
  player.socket.close();
  await hostPlayer.next('state', (state) => state.match?.paused === true);
  hostPlayer.send({ type: 'choose-planet', planet: 'Gem' });
  assert.match((await hostPlayer.next('error')).message ?? '', /paused/i);
  const returning = await connect();
  returning.send({ type: 'reclaim', name: 'Alice', code: identity.code });
  await returning.next('identity');
  await hostPlayer.next('state', (state) => state.match?.paused === false && state.seats?.some((seat) => seat.id === alice.id && seat.connected) === true);
  returning.socket.close();
  await control.next('state', (state) => state.match?.paused === true && state.seats?.some((seat) => seat.id === alice.id && !seat.connected) === true);
  control.send({ type: 'forfeit', id: alice.id });
  const finished = await hostPlayer.next('state', (state) => state.match?.stage === 'finished');
  assert.equal(finished.match?.winner, welcome.seat.id);
  assert.deepEqual(finished.match?.order, [welcome.seat.id]);
  const outsider = await connect();
  outsider.send({ type: 'reclaim', name: 'Alice', code: identity.code });
  assert.match((await outsider.next('error')).message ?? '', /invalid/i);
});

test('a selected Planet becomes available again if its Player forfeits during setup', { timeout: 5000 }, async () => {
  const { host, connect } = await setup();
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  assert.ok(welcome.seat);
  const hostPlayer = await connect();
  hostPlayer.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await hostPlayer.next('identity');
  const clients = new Map([[welcome.seat.id, hostPlayer]]);
  for (const name of ['Alice', 'Bob']) {
    const player = await connect();
    player.send({ type: 'request', name });
    const request = await player.next('requested');
    control.send({ type: 'approve', id: request.id });
    await player.next('identity');
    const state = await control.next('state', (value) => value.seats?.some((seat) => seat.name === name) === true);
    const seat = state.seats?.find((entry) => entry.name === name);
    assert.ok(seat);
    clients.set(seat.id, player);
  }
  control.send({ type: 'start' });
  const started = await control.next('state', (state) => state.match?.stage === 'selection');
  assert.ok(started.match);
  const [first, second, third] = started.match.order;
  const firstPlayer = clients.get(first);
  const secondPlayer = clients.get(second);
  const thirdPlayer = clients.get(third);
  assert.ok(firstPlayer && secondPlayer && thirdPlayer);
  firstPlayer.send({ type: 'choose-planet', planet: 'Arak' });
  await secondPlayer.next('state', (state) => state.match?.choosing === second);
  control.send({ type: 'forfeit', id: first });
  await secondPlayer.next('state', (state) => state.match?.order.length === 2);
  secondPlayer.send({ type: 'choose-planet', planet: 'Arak' });
  await thirdPlayer.next('state', (state) => state.match?.choosing === third);
  thirdPlayer.send({ type: 'choose-planet', planet: 'Gem' });
  const ready = await secondPlayer.next('state', (state) => state.match?.stage === 'ready');
  assert.deepEqual(ready.match?.order, [second, third]);
  assert.equal(ready.match?.players.find((player) => player.id === second)?.planet, 'Arak');
  assert.equal(ready.match?.hand?.resources.length, 4);
});

test('forfeiting the last unchosen Seat completes setup for the remaining Players', { timeout: 5000 }, async () => {
  const { host, connect } = await setup();
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  assert.ok(welcome.seat);
  const hostPlayer = await connect();
  hostPlayer.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await hostPlayer.next('identity');
  const clients = new Map([[welcome.seat.id, hostPlayer]]);
  for (const name of ['Alice', 'Bob']) {
    const player = await connect();
    player.send({ type: 'request', name });
    const request = await player.next('requested');
    control.send({ type: 'approve', id: request.id });
    await player.next('identity');
    const state = await control.next('state', (value) => value.seats?.some((seat) => seat.name === name) === true);
    const seat = state.seats?.find((entry) => entry.name === name);
    assert.ok(seat);
    clients.set(seat.id, player);
  }
  control.send({ type: 'start' });
  const started = await control.next('state', (state) => state.match?.stage === 'selection');
  assert.ok(started.match);
  const [first, second, third] = started.match.order;
  const firstPlayer = clients.get(first);
  const secondPlayer = clients.get(second);
  assert.ok(firstPlayer && secondPlayer);
  firstPlayer.send({ type: 'choose-planet', planet: 'Hermes' });
  await secondPlayer.next('state', (state) => state.match?.choosing === second);
  secondPlayer.send({ type: 'choose-planet', planet: 'Endor' });
  await control.next('state', (state) => state.match?.choosing === third);
  control.send({ type: 'forfeit', id: third });
  const ready = await firstPlayer.next('state', (state) => state.match?.stage === 'ready');
  assert.deepEqual(ready.match?.order, [first, second]);
  assert.equal(ready.match?.hand?.resources.length, 4);
  assert.ok((ready.match?.hand?.credits ?? 0) >= 3);
});

test('setup completed by forfeiting a Seat waits to start a disconnected first Player’s Turn', { timeout: 5000 }, async () => {
  const { host, connect } = await setup((upper) => upper - 1);
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  assert.ok(welcome.seat);
  const first = await connect();
  first.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await first.next('identity');
  const clients = new Map([[welcome.seat.id, first]]);
  for (const name of ['Alice', 'Bob']) {
    const client = await connect();
    client.send({ type: 'request', name });
    const request = await client.next('requested');
    control.send({ type: 'approve', id: request.id });
    await client.next('identity');
    const roster = await control.next('state', (state) => state.seats?.some((seat) => seat.name === name) === true);
    const seat = roster.seats?.find((entry) => entry.name === name);
    assert.ok(seat);
    clients.set(seat.id, client);
  }
  control.send({ type: 'start' });
  const started = await control.next('state', (state) => state.match?.stage === 'selection');
  assert.ok(started.match);
  const [firstId, secondId, thirdId] = started.match.order;
  assert.equal(firstId, welcome.seat.id);
  const second = clients.get(secondId);
  assert.ok(second);
  first.send({ type: 'choose-planet', planet: 'Endor' });
  await second.next('state', (state) => state.match?.choosing === secondId);
  second.send({ type: 'choose-planet', planet: 'Hermes' });
  await control.next('state', (state) => state.match?.choosing === thirdId);
  first.socket.close();
  await control.next('state', (state) => state.match?.paused === true);
  control.send({ type: 'forfeit', id: thirdId });
  const waiting = await second.next('state', (state) => state.match?.stage === 'ready');
  assert.equal(waiting.match?.currentTurn, firstId);
  assert.equal(waiting.match?.paused, true);
  assert.equal(waiting.match?.turnStarted, false);
  const returning = await connect();
  returning.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await returning.next('identity');
  const resumed = await returning.next('state', (state) => state.match?.stage === 'ready' && !state.match.paused);
  assert.equal(resumed.match?.turnStarted, true);
  assert.equal(resumed.match?.hand?.resources.length, 4);
  assert.ok((resumed.match?.hand?.credits ?? 0) >= 3);
});

test('only the current Player can take one Main action before ending a Turn', { timeout: 5000 }, async () => {
  const { host, connect } = await setup((upper) => upper === 2 ? 1 : randomInt(upper));
  const control = await connect();
  control.send({ type: 'host', token: host.controlToken });
  const welcome = await control.next('host');
  assert.ok(welcome.seat);
  const hostPlayer = await connect();
  hostPlayer.send({ type: 'reclaim', name: 'Host', code: welcome.code });
  await hostPlayer.next('identity');
  const other = await connect();
  other.send({ type: 'request', name: 'Alice' });
  const request = await other.next('requested');
  control.send({ type: 'approve', id: request.id });
  const otherIdentity = await other.next('identity');
  const roster = await control.next('state', (state) => state.seats?.some((seat) => seat.name === 'Alice') === true);
  const alice = roster.seats?.find((seat) => seat.name === 'Alice');
  assert.ok(alice);
  control.send({ type: 'start' });
  const started = await control.next('state', (state) => state.match?.stage === 'selection');
  assert.ok(started.match);
  const clients = new Map([[welcome.seat.id, hostPlayer], [alice.id, other]]);
  const [firstId, secondId] = started.match.order;
  const first = clients.get(firstId);
  const second = clients.get(secondId);
  assert.ok(first && second);
  first.send({ type: 'choose-planet', planet: 'Endor' });
  await second.next('state', (state) => state.match?.choosing === secondId);
  second.send({ type: 'choose-planet', planet: 'Hermes' });
  const ready = await first.next('state', (state) => state.match?.stage === 'ready');
  assert.equal(ready.match?.currentTurn, firstId);
  second.send({ type: 'draw' });
  assert.match((await second.next('error')).message ?? '', /turn/i);
  first.send({ type: 'end-turn' });
  assert.match((await first.next('error')).message ?? '', /action/i);
  first.send({ type: 'draw' });
  const acted = await first.next('state', (state) => state.match?.mainActionTaken === true);
  assert.equal(acted.match?.hand?.resources.length, 5);
  first.send({ type: 'draw' });
  assert.match((await first.next('error')).message ?? '', /action/i);
  first.send({ type: 'end-turn' });
  let next = await second.next('state', (state) => state.match?.currentTurn === secondId);
  assert.equal(next.match?.mainActionTaken, false);
  assert.equal(next.match?.hand?.resources.length, 4);
  second.send({ type: 'exchange', index: 999 });
  assert.match((await second.next('error')).message ?? '', /resource/i);
  while (!next.match?.hand?.resources.some((card) => ['Metal', 'Energy', 'Crystal'].includes(card))) {
    second.send({ type: 'draw' });
    await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
    second.send({ type: 'end-turn' });
    await first.next('state', (state) => state.match?.currentTurn === firstId && !state.match.mainActionTaken);
    first.send({ type: 'draw' });
    await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.mainActionTaken);
    first.send({ type: 'end-turn' });
    next = await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken && (state.match.hand?.resources.length ?? 0) > (next.match?.hand?.resources.length ?? 0));
  }
  const index = next.match?.hand?.resources.findIndex((card) => ['Metal', 'Energy', 'Crystal'].includes(card)) ?? -1;
  const exchangedCard = next.match?.hand?.resources[index];
  second.send({ type: 'exchange', index });
  const exchanged = await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
  assert.equal(exchanged.match?.hand?.resources.length, (next.match?.hand?.resources.length ?? 0) - 1);
  assert.ok((exchanged.match?.hand?.credits ?? 0) > (next.match?.hand?.credits ?? 0));
  assert.deepEqual(exchanged.match?.hand?.resources, next.match?.hand?.resources.filter((_, i) => i !== index));
  assert.ok(exchangedCard);
  second.send({ type: 'end-turn' });
  let firstTurn = await first.next('state', (state) => state.match?.currentTurn === firstId && !state.match.mainActionTaken);
  let choice: { structure: string; index: number } | undefined;
  for (let turn = 0; turn < 40; turn++) {
    const hand = firstTurn.match?.hand;
    assert.ok(hand);
    for (const [resource, structure] of [['Crystal', 'Survey Array']]) {
      const cardIndex = hand.resources.indexOf(resource);
      if (cardIndex >= 0 && hand.credits >= 4) {
        choice = { structure, index: cardIndex };
        break;
      }
    }
    if (choice) break;
    first.send({ type: 'draw' });
    await first.next('state', (state) => state.match?.currentTurn === firstId && state.match.mainActionTaken);
    first.send({ type: 'end-turn' });
    await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken);
    second.send({ type: 'draw' });
    await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
    second.send({ type: 'end-turn' });
    firstTurn = await first.next('state', (state) => state.match?.currentTurn === firstId && !state.match.mainActionTaken &&
      (state.match.hand?.resources.length ?? 0) > (firstTurn.match?.hand?.resources.length ?? 0));
  }
  assert.ok(choice);
  first.send({ type: 'build', structure: choice.structure, location: 0, resources: [], credits: 0 });
  assert.match((await first.next('error')).message ?? '', /resource/i);
  const creditPayment = firstTurn.match?.hand?.credits;
  first.send({ type: 'build', structure: choice.structure, location: 0, resources: [choice.index], credits: creditPayment });
  const built = await first.next('state', (state) => state.match?.players.find((p) => p.id === firstId)?.buildLocations[0] === choice?.structure);
  assert.equal(built.match?.mainActionTaken, true);
  assert.equal(built.match?.hand?.credits, 0);
  assert.equal(built.match?.supply.find((item) => item.name === choice?.structure)?.available, 1);
  const offered = built.match?.hand?.resources[0];
  assert.ok(offered);
  control.clearStates();
  first.send({ type: 'offer-trade', to: secondId, offer: { resources: [offered], credits: 0 }, request: { resources: [], credits: 0 } });
  const pending = await second.next('state', (state) => (state.match?.trades?.length ?? 0) > 0);
  const publicTrade = await control.next('state');
  assert.equal(publicTrade.match?.trades, undefined);
  const pendingFrom = await first.next('state', (state) => (state.match?.trades?.length ?? 0) > 0);
  assert.deepEqual(pendingFrom.match?.hand, built.match?.hand);
  const trade = pending.match?.trades?.[0];
  assert.ok(trade);
  assert.equal(trade.from, firstId);
  second.clearStates();
  second.send({ type: 'decline-trade', tradeId: trade.id });
  const declined = await second.next('state', (state) => state.match?.trades?.length === 0);
  assert.deepEqual(declined.match?.hand, pending.match?.hand);
  first.send({ type: 'offer-trade', to: secondId, offer: { resources: [offered], credits: 0 }, request: { resources: [], credits: 0 } });
  const proposedAgain = await second.next('state', (state) => (state.match?.trades?.length ?? 0) > 0);
  const acceptedId = proposedAgain.match?.trades?.[0]?.id;
  assert.ok(acceptedId);
  second.send({ type: 'accept-trade', tradeId: acceptedId });
  const accepted = await second.next('state', (state) => state.match?.trades?.length === 0 &&
    (state.match.hand?.resources.length ?? 0) === (proposedAgain.match?.hand?.resources.length ?? 0) + 1);
  assert.equal(accepted.match?.hand?.resources.at(-1), offered);
  first.send({ type: 'end-turn' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && !state.match.mainActionTaken);
  second.send({ type: 'draw' });
  await second.next('state', (state) => state.match?.currentTurn === secondId && state.match.mainActionTaken);
  second.send({ type: 'end-turn' });
  const survey = await first.next('state', (state) => state.match?.currentTurn === firstId && (state.match.surveyCandidates?.length ?? 0) > 0);
  assert.equal(survey.match?.surveyCandidates?.length, 2);
  const publicSurvey = await control.next('state', (state) => state.match?.currentTurn === firstId && state.match?.players.find((p) => p.id === firstId)?.buildLocations[0] === 'Survey Array');
  assert.equal(publicSurvey.match?.surveyCandidates, undefined);
  first.send({ type: 'draw' });
  assert.match((await first.next('error')).message ?? '', /survey/i);
  first.clearStates();
  first.send({ type: 'choose-survey', index: 0 });
  const selected = await first.next('state', (state) => state.match?.currentTurn === firstId &&
    state.match.surveyCandidates?.length === 0 && (state.match.hand?.resources.length ?? 0) > (survey.match?.hand?.resources.length ?? 0));
  assert.equal(selected.match?.hand?.resources.at(-1), survey.match?.surveyCandidates?.[0]);
  first.send({ type: 'offer-trade', to: secondId,
    offer: { resources: [], credits: 0, structure: { location: 0, destination: 0 } }, request: { resources: [], credits: 0 } });
  const structurePending = await second.next('state', (state) => (state.match?.trades?.length ?? 0) > 0 &&
    state.match?.players.find((player) => player.id === firstId)?.buildLocations[0] === 'Survey Array');
  assert.equal(structurePending.match?.mainActionTaken, false);
  const proposal = structurePending.match?.trades?.[0];
  assert.ok(proposal);
  second.send({ type: 'accept-trade', tradeId: proposal.id });
  const transferred = await first.next('state', (state) => state.match?.players.find((player) => player.id === secondId)?.buildLocations[0] === 'Survey Array');
  assert.equal(transferred.match?.players.find((player) => player.id === firstId)?.buildLocations[0], null);
  assert.equal(transferred.match?.mainActionTaken, true);
  other.socket.close();
  await first.next('state', (state) => state.seats?.some((seat) => seat.id === alice.id && !seat.connected) === true &&
    state.match?.players.find((player) => player.id === secondId)?.buildLocations[0] === 'Survey Array');
  first.send({ type: 'end-turn' });
  const waiting = await first.next('state', (state) => state.match?.currentTurn === secondId && state.match.paused);
  assert.equal(waiting.match?.turnStarted, false);
  const returning = await connect();
  returning.send({ type: 'reclaim', name: 'Alice', code: otherIdentity.code });
  await returning.next('identity');
  const resumed = await returning.next('state', (state) => state.match?.currentTurn === secondId && !state.match.paused);
  assert.equal(resumed.match?.turnStarted, true);
  assert.equal(resumed.match?.surveyCandidates?.length, 2);
});
