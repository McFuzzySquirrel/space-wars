import { test } from 'node:test';
import assert from 'node:assert/strict';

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
  textContent = '';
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
    for (const selector of ['.world-installations', '.world-owner', '.world-life']) {
      node.selectors.set(selector, new Element());
    }
    nodes.set(planet, node);
  }
  const summary = new Element();
  Object.assign(map, {
    nodes, selected: 'Endor', clearEffects() {}, renderTelemetry() {}, renderFlights() {},
    find: () => summary,
  });
  const players = [
    { id: 'one', planet: 'Endor', life: 3, defense: 0, shielded: false, forfeited: false,
      buildLocations: ['Pulse Cannon', null, 'Ablative Plating', null] as (string | null)[] },
    { id: 'two', planet: 'Hermes', life: 3, defense: 0, shielded: false, forfeited: false,
      buildLocations: [null, 'Deflector Array', null, null] as (string | null)[] },
  ];
  const match = { order: ['one', 'two'], players, currentTurn: 'one', choosing: null as string | null };
  const seats = [{ id: 'one', name: 'Ada' }, { id: 'two', name: 'Mira' }];
  return { map, nodes, players, match, seats };
}

test('stellar map follows Turn changes while allowing inspection during a Turn', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElementNS: (_ns: string, tag: string) => new Element(tag) } });
  try {
    const { map, match, seats, players } = setup();
    map.render(match, seats);
    assert.equal(map.selected, 'Endor');
    map.selected = 'Gem';
    map.render(match, seats);
    assert.equal(map.selected, 'Gem');
    match.currentTurn = 'two';
    map.render(match, seats);
    assert.equal(map.selected, 'Hermes');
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
