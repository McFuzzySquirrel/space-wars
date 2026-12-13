export type AudioChannel = 'music' | 'effects';
export type AudioCue = 'draw' | 'build' | 'salvage' | 'exchange' | 'launch' | 'redirect' | 'strike' | 'elimination' | 'victory' | 'defeat' | 'stalemate';
export type AudioVolumes = { music: number; effects: number };
export type MatchAudioEvent = { kind?: string } | null | undefined;
export type MusicState = 'off' | 'starting' | 'playing' | 'buffering' | 'interrupted';

export function soundForEvent(event: MatchAudioEvent): AudioCue | null;
export function personalOutcome(match: { players: { id: string; forfeited: boolean }[]; stage: string; winner: string | null } | undefined, playerId: string | undefined, shown?: { loss?: boolean; final?: boolean }): 'win' | 'loss' | 'draw' | null;
export function normalizeVolumes(value?: Partial<AudioVolumes> | null): AudioVolumes;

export class GameAudio {
  constructor(options?: {
    storage?: Pick<Storage, 'getItem' | 'setItem'>;
    musicFactory?: () => Pick<HTMLAudioElement, 'volume' | 'play' | 'pause'> &
      Partial<Pick<HTMLAudioElement, 'loop' | 'currentTime' | 'ended' | 'error' | 'paused' | 'addEventListener'>>;
    contextFactory?: () => AudioContext | null;
    onError?: (error: Error) => void;
    onChange?: () => void;
  });
  getVolumes(): AudioVolumes;
  isEnabled(): boolean;
  getMusicState(): MusicState;
  setVolume(channel: AudioChannel, value: number): void;
  setEnabled(enabled: boolean): Promise<void>;
  resumeMusic(): Promise<void>;
  play(cue: AudioCue | null): boolean;
}
