import { randomBytes, randomInt } from 'node:crypto';

export type Planet = 'Hermes' | 'Endor' | 'Arak' | 'Gem';
export const planets: Planet[] = ['Hermes', 'Endor', 'Arak', 'Gem'];
export type ResourcePower = 'Metal' | 'Energy' | 'Crystal' | 'Supply Cache' | 'Overcharge' | 'Breach' | 'Shield';
export type Credit = 1 | 5 | 10;
export class MatchSetupError extends Error {}

export const structures = [
  { name: 'Pulse Cannon', role: 'Weapon', cost: { Metal: 1 }, credits: 3, effect: '2 immediate damage at normal range' },
  { name: 'Attack Missile', role: 'Weapon', cost: { Energy: 2, Crystal: 1 }, credits: 10, effect: '3 damage at normal range, delayed one owner Turn' },
  { name: 'Ablative Plating', role: 'Defense', cost: { Energy: 1 }, credits: 3, effect: 'Continuous +1 Defense' },
  { name: 'Deflector Array', role: 'Defense', cost: { Metal: 1, Crystal: 2 }, credits: 10, effect: 'Destroy to redirect a planet-targeting strike to a random adjacent living Planet' },
  { name: 'Credit Foundry', role: 'Economy', cost: { Crystal: 1, Energy: 1 }, credits: 15, effect: 'Draw one extra Space credit card at Turn start' },
  { name: 'Mine', role: 'Economy', cost: { Metal: 1, Energy: 1 }, credits: 15, effect: 'Draw one extra Resource/Power card at Turn start' },
  { name: 'Recycling Centre', role: 'Utility', cost: { Metal: 2, Crystal: 1 }, credits: 10, effect: 'One extra Resource card on Salvage, capped at original payment' },
  { name: 'Survey Array', role: 'Utility', cost: { Crystal: 1 }, credits: 3, effect: 'Choose normal Resource/Power draw from top two, plus one candidate per additional copy' },
] as const;

function shuffle<T>(cards: T[], randomIndex: (upper: number) => number): void {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
}

export class Deck<T> {
  private drawPile: T[];
  private discardPile: T[] = [];

  constructor(cards: T[], private readonly randomIndex: (upper: number) => number = randomInt) {
    this.drawPile = [...cards];
    shuffle(this.drawPile, this.randomIndex);
  }

  draw(): T | undefined {
    if (!this.drawPile.length && this.discardPile.length) {
      this.drawPile = this.discardPile;
      this.discardPile = [];
      shuffle(this.drawPile, this.randomIndex);
    }
    return this.drawPile.pop();
  }

  discard(cards: T[]): void { this.discardPile.push(...cards); }
  returnToTop(cards: T[]): void { this.drawPile.push(...[...cards].reverse()); }
}

type Installed = { name: string; resources: ResourcePower[]; creditCost: number };
type Player = {
  id: string;
  planet: Planet | null;
  life: number | null;
  locations: (Installed | null)[];
  resources: ResourcePower[];
  credits: number;
  forfeited: boolean;
};

function selected<T>(hand: T[], indices: unknown): T[] | null {
  if (!Array.isArray(indices) || !indices.every((index) => Number.isInteger(index) && index >= 0 && index < hand.length) ||
      new Set(indices).size !== indices.length) return null;
  return indices.map((index: number) => hand[index]);
}

function removeSelected<T>(hand: T[], indices: number[]): T[] {
  const cards = indices.map((index) => hand[index]);
  for (const index of [...indices].sort((a, b) => b - a)) hand.splice(index, 1);
  return cards;
}

type TradeSide = { resources: ResourcePower[]; credits: number; structure?: { location: number; destination: number } };
type Trade = { id: string; from: string; to: string; offer: TradeSide; request: TradeSide;
  offeredStructure?: Installed; requestedStructure?: Installed };

function tradeSide(value: unknown): TradeSide | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const side = value as Record<string, unknown>;
  if (!Array.isArray(side.resources) || !side.resources.every((card) =>
    ['Metal', 'Energy', 'Crystal', 'Supply Cache', 'Overcharge', 'Breach', 'Shield'].includes(card)) ||
    typeof side.credits !== 'number' || !Number.isSafeInteger(side.credits) || side.credits < 0) return null;
  if (side.structure !== undefined) {
    if (!side.structure || typeof side.structure !== 'object' || Array.isArray(side.structure)) return null;
    const structure = side.structure as Record<string, unknown>;
    if (!Number.isInteger(structure.location) || !Number.isInteger(structure.destination)) return null;
    return { resources: side.resources, credits: side.credits,
      structure: { location: structure.location as number, destination: structure.destination as number } };
  }
  return { resources: side.resources, credits: side.credits };
}

function contains<T>(hand: T[], cards: T[]): boolean {
  const available = [...hand];
  for (const card of cards) {
    const index = available.indexOf(card);
    if (index < 0) return false;
    available.splice(index, 1);
  }
  return true;
}

function transfer<T>(from: T[], to: T[], cards: T[]): void {
  for (const card of cards) {
    from.splice(from.indexOf(card), 1);
    to.push(card);
  }
}

export class Match {
  readonly order: string[];
  readonly players: Player[];
  readonly resourceDeck: Deck<ResourcePower>;
  readonly creditDeck: Deck<Credit>;
  readonly supply = structures.map((design) => ({ ...design, available: 2 }));
  stage: 'selection' | 'ready' | 'finished' = 'selection';
  winner: string | null = null;
  currentTurn: string | null = null;
  turnStarted = false;
  mainActionTaken = false;
  private trades: Trade[] = [];
  private surveyCandidates: ResourcePower[] = [];
  private powerPlayed = false;

  constructor(ids: string[], randomIndex: (upper: number) => number = randomInt) {
    const resources: ResourcePower[] = [
      ...(['Metal', 'Energy', 'Crystal'] as const).flatMap((card) => Array<ResourcePower>(20).fill(card)),
      ...(['Supply Cache', 'Overcharge', 'Breach', 'Shield'] as const).flatMap((card) => Array<ResourcePower>(4).fill(card)),
    ];
    const credits: Credit[] = ([1, 5, 10] as const).flatMap((card) => Array<Credit>(12).fill(card));
    if (ids.length < 2 || ids.length > 4 || resources.length < ids.length * 4 || credits.length < ids.length * 3) {
      throw new MatchSetupError('Insufficient deck capacity or invalid roster for Match setup.');
    }
    this.order = [...ids];
    shuffle(this.order, randomIndex);
    this.players = this.order.map((id) => ({ id, planet: null, life: null, locations: [], resources: [], credits: 0, forfeited: false }));
    this.resourceDeck = new Deck(resources, randomIndex);
    this.creditDeck = new Deck(credits, randomIndex);
  }

  get choosing(): string | null {
    return this.stage === 'selection' ? this.players.find((player) => !player.forfeited && !player.planet)?.id ?? null : null;
  }

  choose(id: string, value: unknown): string | null {
    if (this.stage !== 'selection' || this.choosing !== id) return 'It is not your turn to choose a Planet.';
    if (typeof value !== 'string' || !planets.some((planet) => planet === value) ||
        this.players.some((player) => !player.forfeited && player.planet === value)) return 'That Planet is not available.';
    const player = this.players.find((entry) => entry.id === id);
    if (!player) return 'Seat not found.';
    const planet = planets.find((entry) => entry === value);
    if (!planet) return 'That Planet is not available.';
    player.planet = planet;
    player.life = 3;
    player.locations = Array(planet === 'Endor' ? 5 : 4).fill(null);
    if (!this.choosing) this.deal();
    return null;
  }

  private deal(startImmediately = true): void {
    const active = this.players.filter((player) => !player.forfeited);
    for (let round = 0; round < 3; round++) {
      for (const player of active) {
        const card = this.resourceDeck.draw();
        if (card === undefined) throw new Error('Resource/Power deck exhausted during setup.');
        player.resources.push(card);
      }
    }
    for (let round = 0; round < 2; round++) {
      for (const player of active) {
        if (!this.drawCredit(player)) throw new Error('Space credit deck exhausted during setup.');
      }
    }
    this.stage = 'ready';
    this.currentTurn = this.order[0];
    if (startImmediately) this.startTurn();
  }

  private startTurn(): void {
    const player = this.players.find((entry) => entry.id === this.currentTurn);
    if (!player) throw new Error('Current Turn Seat not found.');
    this.turnStarted = true;
    this.mainActionTaken = false;
    this.powerPlayed = false;
    this.surveyCandidates = [];
    const surveys = player.locations.filter((structure) => structure?.name === 'Survey Array').length;
    const resource = surveys ? undefined : this.resourceDeck.draw();
    if (surveys) {
      for (let i = 0; i < surveys + 1; i++) {
        const card = this.resourceDeck.draw();
        if (card !== undefined) this.surveyCandidates.push(card);
      }
    }
    if (resource !== undefined) player.resources.push(resource);
    this.drawCredit(player);
    if (!this.surveyCandidates.length) this.finishTurnStart(player);
  }

  resumeTurn(id: string): void {
    if (this.stage === 'ready' && this.currentTurn === id && !this.turnStarted) this.startTurn();
  }

  private finishTurnStart(player: Player): void {
    for (const structure of player.locations) {
      if (structure?.name === 'Mine') {
        const card = this.resourceDeck.draw();
        if (card !== undefined) player.resources.push(card);
      } else if (structure?.name === 'Credit Foundry') {
        this.drawCredit(player);
      }
    }
  }

  private drawCredit(player: Player): boolean {
    const card = this.creditDeck.draw();
    if (card === undefined) return false;
    player.credits += card;
    this.creditDeck.discard([card]);
    return true;
  }

  chooseSurvey(id: string, index: unknown): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id) return 'It is not your Turn.';
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= this.surveyCandidates.length) {
      return 'Select a Survey Array candidate.';
    }
    const player = this.players.find((entry) => entry.id === id);
    if (!player) return 'Seat not found.';
    player.resources.push(this.surveyCandidates.splice(index, 1)[0]);
    this.resourceDeck.returnToTop(this.surveyCandidates);
    this.surveyCandidates = [];
    this.finishTurnStart(player);
    return null;
  }

  playPower(id: string, index: unknown): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id) return 'It is not your Turn.';
    if (this.surveyCandidates.length) return 'Choose a Survey Array card first.';
    if (this.mainActionTaken) return 'Play a Power card before your Main action.';
    if (this.powerPlayed) return 'You have already played a Power card this Turn.';
    const player = this.players.find((entry) => entry.id === id);
    if (!player) return 'Seat not found.';
    if (typeof index !== 'number' || !Number.isInteger(index) || player.resources[index] !== 'Supply Cache') {
      return 'Only Supply Cache can be played until combat is available.';
    }
    this.resourceDeck.discard(player.resources.splice(index, 1));
    const card = this.resourceDeck.draw();
    if (card !== undefined) player.resources.push(card);
    this.powerPlayed = true;
    return null;
  }

  drawAction(id: string): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id) return 'It is not your Turn.';
    if (this.surveyCandidates.length) return 'Choose a Survey Array card first.';
    if (this.mainActionTaken) return 'You have already taken a Main action.';
    const player = this.players.find((entry) => entry.id === id);
    if (!player) return 'Seat not found.';
    const card = this.resourceDeck.draw();
    if (card !== undefined) player.resources.push(card);
    this.mainActionTaken = true;
    return null;
  }

  exchange(id: string, index: unknown): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id) return 'It is not your Turn.';
    if (this.surveyCandidates.length) return 'Choose a Survey Array card first.';
    if (this.mainActionTaken) return 'You have already taken a Main action.';
    const player = this.players.find((entry) => entry.id === id);
    if (!player) return 'Seat not found.';
    if (typeof index !== 'number' || !Number.isInteger(index) ||
        !['Metal', 'Energy', 'Crystal'].includes(player.resources[index])) return 'Select a Resource card to exchange.';
    this.resourceDeck.discard(player.resources.splice(index, 1));
    this.drawCredit(player);
    this.mainActionTaken = true;
    return null;
  }

  build(id: string, name: unknown, location: unknown, resources: unknown, credits: unknown): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id) return 'It is not your Turn.';
    if (this.surveyCandidates.length) return 'Choose a Survey Array card first.';
    if (this.mainActionTaken) return 'You have already taken a Main action.';
    const player = this.players.find((entry) => entry.id === id);
    if (!player) return 'Seat not found.';
    const design = this.supply.find((entry) => entry.name === name);
    if (!design || design.available < 1) return 'That Structure is unavailable.';
    if (typeof location !== 'number' || !Number.isInteger(location) || location < 0 ||
        location >= player.locations.length || player.locations[location] !== null) return 'Select an open Build location.';
    const paidResources = selected(player.resources, resources);
    const required = Object.entries(design.cost).flatMap(([card, count]) => Array<string>(count).fill(card));
    if (!paidResources || paidResources.length !== required.length ||
        [...paidResources].sort().join('|') !== required.sort().join('|')) return 'Select exactly the required Resource cards.';
    if (typeof credits !== 'number' || !Number.isSafeInteger(credits) || credits < design.credits || credits > player.credits) {
      return 'Select enough Space credit without exceeding your balance.';
    }
    const payment = removeSelected(player.resources, resources as number[]);
    player.credits -= credits;
    player.locations[location] = { name: design.name, resources: payment, creditCost: design.credits };
    design.available--;
    this.mainActionTaken = true;
    return null;
  }

  salvage(id: string, location: unknown, resources: unknown): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id || !this.turnStarted) return 'It is not your Turn.';
    if (this.surveyCandidates.length) return 'Choose a Survey Array card first.';
    if (this.mainActionTaken) return 'You have already taken a Main action.';
    const player = this.players.find((entry) => entry.id === id);
    if (!player) return 'Seat not found.';
    if (typeof location !== 'number' || !Number.isInteger(location) || location < 0 || location >= player.locations.length) {
      return 'Select an installed Structure.';
    }
    const installed = player.locations[location];
    if (!installed) return 'Select an installed Structure.';
    const recycling = player.locations.filter((structure) => structure?.name === 'Recycling Centre').length;
    const count = Math.min(installed.resources.length, Math.floor(installed.resources.length / 2) + recycling);
    if (!Array.isArray(resources) || resources.length !== count ||
      !resources.every((resource) => resource === 'Metal' || resource === 'Energy' || resource === 'Crystal') ||
      !contains(installed.resources, resources)) return 'Choose the required Resource refund from the original payment.';
    transfer(installed.resources, player.resources, resources);
    player.credits += Math.floor(installed.creditCost / 2);
    this.returnStructure(player, location, installed);
    this.mainActionTaken = true;
    return null;
  }

  private returnStructure(player: Player, location: number, installed: Installed): void {
    this.resourceDeck.discard(installed.resources);
    player.locations[location] = null;
    const design = this.supply.find((entry) => entry.name === installed.name);
    if (!design) throw new Error('Installed Structure design not found.');
    design.available++;
  }

  endTurn(id: string, nextConnected: boolean): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id) return 'It is not your Turn.';
    if (this.surveyCandidates.length) return 'Choose a Survey Array card first.';
    if (!this.mainActionTaken) return 'Take a Main action before ending your Turn.';
    this.trades = this.trades.filter((trade) => trade.from !== id || (!trade.offer.structure && !trade.request.structure));
    this.currentTurn = this.order[(this.order.indexOf(id) + 1) % this.order.length];
    this.turnStarted = false;
    this.mainActionTaken = false;
    this.powerPlayed = false;
    if (nextConnected) this.startTurn();
    return null;
  }

  offerTrade(id: string, target: unknown, offered: unknown, requested: unknown): string | null {
    const from = this.players.find((player) => player.id === id && !player.forfeited);
    const to = this.players.find((player) => player.id === target && !player.forfeited);
    const offer = tradeSide(offered);
    const request = tradeSide(requested);
    if (this.stage !== 'ready' || !from || !to || from === to || !offer || !request) return 'Invalid trade proposal.';
    if (!contains(from.resources, offer.resources) || from.credits < offer.credits) return 'You do not hold the offered cards or credits.';
    if ((offer.structure || request.structure) &&
      (this.currentTurn !== id || !this.turnStarted || this.mainActionTaken || this.surveyCandidates.length > 0)) {
      return 'A Structure trade requires your Turn and an unused Main action.';
    }
    if (!this.validStructureTransfer(from, to, offer) || !this.validStructureTransfer(to, from, request)) {
      return 'Structure trades require installed Structures and open destinations.';
    }
    this.trades.push({ id: randomBytes(16).toString('hex'), from: id, to: to.id, offer, request,
      ...(offer.structure ? { offeredStructure: from.locations[offer.structure.location] ?? undefined } : {}),
      ...(request.structure ? { requestedStructure: to.locations[request.structure.location] ?? undefined } : {}) });
    return null;
  }

  private validStructureTransfer(from: Player, to: Player, side: TradeSide): boolean {
    if (!side.structure) return true;
    const { location, destination } = side.structure;
    return location >= 0 && location < from.locations.length && from.locations[location] !== null &&
      destination >= 0 && destination < to.locations.length && to.locations[destination] === null;
  }

  respondTrade(id: string, tradeId: unknown, accept: boolean, connected: (id: string) => boolean): string | null {
    const index = this.trades.findIndex((entry) => entry.id === tradeId);
    const trade = this.trades[index];
    if (!trade || (accept ? trade.to !== id : trade.from !== id && trade.to !== id)) return 'Trade not found.';
    if (!accept) {
      this.trades.splice(index, 1);
      return null;
    }
    const from = this.players.find((player) => player.id === trade.from && !player.forfeited);
    const to = this.players.find((player) => player.id === trade.to && !player.forfeited);
    if (!from || !to || this.stage !== 'ready' ||
      !contains(from.resources, trade.offer.resources) || from.credits < trade.offer.credits ||
      !contains(to.resources, trade.request.resources) || to.credits < trade.request.credits ||
      !this.validStructureTransfer(from, to, trade.offer) || !this.validStructureTransfer(to, from, trade.request) ||
      (trade.offer.structure && from.locations[trade.offer.structure.location] !== trade.offeredStructure) ||
      (trade.request.structure && to.locations[trade.request.structure.location] !== trade.requestedStructure) ||
      ((trade.offer.structure || trade.request.structure) && this.surveyCandidates.length > 0) ||
      ((trade.offer.structure || trade.request.structure) &&
        (this.currentTurn !== trade.from || !this.turnStarted || this.mainActionTaken || !connected(trade.from)))) {
      return 'Trade can no longer be completed; decline or cancel it.';
    }
    transfer(from.resources, to.resources, trade.offer.resources);
    transfer(to.resources, from.resources, trade.request.resources);
    from.credits += trade.request.credits - trade.offer.credits;
    to.credits += trade.offer.credits - trade.request.credits;
    for (const [source, destination, side] of [[from, to, trade.offer], [to, from, trade.request]] as const) {
      if (side.structure) {
        destination.locations[side.structure.destination] = source.locations[side.structure.location];
        source.locations[side.structure.location] = null;
        this.mainActionTaken = true;
      }
    }
    this.trades.splice(index, 1);
    return null;
  }

  forfeit(id: string, connected: (id: string) => boolean): string | null {
    const player = this.players.find((entry) => entry.id === id);
    if (this.stage !== 'selection' || !player || player.forfeited) return 'That Seat cannot forfeit during setup.';
    player.forfeited = true;
    player.life = player.life === null ? null : 0;
    player.locations = [];
    player.planet = null;
    const index = this.order.indexOf(id);
    if (index >= 0) this.order.splice(index, 1);
    const remaining = this.players.filter((entry) => !entry.forfeited);
    if (remaining.length === 1) {
      this.stage = 'finished';
      this.winner = remaining[0].id;
    } else if (!this.choosing) this.deal(connected(this.order[0]));
    return null;
  }

  snapshot(viewer: string | undefined, paused: boolean) {
    const own = this.players.find((player) => player.id === viewer && !player.forfeited);
    return {
      stage: this.stage, order: this.order, choosing: this.choosing, paused, winner: this.winner,
      currentTurn: this.currentTurn, turnStarted: this.turnStarted, mainActionTaken: this.mainActionTaken,
      powerPlayed: this.powerPlayed,
      ...(own ? { trades: this.trades.filter((trade) => trade.from === own.id || trade.to === own.id)
        .map(({ id, from, to, offer, request }) => ({ id, from, to, offer, request })) } : {}),
      ...(own?.id === this.currentTurn ? { surveyCandidates: this.surveyCandidates } : {}),
      players: this.players.map(({ id, planet, life, locations, forfeited }) => ({ id, planet, life, locations: locations.length,
        buildLocations: locations.map((structure) => structure?.name ?? null), forfeited })),
      supply: this.supply,
      ...(own ? { viewerId: own.id, hand: { resources: own.resources, credits: own.credits } } : {}),
    };
  }
}
