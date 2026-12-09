const $ = (selector) => document.querySelector(selector);
const status = $('#status');
const count = $('#count');
const message = $('#message');
const addresses = $('#addresses');
const hostPanel = $('#host-controls');
let playerSocket;
let controlSocket;
let state;
let requests = [];
let isHost = false;
let credentials;
let hostSeatId;
let hostIdentityLoaded = false;

const fragment = new URLSearchParams(location.hash.slice(1));
const hostToken = fragment.get('host') || sessionStorage.getItem('hostToken');
if (fragment.has('host')) {
  sessionStorage.setItem('hostToken', hostToken);
  history.replaceState(null, '', location.pathname + location.search);
}
try {
  const saved = JSON.parse(localStorage.getItem('seat') || 'null');
  if (!hostToken && saved && typeof saved.name === 'string' && typeof saved.code === 'string') credentials = saved;
} catch (error) {
  message.textContent = `Could not read saved Seat identity: ${error.message}`;
}

function send(socket, value) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value));
  else message.textContent = 'Not connected. Please try again.';
}

function saveIdentity(identity) {
  credentials = { name: identity.name, code: identity.code };
  try {
    localStorage.setItem('seat', JSON.stringify(credentials));
  } catch (error) {
    message.textContent = `Could not save your reconnect code on this device: ${error.message}`;
  }
  $('#identity').textContent = `Your Seat: ${identity.name}`;
  $('#private-code').textContent = `Your private reconnect code: ${identity.code}. Keep it safe.`;
  $('#private-code').hidden = false;
  $('#reclaim-name').value = identity.name;
  $('#reclaim-code').value = identity.code;
}

function button(label, action, disabled = false) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.disabled = disabled;
  element.addEventListener('click', action);
  return element;
}

function render() {
  if (!state) return;
  $('#phase').textContent = state.phase === 'match' ? 'Match started — roster locked.' : 'Lobby open.';
  $('#request-form').hidden = state.phase !== 'lobby';
  $('#rename-form').hidden = state.phase !== 'lobby';
  const list = $('#seats');
  list.replaceChildren();
  for (const seat of state.seats) {
    const item = document.createElement('li');
    item.append(document.createTextNode(`${seat.name} — ${seat.connected ? 'connected' : 'disconnected'} `));
    if (isHost && state.phase === 'lobby' && !seat.connected && !seat.host) {
      item.append(button('Remove', () => send(controlSocket, { type: 'remove', id: seat.id })));
    }
    if (isHost) {
      item.append(button('Reset code', () => {
        if (confirm(`Have you verified ${seat.name}'s identity outside the game?`)) {
          send(controlSocket, { type: 'reset', id: seat.id });
        }
      }));
    }
    list.append(item);
  }
  $('#start').disabled = state.phase !== 'lobby' || state.seats.length < 2 ||
    state.seats.some((seat) => !seat.connected);
  const requestList = $('#requests');
  requestList.replaceChildren();
  for (const request of requests) {
    const item = document.createElement('li');
    item.append(document.createTextNode(`${request.name}${request.eligible ? '' : ' — name already reserved'} `));
    item.append(button('Approve', () => send(controlSocket, { type: 'approve', id: request.id }), !request.eligible || state.seats.length >= 4));
    item.append(button('Reject', () => send(controlSocket, { type: 'reject', id: request.id })));
    requestList.append(item);
  }
}

async function showAddresses() {
  try {
    const response = await fetch('/join.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const entries = await response.json();
    addresses.replaceChildren();
    for (const entry of entries) {
      const card = document.createElement('div');
      card.className = 'address';
      const link = document.createElement('a');
      link.href = entry.url;
      link.textContent = entry.url;
      const image = document.createElement('img');
      image.src = entry.qr;
      image.alt = `QR code for ${entry.url}`;
      image.width = 180;
      image.height = 180;
      card.append(link, image);
      addresses.append(card);
    }
  } catch (error) {
    addresses.textContent = `Could not load joining addresses: ${error.message}`;
  }
}

function socketUrl() {
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/lobby`;
}

function connectPlayer() {
  status.textContent = 'Connecting to the host...';
  const socket = new WebSocket(socketUrl());
  playerSocket = socket;
  socket.addEventListener('open', () => {
    status.textContent = 'Connected to the host';
    if (credentials) send(socket, { type: 'reclaim', ...credentials });
  });
  socket.addEventListener('message', (event) => {
    const data = JSON.parse(event.data);
    if (data.type === 'lobby') count.textContent = `${data.connectedClients} ${data.connectedClients === 1 ? 'connection' : 'connections'} to the host`;
    if (data.type === 'state') { state = data; render(); }
    if (data.type === 'identity') { saveIdentity(data); message.textContent = 'Your Seat is connected.'; }
    if (data.type === 'code-reset' && credentials?.code === data.code) {
      credentials = undefined;
      try {
        localStorage.removeItem('seat');
      } catch (error) {
        message.textContent = `Could not remove the old reconnect code: ${error.message}`;
      }
      $('#private-code').textContent = data.message;
      $('#reclaim-code').value = '';
      message.textContent = data.message;
    }
    if (data.type === 'requested') message.textContent = 'Seat requested; waiting for Host approval.';
    if (data.type === 'rejected') message.textContent = data.message || 'The Host rejected your request. You may request again.';
    if (data.type === 'error') message.textContent = data.message;
  });
  socket.addEventListener('close', (event) => {
    if (event.code === 4001) {
      status.textContent = 'This Seat was reclaimed on another connection.';
      $('#identity').textContent = 'Your Player connection was replaced.';
      return;
    }
    status.textContent = 'Disconnected from the host. Reconnecting...';
    $('#identity').textContent = 'Your Player connection is disconnected.';
    setTimeout(connectPlayer, 2000);
  });
}

function connectControl() {
  if (!hostToken) return;
  const socket = new WebSocket(socketUrl());
  controlSocket = socket;
  socket.addEventListener('open', () => send(socket, { type: 'host', token: hostToken }));
  socket.addEventListener('message', (event) => {
    const data = JSON.parse(event.data);
    if (data.type === 'host') {
      isHost = true;
      hostSeatId = data.seat.id;
      $('#host-name').value = data.seat.name;
      hostPanel.hidden = false;
      $('#host-status').textContent = 'Host controls connected.';
      if (!hostIdentityLoaded) {
        hostIdentityLoaded = true;
        saveIdentity({ name: data.seat.name, code: data.code });
        if (playerSocket?.readyState === WebSocket.OPEN) send(playerSocket, { type: 'reclaim', ...credentials });
      }
      if (data.type === 'state') { state = data; render(); }
      render();
    }
    if (data.type === 'requests') { requests = data.requests; render(); }
    if (data.type === 'renamed') {
      $('#host-name').value = data.name;
      saveIdentity({ name: data.name, code: data.code });
    }
    if (data.type === 'reset') {
      $('#reset-code').textContent = `New code for ${data.name}: ${data.code}. Share it privately; the old code no longer works.`;
      $('#reset-code').hidden = false;
      if (data.id === hostSeatId) saveIdentity({ name: data.name, code: data.code });
    }
    if (data.type === 'error') $('#host-status').textContent = data.message;
  });
  socket.addEventListener('close', () => {
    isHost = false;
    $('#host-status').textContent = 'Host controls disconnected. Reconnecting...';
    render();
    setTimeout(connectControl, 2000);
  });
}

$('#request-form').addEventListener('submit', (event) => {
  event.preventDefault();
  send(playerSocket, { type: 'request', name: $('#request-name').value });
});
$('#reclaim-form').addEventListener('submit', (event) => {
  event.preventDefault();
  send(playerSocket, { type: 'reclaim', name: $('#reclaim-name').value, code: $('#reclaim-code').value });
});
$('#start').addEventListener('click', () => send(controlSocket, { type: 'start' }));
$('#rename-form').addEventListener('submit', (event) => {
  event.preventDefault();
  send(controlSocket, { type: 'rename', name: $('#host-name').value });
});
showAddresses();
connectPlayer();
connectControl();
