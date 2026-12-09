const status = document.querySelector('#status');
const count = document.querySelector('#count');
const addresses = document.querySelector('#addresses');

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

function connect() {
  status.textContent = 'Connecting to the host...';
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(`${protocol}//${location.host}/lobby`);
  socket.addEventListener('open', () => { status.textContent = 'Connected to the host'; });
  socket.addEventListener('message', (event) => {
    const state = JSON.parse(event.data);
    if (state.type === 'lobby') {
      count.textContent = `${state.connectedClients} ${state.connectedClients === 1 ? 'browser' : 'browsers'} connected`;
    }
  });
  socket.addEventListener('close', () => {
    status.textContent = 'Disconnected from the host. Reconnecting...';
    count.textContent = 'Waiting for Lobby state.';
    setTimeout(connect, 2000);
  });
}

showAddresses();
connect();
