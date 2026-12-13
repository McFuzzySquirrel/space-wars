export interface BoardPlayer {
  id: string;
  planet?: string;
  life: number | null;
  defense: number;
  shielded: boolean;
  forfeited: boolean;
  buildLocations: (string | null)[];
  coveredBuildLocations?: (string | null)[];
}

export interface BoardMatch {
  stage?: string;
  currentTurn?: string | null;
  choosing?: string | null;
  order?: string[];
  players: BoardPlayer[];
  flights?: { id: string | number; player: string; target: string }[];
}

export interface BoardSeat {
  id: string;
  name: string;
}

export interface BoardWorld {
  name: string;
  color: number;
  position: [number, number];
  spin: number;
  owner: string;
  status: string;
  life: number | null;
  defense: number | null;
  structures: string[];
  sites: { structure: string | null; covered: string | null }[];
  protected: boolean;
}

export function getStellarWorlds(match: BoardMatch | undefined, seats: BoardSeat[]): BoardWorld[];

export class StellarBoard {
  constructor(root: HTMLElement, options?: { onSelect?: (name: string) => void; overview?: boolean });
  selectPlanet(name: string, notify?: boolean): void;
  render(match: BoardMatch | undefined, seats: BoardSeat[]): void;
  setMotion(enabled: boolean): void;
  playEvent(event: { kind: string; player?: string; from?: string; target?: string }, match: BoardMatch): void;
  clearEffects(): void;
}
