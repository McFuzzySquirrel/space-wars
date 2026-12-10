export type AudioChannel = 'music' | 'effects';
export type AudioCue = 'draw' | 'build' | 'salvage' | 'exchange' | 'launch' | 'redirect' | 'strike' | 'elimination';
export type AudioVolumes = { music: number; effects: number };
export type MatchAudioEvent = { kind?: string } | null | undefined;

export function soundForEvent(event: MatchAudioEvent): AudioCue | null;
export function normalizeVolumes(value?: Partial<AudioVolumes> | null): AudioVolumes;

export class GameAudio {
  constructor(options?: {
    storage?: Pick<Storage, 'getItem' | 'setItem'>;
    musicFactory?: () => Pick<HTMLAudioElement, 'volume' | 'play' | 'pause'>;
    contextFactory?: () => AudioContext | null;
    onError?: (error: Error) => void;
  });
  getVolumes(): AudioVolumes;
  isEnabled(): boolean;
  setVolume(channel: AudioChannel, value: number): void;
  setEnabled(enabled: boolean): Promise<void>;
  play(cue: AudioCue | null): boolean;
}
