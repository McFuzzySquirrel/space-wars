import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { personalOutcome } from '../public/audio.js';

const client = readFileSync(new URL('../public/client.js', import.meta.url), 'utf8');
const outcomeCode = client.slice(client.indexOf("const outcomeKey ="), client.indexOf("$('#end-turn-button')"));

function outcomeClient(storage = new Map<string, string>(), spectatorEntry = false,
  failure?: 'read' | 'save' | 'clear') {
  const nodes = new Map<string, any>();
  const cues: string[] = [];
  function node(selector: string) {
    if (!nodes.has(selector)) {
      const listeners = new Map<string, () => void>();
      nodes.set(selector, {
        dataset: {}, textContent: '', open: false,
        addEventListener(type: string, handler: () => void) { listeners.set(type, handler); },
        showModal() { this.open = true; },
        close() { this.open = false; listeners.get('close')?.(); },
      });
    }
    return nodes.get(selector);
  }
  const context = {
    $: node, spectatorEntry, personalOutcome, state: { match: undefined as any },
    message: node('#message'),
    sessionStorage: {
      getItem: (key: string) => { if (failure === 'read') throw new Error('Read denied'); return storage.get(key) ?? null; },
      setItem: (key: string, value: string) => { if (failure === 'save') throw new Error('Write denied'); storage.set(key, value); },
      removeItem: (key: string) => { if (failure === 'clear') throw new Error('Remove denied'); storage.delete(key); },
    },
    gameAudio: { play: (cue: string) => cues.push(cue) },
  };
  const controls = runInNewContext(`${outcomeCode}\n({ updateOutcome, resetOutcome })`, context);
  return {
    node, cues, storage,
    snapshot(match: any) { context.state.match = match; controls.updateOutcome(match); },
    reset() { controls.resetOutcome(); },
  };
}

test('eliminated player receives a final draw after reconnect without duplicate screens', () => {
  const client = outcomeClient();
  const match = {
    order: ['one', 'two', 'three'], stage: 'ready', winner: null, viewerId: 'one',
    players: [{ id: 'one', forfeited: false }, { id: 'two', forfeited: false }, { id: 'three', forfeited: false }],
  };
  client.snapshot(match);
  const eliminated = { ...match, viewerId: undefined, players: [
    { id: 'one', forfeited: true }, { id: 'two', forfeited: false }, { id: 'three', forfeited: false },
  ] };
  client.snapshot(eliminated);
  assert.equal(client.node('#outcome-title').textContent, 'Defeat');
  assert.equal(client.node('#outcome-dialog').open, true);
  client.node('#outcome-dialog').close();
  client.snapshot(eliminated);
  assert.equal(client.node('#outcome-dialog').open, false);

  const reconnected = outcomeClient(client.storage);
  const finished = { ...eliminated, stage: 'finished', winner: null };
  reconnected.snapshot(finished);
  assert.equal(reconnected.node('#outcome-title').textContent, 'Draw');
  reconnected.node('#outcome-dialog').close();
  reconnected.snapshot(finished);
  assert.equal(reconnected.node('#outcome-dialog').open, false);
  assert.deepEqual(client.cues, ['defeat']);
  assert.deepEqual(reconnected.cues, ['stalemate']);
});

test('storage failures are visible while outcome tracking continues in memory', () => {
  const readFailure = outcomeClient(new Map(), false, 'read');
  assert.match(readFailure.node('#message').textContent, /Could not read outcome tracking.*Read denied/);
  const client = outcomeClient(new Map(), false, 'save');
  const match = {
    order: ['one', 'two'], stage: 'ready', winner: null, viewerId: 'one',
    players: [{ id: 'one', forfeited: false }, { id: 'two', forfeited: false }],
  };
  client.snapshot(match);
  assert.match(client.node('#message').textContent, /Could not save outcome tracking.*Write denied/);
  const eliminated = { ...match, viewerId: undefined, players: [
    { id: 'one', forfeited: true }, { id: 'two', forfeited: false },
  ] };
  client.snapshot(eliminated);
  assert.equal(client.node('#outcome-title').textContent, 'Defeat');
  client.node('#outcome-dialog').close();
  client.snapshot(eliminated);
  assert.equal(client.node('#outcome-dialog').open, false);
  client.snapshot({ ...eliminated, stage: 'finished', winner: null });
  assert.equal(client.node('#outcome-title').textContent, 'Draw');
  const clearFailure = outcomeClient(new Map(), false, 'clear');
  clearFailure.reset();
  assert.match(clearFailure.node('#message').textContent, /Could not clear outcome tracking.*Remove denied.*may remain/);
});

test('simultaneous elimination and match end shows both screens, while spectators see neither', () => {
  const client = outcomeClient();
  const match = {
    order: ['one', 'two'], stage: 'ready', winner: null, viewerId: 'one',
    players: [{ id: 'one', forfeited: false }, { id: 'two', forfeited: false }],
  };
  client.snapshot(match);
  const finished = { ...match, viewerId: undefined, stage: 'finished', winner: 'two',
    players: [{ id: 'one', forfeited: true }, { id: 'two', forfeited: false }] };
  client.snapshot(finished);
  assert.equal(client.node('#outcome-phase').textContent, 'Eliminated');
  client.node('#outcome-dialog').close();
  assert.equal(client.node('#outcome-phase').textContent, 'Match complete');
  assert.equal(client.node('#outcome-dialog').open, true);
  client.node('#outcome-dialog').close();
  assert.equal(client.node('#outcome-dialog').open, false);
  client.reset();
  assert.equal(client.storage.size, 0);

  const saved = new Map([['space-wars-personal-outcome', 'player state']]);
  const spectator = outcomeClient(saved, true);
  spectator.snapshot(finished);
  assert.equal(spectator.node('#outcome-dialog').open, false);
  assert.deepEqual(spectator.cues, []);
  spectator.reset();
  assert.equal(saved.get('space-wars-personal-outcome'), 'player state');
});

test('a forfeited Seat still receives outcomes when selection removes it from Turn order', () => {
  const client = outcomeClient();
  const match = {
    order: ['one', 'two', 'three'], stage: 'selection', winner: null, viewerId: 'one',
    players: [{ id: 'one', forfeited: false }, { id: 'two', forfeited: false }, { id: 'three', forfeited: false }],
  };
  client.snapshot(match);
  const eliminated = { ...match, viewerId: undefined, order: ['two', 'three'], players: [
    { id: 'one', forfeited: true }, { id: 'two', forfeited: false }, { id: 'three', forfeited: false },
  ] };
  client.snapshot(eliminated);
  assert.equal(client.node('#outcome-title').textContent, 'Defeat');
  client.node('#outcome-dialog').close();
  client.snapshot({ ...eliminated, stage: 'finished', winner: 'two' });
  assert.equal(client.node('#outcome-phase').textContent, 'Match complete');
});
