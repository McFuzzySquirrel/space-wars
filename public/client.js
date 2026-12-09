const $ = (selector) => document.querySelector(selector);
const status = $('#status');
const count = $('#count');
const message = $('#message');
const addresses = $('#addresses');
const hostPanel = $('#host-controls');
$('#fleet').parentElement.prepend($('#fleet'));
for (const [source, target] of [[status, $('#fleet-connection')], [message, $('#fleet-message')]]) {
  const update = () => { target.textContent = source.textContent; };
  new MutationObserver(update).observe(source, { childList: true, characterData: true, subtree: true });
  update();
}
let playerSocket;
let controlSocket;
let state;
let requests = [];
let savedMatches = [];
let isHost = false;
let credentials;
let hostSeatId;
let hostIdentityLoaded = false;
let matchLog = [];

const planetAbilities = {
  Hermes: 'Draw one additional Resource/Power card on each even-numbered own Turn.',
  Endor: 'Start with five Build locations and pay printed Structure credit costs.',
  Arak: 'Each weapon strike rolls 1–100; 1–40 ignores one chosen Defense. Defensive Structures cost 150%.',
  Gem: 'Structures cost 65%; reduce only the normal Turn-start Space-credit draw by one, minimum zero.',
};
for (const [planet, description] of Object.entries(planetAbilities)) {
  const item = document.createElement('li');
  item.textContent = `${planet} — ${description}`;
  $('#planet-abilities').append(item);
}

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
    const forfeited = state.match?.players.find((player) => player.id === seat.id)?.forfeited;
    item.append(document.createTextNode(`${seat.name} — ${forfeited ? 'forfeited' : seat.connected ? 'connected' : 'disconnected'} `));
    if (isHost && state.phase === 'lobby' && !seat.connected && !seat.host) {
      item.append(button('Remove', () => send(controlSocket, { type: 'remove', id: seat.id })));
    }
    if (isHost) {
      if (!forfeited) item.append(button('Reset code', () => {
        if (confirm(`Have you verified ${seat.name}'s identity outside the game?`)) {
          send(controlSocket, { type: 'reset', id: seat.id });
        }
      }));
      if ((state.match?.stage === 'selection' || state.match?.stage === 'ready') && !forfeited) {
        item.append(button('Forfeit Seat', () => {
          if (confirm(`Permanently forfeit ${seat.name}'s Seat?`)) send(controlSocket, { type: 'forfeit', id: seat.id });
        }));
      }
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
  const saves = $('#saved-matches');
  saves.replaceChildren();
  for (const saved of savedMatches) {
    const item = document.createElement('li');
    item.append(document.createTextNode(`${saved.label} · ${saved.roster.join(', ')} · Saved ${new Date(saved.lastSaved).toLocaleString()} · Last completed Turn: ${saved.lastCompletedTurn || 'None'} `));
    item.append(button('Load', () => send(controlSocket, { type: 'load-save', id: saved.id }), state.phase !== 'lobby'));
    item.append(button('Rename', () => {
      const name = prompt('Saved Match name:', saved.label);
      if (name?.trim()) send(controlSocket, { type: 'rename-save', id: saved.id, name });
    }));
    saves.append(item);
  }
  renderMatch();
}

function renderMatch() {
  const match = state.match;
  $('#fleet').hidden = !match;
  if (!match) {
    matchLog = [];
    return;
  }
  const name = (id) => state.seats.find((seat) => seat.id === id)?.name || 'Unknown Player';
  const own = match.players.find((player) => player.id === match.viewerId);
  $('#match-status').textContent = match.stage === 'finished'
    ? match.winner ? `${name(match.winner)} wins the Match.` : 'The Match is a draw.'
    : match.paused ? 'Match paused: waiting for a disconnected Player.'
      : match.stage === 'selection' ? `${name(match.choosing)} chooses a Planet.`
        : match.defenseChoice ? `${name(match.defenseChoice.attacker)} chooses a Defense on ${name(match.defenseChoice.target)}.`
        : `${name(match.currentTurn)}'s Turn${match.mainActionTaken ? ' · Main action taken' : ''}.`;
  const currentStatus = $('#match-status').textContent;
  if (matchLog[0] !== currentStatus) {
    matchLog.unshift(currentStatus);
    matchLog = matchLog.slice(0, 5);
  }
  const log = $('#match-log');
  log.replaceChildren();
  for (const entry of matchLog) {
    const item = document.createElement('li');
    item.textContent = entry;
    log.append(item);
  }
  const order = $('#turn-order');
  order.replaceChildren();
  const opponents = $('#opponents');
  opponents.replaceChildren();
  const adjacent = adjacentLiving(match, match.viewerId);
  for (const id of match.order) {
    const player = match.players.find((entry) => entry.id === id);
    const seat = state.seats.find((entry) => entry.id === id);
    const item = document.createElement('li');
    item.className = `track-seat${id === match.currentTurn || id === match.choosing ? ' current' : ''}${player.forfeited ? ' eliminated' : ''}`;
    const title = document.createElement('strong');
    title.textContent = `${id === match.viewerId ? 'You · ' : ''}${name(id)}`;
    const detail = document.createElement('span');
    detail.textContent = `${player.forfeited ? 'Eliminated' : player.planet ? `${player.planet} · ${player.life} life` : 'Choosing'} · ${seat?.connected ? 'connected' : 'disconnected'}`;
    item.append(title, detail);
    order.append(item);
    if (id !== match.viewerId) {
      const target = button('', () => {
        $('#attack-option').open = true;
        $('#attack-target').value = id;
        renderAttackLocations(match, id);
      }, match.stage !== 'ready' || !adjacent.includes(id) || player.forfeited);
      target.className = 'opponent';
      const avatar = document.createElement('span');
      avatar.className = 'opponent-avatar';
      avatar.textContent = name(id).charAt(0).toUpperCase();
      const info = document.createElement('span');
      const playerName = document.createElement('strong');
      playerName.textContent = name(id);
      const playerInfo = document.createElement('small');
      const sites = player.buildLocations.map((structure, index) => `${index + 1}: ${structure || 'Empty'}`).join(', ');
      playerInfo.textContent = `${player.forfeited ? 'Eliminated' : `${player.planet || 'Choosing'}${player.life === null ? '' : ` · ${player.life} life`}${adjacent.includes(id) ? ' · in range' : ''}`} · ${seat?.connected ? 'connected' : 'disconnected'}${sites ? ` · Sites ${sites}` : ''}`;
      info.append(playerName, playerInfo);
      target.append(avatar, info);
      opponents.append(target);
    }
  }
  $('#selection').hidden = match.stage !== 'selection' || !own;
  const choices = $('#planets');
  choices.replaceChildren();
  for (const [planet, description] of Object.entries(planetAbilities)) {
    const used = match.players.some((player) => player.planet === planet && !player.forfeited);
    const choice = button(`${planet} — ${description}`, () => send(playerSocket, { type: 'choose-planet', planet }),
      used || match.paused || match.choosing !== match.viewerId);
    choices.append(choice);
  }
  $('#planet-summary').textContent = own?.planet
    ? `${own.planet} — ${planetAbilities[own.planet]} · ${own.life} life` : 'No Planet selected.';
  const surface = $('#planet-surface');
  surface.replaceChildren();
  for (const [index, structure] of (own?.buildLocations || []).entries()) {
    const site = document.createElement('span');
    site.className = `surface-site${structure ? ' filled' : ''}`;
    const number = document.createElement('b');
    number.textContent = String(index + 1).padStart(2, '0');
    const label = document.createElement('span');
    label.textContent = structure || 'Empty build site';
    site.append(number, label);
    surface.append(site);
  }
  const hand = $('#hand');
  const handSummary = $('#hand-summary');
  hand.replaceChildren();
  handSummary.replaceChildren();
  if (match.hand) {
    const resources = match.hand.resources.filter((card) => ['Metal', 'Energy', 'Crystal'].includes(card)).length;
    for (const [label, value] of [['Resource cards', resources], ['Space credits', match.hand.credits], ['Power used', match.powerPlayed ? '1 / 1' : '0 / 1']]) {
      const box = document.createElement('div');
      box.className = 'resource-box';
      const caption = document.createElement('span');
      caption.textContent = label;
      const amount = document.createElement('strong');
      amount.textContent = String(value);
      box.append(caption, amount);
      handSummary.append(box);
    }
    for (const card of match.hand.resources) {
      const power = !['Metal', 'Energy', 'Crystal'].includes(card);
      const item = document.createElement('div');
      item.className = `hand-card${power ? ' power' : ''}`;
      const type = document.createElement('span');
      type.textContent = power ? 'Power' : 'Resource';
      const cardName = document.createElement('strong');
      cardName.textContent = card;
      item.append(type, cardName);
      hand.append(item);
    }
    if (!match.hand.resources.length) hand.textContent = 'No Resource or Power cards.';
  } else {
    hand.textContent = 'Reclaim a Seat to view your hand.';
  }
  renderEconomy(match, own, name);
  const supply = $('#supply');
  supply.replaceChildren();
  for (const card of match.supply) {
    const item = document.createElement('li');
    const cost = Object.entries(card.cost).map(([resource, amount]) => `${amount} ${resource}`).join(', ');
    const buildCredits = card.buildCredits ?? card.credits;
    item.textContent = `${card.name} (${card.role}) · ${card.available} available · ${cost}, ${card.credits} printed credits; your cost ${buildCredits} — ${card.effect}`;
    supply.append(item);
  }
  $('#forfeit').hidden = (match.stage !== 'selection' && match.stage !== 'ready') || !own;
}

function adjacentLiving(match, id) {
  const index = match.order.indexOf(id);
  if (index < 0) return [];
  const living = new Set(match.players.filter((player) => !player.forfeited).map((player) => player.id));
  const adjacent = new Set();
  for (const direction of [-1, 1]) {
    for (let distance = 1; distance < match.order.length; distance++) {
      const candidate = match.order[(index + direction * distance + match.order.length * 2) % match.order.length];
      if (living.has(candidate)) {
        adjacent.add(candidate);
        break;
      }
    }
  }
  return [...adjacent];
}

function renderAttackLocations(match, targetId) {
  const select = $('#attack-target-location');
  const previous = select.value;
  select.replaceChildren(new Option('Planet', 'planet'));
  const target = match.players.find((player) => player.id === targetId);
  for (const [index] of (target?.buildLocations || []).entries()) {
    select.add(new Option(`Build location ${index + 1}`, `site:${index}`));
  }
  if ([...select.options].some((option) => option.value === previous)) select.value = previous;
}

function renderEconomy(match, own, name) {
  const active = match.stage === 'ready' && match.currentTurn === match.viewerId;
  const canAct = active && match.turnStarted && !match.defenseChoice && !match.mainActionTaken && !(match.surveyCandidates?.length);
  const defenseForm = $('#defense-choice-form');
  defenseForm.hidden = !own || match.defenseChoice?.attacker !== match.viewerId;
  const defense = $('#defense-choice');
  const previousDefense = defense.value;
  defense.replaceChildren();
  for (const option of match.defenseChoice?.options || []) {
    defense.add(new Option(option === 'shield' ? 'Shield' : `Site ${option + 1}: Ablative Plating`, String(option)));
  }
  if ([...defense.options].some((option) => option.value === previousDefense)) defense.value = previousDefense;
  const actions = $('#actions');
  const exchangeActions = $('#exchange-actions');
  const powerActions = $('#power-actions');
  actions.replaceChildren();
  exchangeActions.replaceChildren();
  powerActions.replaceChildren();
  if (own && match.stage === 'ready') {
    actions.append(button('Draw instead', () => send(playerSocket, { type: 'draw' }), !canAct));
    for (const [index, card] of match.hand.resources.entries()) {
      if (['Metal', 'Energy', 'Crystal'].includes(card)) {
        exchangeActions.append(button(`Exchange ${card} for credit`, () => send(playerSocket, { type: 'exchange', index }), !canAct));
      }
      if (['Supply Cache', 'Overcharge', 'Breach', 'Shield'].includes(card)) {
        powerActions.append(button(`Play ${card}`, () => send(playerSocket, { type: 'play-power', index }), !canAct || match.powerPlayed));
      }
    }
    $('#end-turn').replaceChildren(button('End Turn →', () => send(playerSocket, { type: 'end-turn' }), !active || !match.mainActionTaken || !!match.defenseChoice));
  } else {
    $('#end-turn').replaceChildren();
  }
  const attack = $('#attack-form');
  attack.hidden = !own || match.stage !== 'ready';
  const weapon = $('#attack-weapon');
  const target = $('#attack-target');
  const oldWeapon = weapon.value;
  const oldTarget = target.value;
  const weapons = (own?.buildLocations || []).flatMap((card, index) =>
    card === 'Pulse Cannon' || card === 'Attack Missile' ? [{ card, index }] : []);
  weapon.replaceChildren();
  for (const entry of weapons) weapon.add(new Option(`Site ${entry.index + 1}: ${entry.card}`, String(entry.index)));
  if ([...weapon.options].some((option) => option.value === oldWeapon)) weapon.value = oldWeapon;
  target.replaceChildren();
  for (const id of adjacentLiving(match, match.viewerId)) target.add(new Option(name(id), id));
  if ([...target.options].some((option) => option.value === oldTarget)) target.value = oldTarget;
  renderAttackLocations(match, target.value);
  for (const input of attack.querySelectorAll('select, button')) {
    input.disabled = !canAct || !weapons.length || !target.options.length;
  }
  const survey = $('#survey');
  survey.replaceChildren();
  for (const [index, card] of (match.surveyCandidates || []).entries()) {
    survey.append(button(`Choose ${card}`, () => send(playerSocket, { type: 'choose-survey', index })));
  }
  const build = $('#build-form');
  build.hidden = !own || match.stage !== 'ready';
  const structure = $('#build-structure');
  const location = $('#build-location');
  const oldStructure = structure.value;
  const oldLocation = location.value;
  structure.replaceChildren();
  location.replaceChildren();
  for (const card of match.supply.filter((entry) => entry.available)) structure.add(new Option(card.name, card.name));
  for (const [index, card] of (own?.buildLocations || []).entries()) {
    if (!card) location.add(new Option(`Site ${index + 1}`, String(index)));
  }
  if ([...structure.options].some((option) => option.value === oldStructure)) structure.value = oldStructure;
  if ([...location.options].some((option) => option.value === oldLocation)) location.value = oldLocation;
  const resourcePayments = $('#build-resources');
  resourcePayments.replaceChildren();
  for (const [index, card] of (match.hand?.resources || []).entries()) {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = String(index);
    checkbox.disabled = !canAct;
    label.append(checkbox, document.createTextNode(` ${card} `));
    resourcePayments.append(label);
  }
  if (!$('#build-credits').value || structure.value !== oldStructure) setBuildCredit();
  for (const input of build.querySelectorAll('select, button, #build-credits')) input.disabled = !canAct;
  const salvage = $('#salvage-form');
  salvage.hidden = !own || match.stage !== 'ready';
  const salvageLocation = $('#salvage-location');
  const oldSalvage = salvageLocation.value;
  salvageLocation.replaceChildren();
  for (const [index, card] of (own?.buildLocations || []).entries()) {
    if (card) salvageLocation.add(new Option(`Site ${index + 1}: ${card}`, String(index)));
  }
  if ([...salvageLocation.options].some((option) => option.value === oldSalvage)) salvageLocation.value = oldSalvage;
  renderSalvageResources(match, own, canAct);
  for (const input of salvage.querySelectorAll('select, button')) input.disabled = !canAct || !salvageLocation.options.length;
  const tradeForm = $('#trade-form');
  tradeForm.hidden = !own || match.stage !== 'ready';
  const tradePlayer = $('#trade-player');
  const oldPlayer = tradePlayer.value;
  tradePlayer.replaceChildren();
  for (const player of match.players.filter((entry) => entry.id !== match.viewerId && !entry.forfeited)) {
    tradePlayer.add(new Option(name(player.id), player.id));
  }
  if ([...tradePlayer.options].some((option) => option.value === oldPlayer)) tradePlayer.value = oldPlayer;
  for (const input of tradeForm.querySelectorAll('input, select, button')) input.disabled = !!match.defenseChoice;
  const trades = $('#trades');
  trades.replaceChildren();
  for (const trade of match.trades || []) {
    const item = document.createElement('div');
    const describe = (side) => `${side.resources.join(', ') || 'no cards'}; ${side.credits} credits${side.structure ? `; site ${side.structure.location + 1} to site ${side.structure.destination + 1}` : ''}`;
    const text = document.createElement('p');
    text.textContent = `${name(trade.from)} offers ${describe(trade.offer)} to ${name(trade.to)}, requesting ${describe(trade.request)}. Pending.`;
    item.append(text);
    if (trade.to === match.viewerId) item.append(button('Accept', () => send(playerSocket, { type: 'accept-trade', tradeId: trade.id }), !!match.defenseChoice));
    item.append(button(trade.to === match.viewerId ? 'Decline' : 'Cancel', () => send(playerSocket, { type: 'decline-trade', tradeId: trade.id }), !!match.defenseChoice));
    trades.append(item);
  }
}

function setBuildCredit() {
  const design = state.match.supply.find((card) => card.name === $('#build-structure').value);
  $('#build-credits').value = design ? String(design.buildCredits ?? design.credits) : '';
}

function renderSalvageResources(match, own, canAct) {
  const container = $('#salvage-resources');
  container.replaceChildren();
  const name = own?.buildLocations[Number($('#salvage-location').value)];
  const design = match.supply.find((card) => card.name === name);
  const resources = design ? Object.entries(design.cost).flatMap(([card, count]) => Array(count).fill(card)) : [];
  const recycling = (own?.buildLocations || []).filter((card) => card === 'Recycling Centre').length;
  const count = Math.min(resources.length, Math.floor(resources.length / 2) + recycling);
  $('#salvage-count').textContent = design ? `Choose ${count} Resource card${count === 1 ? '' : 's'} from the original payment. Refund: ${Math.floor(design.credits / 2)} Space credits.` : 'No installed Structure.';
  for (const card of resources) {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = card;
    checkbox.disabled = !canAct;
    label.append(checkbox, document.createTextNode(` ${card} `));
    container.append(label);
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
    if (data.type === 'host-stopping') message.textContent = data.message;
    if (data.type === 'error') message.textContent = data.message;
  });
  socket.addEventListener('close', (event) => {
    if (playerSocket !== socket) return;
    if (event.code === 4001) {
      status.textContent = 'This Seat was reclaimed on another connection.';
      $('#identity').textContent = 'Your Player connection was replaced.';
      return;
    }
    if (event.code === 4002) {
      credentials = undefined;
      try { localStorage.removeItem('seat'); } catch (error) { message.textContent = `Could not remove forfeited Seat identity: ${error.message}`; }
      status.textContent = 'Your Seat was forfeited.';
      $('#identity').textContent = 'Your Seat was forfeited.';
      $('#private-code').hidden = true;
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
      const switchedMatch = hostIdentityLoaded && hostSeatId !== data.seat.id;
      isHost = true;
      hostSeatId = data.seat.id;
      $('#host-name').value = data.seat.name;
      hostPanel.hidden = false;
      $('#host-status').textContent = 'Host controls connected.';
      if (!hostIdentityLoaded) {
        hostIdentityLoaded = true;
        saveIdentity({ name: data.seat.name, code: data.code });
        if (playerSocket?.readyState === WebSocket.OPEN) send(playerSocket, { type: 'reclaim', ...credentials });
      } else if (switchedMatch) {
        saveIdentity({ name: data.seat.name, code: data.code });
        connectPlayer();
      }
      render();
    }
    if (data.type === 'state' && playerSocket?.readyState !== WebSocket.OPEN) { state = data; render(); }
    if (data.type === 'requests') { requests = data.requests; render(); }
    if (data.type === 'saves') { savedMatches = data.saves; render(); }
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
$('#build-structure').addEventListener('change', setBuildCredit);
$('#build-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const resources = [...document.querySelectorAll('#build-resources input:checked')].map((input) => Number(input.value));
  send(playerSocket, { type: 'build', structure: $('#build-structure').value, location: Number($('#build-location').value),
    resources, credits: Number($('#build-credits').value) });
});
$('#salvage-location').addEventListener('change', () => {
  const match = state.match;
  const own = match.players.find((player) => player.id === match.viewerId);
  renderSalvageResources(match, own, match.currentTurn === match.viewerId && match.turnStarted && !match.defenseChoice && !match.mainActionTaken && !(match.surveyCandidates?.length));
});
$('#salvage-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const resources = [...document.querySelectorAll('#salvage-resources input:checked')].map((input) => input.value);
  send(playerSocket, { type: 'salvage', location: Number($('#salvage-location').value), resources });
});
$('#attack-target').addEventListener('change', () => {
  if (state?.match) {
    renderAttackLocations(state.match, $('#attack-target').value);
  }
});
$('#attack-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const location = $('#attack-target-location').value;
  send(playerSocket, {
    type: 'attack',
    weaponLocation: Number($('#attack-weapon').value),
    target: $('#attack-target').value,
    ...(location.startsWith('site:') ? { targetLocation: Number(location.slice(5)) } : {}),
  });
});
$('#defense-choice-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const defense = $('#defense-choice').value;
  send(playerSocket, { type: 'choose-defense', defense: defense === 'shield' ? defense : Number(defense) });
});
$('#trade-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const values = (selector) => $(selector).value.split(',').map((value) => value.trim()).filter(Boolean);
  const side = (prefix) => {
    const result = { resources: values(`#trade-${prefix}-cards`), credits: Number($(`#trade-${prefix}-credits`).value) };
    const site = $(`#trade-${prefix}-site`).value;
    const destination = $(`#trade-${prefix}-destination`).value;
    if (site || destination) result.structure = { location: Number(site) - 1, destination: Number(destination) - 1 };
    return result;
  };
  send(playerSocket, { type: 'offer-trade', to: $('#trade-player').value, offer: side('offer'), request: side('request') });
});
$('#forfeit').addEventListener('click', () => {
  if (confirm('Permanently forfeit your Seat?')) send(playerSocket, { type: 'forfeit' });
});
$('#rename-form').addEventListener('submit', (event) => {
  event.preventDefault();
  send(controlSocket, { type: 'rename', name: $('#host-name').value });
});
showAddresses();
connectPlayer();
connectControl();
