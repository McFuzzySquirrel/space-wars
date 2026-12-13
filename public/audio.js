const STORAGE_KEY = 'space-wars-audio-volumes';
const DEFAULT_VOLUMES = Object.freeze({ music: 0.22, effects: 0.65 });

const EVENT_SOUNDS = Object.freeze({
  draw: 'draw',
  build: 'build',
  salvage: 'salvage',
  exchange: 'exchange',
  launch: 'launch',
  redirect: 'redirect',
  strike: 'strike',
  elimination: 'elimination',
  forfeit: 'elimination',
});

const CUES = Object.freeze({
  draw: { start: 660, end: 880, duration: 0.2, wave: 'sine' },
  build: { start: 330, end: 523, duration: 0.28, wave: 'triangle' },
  salvage: { start: 440, end: 220, duration: 0.24, wave: 'sine' },
  exchange: { start: 740, end: 990, duration: 0.16, wave: 'sine' },
  launch: { start: 220, end: 660, duration: 0.32, wave: 'sawtooth' },
  redirect: { start: 520, end: 780, duration: 0.2, wave: 'triangle' },
  strike: { start: 130, end: 65, duration: 0.32, wave: 'sine' },
  elimination: { start: 440, end: 110, duration: 0.62, wave: 'triangle' },
  victory: { start: 440, end: 990, duration: 0.8, wave: 'triangle' },
  defeat: { start: 330, end: 90, duration: 0.85, wave: 'sine' },
  stalemate: { start: 370, end: 440, duration: 0.7, wave: 'sine' },
});

export function personalOutcome(match, playerId, shown = {}) {
  const player = match?.players.find((entry) => entry.id === playerId);
  if (!player) return null;
  if (player.forfeited && !shown.loss && !shown.final) return 'loss';
  if (match.stage === 'finished' && !shown.final) {
    return match.winner == null ? 'draw' : match.winner === playerId ? 'win' : 'loss';
  }
  return null;
}

export function soundForEvent(event) {
  if (!event || typeof event !== 'object') return null;
  return EVENT_SOUNDS[event.kind] ?? null;
}

export function normalizeVolumes(value) {
  const normalize = (volume, fallback) => typeof volume === 'number' && Number.isFinite(volume)
    ? Math.max(0, Math.min(1, volume))
    : fallback;
  return {
    music: normalize(value?.music, DEFAULT_VOLUMES.music),
    effects: normalize(value?.effects, DEFAULT_VOLUMES.effects),
  };
}

function createAudioContext() {
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
  return Context ? new Context() : null;
}

export class GameAudio {
  constructor({ storage, musicFactory, contextFactory = createAudioContext, onError = () => {}, onChange = () => {} } = {}) {
    this.storage = storage;
    this.musicFactory = musicFactory ?? (() => {
      const music = new Audio('/audio/ambient-loop.wav');
      music.preload = 'none';
      return music;
    });
    this.contextFactory = contextFactory;
    this.onError = onError;
    this.onChange = onChange;
    this.enabled = false;
    this.musicState = 'off';
    this.generation = 0;
    this.music = null;
    this.context = null;
    this.volumes = this.readVolumes();
    globalThis.document?.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.enabled && this.music?.paused) this.setMusicState('interrupted');
    });
  }

  readVolumes() {
    try {
      const storage = this.getStorage();
      const saved = storage.getItem(STORAGE_KEY);
      return saved ? normalizeVolumes(JSON.parse(saved)) : normalizeVolumes();
    } catch (error) {
      this.onError(new Error(`Could not read audio preferences: ${error.message}`));
      return normalizeVolumes();
    }
  }

  getStorage() {
    return this.storage ?? globalThis.localStorage;
  }

  getVolumes() {
    return { ...this.volumes };
  }

  isEnabled() {
    return this.enabled;
  }

  getMusicState() {
    return this.musicState;
  }

  setMusicState(state) {
    if (state === this.musicState) return;
    this.musicState = state;
    this.onChange();
  }

  prepareMusic() {
    if (this.music) return;
    this.music = this.musicFactory();
    this.music.loop = true;
    this.music.addEventListener?.('playing', () => {
      if (!this.enabled) {
        this.music.pause();
        return;
      }
      this.setMusicState('playing');
    });
    this.music.addEventListener?.('pause', () => {
      if (this.enabled) this.setMusicState('interrupted');
    });
    for (const event of ['waiting', 'stalled']) {
      this.music.addEventListener?.(event, () => {
        if (this.enabled) this.setMusicState('buffering');
      });
    }
    this.music.addEventListener?.('error', () => {
      if (!this.enabled) return;
      this.setMusicState('interrupted');
      this.onError(new Error(`Background music stopped: ${this.music.error?.message || 'Media playback failed.'}`));
    });
    this.music.addEventListener?.('ended', () => {
      if (!this.enabled) return;
      this.resumeMusic().catch((error) => this.onError(error));
    });
  }

  setVolume(channel, value) {
    if (channel !== 'music' && channel !== 'effects') {
      throw new TypeError(`Unknown audio channel: ${channel}`);
    }
    if (!Number.isFinite(value)) throw new TypeError('Audio volume must be a finite number.');
    this.volumes[channel] = Math.max(0, Math.min(1, value));
    if (channel === 'music' && this.music) this.music.volume = this.volumes.music;
    this.getStorage().setItem(STORAGE_KEY, JSON.stringify(this.volumes));
  }

  async setEnabled(enabled) {
    if (!enabled) {
      this.generation++;
      this.enabled = false;
      this.playback = null;
      this.music?.pause();
      this.setMusicState('off');
      if (this.context?.state === 'running') {
        try {
          await this.context.suspend();
        } catch (error) {
          this.onError(new Error(`Could not suspend audio: ${error.message}`));
        }
      }
      return;
    }
    if (this.enabled && ['starting', 'playing'].includes(this.musicState)) return this.playback;
    const starting = !this.enabled;
    this.enabled = true;
    const playback = this.startMusic();
    const generation = this.generation;
    try {
      await playback;
    } catch (error) {
      if (generation === this.generation && starting && this.enabled) {
        this.enabled = false;
        this.setMusicState('off');
      }
      throw error;
    }
  }

  async resumeMusic() {
    if (!this.enabled) throw new Error('Enable audio before resuming music.');
    if (this.playback && ['buffering', 'interrupted'].includes(this.musicState)) {
      this.generation++;
      this.playback = null;
      this.music.pause();
    }
    return this.startMusic();
  }

  startMusic() {
    if (this.playback) return this.playback;
    const generation = ++this.generation;
    const playback = this.startPlayback(generation);
    this.playback = playback;
    const release = () => {
      if (this.playback === playback) this.playback = null;
    };
    playback.then(release, release);
    return playback;
  }

  async startPlayback(generation) {
    this.setMusicState('starting');
    let playback;
    try {
      this.prepareMusic();
      this.music.volume = this.volumes.music;
      if (this.music.ended) this.music.currentTime = 0;
      playback = this.music.play();
    } catch (error) {
      this.music?.pause();
      this.setMusicState('interrupted');
      throw new Error(`Could not start background music: ${error.message}`);
    }

    let contextError;
    const startEffects = async () => {
      try {
        this.context ??= this.contextFactory();
        if (this.context?.state === 'suspended') await this.context.resume();
        if (!this.context) contextError = new Error('Sound effects are unavailable in this browser.');
      } catch (error) {
        contextError = new Error(`Could not start sound effects: ${error.message}`);
      }
    };
    try {
      await Promise.all([playback, startEffects()]);
    } catch (error) {
      if (generation !== this.generation) return;
      this.music?.pause();
      this.setMusicState('interrupted');
      throw new Error(`Could not start background music: ${error.message}`);
    }
    if (generation !== this.generation || !this.enabled) {
      if (!this.enabled) this.music?.pause();
      return;
    }
    if (this.musicState === 'starting') {
      this.setMusicState(this.music.paused === true ? 'interrupted' : 'playing');
    }
    if (contextError) this.onError(contextError);
  }

  play(cue) {
    if (!this.enabled || !this.volumes.effects || !cue) return false;
    const profile = CUES[cue];
    if (!profile || !this.context) return false;
    try {
      const now = this.context.currentTime;
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      oscillator.type = profile.wave;
      oscillator.frequency.setValueAtTime(profile.start, now);
      oscillator.frequency.linearRampToValueAtTime(profile.end, now + profile.duration);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(this.volumes.effects * 0.12, now + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + profile.duration);
      oscillator.connect(gain);
      gain.connect(this.context.destination);
      oscillator.start(now);
      oscillator.stop(now + profile.duration + 0.02);
      return true;
    } catch (error) {
      this.onError(new Error(`Could not play a sound effect: ${error.message}`));
      return false;
    }
  }
}
