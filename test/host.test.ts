import { once } from 'node:events';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startHost } from '../src/host.js';

test('connected browsers receive the same authoritative Lobby connectivity', { timeout: 5000 }, async () => {
  const host = await startHost({ port: 0, host: '127.0.0.1' });
  after(() => host.close());
  const clients: WebSocket[] = [];
  after(() => clients.forEach((client) => client.terminate()));
  const connect = async () => {
    const client = new WebSocket(`ws://127.0.0.1:${host.port}/lobby`);
    clients.push(client);
    const messages: unknown[] = [];
    let waiting: ((message: unknown) => void) | undefined;
    client.on('message', (message) => {
      const value: unknown = JSON.parse(message.toString());
      if (typeof value !== 'object' || value === null || !('type' in value) || value.type !== 'lobby') return;
      if (waiting) {
        const resolve = waiting;
        waiting = undefined;
        resolve(value);
      } else {
        messages.push(value);
      }
    });
    await once(client, 'open');
    return {
      client,
      snapshot: () => messages.length
        ? Promise.resolve(messages.shift())
        : new Promise<unknown>((resolve) => { waiting = resolve; }),
    };
  };

  const first = await connect();
  const firstInitial = await first.snapshot();
  assert.deepEqual(firstInitial, { type: 'lobby', connectedClients: 1 });
  const firstUpdate = first.snapshot();
  const second = await connect();
  const secondInitial = await second.snapshot();
  assert.deepEqual(await firstUpdate, { type: 'lobby', connectedClients: 2 });
  assert.deepEqual(secondInitial, { type: 'lobby', connectedClients: 2 });

  const afterDisconnect = first.snapshot();
  second.client.close();
  assert.deepEqual(await afterDisconnect, { type: 'lobby', connectedClients: 1 });

  first.client.send(JSON.stringify({ type: 'lobby', connectedClients: 99 }));
  const afterReconnect = first.snapshot();
  const returning = await connect();
  assert.deepEqual(await afterReconnect, { type: 'lobby', connectedClients: 2 });
  assert.deepEqual(await returning.snapshot(), { type: 'lobby', connectedClients: 2 });
});

test('the host serves a self-contained client and scannable joining information', { timeout: 5000 }, async () => {
  const host = await startHost({ port: 0, host: '127.0.0.1' });
  after(() => host.close());
  const origin = `http://127.0.0.1:${host.port}`;
  const page = await fetch(origin);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Space Wars/);
  const client = await fetch(`${origin}/client.js`);
  assert.equal(client.status, 200);
  const clientSource = await client.text();
  assert.match(clientSource, /Draw one additional Resource\/Power card on each even-numbered own Turn/);
  assert.match(clientSource, /Each weapon strike rolls 1–100; 1–40 ignores one chosen Defense/);
  assert.match(clientSource, /card\.buildCredits/);
  const join = await fetch(`${origin}/join.json`);
  assert.equal(join.status, 200);
  const entries: unknown = await join.json();
  assert.ok(Array.isArray(entries));
  assert.ok(entries.length > 0);
  for (const entry of entries) {
    assert.equal(new URL(entry.url).port, String(host.port));
    assert.match(entry.qr, /^data:image\/png;base64,/);
  }
});

test('stopping the host notifies connected Players before disconnecting them', { timeout: 5000 }, async () => {
  const host = await startHost({ port: 0, host: '127.0.0.1' });
  const client = new WebSocket(`ws://127.0.0.1:${host.port}/lobby`);
  const messages: { type: string; message?: string }[] = [];
  client.on('message', (data) => messages.push(JSON.parse(data.toString())));
  await once(client, 'open');
  const closed = once(client, 'close');
  await host.close();
  await closed;
  assert.ok(messages.some((message) => message.type === 'host-stopping' && /paused/i.test(message.message ?? '')));
});
