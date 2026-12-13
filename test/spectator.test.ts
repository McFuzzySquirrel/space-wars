import { test } from 'node:test';
import assert from 'node:assert/strict';

const { isSpectatorLocation, spectatorUrl } = await import(
  new URL('../public/spectator.js', import.meta.url).href
);

test('spectator links use the public origin and remove credentials and other entry modes', () => {
  assert.equal(
    spectatorUrl('https://name:secret@example.test:8443/?password=secret#host=private'),
    'https://example.test:8443/?view=spectator',
  );
  assert.equal(spectatorUrl('http://192.168.1.8:3000/'), 'http://192.168.1.8:3000/?view=spectator');
  assert.equal(isSpectatorLocation('https://example.test/?view=spectator#host=private'), true);
  assert.equal(isSpectatorLocation('https://example.test/#host=private'), false);
  assert.equal(isSpectatorLocation('https://example.test/?view=player'), false);
});
