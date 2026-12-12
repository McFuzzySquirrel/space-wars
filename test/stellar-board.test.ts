import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getStellarWorlds } from '../public/stellar-board-state.js';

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
