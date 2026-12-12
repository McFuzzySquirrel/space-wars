import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio, normalizeVolumes, soundForEvent } from '../public/audio.js';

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
