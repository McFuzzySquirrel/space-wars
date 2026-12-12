import type { BoardMatch, BoardSeat, BoardWorld } from './stellar-board.js';

export const stellarWorlds: Pick<BoardWorld, 'name' | 'color' | 'position' | 'spin'>[];
export function getStellarWorlds(match: BoardMatch | undefined, seats: BoardSeat[]): BoardWorld[];
