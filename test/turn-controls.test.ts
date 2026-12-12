import { test } from 'node:test';
import assert from 'node:assert/strict';

const { endTurnState } = await import(new URL('../public/turn-controls.js', import.meta.url).href);
const ready = {
  stage: 'ready', viewerId: 'ada', currentTurn: 'ada', turnStarted: true,
  mainActionTaken: true, paused: false, players: [{ id: 'ada', forfeited: false }],
};

test('top End Turn is enabled after a Main action without blocking optional trades', () => {
  assert.equal(endTurnState({ ...ready, trades: [{ id: 'pending' }] }, true).enabled, true);
  assert.match(endTurnState(ready, true).reason, /optional trades remain available/);
});

test('top End Turn explains each required prerequisite', () => {
  for (const { match, connected, reason } of [
    { match: { ...ready, mainActionTaken: false }, connected: true, reason: /Main action/ },
    { match: { ...ready, currentTurn: 'mira' }, connected: true, reason: /on your Turn/ },
    { match: { ...ready, paused: true }, connected: true, reason: /paused/ },
    { match: ready, connected: false, reason: /Reconnect/ },
    { match: { ...ready, turnStarted: false }, connected: true, reason: /starting/ },
    { match: { ...ready, defenseChoice: {} }, connected: true, reason: /Defense/ },
    { match: { ...ready, surveyCandidates: ['Metal'] }, connected: true, reason: /Survey/ },
    { match: { ...ready, stage: 'selection' }, connected: true, reason: /Planet selection/ },
    { match: { ...ready, stage: 'finished' }, connected: true, reason: /finished/ },
    { match: { ...ready, players: [{ id: 'ada', forfeited: true }] }, connected: true, reason: /living Seat/ },
  ]) {
    const state = endTurnState(match, connected);
    assert.equal(state.enabled, false);
    assert.match(state.reason, reason);
  }
});
