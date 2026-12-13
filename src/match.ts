import { randomBytes, randomInt } from 'node:crypto';
import { deserialize, serialize } from 'node:v8';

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
  { name: 'Greenhouse', role: 'Utility', cost: { Metal: 2 }, credits: 5, effect: 'Once per Turn, spend your Main action and discard a Crystal to gain 1 Life, up to 4' },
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
  state() { return { drawPile: this.drawPile, discardPile: this.discardPile }; }
  restore(state: { drawPile: T[]; discardPile: T[] }): void {
    this.drawPile = state.drawPile;
    this.discardPile = state.discardPile;
  }
}

type Installed = { name: string; resources: ResourcePower[]; creditCost: number; covered?: Installed };
type Player = {
  id: string;
  planet: Planet | null;
  life: number | null;
  locations: (Installed | null)[];
  resources: ResourcePower[];
  credits: number;
  forfeited: boolean;
  shielded: boolean;
  overcharge: boolean;
  breach: boolean;
  missileLaunches: number;
};

type Strike = {
  order: number;
  attacker: string;
  target: string;
  targetLocation?: number;
  damage: number;
  breach: boolean;
  nextTurn: number;
  repeatsRemaining: number;
};

type PendingDefense = { strike: Strike; target: string; due: boolean };
export type MatchEvent =
  | { kind: 'draw'; player: string }
  | { kind: 'planet'; player: string; planet: Planet }
  | { kind: 'turn'; player: string }
  | { kind: 'power'; player: string }
  | { kind: 'build'; player: string; structure: string; location: number }
  | { kind: 'salvage'; player: string; structure: string; location: number }
  | { kind: 'exchange'; player: string }
  | { kind: 'greenhouse'; player: string; location: number; life: number }
  | { kind: 'launch'; player: string; target: string; delayed: boolean; flightId: number }
  | { kind: 'redirect'; player: string; from: string; target: string; flightId: number }
  | { kind: 'strike'; player: string; target: string; damage: number; location?: number;
      structure?: string; covered?: string; destroyed?: boolean; flightId: number }
  | { kind: 'elimination'; player: string }
  | { kind: 'forfeit'; player: string };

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

function requireComputerAction(error: string | null, action: string): true {
  if (error) throw new Error(`Computer ${action} was rejected: ${error}`);
  return true;
}

export class Match {
  readonly order: string[];
  readonly players: Player[];
  readonly resourceDeck: Deck<ResourcePower>;
  readonly creditDeck: Deck<Credit>;
  readonly supply = structures.map((design) => ({ ...design, available: 4 }));
  private readonly randomIndex: (upper: number) => number;
  stage: 'selection' | 'ready' | 'finished' = 'selection';
  winner: string | null = null;
  currentTurn: string | null = null;
  turnStarted = false;
  mainActionTaken = false;
  private trades: Trade[] = [];
  private surveyCandidates: ResourcePower[] = [];
  private powerPlayed = false;
  private readonly turnsTaken = new Map<string, number>();
  private strikes: Strike[] = [];
  private nextStrikeOrder = 0;
  private pendingDefense: PendingDefense | null = null;
  private events: MatchEvent[] = [];
  onCheckpoint?: (completedSeat: string | null) => void;

  takeEvents(): MatchEvent[] {
    return this.events.splice(0);
  }

  private giveResource(player: Player, card: ResourcePower): void {
    player.resources.push(card);
    this.events.push({ kind: 'draw', player: player.id });
  }

  save(): string {
    return serialize({
      order: this.order, players: this.players, resourceDeck: this.resourceDeck.state(),
      creditDeck: this.creditDeck.state(), supply: this.supply, supplyVersion: 2, stage: this.stage,
      winner: this.winner, currentTurn: this.currentTurn, turnStarted: this.turnStarted,
      mainActionTaken: this.mainActionTaken, trades: this.trades, surveyCandidates: this.surveyCandidates,
      powerPlayed: this.powerPlayed, turnsTaken: this.turnsTaken, strikes: this.strikes,
      nextStrikeOrder: this.nextStrikeOrder, pendingDefense: this.pendingDefense,
    }).toString('base64');
  }

  static restore(data: string, randomIndex: (upper: number) => number = randomInt): Match {
    const state = deserialize(Buffer.from(data, 'base64')) as {
      order: string[]; players: Player[]; resourceDeck: ReturnType<Deck<ResourcePower>['state']>;
      creditDeck: ReturnType<Deck<Credit>['state']>; supply: Match['supply']; supplyVersion?: number; stage: Match['stage'];
      winner: string | null; currentTurn: string | null; turnStarted: boolean; mainActionTaken: boolean;
      trades: Trade[]; surveyCandidates: ResourcePower[]; powerPlayed: boolean;
      turnsTaken: Map<string, number>; strikes: Strike[]; nextStrikeOrder: number; pendingDefense?: PendingDefense | null;
    };
    if (!Array.isArray(state.order) || !Array.isArray(state.players) || !(state.turnsTaken instanceof Map)) {
      throw new Error('Invalid saved Match.');
    }
    const match = new Match(state.players.map((player) => player.id), randomIndex);
    match.order.splice(0, match.order.length, ...state.order);
    match.players.splice(0, match.players.length, ...state.players);
    match.resourceDeck.restore(state.resourceDeck);
    match.creditDeck.restore(state.creditDeck);
    if (state.supplyVersion !== undefined && state.supplyVersion !== 2) throw new Error('Unsupported saved Structure supply version.');
    const savedSupply = new Map(state.supply.map((design) => [design.name, design]));
    match.supply.splice(0, match.supply.length, ...match.supply.map((design) => {
      const saved = savedSupply.get(design.name);
      return saved ? { ...design, ...saved, available: saved.available + (state.supplyVersion === undefined ? 2 : 0) } : design;
    }));
    for (const player of match.players) player.missileLaunches ??= 0;
    match.stage = state.stage;
    match.winner = state.winner;
    match.currentTurn = state.currentTurn;
    match.turnStarted = state.turnStarted;
    match.mainActionTaken = state.mainActionTaken;
    match.trades = state.trades;
    match.surveyCandidates = state.surveyCandidates;
    match.powerPlayed = state.powerPlayed;
    for (const [id, count] of state.turnsTaken) match.turnsTaken.set(id, count);
    match.strikes = state.strikes;
    match.nextStrikeOrder = state.nextStrikeOrder;
    match.pendingDefense = state.pendingDefense ?? null;
    return match;
  }

  constructor(ids: string[], randomIndex: (upper: number) => number = randomInt) {
    this.randomIndex = randomIndex;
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
    this.players = this.order.map((id) => ({
      id, planet: null, life: null, locations: [], resources: [], credits: 0,
      forfeited: false, shielded: false, overcharge: false, breach: false, missileLaunches: 0,
    }));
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
    this.events.push({ kind: 'planet', player: id, planet });
    if (!this.choosing) this.deal();
    return null;
  }

  useGreenhouse(id: string, location: unknown): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id) return 'It is not your Turn.';
    if (this.surveyCandidates.length) return 'Choose a Survey Array card first.';
    if (this.mainActionTaken) return 'You have already taken a Main action.';
    const player = this.players.find((entry) => entry.id === id);
    if (!player) return 'Seat not found.';
    if (typeof location !== 'number' || !Number.isInteger(location) ||
        location < 0 || location >= player.locations.length ||
        !this.findInstalled(player.locations[location], 'Greenhouse')) {
      return 'Select an installed Greenhouse.';
    }
    if (player.life === null || player.life >= 4) return 'Your Planet is already at its 4-Life maximum.';
    const crystal = player.resources.indexOf('Crystal');
    if (crystal < 0) return 'You need a Crystal resource card to use the Greenhouse.';
    this.resourceDeck.discard(player.resources.splice(crystal, 1));
    player.life++;
    this.mainActionTaken = true;
    this.events.push({ kind: 'greenhouse', player: id, location, life: player.life });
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
    for (const player of active) player.credits = 5;
    this.stage = 'ready';
    this.currentTurn = this.order[0];
    this.onCheckpoint?.(null);
    if (startImmediately) this.startTurn();
  }

  private startTurn(): void {
    const player = this.players.find((entry) => entry.id === this.currentTurn);
    if (!player) throw new Error('Current Turn Seat not found.');
    this.turnsTaken.set(player.id, (this.turnsTaken.get(player.id) ?? 0) + 1);
    this.resolveDueStrikes(player.id);
    if (this.pendingDefense) return;
    this.completeTurnStart(player);
  }

  private completeTurnStart(player: Player): void {
    if (this.stage !== 'ready' || player.forfeited) {
      this.turnStarted = false;
      if (this.stage !== 'ready') this.onCheckpoint?.(player.id);
      return;
    }
    player.shielded = false;
    this.turnStarted = true;
    this.events.push({ kind: 'turn', player: player.id });
    this.mainActionTaken = false;
    this.powerPlayed = false;
    this.surveyCandidates = [];
    const surveys = this.installedStructures(player).filter((structure) => structure.name === 'Survey Array').length;
    const resource = surveys ? undefined : this.resourceDeck.draw();
    if (surveys) {
      for (let i = 0; i < surveys + 1; i++) {
        const card = this.resourceDeck.draw();
        if (card !== undefined) this.surveyCandidates.push(card);
      }
    }
    if (resource !== undefined) this.giveResource(player, resource);
    if (player.planet === 'Hermes' && (this.turnsTaken.get(player.id) ?? 0) % 2 === 0) {
      const card = this.resourceDeck.draw();
      if (card !== undefined) this.giveResource(player, card);
    }
    player.credits += player.planet === 'Gem' ? 1 : 2;
    if (!this.surveyCandidates.length) this.finishTurnStart(player);
  }

  resumeTurn(id: string, connected: (id: string) => boolean): void {
    if (this.stage === 'ready' && this.currentTurn === id && !this.turnStarted && !this.pendingDefense) {
      this.startTurn();
      if (this.stage === 'ready' && !this.turnStarted && !this.pendingDefense) this.advanceAfter(id, connected);
    }
  }

  resumeEliminatedSlot(connected: (id: string) => boolean = () => false): void {
    if (this.stage !== 'ready' || this.turnStarted || !this.currentTurn || this.pendingDefense) return;
    const id = this.currentTurn;
    if (!this.players.find((player) => player.id === id)?.forfeited) return;
    this.turnsTaken.set(id, (this.turnsTaken.get(id) ?? 0) + 1);
    this.resolveDueStrikes(id);
    if (this.stage !== 'ready') this.onCheckpoint?.(id);
    else this.advanceAfter(id, connected);
  }

  private finishTurnStart(player: Player): void {
    for (const structure of this.installedStructures(player)) {
      if (structure?.name === 'Mine') {
        const card = this.resourceDeck.draw();
        if (card !== undefined) this.giveResource(player, card);
      } else if (structure?.name === 'Credit Foundry') {
        this.drawCredit(player);
      }
    }
  }

  private drawCredit(player: Player, reduction = 0): boolean {
    const card = this.creditDeck.draw();
    if (card === undefined) return false;
    player.credits += Math.max(0, card - reduction);
    this.creditDeck.discard([card]);
    return true;
  }

  private installedStructures(player: Player): Installed[] {
    const installed: Installed[] = [];
    for (const site of player.locations) {
      for (let structure = site; structure; structure = structure.covered ?? null) installed.push(structure);
    }
    return installed;
  }

  private findInstalled(site: Installed | null | undefined, name: string): Installed | undefined {
    for (let structure = site; structure; structure = structure.covered ?? null) {
      if (structure.name === name) return structure;
    }
    return undefined;
  }

  private resourcePaymentIndices(hand: ResourcePower[], required: ResourcePower[]): number[] | null {
    const indices: number[] = [];
    for (const resource of required) {
      const index = hand.findIndex((card, candidate) => card === resource && !indices.includes(candidate));
      if (index < 0) return null;
      indices.push(index);
    }
    return indices;
  }

  private buildCreditCost(player: Player, design: typeof structures[number]): number {
    const percentage = player.planet === 'Gem' ? 65
      : player.planet === 'Endor' ? 130
        : player.planet === 'Arak' && design.role === 'Defense' ? 160 : 100;
    return Math.ceil(design.credits * percentage / 100);
  }

  chooseSurvey(id: string, index: unknown): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id) return 'It is not your Turn.';
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= this.surveyCandidates.length) {
      return 'Select a Survey Array candidate.';
    }
    const player = this.players.find((entry) => entry.id === id);
    if (!player) return 'Seat not found.';
    this.giveResource(player, this.surveyCandidates.splice(index, 1)[0]);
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
    if (typeof index !== 'number' || !Number.isInteger(index) ||
        !['Supply Cache', 'Overcharge', 'Breach', 'Shield'].includes(player.resources[index])) {
      return 'Select a Power card to play.';
    }
    const [card] = player.resources.splice(index, 1);
    this.resourceDeck.discard([card]);
    this.events.push({ kind: 'power', player: id });
    if (card === 'Supply Cache') {
      const drawn = this.resourceDeck.draw();
      if (drawn !== undefined) this.giveResource(player, drawn);
    } else if (card === 'Overcharge') player.overcharge = true;
    else if (card === 'Breach') player.breach = true;
    else if (card === 'Shield') player.shielded = true;
    this.powerPlayed = true;
    return null;
  }

  attack(
    id: string,
    weaponLocation: unknown,
    targetId: unknown,
    targetLocation: unknown,
    connected: (id: string) => boolean,
  ): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id || !this.turnStarted) return 'It is not your Turn.';
    if (this.surveyCandidates.length) return 'Choose a Survey Array card first.';
    if (this.mainActionTaken) return 'You have already taken a Main action.';
    const attacker = this.players.find((player) => player.id === id && !player.forfeited);
    if (!attacker) return 'Seat not found.';
    if (typeof weaponLocation !== 'number' || !Number.isInteger(weaponLocation) ||
        weaponLocation < 0 || weaponLocation >= attacker.locations.length) return 'Select an installed Weapon.';
    const weapon = this.findInstalled(attacker.locations[weaponLocation], 'Pulse Cannon') ??
      this.findInstalled(attacker.locations[weaponLocation], 'Attack Missile');
    if (!weapon || (weapon.name !== 'Pulse Cannon' && weapon.name !== 'Attack Missile')) {
      return 'Select an installed Weapon.';
    }
    if (typeof targetId !== 'string') return 'Select a living Player as the Attack target.';
    const target = this.players.find((player) => player.id === targetId && !player.forfeited);
    if (!target || target === attacker) return 'Select a different living Player as the Attack target.';
    if (!this.adjacentPlayers(id).includes(targetId)) return 'Attack target is out of range.';
    if (targetLocation !== undefined &&
        (typeof targetLocation !== 'number' || !Number.isInteger(targetLocation) ||
          targetLocation < 0 || targetLocation >= target.locations.length)) {
      return 'Select a valid Build location or the Planet.';
    }
    const delayed = weapon.name === 'Attack Missile';
    const resourceCost: ResourcePower[] = ['Energy'];
    if (delayed && attacker.missileLaunches > 0) resourceCost.push('Energy', 'Crystal');
    const payment = this.resourcePaymentIndices(attacker.resources, resourceCost);
    if (!payment) {
      return delayed && attacker.missileLaunches > 0
        ? 'A repeat Attack Missile needs 2 Energy and 1 Crystal, including its weapon-use Energy.'
        : 'You need one Energy resource card to use a weapon.';
    }
    const strike: Strike = {
      order: this.nextStrikeOrder++,
      attacker: id,
      target: targetId,
      ...(targetLocation === undefined ? {} : { targetLocation }),
      damage: (delayed ? 3 : 2) + (attacker.overcharge ? 1 : 0),
      breach: attacker.breach,
      nextTurn: (this.turnsTaken.get(id) ?? 0) + (delayed ? 1 : 0),
      repeatsRemaining: 0,
    };
    this.resourceDeck.discard(removeSelected(attacker.resources, payment));
    if (delayed) attacker.missileLaunches++;
    this.mainActionTaken = true;
    attacker.overcharge = false;
    attacker.breach = false;
    this.events.push({ kind: 'launch', player: id, target: targetId, delayed, flightId: strike.order });
    if (delayed) this.strikes.push(strike);
    else {
      this.resolveStrike(strike, false);
      if (!this.pendingDefense) this.completeImmediateStrike(id, connected);
    }
    return null;
  }

  private adjacentPlayers(id: string): string[] {
    const index = this.order.indexOf(id);
    if (index < 0 || this.order.length < 2) return [];
    const adjacent = new Set<string>();
    for (const direction of [-1, 1]) {
      for (let distance = 1; distance < this.order.length; distance++) {
        const candidate = this.order[(index + direction * distance + this.order.length * 2) % this.order.length];
        if (this.players.some((player) => player.id === candidate && !player.forfeited)) {
          adjacent.add(candidate);
          break;
        }
      }
    }
    return [...adjacent];
  }

  private resolveDueStrikes(attackerId: string): void {
    const turn = this.turnsTaken.get(attackerId) ?? 0;
    const due = this.strikes.filter((strike) => strike.attacker === attackerId && strike.nextTurn <= turn)
      .sort((a, b) => a.order - b.order);
    for (const strike of due) {
      const index = this.strikes.indexOf(strike);
      if (index >= 0) this.strikes.splice(index, 1);
      this.resolveStrike(strike, true);
      if (this.pendingDefense) return;
      this.scheduleRepeat(strike);
    }
    this.finishIfDecided();
  }

  private scheduleRepeat(strike: Strike): void {
    if (strike.repeatsRemaining > 0 && !this.players.find((player) => player.id === strike.target)?.forfeited) {
      strike.repeatsRemaining--;
      strike.nextTurn++;
      this.strikes.push(strike);
    }
  }

  private defenseOptions(target: Player): (number | 'shield')[] {
    const options: (number | 'shield')[] = [];
    target.locations.forEach((structure, index) => {
      if (structure?.name === 'Ablative Plating') options.push(index);
    });
    if (target.shielded) options.push('shield');
    return options;
  }

  private resolveStrike(strike: Strike, due: boolean): void {
    let target = this.players.find((player) => player.id === strike.target && !player.forfeited);
    if (!target) return;
    if (strike.targetLocation === undefined) {
      const deflectorLocation = target.locations.findIndex((structure) => structure?.name === 'Deflector Array');
      if (deflectorLocation >= 0) {
        const deflector = target.locations[deflectorLocation];
        if (deflector) this.returnStructure(target, deflectorLocation, deflector);
        const candidates = this.adjacentPlayers(target.id);
        if (candidates.length) {
          const redirectedId = candidates[this.randomIndex(candidates.length)];
          target = this.players.find((player) => player.id === redirectedId && !player.forfeited);
          if (!target) throw new Error('Deflector Array selected a non-living Player.');
          this.events.push({ kind: 'redirect', player: strike.attacker, from: strike.target, target: redirectedId, flightId: strike.order });
        }
      }
    }
    const attacker = this.players.find((player) => player.id === strike.attacker);
    const arakSuccess = attacker?.planet === 'Arak' && this.randomIndex(100) < 40;
    if (arakSuccess && !attacker?.forfeited && this.defenseOptions(target).length) {
      this.pendingDefense = { strike, target: target.id, due };
      return;
    }
    this.applyStrike(strike, target, 0);
  }

  private applyStrike(strike: Strike, target: Player, defenseToIgnore: number): void {
    const defense = this.defenseOptions(target).length;
    const damage = Math.max(0, strike.damage -
      Math.max(0, defense - (strike.breach ? 1 : 0) - defenseToIgnore));
    if (strike.targetLocation !== undefined) {
      const structure = target.locations[strike.targetLocation];
      const covered = structure?.covered?.name;
      if (damage > 0 && structure) this.returnStructure(target, strike.targetLocation, structure);
      this.events.push({ kind: 'strike', player: strike.attacker, target: target.id, damage, flightId: strike.order,
        location: strike.targetLocation, ...(structure ? { structure: structure.name } : {}),
        ...(covered ? { covered } : {}), destroyed: damage > 0 && !!structure });
      return;
    }
    const previousLife = target.life ?? 0;
    target.life = Math.max(0, previousLife - damage);
    this.events.push({ kind: 'strike', player: strike.attacker, target: target.id, damage: previousLife - target.life, flightId: strike.order });
    if (target.life === 0) this.eliminate(target);
  }

  get awaitingDefense(): boolean { return this.pendingDefense !== null; }

  chooseDefense(id: string, choice: unknown, connected: (id: string) => boolean): string | null {
    const pending = this.pendingDefense;
    if (!pending || pending.strike.attacker !== id) return 'There is no Defense choice for your Seat.';
    const target = this.players.find((player) => player.id === pending.target && !player.forfeited);
    if (!target || !this.defenseOptions(target).some((option) => option === choice)) {
      return 'Select an active Defense on the strike target.';
    }
    this.completeDefense(1, connected);
    return null;
  }

  private completeImmediateStrike(attackerId: string, connected: (id: string) => boolean): void {
    this.finishIfDecided();
    if (this.currentTurn === null) this.onCheckpoint?.(attackerId);
    else if (this.players.find((player) => player.id === attackerId)?.forfeited && this.stage === 'ready') {
      this.advanceAfter(attackerId, connected);
    }
  }

  private completeDefense(ignored: number, connected: (id: string) => boolean): void {
    const pending = this.pendingDefense;
    if (!pending) throw new Error('No Defense choice is pending.');
    this.pendingDefense = null;
    const target = this.players.find((player) => player.id === pending.target && !player.forfeited);
    if (target) this.applyStrike(pending.strike, target, ignored);
    if (!pending.due) {
      this.completeImmediateStrike(pending.strike.attacker, connected);
      return;
    }
    this.scheduleRepeat(pending.strike);
    this.resolveDueStrikes(pending.strike.attacker);
    if (this.pendingDefense) return;
    const player = this.players.find((entry) => entry.id === pending.strike.attacker);
    if (!player) throw new Error('Strike attacker not found.');
    this.completeTurnStart(player);
    if (this.stage === 'ready' && !this.turnStarted) this.advanceAfter(player.id, connected);
  }

  private eliminate(player: Player, reason: 'elimination' | 'forfeit' = 'elimination'): void {
    if (player.forfeited) return;
    player.forfeited = true;
    this.events.push({ kind: reason, player: player.id });
    player.life = 0;
    for (const [location, structure] of player.locations.entries()) {
      let installed = structure;
      while (installed) {
        this.returnStructure(player, location, installed);
        installed = player.locations[location];
      }
    }
    this.resourceDeck.discard(player.resources.splice(0));
    player.credits = 0;
    player.shielded = false;
    player.overcharge = false;
    player.breach = false;
    this.trades = this.trades.filter((trade) => trade.from !== player.id && trade.to !== player.id);
    this.strikes = this.strikes.filter((strike) => strike.target !== player.id);
  }

  private finishIfDecided(): void {
    if (this.stage !== 'ready') return;
    const living = this.players.filter((player) => !player.forfeited);
    if (living.length > 1) return;
    this.stage = 'finished';
    this.winner = living[0]?.id ?? null;
    this.currentTurn = null;
    this.turnStarted = false;
    this.mainActionTaken = false;
    this.powerPlayed = false;
    this.surveyCandidates = [];
    this.trades = [];
    this.strikes = [];
  }

  private advanceAfter(id: string, connected: (id: string) => boolean): void {
    let index = this.order.indexOf(id);
    let completed = id;
    for (let visited = 0; visited < this.order.length && this.stage === 'ready'; visited++) {
      index = (index + 1) % this.order.length;
      const nextId = this.order[index];
      const next = this.players.find((player) => player.id === nextId);
      if (!next) throw new Error('Turn Seat not found.');
      this.currentTurn = nextId;
      this.turnStarted = false;
      this.mainActionTaken = false;
      this.powerPlayed = false;
      this.surveyCandidates = [];
      this.onCheckpoint?.(completed);
      if (next.forfeited) {
        this.turnsTaken.set(nextId, (this.turnsTaken.get(nextId) ?? 0) + 1);
        this.resolveDueStrikes(nextId);
        completed = nextId;
        if (this.currentTurn === null) this.onCheckpoint?.(completed);
        continue;
      }
      if (!connected(nextId)) return;
      this.startTurn();
      if (this.turnStarted || this.pendingDefense) return;
      completed = nextId;
    }
    this.finishIfDecided();
  }

  drawAction(id: string): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id) return 'It is not your Turn.';
    if (this.surveyCandidates.length) return 'Choose a Survey Array card first.';
    if (this.mainActionTaken) return 'You have already taken a Main action.';
    const player = this.players.find((entry) => entry.id === id);
    if (!player) return 'Seat not found.';
    const card = this.resourceDeck.draw();
    if (card !== undefined) this.giveResource(player, card);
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
    this.events.push({ kind: 'exchange', player: id });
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
        location >= player.locations.length) return 'Select a valid Build location.';
    const covered = player.locations[location];
    const coveredDesign = covered && this.supply.find((entry) => entry.name === covered.name);
    const canOverlay = !!covered && design.role === 'Defense' && !covered.covered && coveredDesign?.role !== 'Defense';
    if (covered && !canOverlay) return 'Select an open site or an eligible Structure for a Defense overlay.';
    const paidResources = selected(player.resources, resources);
    const required = Object.entries(design.cost).flatMap(([card, count]) => Array<string>(count).fill(card));
    if (!paidResources || paidResources.length !== required.length ||
        [...paidResources].sort().join('|') !== required.sort().join('|')) return 'Select exactly the required Resource cards.';
    if (typeof credits !== 'number' || !Number.isSafeInteger(credits) ||
        credits < this.buildCreditCost(player, design) || credits > player.credits) {
      return 'Select enough Space credit without exceeding your balance.';
    }
    const payment = removeSelected(player.resources, resources as number[]);
    player.credits -= credits;
    player.locations[location] = {
      name: design.name, resources: payment, creditCost: design.credits,
      ...(covered ? { covered } : {}),
    };
    this.events.push({ kind: 'build', player: id, structure: design.name, location });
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
    const recycling = this.installedStructures(player).filter((structure) => structure.name === 'Recycling Centre').length;
    const count = Math.min(installed.resources.length, Math.floor(installed.resources.length / 2) + recycling);
    if (!Array.isArray(resources) || resources.length !== count ||
      !resources.every((resource) => resource === 'Metal' || resource === 'Energy' || resource === 'Crystal') ||
      !contains(installed.resources, resources)) return 'Choose the required Resource refund from the original payment.';
    transfer(installed.resources, player.resources, resources);
    player.credits += Math.floor(installed.creditCost / 2);
    this.returnStructure(player, location, installed);
    this.mainActionTaken = true;
    this.events.push({ kind: 'salvage', player: id, structure: installed.name, location });
    return null;
  }

  private returnStructure(player: Player, location: number, installed: Installed): void {
    this.resourceDeck.discard(installed.resources);
    player.locations[location] = installed.covered ?? null;
    const design = this.supply.find((entry) => entry.name === installed.name);
    if (!design) throw new Error('Installed Structure design not found.');
    design.available++;
  }

  computerStep(id: string, connected: (id: string) => boolean): boolean {
    if (this.stage === 'selection' && this.choosing === id) {
      if (!this.order.every(connected)) return false;
      const planet = planets.find((candidate) =>
        !this.players.some((player) => !player.forfeited && player.planet === candidate));
      return planet ? requireComputerAction(this.choose(id, planet), 'Planet choice') : false;
    }

    if (this.pendingDefense) {
      if (this.pendingDefense.strike.attacker !== id) return false;
      const target = this.players.find((player) => player.id === this.pendingDefense?.target);
      const option = target && this.defenseOptions(target)[0];
      return option !== undefined
        ? requireComputerAction(this.chooseDefense(id, option, connected), 'Defense choice')
        : false;
    }

    const incomingTrade = this.trades.find((trade) => trade.to === id);
    if (incomingTrade) {
      return requireComputerAction(this.respondTrade(id, incomingTrade.id, false, connected), 'Trade decline');
    }

    const player = this.players.find((entry) => entry.id === id && !entry.forfeited);
    if (this.stage !== 'ready' || this.currentTurn !== id || !this.turnStarted || !player) return false;
    if (this.surveyCandidates.length) {
      const preferred = this.surveyCandidates.findIndex((card) =>
        card === 'Metal' || card === 'Energy' || card === 'Crystal');
      return requireComputerAction(this.chooseSurvey(id, preferred < 0 ? 0 : preferred), 'Survey choice');
    }
    if (this.mainActionTaken) {
      return requireComputerAction(this.endTurn(id, connected), 'Turn end');
    }

    const weaponLocation = player.locations.findIndex((site) =>
      !!this.findInstalled(site, 'Pulse Cannon') || !!this.findInstalled(site, 'Attack Missile'));
    const hasEnergy = player.resources.includes('Energy');
    const canAttack = weaponLocation >= 0 && hasEnergy &&
      this.adjacentPlayers(id).some((target) => this.players.some((entry) => entry.id === target && !entry.forfeited));
    if (!this.powerPlayed) {
      const powerIndex = canAttack
        ? player.resources.findIndex((card) => card === 'Overcharge' || card === 'Breach')
        : player.resources.findIndex((card) => card === 'Shield') >= 0
          ? player.resources.findIndex((card) => card === 'Shield')
          : player.resources.findIndex((card) => card === 'Supply Cache');
      if (powerIndex >= 0) {
        return requireComputerAction(this.playPower(id, powerIndex), 'Power play');
      }
    }

    if (player.life !== null && player.life < 4 && player.resources.includes('Crystal')) {
      const greenhouse = player.locations.findIndex((site) => !!this.findInstalled(site, 'Greenhouse'));
      if (greenhouse >= 0) return requireComputerAction(this.useGreenhouse(id, greenhouse), 'Greenhouse action');
    }

    if (canAttack) {
      const weapon = this.findInstalled(player.locations[weaponLocation], 'Pulse Cannon') ??
        this.findInstalled(player.locations[weaponLocation], 'Attack Missile');
      const required = weapon?.name === 'Attack Missile' && player.missileLaunches > 0
        ? ['Energy', 'Energy', 'Crystal'] as ResourcePower[]
        : ['Energy'] as ResourcePower[];
      if (weapon && this.resourcePaymentIndices(player.resources, required)) {
        const target = this.adjacentPlayers(id)
          .map((targetId) => this.players.find((entry) => entry.id === targetId && !entry.forfeited))
          .filter((entry): entry is Player => !!entry)
          .sort((a, b) => (a.life ?? 0) - (b.life ?? 0))[0];
        if (target) return requireComputerAction(this.attack(id, weaponLocation, target.id, undefined, connected), 'Attack');
      }
    }

    if (player.planet !== null) {
      const owned = new Set(this.installedStructures(player).map((structure) => structure.name));
      const priorities = ['Pulse Cannon', 'Mine', 'Credit Foundry', 'Ablative Plating', 'Survey Array',
        'Greenhouse', 'Recycling Centre', 'Deflector Array', 'Attack Missile'];
      const designs = priorities.flatMap((name) => {
        const design = this.supply.find((entry) => entry.name === name && entry.available > 0);
        return design && (name === 'Ablative Plating' || !owned.has(name)) ? [design] : [];
      });
      for (const design of designs) {
        const required = Object.entries(design.cost).flatMap(([resource, count]) =>
          Array<ResourcePower>(count).fill(resource as ResourcePower));
        const payment = this.resourcePaymentIndices(player.resources, required);
        if (!payment) continue;
        const credits = this.buildCreditCost(player, design);
        if (player.credits < credits) continue;
        const location = player.locations.findIndex((site) => {
          if (!site) return true;
          if (design.role !== 'Defense' || site.covered) return false;
          return this.supply.find((entry) => entry.name === site.name)?.role !== 'Defense';
        });
        if (location >= 0) {
          return requireComputerAction(this.build(id, design.name, location, payment, credits), 'Build');
        }
      }
    }

    return requireComputerAction(this.drawAction(id), 'fallback draw');
  }

  endTurn(id: string, connected: (id: string) => boolean): string | null {
    if (this.stage !== 'ready' || this.currentTurn !== id || !this.turnStarted) return 'It is not your Turn.';
    if (this.surveyCandidates.length) return 'Choose a Survey Array card first.';
    if (!this.mainActionTaken) return 'Take a Main action before ending your Turn.';
    const player = this.players.find((entry) => entry.id === id);
    if (!player || player.forfeited) return 'That Player has been eliminated.';
    this.trades = this.trades.filter((trade) => trade.from !== id || (!trade.offer.structure && !trade.request.structure));
    this.turnStarted = false;
    this.mainActionTaken = false;
    this.powerPlayed = false;
    player.overcharge = false;
    player.breach = false;
    this.advanceAfter(id, connected);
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
    if (!player || player.forfeited || (this.stage !== 'selection' && this.stage !== 'ready')) {
      return 'That Seat cannot forfeit now.';
    }
    if (this.stage === 'selection') {
      this.events.push({ kind: 'forfeit', player: id });
      player.forfeited = true;
      player.life = player.life === null ? null : 0;
      player.locations = [];
      player.planet = null;
      const index = this.order.indexOf(id);
      if (index >= 0) this.order.splice(index, 1);
      const remaining = this.players.filter((entry) => !entry.forfeited);
      if (remaining.length <= 1) {
        this.stage = 'finished';
        this.winner = remaining[0]?.id ?? null;
      } else if (!this.choosing) this.deal(connected(this.order[0]));
      return null;
    }
    const wasCurrentTurn = this.currentTurn === id;
    const wasTurnStarted = this.turnStarted;
    if (wasCurrentTurn) {
      this.resourceDeck.returnToTop(this.surveyCandidates);
      this.surveyCandidates = [];
    }
    this.eliminate(player, 'forfeit');
    if (this.pendingDefense) {
      if (id === this.pendingDefense.strike.attacker || id === this.pendingDefense.target) {
        this.completeDefense(0, connected);
      }
      return null;
    }
    this.finishIfDecided();
    if (wasCurrentTurn && this.stage === 'ready') {
      if (!wasTurnStarted) {
        this.resumeEliminatedSlot(connected);
        return null;
      }
      this.turnStarted = false;
      this.mainActionTaken = false;
      this.powerPlayed = false;
      this.advanceAfter(id, connected);
    }
    return null;
  }

  snapshot(viewer: string | undefined, paused: boolean) {
    const own = this.players.find((player) => player.id === viewer && !player.forfeited);
    const defenseTarget = this.pendingDefense && this.players.find((player) => player.id === this.pendingDefense?.target);
    if (this.pendingDefense && !defenseTarget) throw new Error('Pending Defense target not found.');
    return {
      stage: this.stage, order: this.order, choosing: this.choosing, paused, winner: this.winner,
      currentTurn: this.currentTurn, turnStarted: this.turnStarted, mainActionTaken: this.mainActionTaken,
      powerPlayed: this.powerPlayed,
      flights: [
        ...this.strikes.map((strike) => ({
          id: strike.order, player: strike.attacker, target: strike.target,
          ...(strike.targetLocation === undefined ? {} : { location: strike.targetLocation }),
          awaitingDefense: false,
        })),
        ...(this.pendingDefense ? [{
          id: this.pendingDefense.strike.order, player: this.pendingDefense.strike.attacker,
          target: this.pendingDefense.target,
          ...(this.pendingDefense.strike.targetLocation === undefined ? {} : { location: this.pendingDefense.strike.targetLocation }),
          awaitingDefense: true,
        }] : []),
      ],
      ...(this.pendingDefense && defenseTarget ? { defenseChoice: {
        attacker: this.pendingDefense.strike.attacker,
        target: this.pendingDefense.target,
        options: this.defenseOptions(defenseTarget),
      } } : {}),
      ...(own ? { trades: this.trades.filter((trade) => trade.from === own.id || trade.to === own.id)
        .map(({ id, from, to, offer, request }) => ({ id, from, to, offer, request })) } : {}),
      ...(own?.id === this.currentTurn ? { surveyCandidates: this.surveyCandidates } : {}),
      players: this.players.map((player) => ({ id: player.id, planet: player.planet, life: player.life,
        locations: player.locations.length, buildLocations: player.locations.map((structure) => structure?.name ?? null),
        coveredBuildLocations: player.locations.map((structure) => structure?.covered?.name ?? null),
        missileLaunches: player.missileLaunches, forfeited: player.forfeited, shielded: player.shielded,
        defense: this.installedStructures(player).filter((structure) => structure.name === 'Ablative Plating').length +
          (player.shielded ? 1 : 0) })),
      supply: this.supply.map((design) => ({ ...design,
        buildCredits: own ? this.buildCreditCost(own, design) : design.credits })),
      ...(own ? { viewerId: own.id, hand: { resources: own.resources, credits: own.credits } } : {}),
    };
  }
}
