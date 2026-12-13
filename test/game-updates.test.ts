import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deserialize, serialize } from 'node:v8';
import { Match, type MatchEvent, type Planet, type ResourcePower } from '../src/match.js';

test('player-guide scripted battle completes legal turns, overlays and a token-tracked missile', () => {
  const match = new Match(['Ada', 'Bo', 'Cy'], (upper) => upper - 1);
  const draws: ResourcePower[] = [
    // Three setup rounds, then the walkthrough's normal, bonus and Main-action draws.
    'Metal', 'Energy', 'Energy', 'Energy', 'Metal', 'Energy', 'Breach', 'Crystal', 'Crystal',
    'Crystal', 'Shield', 'Metal', 'Energy',
    'Energy', 'Metal', 'Crystal', 'Crystal',
    'Overcharge', 'Energy', 'Crystal', 'Breach',
    'Energy', 'Crystal', 'Metal', 'Energy', 'Metal', 'Metal', 'Shield', 'Energy',
  ];
  match.resourceDeck.restore({ drawPile: [...draws].reverse(), discardPile: [] });
  const choices: Record<string, Planet> = { Ada: 'Hermes', Bo: 'Endor', Cy: 'Gem' };
  while (match.choosing) assert.equal(match.choose(match.choosing, choices[match.choosing]), null);
  assert.deepEqual(match.order, ['Ada', 'Bo', 'Cy']);
  const [ada, bo, cy] = match.players;
  const end = (id: string, hand: ResourcePower[], credits: number) => {
    const player = match.players.find((entry) => entry.id === id);
    assert.ok(player);
    assert.deepEqual(player.resources, hand);
    assert.equal(player.credits, credits);
    assert.equal(match.endTurn(id, () => true), null);
  };
  assert.equal(match.endTurn('Ada', () => true), 'Take a Main action before ending your Turn.');
  assert.equal(match.build('Ada', 'Pulse Cannon', 0, [0], 3), null);
  end('Ada', ['Energy', 'Breach', 'Crystal'], 4);
  assert.equal(match.build('Bo', 'Pulse Cannon', 0, [1], 4), null);
  end('Bo', ['Energy', 'Crystal', 'Shield'], 3);
  assert.equal(match.drawAction('Cy'), null);
  assert.equal(match.offerTrade('Cy', 'Bo',
    { resources: ['Metal'], credits: 0 }, { resources: ['Crystal'], credits: 0 }), null);
  const trade = match.snapshot('Bo', false).trades?.[0];
  assert.ok(trade);
  assert.equal(match.respondTrade('Bo', trade.id, true, () => true), null);
  end('Cy', ['Energy', 'Energy', 'Crystal', 'Energy', 'Crystal'], 6);

  assert.equal(match.playPower('Ada', ada.resources.indexOf('Breach')), null);
  assert.equal(match.attack('Ada', 0, 'Bo', undefined, () => true), null);
  assert.equal(bo.life, 1);
  end('Ada', ['Crystal', 'Energy', 'Metal'], 6);
  assert.equal(match.playPower('Bo', bo.resources.indexOf('Shield')), null);
  assert.equal(match.build('Bo', 'Ablative Plating', 0, [0], 4), null);
  assert.equal(bo.locations[0]?.covered?.name, 'Pulse Cannon');
  end('Bo', ['Metal', 'Crystal'], 1);
  assert.equal(match.build('Cy', 'Attack Missile', 0, [0, 1, 2], 7), null);
  end('Cy', ['Energy', 'Crystal', 'Crystal'], 0);

  assert.equal(match.playPower('Ada', ada.resources.indexOf('Overcharge')), null);
  assert.equal(match.attack('Ada', 0, 'Bo', 0, () => true), null);
  assert.equal(bo.locations[0]?.name, 'Pulse Cannon');
  assert.equal(bo.locations[0]?.covered, undefined);
  assert.equal(bo.life, 1);
  end('Ada', ['Crystal', 'Metal'], 8);
  assert.equal(bo.shielded, false);
  assert.equal(match.drawAction('Bo'), null);
  end('Bo', ['Metal', 'Crystal', 'Energy', 'Crystal'], 3);
  assert.equal(match.playPower('Cy', cy.resources.indexOf('Breach')), null);
  assert.equal(match.attack('Cy', 0, 'Ada', 0, () => true), null);
  assert.equal(cy.missileLaunches, 1);
  assert.equal(ada.locations[0]?.name, 'Pulse Cannon');
  const flight = match.snapshot('Cy', false).flights?.[0];
  assert.ok(flight);
  assert.equal(flight.target, 'Ada');
  assert.equal(flight.location, 0);
  end('Cy', ['Crystal', 'Crystal'], 1);

  assert.equal(match.drawAction('Ada'), null);
  end('Ada', ['Crystal', 'Metal', 'Energy', 'Crystal', 'Metal'], 10);
  assert.equal(match.drawAction('Bo'), null);
  match.takeEvents();
  end('Bo', ['Metal', 'Crystal', 'Energy', 'Crystal', 'Energy', 'Metal'], 5);
  const events = match.takeEvents();
  const impact = events.findIndex((event) => event.kind === 'strike' && event.player === 'Cy');
  const turn = events.findIndex((event) => event.kind === 'turn' && event.player === 'Cy');
  assert.ok(impact >= 0 && turn > impact, 'missile resolves before Cy receives ordinary turn start');
  assert.equal(ada.locations[0], null);
  assert.equal(ada.life, 3);
  assert.deepEqual(match.snapshot('Cy', false).flights, []);
  assert.equal(match.drawAction('Cy'), null);
  end('Cy', ['Crystal', 'Crystal', 'Metal', 'Shield'], 2);
});

function readyMatch(firstPlanet: Planet = 'Endor', secondPlanet: Planet = 'Gem') {
  const match = new Match(['one', 'two'], (upper) => upper - 1);
  const choices: Record<string, Planet> = { one: firstPlanet, two: secondPlanet };
  while (match.choosing) {
    const id = match.choosing;
    assert.equal(match.choose(id, choices[id]), null);
  }
  return match;
}

test('players start with five credits, receive fixed Turn income, and use the updated planet surcharges', () => {
  const match = readyMatch('Gem', 'Endor');
  const gem = match.players.find((player) => player.id === 'one');
  const endor = match.players.find((player) => player.id === 'two');
  assert.ok(gem && endor);
  assert.equal(gem.credits, 6);
  assert.equal(endor.credits, 5);

  const gemView = match.snapshot('one', false);
  assert.equal(gemView.supply.find((item) => item.name === 'Pulse Cannon')?.buildCredits, 2);
  assert.equal(gemView.supply.find((item) => item.name === 'Greenhouse')?.buildCredits, 4);
  const endorView = match.snapshot('two', false);
  assert.equal(endorView.supply.find((item) => item.name === 'Pulse Cannon')?.buildCredits, 4);

  assert.equal(match.drawAction('one'), null);
  assert.equal(match.endTurn('one', () => true), null);
  assert.equal(endor.credits, 7);
  assert.equal(match.drawAction('two'), null);
  assert.equal(match.endTurn('two', () => true), null);
  assert.equal(gem.credits, 7);

  const arakMatch = readyMatch('Gem', 'Arak');
  const arakView = arakMatch.snapshot('two', false);
  assert.equal(arakView.supply.find((item) => item.name === 'Ablative Plating')?.buildCredits, 5);
  assert.equal(arakView.supply.find((item) => item.name === 'Pulse Cannon')?.buildCredits, 3);
});

test('Greenhouse spends a Crystal for life, respects the cap, and restores in older saves', () => {
  const match = readyMatch('Hermes');
  const player = match.players.find((entry) => entry.id === 'one');
  assert.ok(player);
  player.resources = ['Metal', 'Metal', 'Crystal'];
  player.credits = 20;

  assert.equal(match.build('one', 'Greenhouse', 0, [0, 1], 5), null);
  assert.equal(match.useGreenhouse('one', 0), 'You have already taken a Main action.');
  match.mainActionTaken = false;
  assert.equal(match.useGreenhouse('one', 0), null);
  assert.equal(player.life, 4);
  assert.deepEqual(player.resources, []);
  match.mainActionTaken = false;
  assert.match(match.useGreenhouse('one', 0) ?? '', /4-Life maximum/i);

  const legacyMatch = readyMatch();
  const saved = deserialize(Buffer.from(legacyMatch.save(), 'base64')) as {
    players: { missileLaunches?: number }[];
    supply: { name: string }[];
  };
  delete saved.players[0].missileLaunches;
  saved.supply = saved.supply.filter((item) => item.name !== 'Greenhouse');
  const restored = Match.restore(serialize(saved).toString('base64'), (upper) => upper - 1);
  assert.equal(restored.players.find((entry) => entry.id === 'one')?.missileLaunches, 0);
  assert.equal(restored.supply.find((item) => item.name === 'Greenhouse')?.available, 4);
  const restoredGreenhouse = Match.restore(match.save(), (upper) => upper - 1);
  assert.equal(restoredGreenhouse.players.find((entry) => entry.id === 'one')?.locations[0]?.name, 'Greenhouse');
});

test('Structure supply upgrades legacy saves once without changing installed Structures', () => {
  const match = readyMatch('Hermes');
  assert.ok(match.supply.every((design) => design.available === 4));
  const player = match.players.find((entry) => entry.id === 'one');
  assert.ok(player);
  player.resources = ['Metal', 'Energy'];
  player.credits = 20;
  assert.equal(match.build('one', 'Pulse Cannon', 0, [0], 3), null);
  match.mainActionTaken = false;
  assert.equal(match.build('one', 'Ablative Plating', 0, [0], 3), null);
  const state = deserialize(Buffer.from(match.save(), 'base64')) as {
    supplyVersion?: number; supply: { name: string; available: number }[];
  };
  delete state.supplyVersion;
  for (const design of state.supply) design.available -= 2;
  state.supply = state.supply.filter((design) => design.name !== 'Greenhouse');
  const restored = Match.restore(serialize(state).toString('base64'));
  assert.equal(restored.supply.find((design) => design.name === 'Pulse Cannon')?.available, 3);
  assert.equal(restored.supply.find((design) => design.name === 'Ablative Plating')?.available, 3);
  assert.equal(restored.supply.find((design) => design.name === 'Greenhouse')?.available, 4);
  assert.equal(restored.players[0].locations[0]?.covered?.name, 'Pulse Cannon');
  const twice = Match.restore(restored.save());
  assert.deepEqual(twice.supply, restored.supply);
  twice.mainActionTaken = false;
  assert.equal(twice.salvage('one', 0, []), null);
  assert.equal(twice.supply.find((design) => design.name === 'Ablative Plating')?.available, 4);
});

test('mixed trades transfer duplicate cards, credits and Structures privately and reject stale offers', () => {
  const match = readyMatch('Hermes', 'Endor');
  const [from, to] = match.players;
  from.resources = ['Metal', 'Shield', 'Shield'];
  from.credits = 20;
  assert.equal(match.build(from.id, 'Pulse Cannon', 0, [0], 3), null);
  match.mainActionTaken = false;
  to.locations[0] = { name: 'Mine', resources: ['Metal', 'Energy'], creditCost: 15 };
  to.resources = ['Crystal', 'Crystal'];
  to.credits = 8;
  const offer = { resources: ['Shield', 'Shield'], credits: 2, structure: { location: 0, destination: 1 } };
  const request = { resources: ['Crystal', 'Crystal'], credits: 3, structure: { location: 0, destination: 1 } };
  assert.equal(match.offerTrade(from.id, to.id, offer, request), null);
  const trade = match.snapshot(to.id, false).trades?.[0];
  assert.ok(trade);
  assert.equal('trades' in match.snapshot(undefined, false), false);
  to.resources.pop();
  assert.match(match.respondTrade(to.id, trade.id, true, () => true) ?? '', /no longer/);
  assert.equal(from.locations[0]?.name, 'Pulse Cannon');
  to.resources.push('Crystal');
  assert.equal(match.respondTrade(to.id, trade.id, true, () => true), null);
  assert.deepEqual(from.resources, ['Crystal', 'Crystal']);
  assert.deepEqual(to.resources, ['Shield', 'Shield']);
  assert.equal(from.credits, 18);
  assert.equal(to.credits, 7);
  assert.equal(from.locations[1]?.name, 'Mine');
  assert.equal(to.locations[1]?.name, 'Pulse Cannon');
  assert.equal(match.mainActionTaken, true);
});

test('weapon launches consume Energy and repeat Missiles also consume the rounded-up recipe', () => {
  const match = readyMatch('Hermes');
  const attacker = match.players.find((player) => player.id === 'one');
  const defender = match.players.find((player) => player.id === 'two');
  assert.ok(attacker && defender);
  attacker.resources = ['Metal', 'Energy'];
  attacker.credits = 20;
  assert.equal(match.build('one', 'Pulse Cannon', 0, [0], 3), null);
  match.mainActionTaken = false;
  assert.equal(match.attack('one', 0, 'two', undefined, () => true), null);
  assert.deepEqual(attacker.resources, []);
  assert.equal(defender.life, 1);

  match.mainActionTaken = false;
  attacker.resources = ['Energy', 'Energy', 'Crystal'];
  assert.equal(match.build('one', 'Attack Missile', 1, [0, 1, 2], 10), null);
  match.mainActionTaken = false;
  attacker.resources = ['Energy'];
  assert.equal(match.attack('one', 1, 'two', undefined, () => true), null);
  assert.equal(attacker.missileLaunches, 1);
  assert.deepEqual(attacker.resources, []);

  match.mainActionTaken = false;
  attacker.resources = ['Energy', 'Energy', 'Crystal'];
  assert.equal(match.attack('one', 1, 'two', undefined, () => true), null);
  assert.equal(attacker.missileLaunches, 2);
  assert.deepEqual(attacker.resources, []);

  match.mainActionTaken = false;
  const eventsBeforeRejectedLaunch = match.takeEvents().length;
  assert.match(match.attack('one', 0, 'two', undefined, () => true) ?? '', /Energy/i);
  assert.equal(match.mainActionTaken, false);
  assert.equal(match.takeEvents().length, 0);
  assert.ok(eventsBeforeRejectedLaunch > 0);
});

test('a Defense overlay is salvaged or destroyed before its covered Structure', () => {
  const match = readyMatch();
  const attacker = match.players.find((player) => player.id === 'one');
  const defender = match.players.find((player) => player.id === 'two');
  assert.ok(attacker && defender);

  match.currentTurn = 'two';
  match.mainActionTaken = false;
  defender.resources = ['Crystal', 'Energy'];
  defender.credits = 20;
  assert.equal(match.build('two', 'Survey Array', 0, [0], 3), null);
  match.mainActionTaken = false;
  assert.equal(match.build('two', 'Ablative Plating', 0, [0], 3), null);
  match.mainActionTaken = false;
  assert.match(match.build('two', 'Deflector Array', 0, [0, 1], 10) ?? '', /open site|overlay/i);

  const covered = match.snapshot('two', false).players.find((player) => player.id === 'two');
  assert.equal(covered?.buildLocations[0], 'Ablative Plating');
  assert.equal(covered?.coveredBuildLocations[0], 'Survey Array');

  match.mainActionTaken = false;
  assert.equal(match.salvage('two', 0, []), null);
  assert.equal(defender.locations[0]?.name, 'Survey Array');

  match.mainActionTaken = false;
  defender.resources = ['Energy'];
  assert.equal(match.build('two', 'Ablative Plating', 0, [0], 3), null);
  match.currentTurn = 'one';
  match.mainActionTaken = false;
  attacker.resources = ['Metal', 'Energy'];
  attacker.credits = 20;
  assert.equal(match.build('one', 'Pulse Cannon', 0, [0], 4), null);
  match.mainActionTaken = false;
  attacker.resources = ['Energy'];
  assert.equal(match.attack('one', 0, 'two', 0, () => true), null);
  assert.equal(defender.locations[0]?.name, 'Survey Array');
  assert.equal(defender.locations[0]?.covered, undefined);
  assert.deepEqual(match.takeEvents().at(-1), {
    kind: 'strike', player: 'one', target: 'two', damage: 1, flightId: 0,
    location: 0, structure: 'Ablative Plating', covered: 'Survey Array', destroyed: true,
  });
});

test('computer decisions use legal powers, builds, delayed attacks, and finish the Match', () => {
  const match = new Match(['one', 'two'], (upper) => upper - 1);
  const events: MatchEvent[] = [];
  let steps = 0;
  while (match.stage !== 'finished' && steps < 100) {
    let acted = false;
    for (const id of match.order) {
      if (match.computerStep(id, () => true)) {
        acted = true;
        break;
      }
    }
    events.push(...match.takeEvents());
    if (!acted) break;
    steps++;
  }

  assert.equal(match.stage, 'finished');
  assert.ok(steps < 100);
  assert.ok(events.some((event) => event.kind === 'power'));
  assert.ok(events.some((event) => event.kind === 'build'));
  assert.ok(events.some((event) => event.kind === 'launch' && event.delayed));
  assert.ok(events.some((event) => event.kind === 'strike'));
  assert.ok(events.some((event) => event.kind === 'elimination'));
});

test('a computer declines incoming Trades and resolves its pending Arak Defense choice', () => {
  const match = readyMatch('Arak');
  assert.equal(match.offerTrade('one', 'two', { resources: [], credits: 0 }, { resources: [], credits: 0 }), null);
  assert.equal(match.computerStep('two', () => true), true);
  assert.deepEqual(match.snapshot('two', false).trades, []);

  const arakMatch = new Match(['one', 'two'], (upper) => upper === 100 ? 0 : upper - 1);
  while (arakMatch.choosing) {
    const id = arakMatch.choosing;
    assert.equal(arakMatch.choose(id, id === 'one' ? 'Arak' : 'Hermes'), null);
  }
  const attacker = arakMatch.players.find((player) => player.id === 'one');
  const defender = arakMatch.players.find((player) => player.id === 'two');
  assert.ok(attacker && defender);
  attacker.locations[0] = { name: 'Pulse Cannon', resources: ['Metal'], creditCost: 3 };
  attacker.resources = ['Energy'];
  defender.locations[0] = { name: 'Ablative Plating', resources: ['Energy'], creditCost: 3 };
  assert.equal(arakMatch.attack('one', 0, 'two', undefined, () => true), null);
  assert.equal(arakMatch.awaitingDefense, true);
  assert.equal(arakMatch.offerTrade('one', 'two', { resources: [], credits: 0 }, { resources: [], credits: 0 }), null);
  assert.equal(arakMatch.computerStep('two', () => true), false);
  assert.equal(arakMatch.snapshot('two', false).trades?.length, 1);
  assert.equal(arakMatch.computerStep('one', () => true), true);
  assert.equal(arakMatch.awaitingDefense, false);
  assert.equal(arakMatch.computerStep('two', () => true), true);
  assert.deepEqual(arakMatch.snapshot('two', false).trades, []);
});

test('a computer waits for disconnected Seats during Planet selection', () => {
  const match = new Match(['one', 'two'], (upper) => upper - 1);
  assert.equal(match.choosing, 'one');
  assert.equal(match.computerStep('one', (id) => id === 'one'), false);
  assert.equal(match.players.find((player) => player.id === 'one')?.planet, null);
  assert.equal(match.computerStep('one', () => true), true);
  assert.equal(match.players.find((player) => player.id === 'one')?.planet, 'Hermes');
});

test('computer decision failures are surfaced instead of silently consuming actions', () => {
  const reject = (match: Match, method: string) => {
    Object.defineProperty(match, method, { configurable: true, value: () => 'injected rejection' });
  };
  const failing = (match: Match, id: string, method: string) => {
    reject(match, method);
    assert.throws(() => match.computerStep(id, () => true), /Computer .* was rejected: injected rejection/);
  };

  failing(new Match(['one', 'two'], (upper) => upper - 1), 'one', 'choose');
  const trade = readyMatch();
  assert.equal(trade.offerTrade('one', 'two', { resources: [], credits: 0 }, { resources: [], credits: 0 }), null);
  failing(trade, 'two', 'respondTrade');

  const survey = readyMatch();
  (survey as unknown as { surveyCandidates: string[] }).surveyCandidates = ['Metal'];
  failing(survey, 'one', 'chooseSurvey');

  const power = readyMatch();
  power.players.find((player) => player.id === 'one')!.resources = ['Shield'];
  failing(power, 'one', 'playPower');

  const endTurn = readyMatch();
  endTurn.mainActionTaken = true;
  failing(endTurn, 'one', 'endTurn');

  const draw = readyMatch();
  draw.players.find((player) => player.id === 'one')!.resources = [];
  (draw as unknown as { powerPlayed: boolean }).powerPlayed = true;
  failing(draw, 'one', 'drawAction');

  const defense = new Match(['one', 'two'], (upper) => upper === 100 ? 0 : upper - 1);
  while (defense.choosing) {
    const id = defense.choosing;
    assert.equal(defense.choose(id, id === 'one' ? 'Arak' : 'Hermes'), null);
  }
  const attacker = defense.players.find((player) => player.id === 'one')!;
  const defender = defense.players.find((player) => player.id === 'two')!;
  attacker.locations[0] = { name: 'Pulse Cannon', resources: ['Metal'], creditCost: 3 };
  attacker.resources = ['Energy'];
  defender.locations[0] = { name: 'Ablative Plating', resources: ['Energy'], creditCost: 3 };
  assert.equal(defense.attack('one', 0, 'two', undefined, () => true), null);
  failing(defense, 'one', 'chooseDefense');
});
