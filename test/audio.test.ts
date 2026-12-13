import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio, normalizeVolumes, personalOutcome, soundForEvent } from '../public/audio.js';

test('confirmed game event kinds map to distinct sound cues', () => {
  assert.equal(soundForEvent({ kind: 'build' }), 'build');
  assert.equal(soundForEvent({ kind: 'strike' }), 'strike');
  assert.equal(soundForEvent({ kind: 'elimination' }), 'elimination');
  assert.equal(soundForEvent({ kind: 'forfeit' }), 'elimination');
  assert.equal(soundForEvent({ kind: 'turn' }), null);
  assert.equal(soundForEvent(null), null);
});

test('audio volumes default safely and clamp saved values', () => {
  assert.deepEqual(normalizeVolumes(), { music: 0.22, effects: 0.65 });
  assert.deepEqual(normalizeVolumes({ music: 2, effects: -1 }), { music: 1, effects: 0 });
  assert.deepEqual(normalizeVolumes({ music: Number.NaN }), { music: 0.22, effects: 0.65 });
});

test('personal outcomes distinguish elimination, final result, spectators and already shown screens', () => {
  const active = { stage: 'ready', winner: null, players: [
    { id: 'one', forfeited: true }, { id: 'two', forfeited: false },
  ] };
  assert.equal(personalOutcome(active, undefined), null);
  assert.equal(personalOutcome(active, 'other'), null);
  assert.equal(personalOutcome(active, 'one'), 'loss');
  assert.equal(personalOutcome(active, 'one', { loss: true }), null);
  assert.equal(personalOutcome({ ...active, stage: 'finished', winner: 'two' }, 'one', { loss: true }), 'loss');
  assert.equal(personalOutcome({ ...active, stage: 'finished', winner: null }, 'one', { loss: true }), 'draw');
  assert.equal(personalOutcome({ ...active, stage: 'finished', winner: 'two' }, 'two'), 'win');
  assert.equal(personalOutcome({ ...active, stage: 'finished', winner: 'two' }, 'one', { loss: true, final: true }), null);
});

test('outcome cues respect opt-in and effects volume and sound distinct', async () => {
  const profiles: number[][] = [];
  const levels: number[] = [];
  const context = {
    currentTime: 0, state: 'running', destination: {},
    createOscillator() {
      const frequencies: number[] = [];
      profiles.push(frequencies);
      return {
        type: '', frequency: { setValueAtTime: (value: number) => frequencies.push(value),
          linearRampToValueAtTime: (value: number) => frequencies.push(value) },
        connect() {}, start() {}, stop() {},
      };
    },
    createGain() {
      return { gain: { setValueAtTime() {}, linearRampToValueAtTime: (value: number) => levels.push(value),
        exponentialRampToValueAtTime() {} }, connect() {} };
    },
  } as unknown as AudioContext;
  const audio = new GameAudio({
    storage: { getItem: () => null, setItem() {} },
    musicFactory: () => ({ volume: 0, play: async () => {}, pause() {} }),
    contextFactory: () => context,
  });
  assert.equal(audio.play('victory'), false);
  await audio.setEnabled(true);
  audio.setVolume('effects', 0.5);
  for (const cue of ['victory', 'defeat', 'stalemate'] as const) assert.equal(audio.play(cue), true);
  assert.equal(new Set(profiles.map((profile) => profile.join(','))).size, 3);
  assert.deepEqual(levels, [0.06, 0.06, 0.06]);
  audio.setVolume('effects', 0);
  assert.equal(audio.play('defeat'), false);
});

test('audio is opt-in and volume preferences are stored locally', async () => {
  const values = new Map<string, string>();
  const played: string[] = [];
  const errors: Error[] = [];
  const music = {
    volume: 0,
    loop: false,
    preload: '',
    play: async () => { played.push('play'); },
    pause: () => { played.push('pause'); },
  } as HTMLAudioElement;
  const audio = new GameAudio({
    storage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => { values.set(key, value); },
    },
    musicFactory: () => music,
    contextFactory: () => null,
    onError: (error) => { errors.push(error); },
  });

  assert.equal(audio.isEnabled(), false);
  assert.deepEqual(played, []);
  audio.setVolume('music', 0.4);
  assert.equal(music.volume, 0);
  assert.match([...values.values()][0], /"music":0.4/);
  await audio.setEnabled(true);
  assert.equal(audio.isEnabled(), true);
  assert.equal(music.volume, 0.4);
  assert.match(errors[0].message, /Sound effects are unavailable/);
  assert.deepEqual(played, ['play']);
  await audio.setEnabled(false);
  assert.equal(audio.isEnabled(), false);
  assert.deepEqual(played, ['play', 'pause']);
});

test('failed music startup is reported and leaves audio disabled', async () => {
  const audio = new GameAudio({
    storage: { getItem: () => null, setItem: () => {} },
    musicFactory: () => ({
      volume: 0,
      play: async () => { throw new Error('Playback blocked'); },
      pause: () => {},
    }),
    contextFactory: () => null,
  });

  await assert.rejects(audio.setEnabled(true), /Could not start background music: Playback blocked/);
  assert.equal(audio.isEnabled(), false);
});

class Music extends EventTarget {
  volume = 0;
  loop = false;
  paused = true;
  currentTime = 0;
  ended = false;
  playCount = 0;
  async play() {
    this.playCount++;
    this.paused = false;
    this.ended = false;
    this.dispatchEvent(new Event('playing'));
  }
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
}

test('interrupted music is reported and can resume without disabling sound effects', async () => {
  const music = new Music();
  const audio = new GameAudio({
    storage: { getItem: () => null, setItem() {} },
    musicFactory: () => music, contextFactory: () => null,
  });
  await audio.setEnabled(true);
  music.pause();
  assert.equal(audio.isEnabled(), true);
  assert.equal(audio.getMusicState(), 'interrupted');
  await audio.resumeMusic();
  assert.equal(audio.getMusicState(), 'playing');
  assert.equal(music.paused, false);
  assert.equal(music.playCount, 2);
  assert.equal(music.loop, true);
  await audio.setEnabled(false);
  music.dispatchEvent(new Event('ended'));
  assert.equal(music.playCount, 2);
});

test('an unexpected media end loops again, but a failed resume stays visible and does not retry', async () => {
  const music = new Music();
  const errors: Error[] = [];
  const audio = new GameAudio({
    storage: { getItem: () => null, setItem() {} },
    musicFactory: () => music, contextFactory: () => null,
    onError: (error) => errors.push(error),
  });
  await audio.setEnabled(true);
  music.ended = true;
  music.currentTime = 16;
  music.dispatchEvent(new Event('ended'));
  await new Promise(setImmediate);
  assert.equal(music.playCount, 2);
  assert.equal(music.currentTime, 0);
  assert.equal(audio.getMusicState(), 'playing');
  music.play = async () => {
    music.playCount++;
    throw new Error('Gesture required');
  };
  music.dispatchEvent(new Event('ended'));
  await new Promise(setImmediate);
  assert.equal(music.playCount, 3);
  assert.equal(audio.getMusicState(), 'interrupted');
  assert.equal(audio.isEnabled(), true);
  assert.match(errors.at(-1)?.message ?? '', /Gesture required/);
  await new Promise(setImmediate);
  assert.equal(music.playCount, 3);
});

test('explicit resume replaces a stalled pending play and ignores its stale completion', async () => {
  const music = new Music();
  let settle = () => {};
  music.play = () => {
    if (music.playCount) return Music.prototype.play.call(music);
    music.playCount++;
    return new Promise<void>((resolve) => { settle = resolve; });
  };
  const audio = new GameAudio({
    storage: { getItem: () => null, setItem() {} },
    musicFactory: () => music, contextFactory: () => null,
  });
  const starting = audio.setEnabled(true);
  music.dispatchEvent(new Event('stalled'));
  assert.equal(audio.getMusicState(), 'buffering');
  await audio.resumeMusic();
  assert.equal(audio.getMusicState(), 'playing');
  settle();
  await starting;
  assert.equal(audio.getMusicState(), 'playing');
  assert.equal(music.paused, false);
});

test('a delayed play promise does not overwrite a newer buffering event', async () => {
  const music = new Music();
  let settle = () => {};
  music.play = () => {
    music.paused = false;
    music.dispatchEvent(new Event('playing'));
    return new Promise<void>((resolve) => { settle = resolve; });
  };
  const audio = new GameAudio({
    storage: { getItem: () => null, setItem() {} },
    musicFactory: () => music, contextFactory: () => null,
  });
  const starting = audio.setEnabled(true);
  music.dispatchEvent(new Event('waiting'));
  settle();
  await starting;
  assert.equal(audio.getMusicState(), 'buffering');
});

test('a delayed play completion cannot revive disabled music', async () => {
  const music = new Music();
  let complete = () => {};
  music.play = () => new Promise<void>((resolve) => {
    complete = () => {
      music.paused = false;
      music.dispatchEvent(new Event('playing'));
      resolve();
    };
  });
  const audio = new GameAudio({
    storage: { getItem: () => null, setItem() {} },
    musicFactory: () => music, contextFactory: () => null,
  });
  const enabling = audio.setEnabled(true);
  await audio.setEnabled(false);
  complete();
  await enabling;
  assert.equal(music.paused, true);
  assert.equal(audio.isEnabled(), false);
});
