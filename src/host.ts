import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import { Match, MatchSetupError, type MatchEvent } from './match.js';
import { SaveStore, type SavedMatch } from './saves.js';
import { parseVerifier, validPassword, verifyPassword } from './credentials.js';

class PersistenceError extends Error {}

const COMPUTER_ACTION_DELAY_MS = 250;

function persistence<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    throw new PersistenceError('Saved Match storage failed.', { cause: error });
  }
}

export async function startHost(options: { port: number; host: string; randomIndex?: (upper: number) => number; saveDir?: string; advertisedUrl?: string; passwordVerifier?: string }) {
  const passwordVerifier = options.passwordVerifier === undefined ? undefined : parseVerifier(options.passwordVerifier);
  let advertisedUrl: string | undefined;
  if (options.advertisedUrl !== undefined) {
    let url: URL;
    try {
      url = new URL(options.advertisedUrl);
    } catch {
      throw new Error('SPACE_WARS_URL must be an HTTP/HTTPS origin, for example http://192.168.1.10:3000.');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('SPACE_WARS_URL must be an HTTP/HTTPS origin without credentials, path, query, or fragment.');
    }
    advertisedUrl = url.href;
  }
  const store = new SaveStore(options.saveDir ?? join(homedir(), '.space-wars', 'saves'));
  const files = await Promise.all(['index.html', 'client.js', 'style.css', 'build-payment.js', 'battle-view.js',
    'audio.js', 'audio/ambient-loop.wav', 'stellar-board.js', 'stellar-board-state.js', 'spectator.js', 'turn-controls.js'].map((name) =>
    readFile(new URL(`../public/${name}`, import.meta.url))));
  const threeFiles = await Promise.all(['three.module.js', 'three.core.js'].map((name) =>
    readFile(new URL(`../node_modules/three/build/${name}`, import.meta.url))));
  const assets = new Map([
    ['/', { content: files[0], type: 'text/html; charset=utf-8' }],
    ['/client.js', { content: files[1], type: 'text/javascript; charset=utf-8' }],
    ['/style.css', { content: files[2], type: 'text/css; charset=utf-8' }],
    ['/build-payment.js', { content: files[3], type: 'text/javascript; charset=utf-8' }],
    ['/battle-view.js', { content: files[4], type: 'text/javascript; charset=utf-8' }],
    ['/audio.js', { content: files[5], type: 'text/javascript; charset=utf-8' }],
    ['/audio/ambient-loop.wav', { content: files[6], type: 'audio/wav' }],
    ['/stellar-board.js', { content: files[7], type: 'text/javascript; charset=utf-8' }],
    ['/stellar-board-state.js', { content: files[8], type: 'text/javascript; charset=utf-8' }],
    ['/spectator.js', { content: files[9], type: 'text/javascript; charset=utf-8' }],
    ['/turn-controls.js', { content: files[10], type: 'text/javascript; charset=utf-8' }],
    ['/vendor/three.module.js', { content: threeFiles[0], type: 'text/javascript; charset=utf-8' }],
    ['/vendor/three.core.js', { content: threeFiles[1], type: 'text/javascript; charset=utf-8' }],
  ]);
  let joinEntries: { url: string; qr: string }[] = [];
  let hostEntries: { url: string; qr: string }[] = [];
  const server = createServer((request, response) => {
    if (request.method !== 'GET') {
      response.writeHead(405, { Allow: 'GET' }).end('Method not allowed');
      return;
    }
    if (request.url === '/join.json') {
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(joinEntries));
      return;
    }
    if (request.url === '/hosting.json') {
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ passwordEnabled: !!passwordVerifier }));
      return;
    }
    const asset = assets.get(request.url === '/?view=spectator' ? '/' : request.url ?? '');
    if (!asset) {
      response.writeHead(404).end('Not found');
      return;
    }
    if (request.url === '/audio/ambient-loop.wav') {
      const length = asset.content.length;
      const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
      if (range && (range[1] || range[2])) {
        const start = range[1] ? Number(range[1]) : Math.max(0, length - Number(range[2]));
        const end = range[1] && range[2] ? Math.min(Number(range[2]), length - 1) : length - 1;
        if (start >= length || start > end || (!range[1] && Number(range[2]) === 0)) {
          response.writeHead(416, { 'Content-Range': `bytes */${length}`, 'Accept-Ranges': 'bytes' }).end();
          return;
        }
        response.writeHead(206, {
          'Content-Type': asset.type,
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${length}`,
          'Content-Length': end - start + 1,
        });
        response.end(asset.content.subarray(start, end + 1));
        return;
      }
      response.setHeader('Accept-Ranges', 'bytes');
      response.setHeader('Content-Length', length);
    }
    response.writeHead(200, { 'Content-Type': asset.type });
    response.end(asset.content);
  });
  const sockets = new WebSocketServer({
    server, path: '/lobby', maxPayload: 4096,
    verifyClient: ({ origin, req }: { origin: string; req: IncomingMessage }) => {
      if (!origin) return true;
      return origin === (advertisedUrl ? new URL(advertisedUrl).origin : `http://${req.headers.host}`);
    },
  });
  const controlToken = randomBytes(32).toString('hex');
  type Seat = { id: string; name: string; code?: string; client?: WebSocket; computer?: boolean };
  type Pending = { id: string; name: string; client: WebSocket };
  const id = () => randomBytes(16).toString('hex');
  let hostSeat: Seat = { id: id(), name: 'Host', code: id() };
  const seats: Seat[] = [hostSeat];
  const pending: Pending[] = [];
  const controls = new Set<WebSocket>();
  const issuedCodes = new Set([hostSeat.code]);
  const eliminatedSeats = new Set<string>();
  const loginAttempts = new Map<string, { count: number; until: number }>();
  let loginWindow = { count: 0, until: 0 };
  let pendingLogins = 0;
  const allowLogin = (address: string) => {
    const now = Date.now();
    for (const [key, value] of loginAttempts) if (value.until <= now) loginAttempts.delete(key);
    if (loginWindow.until <= now) loginWindow = { count: 0, until: now + 60_000 };
    const entry = loginAttempts.get(address) ?? { count: 0, until: now + 60_000 };
    if (entry.count >= 5 || loginWindow.count >= 30 || pendingLogins >= 2 ||
        (!loginAttempts.has(address) && loginAttempts.size >= 256)) return false;
    entry.count++;
    loginWindow.count++;
    loginAttempts.set(address, entry);
    return true;
  };
  let phase: 'lobby' | 'match' = 'lobby';
  let shuttingDown = false;
  let match: Match | undefined;
  let saved: SavedMatch | undefined;
  let storageFailed = false;
  type PublicEvent = Exclude<MatchEvent, { kind: 'draw' }> | { kind: 'result'; winner: string | null };
  let battleHistory: PublicEvent[] = [];
  let historySeats: { id: string; name: string }[] = [];
  let historyComplete = true;
  let resultRecorded = false;
  const send = (client: WebSocket, value: object) => {
    if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(value));
  };
  const sendHistory = (client: WebSocket) => send(client, {
    type: 'battle-history', events: battleHistory, seats: historySeats, complete: historyComplete,
  });
  const resetHistory = (complete: boolean) => {
    battleHistory = [];
    historySeats = seats.map(({ id, name }) => ({ id, name }));
    historyComplete = complete;
    resultRecorded = false;
    for (const client of sockets.clients) sendHistory(client);
  };
  const sendHost = (client: WebSocket, claimSeat = true) => {
    const active = seats.includes(hostSeat) && !match?.players.some((player) => player.id === hostSeat.id && player.forfeited);
    send(client, { type: 'host', token: controlToken, seat: active ? { id: hostSeat.id, name: hostSeat.name } : null,
      ...(active ? { code: hostSeat.code } : {}), hostEntries, claimSeat });
  };
  const nameKey = (name: string) => name.trim().toLowerCase();
  const code = () => {
    let value: string;
    do { value = id(); } while (issuedCodes.has(value));
    issuedCodes.add(value);
    return value;
  };
  const isConnected = (seatId: string) => seats.some((seat) => seat.id === seatId &&
    (seat.computer || seat.client?.readyState === WebSocket.OPEN));
  const savedRoster = () => seats.map((seat) => ({
    id: seat.id, name: seat.name, code: seat.code, host: seat === hostSeat,
    computer: seat.computer === true,
    forfeited: saved?.roster.find((entry) => entry.id === seat.id)?.forfeited ?? false,
  }));
  const saveList = (client: WebSocket) => {
    send(client, { type: 'saves', saves: persistence(() => store.list()).map(({ id, label, roster, lastSaved, lastCompletedTurn }) => ({
      id, label, roster: roster.map((seat) => seat.name), lastSaved, lastCompletedTurn,
    })) });
  };
  const checkpoint = (completed: string | null) => {
    if (!saved || !match) throw new Error('No active saved Match.');
    const activeMatch = match;
    const number = saved.checkpointNumber + (completed === null ? 0 : 1);
    const completedPlayer = match.players.find((player) => player.id === completed);
    const updated = {
      ...saved, checkpoint: persistence(() => activeMatch.save()), roster: savedRoster(), lastSaved: new Date().toISOString(),
      checkpointNumber: number,
      lastCompletedTurn: completed === null ? saved.lastCompletedTurn :
        `${seats.find((seat) => seat.id === completed)?.name ?? completed} — ${completedPlayer?.forfeited ? 'Seat slot' : 'Turn'} ${number}`,
    };
    persistence(() => store.write(updated));
    saved = updated;
    for (const control of controls) saveList(control);
  };
  const saveSeatChanges = () => {
    if (!saved) return;
    const updated = { ...saved, roster: savedRoster() };
    persistence(() => store.write(updated));
    saved = updated;
  };
  const disconnectEliminatedSeats = () => {
    if (!match) return;
    for (const seat of seats) {
      if (!eliminatedSeats.has(seat.id) && match.players.some((player) => player.id === seat.id && player.forfeited)) {
        eliminatedSeats.add(seat.id);
        seat.client?.close(4002, 'Seat forfeited.');
        seat.client = undefined;
      }
    }
  };
  let computerTimer: ReturnType<typeof setTimeout> | undefined;
  const publish = () => {
    if (storageFailed) return;
    const events: (MatchEvent | PublicEvent)[] = match?.takeEvents() ?? [];
    if (match?.stage === 'finished' && !resultRecorded) {
      events.push({ kind: 'result', winner: match.winner });
      resultRecorded = true;
    }
    for (const event of events) if (event.kind !== 'draw') battleHistory.push(event);
    const forfeited = new Set(match?.players.filter((player) => player.forfeited).map((player) => player.id));
    const roster = seats.map((seat) => ({
      id: seat.id, name: seat.name, host: seat === hostSeat,
      computer: seat.computer === true,
      connected: seat.client?.readyState === WebSocket.OPEN && !forfeited.has(seat.id),
    }));
    const paused = (match?.stage === 'selection' && match.order.some((id) =>
      !isConnected(id))) ||
      (match?.stage === 'ready' && !seats.some((seat) =>
        seat.id === match?.currentTurn && isConnected(seat.id)));
    for (const client of sockets.clients) {
      const viewer = seats.find((seat) => seat.client === client);
      send(client, { type: 'state', phase, seats: roster, ...(match ? { match: match.snapshot(viewer?.id, !!paused) } : {}) });
      for (const event of events) {
        if (event.kind !== 'draw' || viewer?.id === event.player) send(client, { type: 'match-event', event });
      }
      if (controls.has(client)) {
        send(client, { type: 'requests', requests: pending.map(({ id, name }) => ({
          id, name, eligible: !seats.some((seat) => nameKey(seat.name) === nameKey(name)),
        })) });
      }
    }
    disconnectEliminatedSeats();
    scheduleComputerAction();
  };

  function scheduleComputerAction() {
    if (computerTimer || shuttingDown || storageFailed || !match || phase !== 'match') return;
    computerTimer = setTimeout(() => {
      computerTimer = undefined;
      if (shuttingDown || !match || phase !== 'match' || storageFailed) return;
      let actingSeat: Seat | undefined;
      try {
        for (const seat of seats) {
          if (!seat.computer) continue;
          actingSeat = seat;
          if (match.computerStep(seat.id, isConnected)) {
            if (match.stage === 'selection') checkpoint(null);
            publish();
            return;
          }
        }
      } catch (error) {
        console.error('Computer Seat action failed:', error);
        if (error instanceof PersistenceError) {
          storageFailed = true;
          for (const connection of sockets.clients) {
            send(connection, { type: 'error', message: 'Saving failed. Restart the host and load the last recoverable Match.' });
          }
        } else {
          const detail = error instanceof Error ? error.message : 'Unexpected failure.';
          for (const connection of sockets.clients) {
            send(connection, {
              type: 'error',
              message: `${actingSeat?.name ?? 'Computer Player'} could not complete its action: ${detail}`,
            });
          }
        }
      }
    }, COMPUTER_ACTION_DELAY_MS);
  }

  function broadcast() {
    const snapshot = JSON.stringify({ type: 'lobby', connectedClients: sockets.clients.size });
    for (const client of sockets.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(snapshot);
    }
  }

  sockets.on('connection', (client, request) => {
    client.on('error', (error) => console.error('Lobby connection error:', error.message));
    broadcast();
    publish();
    sendHistory(client);
    client.on('message', async (data) => {
      let message: unknown;
      try {
        message = JSON.parse(data.toString());
      } catch {
        client.send(JSON.stringify({ type: 'error', message: 'Invalid message.' }));
        return;
      }
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        send(client, { type: 'error', message: 'Invalid message.' });
        return;
      }
      const action = message as Record<string, unknown>;
      if (storageFailed) {
        send(client, { type: 'error', message: 'Saving failed. Restart the host and load the last recoverable Match.' });
        return;
      }
      try {
      if (action.type === 'host-password') {
        if (!passwordVerifier || !validPassword(action.password)) {
          send(client, { type: 'host-auth-error', message: 'Invalid host password.' });
          return;
        }
        if (!allowLogin(request.socket.remoteAddress ?? 'unknown')) {
          send(client, { type: 'host-auth-error', message: 'Too many host login attempts. Wait a minute and try again.' });
          return;
        }
        pendingLogins++;
        let valid: boolean;
        try {
          valid = await verifyPassword(action.password, passwordVerifier);
        } finally {
          pendingLogins--;
        }
        if (!valid) {
          send(client, { type: 'host-auth-error', message: 'Invalid host password.' });
          return;
        }
        if (client.readyState !== WebSocket.OPEN) return;
        action.type = 'host';
        action.token = controlToken;
      }
      if (action.type === 'host' && action.token === controlToken &&
          !seats.some((seat) => seat.client === client)) {
        const pendingIndex = pending.findIndex((entry) => entry.client === client);
        if (pendingIndex >= 0) pending.splice(pendingIndex, 1);
        controls.add(client);
        sendHost(client);
        saveList(client);
        publish();
      } else if (action.type === 'host') {
        send(client, { type: 'host-auth-error', message: 'Host access expired or is invalid. Enter the host password or use a current private host link.' });
      } else if (action.type === 'new-game' && controls.has(client)) {
        if (match) match.onCheckpoint = undefined;
        match = undefined;
        saved = undefined;
        phase = 'lobby';
        pending.splice(0);
        eliminatedSeats.clear();
        hostSeat = { id: id(), name: hostSeat.name, code: code() };
        seats.splice(0, seats.length, hostSeat);
        for (const connection of sockets.clients) send(connection, { type: 'new-lobby', id: hostSeat.id });
        for (const control of controls) {
          sendHost(control);
          saveList(control);
        }
        publish();
      } else if (action.type === 'list-saves' && controls.has(client)) {
        saveList(client);
      } else if (action.type === 'rename-save' && controls.has(client)) {
        if (typeof action.id !== 'string' || typeof action.name !== 'string' || !action.name.trim()) {
          send(client, { type: 'error', message: 'Choose a saved Match and a nonempty name.' });
          return;
        }
        const entry = persistence(() => store.list()).find((item) => item.id === action.id);
        if (!entry) {
          send(client, { type: 'error', message: 'Saved Match not found.' });
          return;
        }
        entry.label = action.name.trim();
        persistence(() => store.write(entry));
        if (saved?.id === entry.id) saved.label = entry.label;
        saveList(client);
      } else if (action.type === 'load-save' && controls.has(client)) {
        if (phase !== 'lobby' || typeof action.id !== 'string') {
          send(client, { type: 'error', message: 'Select a saved Match from the Lobby.' });
          return;
        }
        const entry = persistence(() => store.list()).find((item) => item.id === action.id);
        if (!entry) {
          send(client, { type: 'error', message: 'Saved Match not found.' });
          return;
        }
        const restored = persistence(() => Match.restore(entry.checkpoint, options.randomIndex));
        if (restored.players.length !== entry.roster.length ||
            entry.roster.some((seat) => !restored.players.some((player) => player.id === seat.id))) {
          throw new PersistenceError('Saved Match roster does not match its checkpoint.');
        }
        for (const seat of seats) seat.client?.close(4001, 'Loading saved Match.');
        seats.splice(0, seats.length, ...entry.roster.map(({ id, name, code, computer }) => ({
          id, name, ...(code ? { code } : {}), ...(computer ? { computer: true } : {}),
        })));
        const loadedHost = seats.find((seat) => entry.roster.some((rosterSeat) => rosterSeat.id === seat.id && rosterSeat.host));
        hostSeat = loadedHost ?? { id: id(), name: hostSeat.name, code: code() };
        for (const seat of seats) if (seat.code) issuedCodes.add(seat.code);
        eliminatedSeats.clear();
        for (const seat of entry.roster.filter((seat) => seat.forfeited)) eliminatedSeats.add(seat.id);
        pending.splice(0).forEach((entry) => send(entry.client, { type: 'rejected', message: 'A saved Match was loaded.' }));
        saved = entry;
        match = restored;
        resetHistory(false);
        match.onCheckpoint = checkpoint;
        phase = 'match';
        for (const seat of entry.roster.filter((seat) => seat.forfeited)) {
          if (!restored.players.find((player) => player.id === seat.id)?.forfeited) {
            const error = restored.forfeit(seat.id, () => false);
            if (error) throw new PersistenceError(`Could not restore forfeited Seat: ${error}`);
          }
        }
        restored.resumeEliminatedSlot(isConnected);
        for (const control of controls) sendHost(control);
        publish();
      } else if (action.type === 'leave-seat') {
        const seat = seats.find((entry) => entry.client === client);
        if (!seat) {
          send(client, { type: 'error', message: 'No connected Seat to leave.' });
          return;
        }
        const wasHost = seat === hostSeat;
        seat.client = undefined;
        if (phase === 'lobby') {
          seats.splice(seats.indexOf(seat), 1);
          if (wasHost) hostSeat = { id: id(), name: seat.name, code: code() };
        }
        send(client, { type: 'seat-left' });
        if (phase === 'lobby' && wasHost) {
          for (const control of controls) sendHost(control);
        }
        publish();
      } else if (action.type === 'join-host-seat' && controls.has(client)) {
        if (phase !== 'lobby' || seats.includes(hostSeat) || seats.length >= 4 ||
            seats.some((seat) => nameKey(seat.name) === nameKey(hostSeat.name))) {
          send(client, { type: 'error', message: 'The Host Seat cannot be added: the Lobby is full or the name is taken.' });
          return;
        }
        seats.unshift(hostSeat);
        for (const control of controls) sendHost(control, control === client);
        publish();
      } else if (action.type === 'set-computers') {
        if (!controls.has(client)) {
          send(client, { type: 'error', message: 'Only the Host can configure computer Seats.' });
          return;
        }
        if (phase !== 'lobby' || typeof action.count !== 'number' || !Number.isInteger(action.count) ||
            action.count < 0 || action.count > 3) {
          send(client, { type: 'error', message: 'Choose 0–3 computer Players in the Lobby.' });
          return;
        }
        const humanCount = seats.filter((seat) => !seat.computer).length;
        if (humanCount + action.count > 4) {
          send(client, { type: 'error', message: 'Computer Players can only fill open Seats.' });
          return;
        }
        const computers = seats.filter((seat) => seat.computer);
        while (computers.length > action.count) {
          const removed = computers.pop();
          if (removed) seats.splice(seats.indexOf(removed), 1);
        }
        while (computers.length < action.count) {
          let number = 1;
          let name: string;
          do { name = `Computer ${number++}`; } while (seats.some((seat) => nameKey(seat.name) === nameKey(name)));
          const computer = { id: id(), name, computer: true };
          seats.push(computer);
          computers.push(computer);
        }
        send(client, { type: 'computers-updated', count: action.count });
        publish();
      } else if (action.type === 'reclaim' && typeof action.name === 'string' &&
          typeof action.code === 'string') {
        const key = nameKey(action.name);
        const seat = seats.find((entry) => nameKey(entry.name) === key && entry.code === action.code &&
          !entry.computer &&
          !match?.players.some((player) => player.id === entry.id && player.forfeited));
        if (!seat || controls.has(client) || seats.some((entry) => entry.client === client && entry !== seat)) {
          send(client, { type: 'error', message: 'Invalid name or reconnect code.' });
          return;
        }
        const pendingIndex = pending.findIndex((entry) => entry.client === client);
        if (pendingIndex >= 0) pending.splice(pendingIndex, 1);
        if (seat.client !== client) seat.client?.close(4001, 'Seat reclaimed by another connection.');
        seat.client = client;
        match?.resumeTurn(seat.id, isConnected);
        send(client, { type: 'identity', name: seat.name, code: seat.code });
        publish();
      } else if (action.type === 'request') {
        if (phase !== 'lobby') {
          send(client, { type: 'error', message: 'The roster is locked.' });
          return;
        }
        if (typeof action.name !== 'string' || !action.name.trim() ||
            controls.has(client) || seats.some((seat) => seat.client === client)) {
          send(client, { type: 'error', message: 'Enter a name from an unseated Player connection.' });
          return;
        }
        const old = pending.findIndex((entry) => entry.client === client);
        if (old >= 0) pending.splice(old, 1);
        const entry = { id: id(), name: action.name.trim(), client };
        pending.push(entry);
        send(client, { type: 'requested', id: entry.id });
        publish();
      } else if ((action.type === 'approve' || action.type === 'reject') && controls.has(client)) {
        if (phase !== 'lobby') {
          send(client, { type: 'error', message: 'The roster is locked.' });
          return;
        }
        const index = pending.findIndex((entry) => entry.id === action.id);
        if (index < 0) {
          send(client, { type: 'error', message: 'Request no longer exists.' });
          return;
        }
        const entry = pending[index];
        if (entry.client.readyState !== WebSocket.OPEN) {
          pending.splice(index, 1);
          send(client, { type: 'error', message: 'Player disconnected before the request was handled.' });
          publish();
          return;
        }
        if (action.type === 'approve' && seats.some((seat) => nameKey(seat.name) === nameKey(entry.name))) {
          send(client, { type: 'error', message: 'That name is already reserved.' });
          return;
        }
        if (action.type === 'approve' && seats.length >= 4) {
          send(client, { type: 'error', message: 'All Seats are reserved.' });
          return;
        }
        pending.splice(index, 1);
        if (action.type === 'reject') send(entry.client, { type: 'rejected' });
        else {
          const seat = { id: id(), name: entry.name, code: code(), client: entry.client };
          seats.push(seat);
          send(entry.client, { type: 'identity', name: seat.name, code: seat.code });
        }
        publish();
      } else if (action.type === 'rename' && controls.has(client)) {
        const name = action.name;
        if (phase !== 'lobby' || !seats.includes(hostSeat) || typeof name !== 'string' || !name.trim() ||
            seats.some((seat) => seat !== hostSeat && nameKey(seat.name) === nameKey(name))) {
          send(client, { type: 'error', message: 'Choose a nonempty, unreserved name in the Lobby.' });
          return;
        }
        hostSeat.name = name.trim();
        if (hostSeat.client) send(hostSeat.client, { type: 'identity', name: hostSeat.name, code: hostSeat.code });
        send(client, { type: 'renamed', name: hostSeat.name, code: hostSeat.code });
        publish();
      } else if (action.type === 'remove' && controls.has(client)) {
        const index = seats.findIndex((seat) => seat.id === action.id);
        if (phase !== 'lobby' || index < 0 || seats[index] === hostSeat || seats[index].computer ||
            seats[index].client?.readyState === WebSocket.OPEN) {
          send(client, { type: 'error', message: 'Only disconnected Lobby Players can be removed.' });
          return;
        }
        seats.splice(index, 1);
        publish();
      } else if (action.type === 'start' && controls.has(client)) {
        if (phase !== 'lobby' || seats.length < 2 || seats.some((seat) =>
          !seat.computer && seat.client?.readyState !== WebSocket.OPEN)) {
          send(client, { type: 'error', message: 'Starting requires 2–4 connected Players in the Lobby.' });
          return;
        }
        try {
          match = new Match(seats.map((seat) => seat.id), options.randomIndex);
        } catch (error) {
          if (!(error instanceof MatchSetupError)) throw error;
          send(client, { type: 'error', message: error.message });
          return;
        }
        phase = 'match';
        const timestamp = new Date().toISOString();
        const startedMatch = match;
        const initialSave: SavedMatch = { version: 1, id: id(), label: `${new Date(timestamp).toLocaleString()} — ${seats.map((seat) => seat.name).join(', ')}`,
          roster: [], lastSaved: timestamp, lastCompletedTurn: null, checkpointNumber: 0, checkpoint: persistence(() => startedMatch.save()) };
        initialSave.roster = savedRoster();
        persistence(() => store.write(initialSave));
        saved = initialSave;
        resetHistory(true);
        for (const control of controls) saveList(control);
        match.onCheckpoint = checkpoint;
        for (const entry of pending.splice(0)) send(entry.client, { type: 'rejected', message: 'The roster is locked.' });
        publish();
      } else if (action.type === 'choose-planet') {
        const seat = seats.find((entry) => entry.client === client);
        if (!match || !seat) {
          send(client, { type: 'error', message: 'Only seated Players can choose a Planet.' });
          return;
        }
        if (match.order.some((id) => !isConnected(id))) {
          send(client, { type: 'error', message: 'Planet selection is paused while a Player is disconnected.' });
          return;
        }
        const error = match.choose(seat.id, action.planet);
        if (error) send(client, { type: 'error', message: error });
        else {
          if (match.stage === 'selection') checkpoint(null);
          publish();
        }
      } else if (['draw', 'end-turn', 'exchange', 'build', 'salvage', 'use-greenhouse', 'choose-survey', 'play-power', 'attack', 'choose-defense', 'offer-trade', 'accept-trade', 'decline-trade'].includes(String(action.type))) {
        const seat = seats.find((entry) => entry.client === client);
        if (!match || !seat) {
          send(client, { type: 'error', message: 'Only seated Players can take a Turn.' });
          return;
        }
        const connected = isConnected;
        const error = match.awaitingDefense && action.type !== 'choose-defense' ? 'Resolve the pending Defense choice first.'
          : action.type === 'attack' && action.targetDefense !== undefined ? 'Choose a Defense only when the strike resolves.'
          : action.type === 'choose-defense' ? match.chooseDefense(seat.id, action.defense, connected)
          : action.type === 'draw' ? match.drawAction(seat.id)
          : action.type === 'exchange' ? match.exchange(seat.id, action.index)
            : action.type === 'build' ? match.build(seat.id, action.structure, action.location, action.resources, action.credits)
              : action.type === 'salvage' ? match.salvage(seat.id, action.location, action.resources)
                : action.type === 'use-greenhouse' ? match.useGreenhouse(seat.id, action.location)
              : action.type === 'choose-survey' ? match.chooseSurvey(seat.id, action.index)
              : action.type === 'play-power' ? match.playPower(seat.id, action.index)
              : action.type === 'attack' ? match.attack(seat.id, action.weaponLocation, action.target,
                action.targetLocation, connected)
              : action.type === 'offer-trade' ? match.offerTrade(seat.id, action.to, action.offer, action.request)
                : action.type === 'accept-trade' || action.type === 'decline-trade' ? match.respondTrade(seat.id, action.tradeId,
                action.type === 'accept-trade', isConnected)
                : match.endTurn(seat.id, connected);
        if (error) send(client, { type: 'error', message: error });
        else publish();
      } else if (action.type === 'forfeit') {
        const seat = controls.has(client) ? seats.find((entry) => entry.id === action.id) : seats.find((entry) => entry.client === client);
        if (!match || !seat) {
          send(client, { type: 'error', message: 'Only a Player or the Host can forfeit a Seat.' });
          return;
        }
        if (match.stage === 'finished' || match.players.find((player) => player.id === seat.id)?.forfeited) {
          send(client, { type: 'error', message: 'That Seat cannot forfeit now.' });
          return;
        }
        if (saved) {
          const updated = { ...saved, roster: savedRoster().map((entry) => entry.id === seat.id ? { ...entry, forfeited: true } : entry) };
          persistence(() => store.write(updated));
          saved = updated;
        }
        const error = match.forfeit(seat.id, (id) =>
          isConnected(id));
        if (error) {
          if (saved) {
            const updated = { ...saved, roster: saved.roster.map((entry) => entry.id === seat.id ? { ...entry, forfeited: false } : entry) };
            persistence(() => store.write(updated));
            saved = updated;
          }
          send(client, { type: 'error', message: error });
        } else {
          if (seat.client === client) send(client, { type: 'forfeit-complete' });
          publish();
        }
      } else if (action.type === 'reset' && controls.has(client)) {
        const seat = seats.find((entry) => entry.id === action.id);
        if (!seat || seat.computer || match?.players.some((player) => player.id === seat.id && player.forfeited)) {
          send(client, { type: 'error', message: 'Seat not found.' });
          return;
        }
        if (!seat.code) {
          send(client, { type: 'error', message: 'That Seat has no reconnect code.' });
          return;
        }
        const oldCode = seat.code;
        seat.code = code();
        saveSeatChanges();
        if (seat.client) send(seat.client, {
          type: 'code-reset',
          code: oldCode,
          message: 'Your reconnect code was reset. Ask the Host for the new code.',
        });
        send(client, { type: 'reset', id: seat.id, name: seat.name, code: seat.code });
      } else {
        send(client, { type: 'error', message: 'Action is not authorized or not recognized.' });
      }
      } catch (error) {
        if (!(error instanceof PersistenceError)) throw error;
        console.error('Match persistence failed:', error);
        storageFailed = true;
        for (const connection of sockets.clients) {
          send(connection, { type: 'error', message: 'Saving failed. Restart the host and load the last recoverable Match.' });
        }
      }
    });
    client.on('close', () => {
      controls.delete(client);
      for (const seat of seats) if (seat.client === client) seat.client = undefined;
      const index = pending.findIndex((entry) => entry.client === client);
      if (index >= 0) pending.splice(index, 1);
      broadcast();
      publish();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const port = (server.address() as AddressInfo).port;
  const addresses = options.host === '0.0.0.0'
    ? Object.values(networkInterfaces()).flatMap((interfaces) =>
      (interfaces ?? []).filter((address) => address.family === 'IPv4' && !address.internal)
        .map((address) => address.address))
    : [options.host];
  const urls = advertisedUrl ? [advertisedUrl] : [...new Set(addresses)].map((address) => `http://${address}:${port}/`);
  if (urls.length === 0) urls.push(`http://127.0.0.1:${port}/`);
  try {
    joinEntries = await Promise.all(urls.map(async (url) => ({ url, qr: await QRCode.toDataURL(url) })));
    hostEntries = await Promise.all(urls.filter((url) => {
      const hostname = new URL(url).hostname;
      return !hostname.startsWith('127.') && hostname !== 'localhost' && hostname !== '[::1]';
    })
      .map(async (url) => {
        const hostUrl = `${url}#host=${controlToken}`;
        return { url: hostUrl, qr: await QRCode.toDataURL(hostUrl) };
      }));
  } catch (error) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw error;
  }
  return {
    port,
    urls,
    controlToken,
    close: async () => {
      shuttingDown = true;
      if (computerTimer) clearTimeout(computerTimer);
      computerTimer = undefined;
      for (const client of sockets.clients) {
        if (client.readyState === WebSocket.OPEN) {
          send(client, { type: 'host-stopping', message: 'The host is stopping. The Match is paused.' });
          client.close(1001, 'Host stopping.');
        } else {
          client.terminate();
        }
      }
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    },
  };
}
