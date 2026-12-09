import { randomInt } from 'node:crypto';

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

function shuffle<T>(cards: T[]): void {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
}

export class Deck<T> {
  private drawPile: T[];
  private discardPile: T[] = [];

  constructor(cards: T[]) {
    this.drawPile = [...cards];
    shuffle(this.drawPile);
  }

  draw(): T | undefined {
    if (!this.drawPile.length && this.discardPile.length) {
      this.drawPile = this.discardPile;
      this.discardPile = [];
      shuffle(this.drawPile);
    }
    return this.drawPile.pop();
  }

  discard(cards: T[]): void { this.discardPile.push(...cards); }
}

type Player = {
  id: string;
  planet: Planet | null;
  life: number | null;
  locations: (string | null)[];
  resources: ResourcePower[];
  credits: Credit[];
  forfeited: boolean;
};

export class Match {
  readonly order: string[];
  readonly players: Player[];
  readonly resourceDeck: Deck<ResourcePower>;
  readonly creditDeck: Deck<Credit>;
  readonly supply = structures.map((design) => ({ ...design, available: 2 }));
  stage: 'selection' | 'ready' | 'finished' = 'selection';
  winner: string | null = null;

  constructor(ids: string[]) {
    const resources: ResourcePower[] = [
      ...(['Metal', 'Energy', 'Crystal'] as const).flatMap((card) => Array<ResourcePower>(20).fill(card)),
      ...(['Supply Cache', 'Overcharge', 'Breach', 'Shield'] as const).flatMap((card) => Array<ResourcePower>(4).fill(card)),
    ];
    const credits: Credit[] = ([1, 5, 10] as const).flatMap((card) => Array<Credit>(12).fill(card));
    if (ids.length < 2 || ids.length > 4 || resources.length < ids.length * 4 || credits.length < ids.length * 3) {
      throw new MatchSetupError('Insufficient deck capacity or invalid roster for Match setup.');
    }
    this.order = [...ids];
    shuffle(this.order);
    this.players = this.order.map((id) => ({ id, planet: null, life: null, locations: [], resources: [], credits: [], forfeited: false }));
    this.resourceDeck = new Deck(resources);
    this.creditDeck = new Deck(credits);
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

  private deal(): void {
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
        const card = this.creditDeck.draw();
        if (card === undefined) throw new Error('Space credit deck exhausted during setup.');
        player.credits.push(card);
      }
    }
    this.stage = 'ready';
  }

  forfeit(id: string): string | null {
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
    } else if (!this.choosing) this.deal();
    return null;
  }

  snapshot(viewer: string | undefined, paused: boolean) {
    const own = this.players.find((player) => player.id === viewer && !player.forfeited);
    return {
      stage: this.stage, order: this.order, choosing: this.choosing, paused, winner: this.winner,
      players: this.players.map(({ id, planet, life, locations, forfeited }) => ({ id, planet, life, locations: locations.length, buildLocations: locations, forfeited })),
      supply: this.supply,
      ...(own ? { viewerId: own.id, hand: { resources: own.resources, credits: own.credits } } : {}),
    };
  }
}
