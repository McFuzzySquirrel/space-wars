import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const moduleUrl = new URL('../public/battle-view.js', import.meta.url).href;
const { StellarMap, battleEventText, shouldWatchAfterTurn } = await import(moduleUrl);

test('battle chronicle describes public outcomes without inventing results', () => {
  const seats = [{ id: 'one', name: 'Ada' }, { id: 'two', name: 'Mira' }];
  assert.match(battleEventText({ kind: 'launch', player: 'one', target: 'two', delayed: true }, seats), /Ada launches a missile toward Mira.*later turn/);
  assert.match(battleEventText({ kind: 'strike', target: 'two', location: 1, destroyed: false }, seats), /site 2.*destroys no structure/);
  assert.match(battleEventText({ kind: 'strike', target: 'two', damage: 0 }, seats), /without losing life/);
  assert.match(battleEventText({ kind: 'result', winner: 'one' }, seats), /Ada.*wins/);
  assert.match(battleEventText({ kind: 'result', winner: null }, seats), /draw/);
  assert.match(battleEventText({ kind: 'forfeit', player: 'two' }, seats), /Mira forfeits/);
  assert.equal(battleEventText({ kind: 'draw', player: 'one' }, seats), null);
  assert.match(battleEventText({ kind: 'strike', target: 'two', location: 0, destroyed: true,
    structure: 'Deflector Array', covered: 'Mine' }, seats), /Mira.*Deflector Array.*site 1.*Mine remains intact/);
  assert.match(battleEventText({ kind: 'redirect', from: 'one', target: 'two' }, seats), /Ada.*Mira/);
  assert.match(battleEventText({ kind: 'power', player: 'one' }, seats), /Power card/);
  assert.doesNotMatch(battleEventText({ kind: 'power', player: 'one' }, seats), /Shield|Breach|Overcharge/);
});

test('planet comms have distinct voices and keep the confirmed outcome first', () => {
  const seats = [{ id: 'one', name: 'Ada' }];
  const event = { kind: 'turn', player: 'one' };
  const voices = ['Hermes', 'Endor', 'Arak', 'Gem'].map((planet) =>
    battleEventText(event, seats, [{ id: 'one', planet }], 0));
  assert.equal(new Set(voices).size, 4);
  for (const text of voices) assert.match(text, /^The command console lights up for Ada\..*comms:/);
  assert.match(voices[0], /horizon/);
  assert.match(voices[1], /Steady hands/);
  assert.match(voices[2], /Enough waiting/);
  assert.match(voices[3], /worth/);
  const players = [{ id: 'one', planet: 'Gem' }];
  const hit = { kind: 'strike', target: 'one', damage: 1 };
  assert.match(battleEventText(hit, seats, players, 1), /^Impact! Ada loses 1 life\..*Gem comms:/);
  assert.doesNotMatch(battleEventText(hit, seats, players, 1), /No life lost/);
  const emptySite = { kind: 'strike', target: 'one', location: 2, destroyed: false, damage: 3 };
  assert.match(battleEventText(emptySite, seats, players), /site 3.*destroys no structure/);
  assert.doesNotMatch(battleEventText(emptySite, seats, players), /No life lost|loses 3 life/);
});

test('comms replay deterministically, vary by event ordinal and never reveal a Power or private draw', () => {
  const seats = [{ id: 'one', name: 'Ada' }];
  const players = [{ id: 'one', planet: 'Hermes' }];
  const event = { kind: 'turn', player: 'one' };
  assert.equal(battleEventText(event, seats, players, 3), battleEventText(event, seats, players, 3));
  assert.notEqual(battleEventText(event, seats, players, 0), battleEventText(event, seats, players, 1));
  assert.equal(battleEventText({ kind: 'draw', player: 'one' }, seats, players), null);
  assert.doesNotMatch(battleEventText({ kind: 'power', player: 'one' }, seats, players),
    /Shield|Breach|Overcharge|Supply Cache/);
  assert.doesNotMatch(battleEventText(event, seats, []), /comms/);
  assert.doesNotMatch(battleEventText({ kind: 'result', winner: null }, seats, players), /comms/);
  assert.match(battleEventText({ kind: 'planet', player: 'one', planet: 'Arak' }, seats, []), /Arak comms/);
});

test('client rebuilds planet voices for Lobby history and matches live event ordinals', () => {
  const source = readFileSync(new URL('../public/client.js', import.meta.url), 'utf8');
  const seats = [{ id: 'one', name: 'Ada' }];
  const events = [
    { kind: 'planet', player: 'one', planet: 'Hermes' },
    { kind: 'turn', player: 'one' },
    { kind: 'build', player: 'one', structure: 'Pulse Cannon', location: 0 },
  ];
  const context = {
    state: undefined, data: { type: 'battle-history', seats, complete: true, events },
    historySeats: [], historyPlanets: [], historyEventCount: 0, historyComplete: false,
    battleLog: [] as string[], matchLog: [] as string[],
    battleEventText, renderLog() {},
  };
  const start = source.indexOf("if (data.type === 'battle-history')");
  const end = source.indexOf("if (data.type === 'match-event')", start);
  assert.ok(start >= 0 && end > start);
  const historyCode = source.slice(start, end);
  runInNewContext(historyCode, context);
  assert.equal(context.historyEventCount, events.length);
  const expected = events.map((event, index) =>
    battleEventText(event, seats, [{ id: 'one', planet: 'Hermes' }], index)).reverse();
  assert.deepEqual([...context.battleLog], expected);
  runInNewContext(historyCode, context);
  assert.deepEqual([...context.battleLog], expected);

  const live = {
    state: { match: { players: [{ id: 'one', planet: 'Hermes' }] } },
    historySeats: seats, historyPlanets: [], historyEventCount: 0,
    battleLog: [] as string[], matchLog: [] as string[], outcomeState: undefined,
    watching: true, publicBoard: undefined, stellarMap: { enqueue() {} },
    gameAudio: { play() {} }, soundForEvent() {}, battleEventText,
    $() { return {}; }, prependLogEntry() {},
  };
  const recordStart = source.indexOf('function recordMatchEvent(event)');
  const recordEnd = source.indexOf("$('#card-dialog-close')", recordStart);
  assert.ok(recordStart >= 0 && recordEnd > recordStart);
  const record = runInNewContext(`${source.slice(recordStart, recordEnd)}\nrecordMatchEvent`, live);
  for (const event of events) {
    record(event);
    record({ kind: 'draw', player: 'one' });
  }
  assert.equal(live.historyEventCount, events.length);
  assert.deepEqual([...live.battleLog], expected);
  assert.equal(live.matchLog.filter((text) => text === 'You drew a card.').length, 3);
});

test('public map shows the covered Structure with a shield and names its overlay', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElementNS: (_ns: string, tag: string) => new Element(tag),
  } });
  try {
    const { map, nodes, players, match, seats } = setup();
    Object.assign(players[0], {
      buildLocations: ['Deflector Array', null, null, null],
      coveredBuildLocations: ['Mine', null, null, null],
    });
    map.render(match, seats);
    const node = nodes.get('Endor')!;
    const icon = node.querySelector('.world-installations')!.children[0];
    assert.equal(icon.children[1].attributes.get('href'), '#structure-mine');
    assert.equal(icon.children[2].tagName, 'circle');
    assert.match(node.attributes.get('aria-label')!, /site 1: Deflector Array protects Mine/);
    Object.assign(players[0], {
      buildLocations: ['Mine', null, null, null],
      coveredBuildLocations: [null, null, null, null],
    });
    map.render(match, seats);
    const uncovered = node.querySelector('.world-installations')!.children[0];
    assert.equal(uncovered.children.length, 1);
    assert.equal(uncovered.children[0].attributes.get('href'), '#structure-mine');
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('completed Turns open the map only after an authoritative advance to another Player', () => {
  const ownTurn = { stage: 'ready', viewerId: 'one', currentTurn: 'one' };
  const otherTurn = { ...ownTurn, currentTurn: 'two' };
  assert.equal(shouldWatchAfterTurn(ownTurn, otherTurn), true);
  assert.equal(shouldWatchAfterTurn(ownTurn, ownTurn), false);
  assert.equal(shouldWatchAfterTurn(otherTurn, { ...otherTurn, currentTurn: 'three' }), false);
  assert.equal(shouldWatchAfterTurn(otherTurn, ownTurn), false);
  assert.equal(shouldWatchAfterTurn(undefined, otherTurn), false);
  assert.equal(shouldWatchAfterTurn(ownTurn, undefined), false);
  assert.equal(shouldWatchAfterTurn({ ...ownTurn, viewerId: undefined }, otherTurn), false);
  assert.equal(shouldWatchAfterTurn(ownTurn, { ...otherTurn, viewerId: 'two' }), false);
  assert.equal(shouldWatchAfterTurn({ ...ownTurn, stage: 'selection' }, otherTurn), false);
  assert.equal(shouldWatchAfterTurn(ownTurn, { ...otherTurn, stage: 'selection' }), false);
  assert.equal(shouldWatchAfterTurn(ownTurn, { ...otherTurn, stage: 'finished' }), false);
  assert.equal(shouldWatchAfterTurn(ownTurn, { ...otherTurn, currentTurn: null }), false);
});

class Element {
  children: Element[] = [];
  attributes = new Map<string, string>();
  style: Record<string, string> = {};
  private content = '';
  textWrites = 0;
  get textContent() { return this.content; }
  set textContent(value: string) { this.content = value; this.textWrites++; }
  selectors = new Map<string, Element>();
  classes = new Set<string>();
  classList = {
    toggle: (name: string, value: boolean) => value ? this.classes.add(name) : this.classes.delete(name),
  };
  constructor(public tagName = '') {}
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  append(...children: Element[]) { this.children.push(...children); }
  replaceChildren(...children: Element[]) { this.children = children; }
  querySelector(selector: string) { return this.selectors.get(selector); }
}

function setup() {
  const map = Object.create(StellarMap.prototype);
  const nodes = new Map<string, Element>();
  for (const planet of ['Endor', 'Hermes', 'Arak', 'Gem']) {
    const node = new Element();
    for (const selector of ['.world-installations', '.world-owner', '.world-life', '.world-turn']) {
      node.selectors.set(selector, new Element());
    }
    nodes.set(planet, node);
  }
  const summary = new Element();
  const selectionStatus = new Element();
  Object.assign(map, {
    nodes, selected: 'Endor', clearEffects() {}, renderTelemetry() {}, renderFlights() {},
    find: (selector: string) => selector === '#stellar-selection-status' ? selectionStatus : summary,
  });
  const players = [
    { id: 'one', planet: 'Endor', life: 3, defense: 0, shielded: false, forfeited: false,
      buildLocations: ['Pulse Cannon', null, 'Ablative Plating', null] as (string | null)[] },
    { id: 'two', planet: 'Hermes', life: 3, defense: 0, shielded: false, forfeited: false,
      buildLocations: [null, 'Deflector Array', null, null] as (string | null)[] },
  ];
  const match = { order: ['one', 'two'], players, currentTurn: 'one', choosing: null as string | null };
  const seats = [{ id: 'one', name: 'Ada' }, { id: 'two', name: 'Mira' }];
  return { map, nodes, players, match, seats, selectionStatus };
}

test('stellar map follows Turn changes while allowing inspection during a Turn', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElementNS: (_ns: string, tag: string) => new Element(tag) } });
  try {
    const { map, match, seats, players, selectionStatus } = setup();
    map.render(match, seats);
    assert.equal(map.selected, 'Endor');
    assert.equal(selectionStatus.textContent, 'Inspecting Endor · public telemetry');
    const initialWrites = selectionStatus.textWrites;
    map.render(match, seats);
    assert.equal(selectionStatus.textWrites, initialWrites);
    map.selected = 'Gem';
    map.render(match, seats);
    assert.equal(map.selected, 'Gem');
    assert.equal(selectionStatus.textContent, 'Inspecting Gem · public telemetry');
    match.currentTurn = 'two';
    map.render(match, seats);
    assert.equal(map.selected, 'Hermes');
    assert.equal(selectionStatus.textContent, 'Inspecting Hermes · public telemetry');
    map.selected = 'Arak';
    match.currentTurn = '';
    match.choosing = 'one';
    players[0].planet = '';
    map.render(match, seats);
    assert.equal(map.selected, 'Arak');
    players[0].planet = 'Endor';
    map.render(match, seats);
    assert.equal(map.selected, 'Endor');
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('stellar map identifies the active player in visible and accessible text', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElementNS: (_ns: string, tag: string) => new Element(tag) } });
  try {
    const { map, nodes, match, seats, players } = setup();
    map.render(match, seats);
    const endor = nodes.get('Endor')!;
    const hermes = nodes.get('Hermes')!;
    assert.equal(endor.querySelector('.world-turn')!.textContent, 'Current Turn');
    assert.match(endor.attributes.get('aria-label')!, /Current Turn/);
    assert.doesNotMatch(hermes.attributes.get('aria-label')!, /Current Turn/);
    match.currentTurn = '';
    match.choosing = 'two';
    map.render(match, seats);
    assert.equal(endor.querySelector('.world-turn')!.textContent, '');
    assert.equal(hermes.querySelector('.world-turn')!.textContent, 'Choosing a Planet');
    assert.match(hermes.attributes.get('aria-label')!, /Choosing a Planet/);
    players[1].forfeited = true;
    map.render(match, seats);
    assert.equal(hermes.querySelector('.world-turn')!.textContent, '');
    assert.doesNotMatch(hermes.attributes.get('aria-label')!, /Choosing a Planet/);
    map.render({ ...match, stage: 'finished', currentTurn: 'one', choosing: null }, seats);
    assert.equal(endor.querySelector('.world-turn')!.textContent, '');
    assert.doesNotMatch(endor.attributes.get('aria-label')!, /Current Turn/);
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('stellar map updates rim icons and defense fields from public installations', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElementNS: (_ns: string, tag: string) => new Element(tag) } });
  try {
    const { map, nodes, players, match, seats } = setup();
    map.render(match, seats);
    const endor = nodes.get('Endor')!;
    const hermes = nodes.get('Hermes')!;
    const icons = endor.querySelector('.world-installations')!.children;
    assert.equal(icons.length, 2);
    assert.equal(icons[0].children[0].attributes.get('href'), '#structure-pulse-cannon');
    assert.equal(icons[1].children[0].attributes.get('href'), '#structure-ablative-plating');
    assert.notEqual(icons[0].style.top, icons[1].style.top);
    assert.ok(endor.classes.has('is-protected'));
    assert.ok(hermes.classes.has('is-protected'));
    assert.match(hermes.attributes.get('aria-label')!, /Deflector Array/);
    players[0].buildLocations[2] = null;
    players[1].buildLocations[1] = null;
    map.render(match, seats);
    assert.equal(endor.querySelector('.world-installations')!.children.length, 1);
    assert.equal(endor.classes.has('is-protected'), false);
    assert.equal(hermes.classes.has('is-protected'), false);
    players[0].shielded = true;
    map.render(match, seats);
    assert.ok(endor.classes.has('is-protected'));
    assert.match(endor.attributes.get('aria-label')!, /Shield Power card/);
    players[0].forfeited = true;
    map.render(match, seats);
    assert.equal(endor.classes.has('is-protected'), false);
    assert.equal(endor.querySelector('.world-installations')!.children.length, 0);
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
