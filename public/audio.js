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
});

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
  constructor({ storage, musicFactory, contextFactory = createAudioContext, onError = () => {} } = {}) {
    this.storage = storage;
    this.musicFactory = musicFactory ?? (() => {
      const music = new Audio('/audio/ambient-loop.wav');
      music.loop = true;
      music.preload = 'none';
      return music;
    });
    this.contextFactory = contextFactory;
    this.onError = onError;
    this.enabled = false;
    this.music = null;
    this.context = null;
    this.volumes = this.readVolumes();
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
      this.enabled = false;
      this.music?.pause();
      if (this.context?.state === 'running') {
        try {
          await this.context.suspend();
        } catch (error) {
          this.onError(new Error(`Could not suspend audio: ${error.message}`));
        }
      }
      return;
    }
    if (this.enabled) return;

    this.enabled = true;
    let playback;
    try {
      this.music ??= this.musicFactory();
      this.music.volume = this.volumes.music;
      playback = this.music.play();
    } catch (error) {
      this.enabled = false;
      this.music?.pause();
      throw new Error(`Could not start background music: ${error.message}`);
    }

    let contextError;
    try {
      this.context ??= this.contextFactory();
      if (this.context?.state === 'suspended') await this.context.resume();
      if (!this.context) contextError = new Error('Sound effects are unavailable in this browser.');
    } catch (error) {
      contextError = new Error(`Could not start sound effects: ${error.message}`);
    }

    try {
      await playback;
    } catch (error) {
      this.enabled = false;
      this.music?.pause();
      throw new Error(`Could not start background music: ${error.message}`);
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
