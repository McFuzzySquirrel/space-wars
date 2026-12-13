import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deserialize, serialize } from 'node:v8';
import { Match, type Planet } from '../src/match.js';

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
  assert.equal(restored.supply.find((item) => item.name === 'Greenhouse')?.available, 2);
  const restoredGreenhouse = Match.restore(match.save(), (upper) => upper - 1);
  assert.equal(restoredGreenhouse.players.find((entry) => entry.id === 'one')?.locations[0]?.name, 'Greenhouse');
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
