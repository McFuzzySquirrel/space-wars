import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

export type SavedMatch = {
  version: 1;
  id: string;
  label: string;
  roster: { id: string; name: string; code?: string; host: boolean; forfeited: boolean; computer?: boolean }[];
  lastSaved: string;
  lastCompletedTurn: string | null;
  checkpointNumber: number;
  checkpoint: string;
};

export class SaveStore {
  constructor(private readonly directory: string) {}

  private path(id: string): string {
    if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Invalid saved Match ID.');
    return join(this.directory, `${id}.json`);
  }

  read(id: string): SavedMatch {
    const saved = JSON.parse(readFileSync(this.path(id), 'utf8')) as SavedMatch;
    if (saved.version !== 1 || saved.id !== id || !Array.isArray(saved.roster) ||
        saved.roster.length < 2 || saved.roster.length > 4 ||
        !saved.roster.every((seat) => seat && /^[a-f0-9]{32}$/.test(seat.id) &&
          (seat.computer ? seat.code === undefined ||
            (typeof seat.code === 'string' && /^[a-f0-9]{32}$/.test(seat.code)) :
            typeof seat.code === 'string' && /^[a-f0-9]{32}$/.test(seat.code)) &&
          typeof seat.name === 'string' && !!seat.name.trim() &&
          typeof seat.host === 'boolean' && typeof seat.forfeited === 'boolean' &&
          (seat.computer === undefined || typeof seat.computer === 'boolean') &&
          !(seat.host && seat.computer)) ||
        saved.roster.filter((seat) => seat.host).length > 1 ||
        new Set(saved.roster.map((seat) => seat.id)).size !== saved.roster.length ||
        new Set(saved.roster.flatMap((seat) => seat.code ? [seat.code] : [])).size !==
          saved.roster.filter((seat) => seat.code !== undefined).length ||
        new Set(saved.roster.map((seat) => seat.name.trim().toLowerCase())).size !== saved.roster.length ||
        !Number.isSafeInteger(saved.checkpointNumber) || saved.checkpointNumber < 0 ||
        typeof saved.lastSaved !== 'string' || Number.isNaN(Date.parse(saved.lastSaved)) ||
        !(saved.lastCompletedTurn === null || typeof saved.lastCompletedTurn === 'string') ||
        typeof saved.checkpoint !== 'string' || !saved.checkpoint ||
        typeof saved.label !== 'string' || !saved.label.trim()) {
      throw new Error('Invalid saved Match.');
    }
    return saved;
  }

  list(): SavedMatch[] {
    if (!existsSync(this.directory)) return [];
    return readdirSync(this.directory).filter((name) => /^[a-f0-9]{32}\.json$/.test(name))
      .map((name) => this.read(name.slice(0, -5)))
      .sort((a, b) => b.lastSaved.localeCompare(a.lastSaved));
  }

  write(saved: SavedMatch): void {
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    const path = this.path(saved.id);
    const temporary = `${path}.${randomBytes(8).toString('hex')}.tmp`;
    let fd: number | undefined;
    try {
      fd = openSync(temporary, 'wx', 0o600);
      writeFileSync(fd, JSON.stringify(saved));
      fsyncSync(fd);
      closeSync(fd);
      fd = undefined;
      renameSync(temporary, path);
      if (process.platform !== 'win32') {
        const directory = openSync(this.directory, 'r');
        try { fsyncSync(directory); } finally { closeSync(directory); }
      }
    } finally {
      if (fd !== undefined) closeSync(fd);
      if (existsSync(temporary)) unlinkSync(temporary);
    }
  }
}
