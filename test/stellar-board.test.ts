import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getStellarWorlds } from '../public/stellar-board-state.js';

test('hand follows Turn stats before the action controls in document and visual order', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.ok(html.indexOf('id="turn-panel"') < html.indexOf('id="hand-panel"'));
  assert.ok(html.indexOf('id="hand-panel"') < html.indexOf('id="action-panel"'));
  assert.match(css, /#turn-panel\s*\{\s*order:\s*0/);
  assert.match(css, /#hand-panel\s*\{\s*order:\s*1/);
  assert.match(css, /#action-panel\s*\{\s*order:\s*2/);
});

test('stellar board derives planet labels and defenses from the live Match', () => {
  const match = {
    currentTurn: 'ada',
    choosing: null,
    players: [
      {
        id: 'ada', planet: 'Endor', life: 4, defense: 2, shielded: false, forfeited: false,
        buildLocations: ['Pulse Cannon', 'Deflector Array', null, null, null],
      },
      {
        id: 'mira', planet: 'Hermes', life: 0, defense: 0, shielded: false, forfeited: true,
        buildLocations: ['Credit Foundry', null, null, null],
      },
    ],
  };
  const seats = [{ id: 'ada', name: 'Ada' }, { id: 'mira', name: 'Mira' }];
  const state = getStellarWorlds(match, seats);

  assert.deepEqual(
    state.map(({ name, owner, status, life, defense, structures, protected: isProtected }) =>
      ({ name, owner, status, life, defense, structures, protected: isProtected })),
    [
      {
        name: 'Endor', owner: 'Ada', status: 'Current Turn', life: 4, defense: 2,
        structures: ['Pulse Cannon', 'Deflector Array'], protected: true,
      },
      {
        name: 'Hermes', owner: 'Mira', status: 'Eliminated', life: null, defense: null,
        structures: [], protected: false,
      },
      {
        name: 'Arak', owner: 'Unclaimed', status: 'Unclaimed', life: null, defense: null,
        structures: [], protected: false,
      },
      {
        name: 'Gem', owner: 'Unclaimed', status: 'Unclaimed', life: null, defense: null,
        structures: [], protected: false,
      },
    ],
  );
});

test('finished boards retain planet readouts without declaring a current Turn', () => {
  const state = getStellarWorlds({
    stage: 'finished', currentTurn: 'ada',
    players: [{
      id: 'ada', planet: 'Endor', life: 3, defense: 1, shielded: false, forfeited: false,
      buildLocations: [],
    }],
  }, [{ id: 'ada', name: 'Ada' }]);
  assert.equal(state[0].status, 'Waiting');
  assert.equal(state[0].life, 3);
  assert.equal(state[0].defense, 1);
});

test('board retains site overlays independently of temporary planet shields', () => {
  const player = {
    id: 'ada', planet: 'Endor', life: 3, defense: 1, shielded: true, forfeited: false,
    buildLocations: ['Deflector Array', 'Pulse Cannon', null] as (string | null)[],
    coveredBuildLocations: ['Mine', null, null] as (string | null)[],
  };
  const match = { players: [player] };
  const world = () => getStellarWorlds(match, [{ id: 'ada', name: 'Ada' }])[0];
  assert.deepEqual(world().sites, [
    { structure: 'Deflector Array', covered: 'Mine' },
    { structure: 'Pulse Cannon', covered: null },
    { structure: null, covered: null },
  ]);
  player.buildLocations[0] = 'Mine';
  player.coveredBuildLocations[0] = null;
  assert.deepEqual(world().sites[0], { structure: 'Mine', covered: null });
  assert.equal(world().protected, true);
  player.forfeited = true;
  assert.deepEqual(world().sites, []);
});
