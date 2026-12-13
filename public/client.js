import { buildPayment } from '/build-payment.js';
import { StellarMap, battleEventText, shouldWatchAfterTurn } from '/battle-view.js';
import { GameAudio, personalOutcome, soundForEvent } from '/audio.js';
import { isSpectatorLocation, spectatorUrl } from '/spectator.js';
import { endTurnState } from '/turn-controls.js';

const $ = (selector) => document.querySelector(selector);
const status = $('#status');
const count = $('#count');
const message = $('#message');
const addresses = $('#addresses');
const hostPanel = $('#host-controls');
$('#fleet').parentElement.prepend($('#fleet'));
$('#fleet').parentElement.prepend($('#battle-view'));
for (const [source, target] of [[status, $('#fleet-connection')], [status, $('#battle-connection')],
  [message, $('#fleet-message')], [message, $('#battle-message')]]) {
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
let seatConnected = false;
let matchLog = [];
let battleLog = [];
let historySeats = [];
let historyPlanets = [];
let historyEventCount = 0;
let historyComplete = true;
let hintsDismissed = false;
let inspectReturnFocus;
const spectatorEntry = isSpectatorLocation(location.href);
let watching = spectatorEntry;
let passwordEnabled = false;
let playerRetry;
let controlRetry;
let resetLobbyId;
let exitPending = false;
const projectiles = new Set();
const pendingBoardEvents = [];
let commandBoard;
let commandBoardLoad;
let commandBoardLoadError;
let publicBoard;
let publicBoardLoad;
let publicBoardLoadError;
let spectatorInviteUrl = location.href;
const gameAudio = new GameAudio({
  onChange: syncAudioControls,
  onError: (error) => {
    const target = document.body.classList.contains('session-exited') ? $('#session-exited-message') : message;
    target.textContent = target === message ? `Audio: ${error.message}` : `${target.textContent} Audio: ${error.message}`;
  },
});
const outcomeKey = 'space-wars-personal-outcome';
let outcomeState;
let outcomeStorageError = '';
function reportOutcomeStorageError(action, error) {
  outcomeStorageError = `Could not ${action} outcome tracking in this tab: ${error.message}. ${
    action === 'clear' ? 'Previous outcome data may remain in this tab.' : 'Outcome screens may repeat after a reload.'}`;
  message.textContent = outcomeStorageError;
}
if (!spectatorEntry) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(outcomeKey) || 'null');
    if (typeof saved?.playerId === 'string' && typeof saved.roster === 'string' &&
        saved.shown && typeof saved.shown === 'object') outcomeState = saved;
  } catch (error) {
    reportOutcomeStorageError('read', error);
  }
}
function saveOutcomeState() {
  try {
    if (outcomeState) sessionStorage.setItem(outcomeKey, JSON.stringify(outcomeState));
    else sessionStorage.removeItem(outcomeKey);
  } catch (error) {
    reportOutcomeStorageError(outcomeState ? 'save' : 'clear', error);
  }
}
function resetOutcome() {
  outcomeState = undefined;
  if (!spectatorEntry) saveOutcomeState();
  if ($('#outcome-dialog').open) $('#outcome-dialog').close();
}
function updateOutcome(match) {
  if (spectatorEntry || !match) return;
  const roster = JSON.stringify(match.players.map((player) => player.id));
  if (match.viewerId && (outcomeState?.playerId !== match.viewerId || outcomeState.roster !== roster)) {
    outcomeState = { playerId: match.viewerId, roster, shown: {} };
    saveOutcomeState();
  }
  if (!outcomeState || outcomeState.roster !== roster || $('#outcome-dialog').open) return;
  const outcome = personalOutcome(match, outcomeState.playerId, outcomeState.shown);
  if (!outcome) return;
  const player = match.players.find((entry) => entry.id === outcomeState.playerId);
  const elimination = player?.forfeited && !outcomeState.shown.loss && !outcomeState.shown.final;
  outcomeState.shown[elimination ? 'loss' : 'final'] = true;
  saveOutcomeState();
  const dialog = $('#outcome-dialog');
  dialog.dataset.outcome = outcome;
  $('#outcome-phase').textContent = elimination ? 'Eliminated' : 'Match complete';
  $('#outcome-title').textContent = outcome === 'win' ? 'Victory' : outcome === 'draw' ? 'Draw' : 'Defeat';
  $('#outcome-description').textContent = elimination
    ? 'Your planet has fallen. You can continue watching the battle.'
    : outcome === 'win' ? 'Your planet is the last one standing.'
      : outcome === 'draw' ? 'The match ended in a draw.'
        : 'The match is over. Your planet did not prevail.';
  dialog.showModal();
  gameAudio.play(outcome === 'win' ? 'victory' : outcome === 'draw' ? 'stalemate' : 'defeat');
}
$('#outcome-dismiss').addEventListener('click', () => $('#outcome-dialog').close());
$('#outcome-dialog').addEventListener('close', () => updateOutcome(state?.match));
$('#end-turn-button').addEventListener('click', () => send(playerSocket, { type: 'end-turn' }));
function setPublicPanel(name, open) {
  for (const toggle of document.querySelectorAll('[data-public-panel]')) {
    const panel = document.getElementById(toggle.getAttribute('aria-controls'));
    const shown = open && toggle.dataset.publicPanel === name;
    if (!shown && panel.contains(document.activeElement)) toggle.focus();
    panel.hidden = !shown;
    toggle.setAttribute('aria-expanded', String(shown));
  }
}
for (const toggle of document.querySelectorAll('[data-public-panel]')) {
  toggle.addEventListener('click', () => setPublicPanel(
    toggle.dataset.publicPanel, toggle.getAttribute('aria-expanded') !== 'true',
  ));
}
for (const close of document.querySelectorAll('[data-close-public]')) {
  close.addEventListener('click', () => setPublicPanel(close.dataset.closePublic, false));
}
$('#stellar-worlds').addEventListener('click', (event) => {
  if (event.target.closest('.stellar-world')) setPublicPanel('planet', true);
});
$('#battle-view').addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
  const expanded = document.querySelector('[data-public-panel][aria-expanded="true"]');
  if (expanded) { setPublicPanel(expanded.dataset.publicPanel, false); event.preventDefault(); }
});
const publicView = $('#battle-view');
const publicLayout = new ResizeObserver(() => {
  if (publicView.hidden) return;
  const bounds = publicView.getBoundingClientRect();
  const heading = publicView.querySelector('.stellar-heading').getBoundingClientRect();
  const toolbar = publicView.querySelector('.broadcast-toolbar').getBoundingClientRect();
  publicView.style.setProperty('--broadcast-map-top', `${heading.bottom - bounds.top + 8}px`);
  publicView.style.setProperty('--broadcast-map-bottom', `${bounds.bottom - toolbar.top + 8}px`);
});
for (const element of [publicView, publicView.querySelector('.stellar-heading'), publicView.querySelector('.broadcast-toolbar')]) {
  publicLayout.observe(element);
}

const cardEffects = {
  Metal: 'A resource used to build structures or exchange for space credits.',
  Energy: 'A resource used to build structures or exchange for space credits.',
  Crystal: 'A resource used to build structures or exchange for space credits.',
  'Supply Cache': 'Draw one additional Resource/Power card.',
  Overcharge: 'Add one damage to your next attack this turn.',
  Breach: 'Ignore one defense on your next attack this turn.',
  Shield: 'Gain one defense until the start of your next turn.',
};

function structureArtwork(name) {
  const namespace = $('.structure-symbols').namespaceURI;
  const svg = document.createElementNS(namespace, 'svg');
  svg.classList.add('structure-art');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(namespace, 'use');
  use.setAttribute('href', `#structure-${name.toLowerCase().replaceAll(' ', '-')}`);
  svg.append(use);
  return svg;
}

function cardArtwork(name) {
  const namespace = $('.structure-symbols').namespaceURI;
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('resource-art');
  const paths = {
    Metal: 'M8 22 22 10h20l14 12v24L42 56H22L8 46Zm14 0v22h20V22Z',
    Energy: 'M36 5 12 35h17l-3 24 26-34H35Z',
    Crystal: 'M32 5 54 23 32 59 10 23Zm0 0v54M10 23h44',
    'Supply Cache': 'M12 20h40v34H12Zm6 0V10h28v10M12 30h40M27 20v34M37 20v34',
    Overcharge: 'M36 5 12 35h17l-3 24 26-34H35ZM6 13l7 5M50 48l8 5',
    Breach: 'M12 12h16v15H12Zm24 0h16v15H36ZM12 36h16v16H12Zm24 0h16v16H36ZM6 58 58 6',
    Shield: 'M32 7 53 15v16c0 12-10 20-21 27C21 51 11 43 11 31V15Zm-10 24 7 8 14-17',
  };
  const path = document.createElementNS(namespace, 'path');
  path.setAttribute('d', paths[name] || paths.Metal);
  svg.append(path);
  return svg;
}

function paymentDescription(payment) {
  const missing = [...payment.missing];
  if (payment.creditsMissing) missing.push(`${payment.creditsMissing} credits`);
  return missing.length ? `Need ${missing.join(', ')} more.` : 'You can afford this structure.';
}

function canTakeMainAction(match) {
  return match?.stage === 'ready' && !match.paused && match.currentTurn === match.viewerId &&
    match.turnStarted && !match.mainActionTaken && !match.defenseChoice && !match.surveyCandidates?.length;
}

function installedNames(player, location) {
  return [player?.buildLocations?.[location], player?.coveredBuildLocations?.[location]].filter(Boolean);
}

function hasInstalled(player, name) {
  return (player?.buildLocations || []).some((_, location) => installedNames(player, location).includes(name));
}

function buildableLocations(match, player, design) {
  return (player?.buildLocations || []).flatMap((installed, location) => {
    if (!installed) return [location];
    if (design?.role !== 'Defense' || player.coveredBuildLocations?.[location]) return [];
    const installedRole = match.supply.find((card) => card.name === installed)?.role;
    return installedRole === 'Defense' ? [] : [location];
  });
}
try {
  hintsDismissed = localStorage.getItem('space-wars-hide-hints') === 'true';
} catch (error) {
  message.textContent = `Could not read your tips preference: ${error.message}`;
}

function inspectCard({ name, type, effect, cost, index, available }) {
  const dialog = $('#card-dialog');
  inspectReturnFocus = document.activeElement;
  $('#card-dialog-title').textContent = name;
  $('#card-dialog-type').textContent = type;
  const art = $('#card-dialog-art');
  art.replaceChildren();
  art.dataset.card = name.toLowerCase().replaceAll(' ', '-');
  art.classList.toggle('structure-illustration', available !== undefined);
  if (available !== undefined) art.append(structureArtwork(name));
  else art.append(cardArtwork(name));
  $('#card-dialog-cost').textContent = cost || '';
  $('#card-dialog-effect').textContent = effect;
  const actions = $('#card-dialog-actions');
  actions.replaceChildren();
  if (type === 'Power' && index !== undefined) {
    const match = state?.match;
    const canPlay = match?.stage === 'ready' && !match.paused && match.currentTurn === match.viewerId &&
      match.turnStarted && !match.mainActionTaken && !match.powerPlayed && !match.defenseChoice && !match.surveyCandidates?.length;
    actions.append(button('Play this card', () => {
      if (state?.match?.hand?.resources[index] !== name) {
        message.textContent = 'Your hand changed. Open the card again to play it.';
        dialog.close();
        return;
      }
      send(playerSocket, { type: 'play-power', index });
      dialog.close();
    }, !canPlay));
    if (!canPlay) {
      const reason = document.createElement('p');
      reason.textContent = 'Play one Power card on your turn, before your main action and after any required choice.';
      actions.append(reason);
    }
  }
  if (available !== undefined) {
    const match = state?.match;
    const own = match?.players.find((player) => player.id === match.viewerId);
    const design = match?.supply.find((card) => card.name === name);
    const payment = design && match.hand ? buildPayment(design, match.hand) : null;
    const sites = match && own && design ? buildableLocations(match, own, design) : [];
    const canBuild = available > 0 && payment?.affordable && canTakeMainAction(match) &&
      sites.length > 0;
    actions.append(button('Choose for build', () => {
      const current = state?.match;
      const currentDesign = current?.supply.find((card) => card.name === name);
      const currentPlayer = current?.players.find((player) => player.id === current.viewerId);
      if (!currentDesign?.available || !current?.hand || !buildPayment(currentDesign, current.hand).affordable ||
          !canTakeMainAction(current) || !buildableLocations(current, currentPlayer, currentDesign).length) {
        message.textContent = 'This structure is no longer available to build.';
        dialog.close();
        return;
      }
      inspectReturnFocus = null;
      dialog.close();
      $('#build-option').open = true;
      $('#build-structure').value = name;
      renderBuildLocations(current, currentPlayer, currentDesign);
      updateBuildPayment(true);
      $('#build-structure').focus();
    }, !canBuild));
    if (!canBuild) {
      const reason = document.createElement('p');
      reason.textContent = available < 1 ? 'This structure is out of supply.' :
        payment && !payment.affordable ? paymentDescription(payment) :
        own && !sites.length ? design?.role === 'Defense'
          ? 'No open site or eligible non-Defense Structure to cover.'
          : 'You need an empty build site.' :
          'Build during your turn, before taking a main action and after any required choice.';
      actions.append(reason);
    }
  }
  if (!dialog.open) dialog.showModal();
}

function renderLog() {
  $('#lobby-history').hidden = state?.phase !== 'lobby' || !battleLog.length;
  for (const note of document.querySelectorAll('[data-history-note]')) {
    note.textContent = historyComplete ? 'Public events, newest first. Kept while the host runs, until another Match starts or a save is loaded.'
      : 'Public events since this saved Match was loaded, newest first. Earlier events are unavailable.';
  }
  for (const [log, entries] of [[$('#match-log'), matchLog], [$('#battle-log'), battleLog], [$('#lobby-log'), battleLog]]) {
    log.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement('li');
      empty.textContent = 'Waiting for the next move.';
      log.append(empty);
    }
    for (const entry of entries) {
      const item = document.createElement('li');
      item.textContent = entry;
      log.append(item);
    }
  }
}

function prependLogEntry(log, text, wasEmpty) {
  if (wasEmpty) log.replaceChildren();
  const item = document.createElement('li');
  item.textContent = text;
  log.prepend(item);
}

function animateLaunch(player, target, onImpact) {
  if (document.documentElement.classList.contains('no-motion') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches) {
    onImpact();
    return;
  }
  const nodes = [...document.querySelectorAll('#fleet [data-player-id]')];
  const source = nodes.find((element) => element.dataset.playerId === player);
  const destination = nodes.find((element) => element.dataset.playerId === target);
  if (!source || !destination) {
    onImpact();
    return;
  }
  const from = source.getBoundingClientRect();
  const to = destination.getBoundingClientRect();
  const projectile = document.createElement('span');
  projectile.className = 'attack-projectile';
  projectile.setAttribute('aria-hidden', 'true');
  projectile.style.left = `${from.left + from.width / 2}px`;
  projectile.style.top = `${from.top + from.height / 2}px`;
  document.body.append(projectile);
  const animation = projectile.animate([
    { transform: 'translate(-50%, -50%) scale(.6)', opacity: 1 },
    { transform: `translate(${to.left + to.width / 2 - from.left - from.width / 2}px, ${to.top + to.height / 2 - from.top - from.height / 2}px) scale(1.2)`, opacity: 0 },
  ], { duration: 450, easing: 'ease-out' });
  projectiles.add(animation);
  const remove = () => { projectiles.delete(animation); projectile.remove(); };
  animation.onfinish = () => { remove(); onImpact(); };
  animation.oncancel = remove;
}

function recordMatchEvent(event) {
  if (!state?.match || !event || typeof event !== 'object') return;
  if (!(['elimination', 'forfeit'].includes(event.kind) && event.player === outcomeState?.playerId)) {
    gameAudio.play(soundForEvent(event));
  }
  if (event.kind === 'planet') {
    historyPlanets = historyPlanets.filter((player) => player.id !== event.player);
    historyPlanets.push({ id: event.player, planet: event.planet });
  }
  const text = event.kind === 'draw' ? 'You drew a card.'
    : battleEventText(event, historySeats,
      [...historyPlanets, ...state.match.players], historyEventCount++);
  if (!text) return;
  prependLogEntry($('#match-log'), text, !matchLog.length);
  matchLog.unshift(text);
  if (event.kind !== 'draw') {
    for (const log of [$('#battle-log'), $('#lobby-log')]) prependLogEntry(log, text, !battleLog.length);
    battleLog.unshift(text);
  }
  if (watching) {
    if (publicBoard?.renderer) publicBoard.playEvent(event, state.match);
    else stellarMap.enqueue(event);
    return;
  }
  if (commandBoard) commandBoard.playEvent(event, state.match);
  else if (commandBoardLoad && ['launch', 'redirect'].includes(event.kind)) {
    pendingBoardEvents.push({ event, match: state.match });
    if (pendingBoardEvents.length > 16) pendingBoardEvents.shift();
  }
  const targetId = ['build', 'power'].includes(event.kind) ? event.player : event.target;
  const target = event.kind === 'draw' ? $('#hand') : event.kind === 'launch' ?
    [...document.querySelectorAll('#fleet [data-player-id]')].find((element) => element.dataset.playerId === event.player) :
    [...document.querySelectorAll('#fleet [data-player-id]')].find((element) => element.dataset.playerId === targetId);
  const highlight = () => {
    if (!target?.isConnected || !['build', 'strike', 'launch', 'draw', 'power'].includes(event.kind) ||
        document.hidden || document.documentElement.classList.contains('no-motion') ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    target.classList.remove('event-build', 'event-strike', 'event-launch', 'event-draw', 'event-power');
    void target.offsetWidth;
    target.classList.add(`event-${event.kind}`);
  };
  if (event.kind === 'strike') animateLaunch(event.player, event.target, highlight);
  else highlight();
}

$('#card-dialog-close').addEventListener('click', () => $('#card-dialog').close());
$('#card-dialog').addEventListener('close', () => {
  if (inspectReturnFocus?.isConnected) inspectReturnFocus.focus();
});
for (const trigger of document.querySelectorAll('[data-open-guide]')) {
  trigger.addEventListener('click', () => $('#guide-dialog').showModal());
}
$('#guide-close').addEventListener('click', () => $('#guide-dialog').close());
$('#dismiss-hints').addEventListener('click', () => {
  hintsDismissed = true;
  $('#game-hint').hidden = true;
  try { localStorage.setItem('space-wars-hide-hints', 'true'); }
  catch (error) { message.textContent = `Could not save your tips preference: ${error.message}`; }
});
const motionToggles = [$('#motion-toggle'), $('#lobby-motion-toggle'), $('#battle-motion-toggle')];
for (const toggle of motionToggles) {
  toggle.addEventListener('click', () => {
    const disabled = !document.documentElement.classList.contains('no-motion');
    for (const control of motionToggles) {
      control.setAttribute('aria-pressed', String(disabled));
      control.textContent = disabled ? 'Enable animations' : 'Skip animations';
    }
    document.documentElement.classList.toggle('no-motion', disabled);
    stellarMap.clearEffects();
    commandBoard?.setMotion(!disabled);
    publicBoard?.setMotion(!disabled);
    if (disabled) for (const animation of projectiles) animation.cancel();
  });
}
function syncAudioControls() {
  const volumes = gameAudio.getVolumes();
  const musicState = gameAudio.getMusicState();
  const musicStatus = {
    off: 'Audio muted.',
    starting: 'Starting music…',
    playing: 'Music playing.',
    buffering: 'Music is buffering. Resume if playback does not return.',
    interrupted: 'Music stopped. Tap Resume music to continue.',
  }[musicState];
  for (const notice of document.querySelectorAll('[data-music-state]')) {
    if (notice.textContent !== musicStatus) notice.textContent = musicStatus;
  }
  for (const recovery of document.querySelectorAll('[data-music-recovery]')) {
    recovery.hidden = !gameAudio.isEnabled() || !['buffering', 'interrupted'].includes(musicState);
  }
  for (const toggle of document.querySelectorAll('[data-audio-enabled]')) {
    toggle.checked = gameAudio.isEnabled();
  }
  for (const slider of document.querySelectorAll('[data-audio-volume]')) {
    const channel = slider.dataset.audioVolume;
    if (channel !== 'music' && channel !== 'effects') continue;
    const percentage = Math.round(volumes[channel] * 100);
    slider.value = String(percentage);
    slider.parentElement.querySelector('[data-audio-value]').textContent = `${percentage}%`;
  }
}
for (const resume of document.querySelectorAll('[data-resume-music]')) {
  resume.addEventListener('click', async () => {
    try { await gameAudio.resumeMusic(); }
    catch (error) { message.textContent = `Audio: ${error.message}`; }
    syncAudioControls();
  });
}
for (const toggle of document.querySelectorAll('[data-audio-enabled]')) {
  toggle.addEventListener('change', async () => {
    try {
      await gameAudio.setEnabled(toggle.checked);
      message.textContent = toggle.checked ? 'Audio enabled.' : 'Audio muted.';
    } catch (error) {
      message.textContent = `Audio: ${error.message}`;
    }
    syncAudioControls();
  });
}
for (const slider of document.querySelectorAll('[data-audio-volume]')) {
  slider.addEventListener('input', () => {
    try {
      gameAudio.setVolume(slider.dataset.audioVolume, Number(slider.value) / 100);
    } catch (error) {
      message.textContent = `Audio: ${error.message}`;
    }
    syncAudioControls();
  });
}
syncAudioControls();

const planetAbilities = {
  Hermes: 'Draw one additional Resource/Power card on each even-numbered own Turn.',
  Endor: 'Start with five Build locations; Structures built here cost 130% of printed credits.',
  Arak: 'Each weapon strike rolls 1–100; 1–40 ignores one chosen Defense. Defensive Structures built here cost 160%.',
  Gem: 'Structures cost 65%; gain 1 Space credit at normal Turn start instead of 2.',
};
const planetStrengths = {
  Hermes: 'More resources',
  Endor: 'More room to build',
  Arak: 'Break through defenses',
  Gem: 'Lower build costs',
};
const stellarMap = new StellarMap($('#battle-view'), planetAbilities);
function renderCommandBoard(match, seats) {
  if (commandBoard) {
    commandBoard.render(match, seats);
    return;
  }
  if (commandBoardLoadError) return;
  if (commandBoardLoad) return;
  commandBoardLoad = import('/stellar-board.js').then(({ StellarBoard }) => {
    if (!state?.match) return;
    commandBoard = new StellarBoard($('#stellar-board'));
    commandBoard.setMotion(!document.documentElement.classList.contains('no-motion'));
    commandBoard.render(state.match, state.seats);
    for (const { event, match: eventMatch } of pendingBoardEvents.splice(0)) {
      commandBoard.playEvent(event, eventMatch);
    }
  }).catch((error) => {
    commandBoardLoadError = error;
    $('#stellar-board').classList.add('is-unavailable');
    $('#stellar-board [data-board-status]').textContent =
      `3D board could not load: ${error.message}. Use the Battlefield controls below.`;
    console.error('Could not load the Three.js battlefield board:', error);
  }).finally(() => {
    commandBoardLoad = undefined;
  });
}

function renderPublicBoard() {
  if (!state.match) {
    $('#public-stellar-board').hidden = true;
    $('#stellar-map').hidden = false;
    publicBoard?.clearEffects();
    return;
  }
  if (publicBoard) {
    publicBoard.render(state.match, state.seats);
    publicBoard.selectPlanet(stellarMap.selected, false);
    if (publicBoard.renderer) {
      $('#public-stellar-board').hidden = false;
      $('#stellar-map').hidden = true;
    }
    return;
  }
  if (publicBoardLoad || publicBoardLoadError || !state.match) return;
  publicBoardLoad = import('/stellar-board.js').then(({ StellarBoard }) => {
    if (!state?.match) return;
    publicBoard = new StellarBoard($('#public-stellar-board'), {
      overview: true,
      onSelect: (name) => {
        stellarMap.selected = name;
        stellarMap.render(state.match, state.seats);
        setPublicPanel('planet', true);
      },
    });
    publicBoard.setMotion(!document.documentElement.classList.contains('no-motion'));
    if (publicBoard.renderer) {
      $('#public-stellar-board').hidden = false;
      $('#stellar-map').hidden = true;
      stellarMap.clearEffects();
    } else {
      $('#public-board-notice').textContent = '3D unavailable. Showing the interactive 2D map.';
    }
    renderPublicBoard();
  }).catch((error) => {
    publicBoardLoadError = error;
    $('#public-board-notice').textContent = `3D could not load: ${error.message}. Showing the interactive 2D map.`;
    console.error('Could not load the public Three.js board:', error);
  }).finally(() => { publicBoardLoad = undefined; });
}

function planetArtwork(planet) {
  const art = document.createElement('span');
  art.className = 'planet-art';
  art.dataset.planet = planet.toLowerCase();
  art.setAttribute('aria-hidden', 'true');
  return art;
}

for (const [planet, description] of Object.entries(planetAbilities)) {
  const item = document.createElement('article');
  item.className = 'ability-reference-item';
  const info = document.createElement('div');
  const heading = document.createElement('h3');
  heading.textContent = planet;
  const text = document.createElement('p');
  text.textContent = description;
  info.append(heading, text);
  item.append(planetArtwork(planet), info);
  $('#planet-abilities').append(item);
}

const fragment = new URLSearchParams(location.hash.slice(1));
let hostToken = spectatorEntry ? null : fragment.get('host');
try {
  if (!spectatorEntry) {
    hostToken ||= sessionStorage.getItem('hostToken');
    if (fragment.has('host')) sessionStorage.setItem('hostToken', hostToken);
  }
} catch (error) {
  message.textContent = `Could not remember Host access in this tab: ${error.message}`;
}
if (fragment.has('host')) history.replaceState(null, '', location.pathname + location.search);
fragment.delete('host');
try {
  const saved = spectatorEntry ? null : JSON.parse(localStorage.getItem('seat') || 'null');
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
  $('#lobby-history').hidden = state.phase !== 'lobby' || !battleLog.length;
  hostPanel.hidden = !isHost;
  $('#host-login').hidden = !passwordEnabled || isHost;
  $('#phase').textContent = state.phase === 'match' ? 'Match started — roster locked.' : 'Lobby open.';
  const computers = state.seats.filter((seat) => seat.computer).length;
  const connected = state.seats.filter((seat) => !seat.computer && seat.connected).length;
  const humans = state.seats.length - computers;
  const remaining = Math.max(0, 2 - state.seats.length);
  const lobbyReady = state.seats.length >= 2 && connected === humans;
  $('#roster-summary').textContent = `${connected} connected · ${computers} computer · ${state.seats.length} of 4 seats claimed`;
  $('#start-help').textContent = state.phase !== 'lobby' ? 'The match has started.'
    : remaining ? `Waiting for ${remaining} more ${remaining === 1 ? 'player' : 'players'}.`
      : !lobbyReady ? 'Waiting for all human players to connect.' : 'Ready to launch.';
  $('#request-form').hidden = state.phase !== 'lobby' || seatConnected;
  $('.reclaim-details').hidden = seatConnected;
  $('#launch-controls').hidden = !isHost || state.phase !== 'lobby';
  const computerCount = $('#computer-count');
  const maxComputers = Math.min(3, 4 - humans);
  for (const option of computerCount.options) option.disabled = Number(option.value) > maxComputers;
  if (document.activeElement !== computerCount || Number(computerCount.value) > maxComputers) {
    computerCount.value = String(computers);
  }
  $('#join-host-seat').hidden = !isHost || state.phase !== 'lobby' || !!hostSeatId;
  $('#join-host-seat').disabled = state.seats.length >= 4 || seatConnected;
  $('#join-host-seat-help').hidden = $('#join-host-seat').hidden || !seatConnected;
  $('#rename-form').hidden = state.phase !== 'lobby' || !hostSeatId;
  const list = $('#seats');
  list.replaceChildren();
  for (const seat of state.seats) {
    const item = document.createElement('li');
    item.className = 'lobby-seat';
    const forfeited = state.match?.players.find((player) => player.id === seat.id)?.forfeited;
    const identity = document.createElement('span');
    identity.className = 'lobby-seat-name';
    const badge = document.createElement('span');
    badge.className = 'lobby-seat-avatar';
    badge.setAttribute('aria-hidden', 'true');
    badge.textContent = seat.name.charAt(0).toUpperCase();
    const details = document.createElement('span');
    const playerName = document.createElement('strong');
    playerName.textContent = `${seat.name}${seat.host && seat.name.toLowerCase() !== 'host' ? ' · Host' : ''}`;
    const connection = document.createElement('small');
    connection.textContent = forfeited ? 'Forfeited' : seat.computer ? 'Computer player' : seat.connected ? 'Connected' : 'Disconnected';
    details.append(playerName, connection);
    identity.append(badge, details);
    item.append(identity);
    if (isHost && state.phase === 'lobby' && !seat.connected && !seat.host && !seat.computer) {
      item.append(button('Remove', () => send(controlSocket, { type: 'remove', id: seat.id })));
    }
    if (isHost) {
      if (!forfeited && !seat.computer) item.append(button('Reset code', () => {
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
  if (state.phase === 'lobby') {
    for (let index = state.seats.length; index < 4; index++) {
      const item = document.createElement('li');
      item.className = 'lobby-seat lobby-seat-open';
      item.textContent = 'Open seat';
      list.append(item);
    }
  }
  $('#start').disabled = state.phase !== 'lobby' || !lobbyReady;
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
  renderBattle();
}

function renderMatch() {
  const match = state.match;
  $('#fleet').hidden = !match || watching;
  if (!match) return;
  const name = (id) => state.seats.find((seat) => seat.id === id)?.name || 'Unknown Player';
  const own = match.players.find((player) => player.id === match.viewerId);
  $('#match-status').textContent = match.stage === 'finished'
    ? match.winner ? `${name(match.winner)} wins the Match.` : 'The Match is a draw.'
    : match.paused ? 'Match paused: waiting for a disconnected Player.'
      : match.stage === 'selection' ? `${name(match.choosing)} chooses a Planet.`
        : match.defenseChoice ? `${name(match.defenseChoice.attacker)} chooses a Defense on ${name(match.defenseChoice.target)}.`
        : `${name(match.currentTurn)}'s Turn${match.mainActionTaken ? ' · Main action taken' : ''}.`;
  if (watching) return;
  const ending = endTurnState(match, seatConnected && playerSocket?.readyState === WebSocket.OPEN);
  $('#end-turn-button').disabled = !ending.enabled;
  $('#end-turn').hidden = !own;
  if ($('#end-turn-reason').textContent !== ending.reason) $('#end-turn-reason').textContent = ending.reason;
  $('.command-turn-bar').classList.toggle('can-end-turn', ending.enabled);
  const myTurn = match.stage === 'ready' && match.currentTurn === match.viewerId;
  $('#game-hint').hidden = hintsDismissed || !own || match.stage === 'finished';
  $('#game-hint-text').textContent = match.stage === 'selection'
    ? 'Choose a planet when your turn arrives. Each has a different ability.'
    : match.defenseChoice ? 'Resolve the defense choice before continuing.'
      : match.surveyCandidates?.length ? 'Choose a card from your survey to start your turn.'
        : myTurn ? 'Choose one main action below; a Defense can cover an installed non-Defense Structure.'
          : 'Inspect your cards and planets while you wait. You can propose a trade at any time.';
  $('#action-help').textContent = match.paused ? 'Waiting for a disconnected player.'
    : match.stage !== 'ready' ? 'Actions become available after planet selection.'
      : match.defenseChoice ? 'Resolve the defense choice first.'
        : !myTurn ? 'Actions become available on your turn. Trades can be proposed anytime.'
          : match.surveyCandidates?.length ? 'Choose a survey card first.'
            : match.mainActionTaken ? 'Your main action is complete. End your turn using the button above.'
              : 'Choose one action below. You may play one Power card first.';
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
    detail.textContent = `${player.forfeited ? 'Eliminated' : player.planet ? `${player.planet} · ${player.life} life` : 'Choosing'} · ${seat?.computer ? 'computer' : seat?.connected ? 'connected' : 'disconnected'}`;
    item.append(title, detail);
    order.append(item);
    if (id !== match.viewerId) {
      const target = document.createElement('div');
      target.className = 'opponent';
      target.dataset.playerId = id;
      target.dataset.planet = (player.planet || '').toLowerCase();
      const targetButton = button('', () => {
        $('#attack-option').open = true;
        $('#attack-target').value = id;
        renderAttackLocations(match, id);
        $('#attack-form').scrollIntoView({ behavior: 'auto', block: 'nearest' });
      }, match.stage !== 'ready' || match.paused || !myTurn || !match.turnStarted || match.mainActionTaken ||
        !!match.defenseChoice || !!match.surveyCandidates?.length ||
        !['Pulse Cannon', 'Attack Missile'].some((weapon) => hasInstalled(own, weapon)) ||
        !adjacent.includes(id) || player.forfeited);
      targetButton.className = 'opponent-select';
      const avatar = document.createElement('span');
      avatar.className = 'opponent-avatar';
      avatar.textContent = name(id).charAt(0).toUpperCase();
      const info = document.createElement('span');
      const playerName = document.createElement('strong');
      playerName.textContent = name(id);
      const playerInfo = document.createElement('small');
      playerInfo.textContent = `${player.forfeited ? 'Eliminated' : `${player.planet || 'Choosing'}${player.life === null ? '' : ` · ${player.life} life · ${player.defense} defense`}${adjacent.includes(id) ? ' · in range' : ''}`} · ${seat?.computer ? 'computer' : seat?.connected ? 'connected' : 'disconnected'}`;
      info.append(playerName, playerInfo);
      targetButton.append(avatar, info);
      target.append(targetButton);
      const sites = document.createElement('div');
      sites.className = 'opponent-sites';
      for (const [siteIndex, structure] of player.buildLocations.entries()) {
        const covered = player.coveredBuildLocations?.[siteIndex];
        const siteName = structure ? `${structure}${covered ? ` over ${covered}` : ''}` : 'empty';
        const site = button(`Site ${siteIndex + 1}: ${siteName}`, () => {
          $('#attack-option').open = true;
          $('#attack-target').value = id;
          renderAttackLocations(match, id);
          $('#attack-target-location').value = `site:${siteIndex}`;
          $('#attack-form').scrollIntoView({ behavior: 'auto', block: 'nearest' });
        }, targetButton.disabled);
        if (structure) site.prepend(structureArtwork(structure));
        sites.append(site);
      }
      target.append(sites);
      opponents.append(target);
    }
  }
  $('#selection').hidden = match.stage !== 'selection' || !own;
  const choices = $('#planets');
  const focusedPlanet = document.activeElement?.dataset.planetChoice;
  choices.replaceChildren();
  for (const [planet, description] of Object.entries(planetAbilities)) {
    const owner = match.players.find((player) => player.planet === planet && !player.forfeited);
    const card = document.createElement('article');
    card.className = 'planet-choice';
    const heading = document.createElement('h4');
    heading.textContent = planet;
    const strength = document.createElement('strong');
    strength.className = 'planet-strength';
    strength.textContent = planetStrengths[planet];
    const effect = document.createElement('p');
    effect.textContent = description;
    const availability = document.createElement('p');
    availability.className = 'planet-availability';
    availability.textContent = owner ? owner.id === match.viewerId ? 'Your planet' : `Claimed by ${name(owner.id)}`
      : match.paused ? 'Selection paused'
        : match.choosing !== match.viewerId ? 'Available · waiting for your turn' : 'Available';
    const choice = button(`Choose ${planet}`, () => send(playerSocket, { type: 'choose-planet', planet }),
      !!owner || match.paused || match.choosing !== match.viewerId);
    choice.dataset.planetChoice = planet;
    card.append(planetArtwork(planet), heading, strength, effect, availability, choice);
    choices.append(card);
  }
  if (focusedPlanet) choices.querySelector(`[data-planet-choice="${focusedPlanet}"]:not(:disabled)`)?.focus();
  const ability = $('#own-ability');
  ability.hidden = !own?.planet;
  ability.replaceChildren();
  if (own?.planet) {
    const label = document.createElement('strong');
    label.textContent = `${own.planet} ability`;
    const effect = document.createElement('p');
    effect.textContent = planetAbilities[own.planet];
    ability.append(label, effect);
  }
  $('#planet-summary').textContent = own?.planet
    ? `${own.planet} · ${own.life} life · ${own.defense} defense` : 'No Planet selected.';
  const surface = $('#planet-surface');
  surface.dataset.playerId = match.viewerId || '';
  surface.dataset.planet = (own?.planet || '').toLowerCase();
  surface.replaceChildren();
  for (const [index, structure] of (own?.buildLocations || []).entries()) {
    const site = button('', () => {
      const selector = structure ? '#salvage-location' : '#build-location';
      $(structure ? '#salvage-option' : '#build-option').open = true;
      $(selector).value = String(index);
      $(selector).dispatchEvent(new Event('change'));
      $(selector).focus();
    }, !myTurn || match.paused || !match.turnStarted || match.mainActionTaken || !!match.defenseChoice || !!match.surveyCandidates?.length);
    site.className = `surface-site${structure ? ' filled' : ''}`;
    const number = document.createElement('b');
    number.textContent = String(index + 1).padStart(2, '0');
    const label = document.createElement('span');
    label.textContent = '+';
    const covered = own?.coveredBuildLocations?.[index];
    const siteDescription = `Site ${index + 1}: ${structure ? `${structure}${covered ? ` covering ${covered}` : ''}` : 'empty build site'}`;
    site.setAttribute('aria-label', siteDescription);
    site.title = siteDescription;
    site.append(number);
    if (structure) {
      site.append(structureArtwork(structure));
      if (covered) {
        const coveredLabel = document.createElement('span');
        coveredLabel.className = 'covered-structure';
        coveredLabel.textContent = `over ${covered}`;
        site.append(coveredLabel);
      }
    }
    else site.append(label);
    surface.append(site);
  }
  const hand = $('#hand');
  $('#hand-panel').hidden = match.stage === 'selection';
  const handSummary = $('#hand-summary');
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
    const handKey = JSON.stringify(match.hand.resources);
    const changed = hand.dataset.cards !== handKey;
    const focusedCard = hand.contains(document.activeElement) ? document.activeElement.dataset.handIndex : undefined;
    if (changed) hand.replaceChildren();
    for (const [index, card] of changed ? match.hand.resources.entries() : []) {
      const power = !['Metal', 'Energy', 'Crystal'].includes(card);
      const item = button('', () => inspectCard({ name: card, type: power ? 'Power' : 'Resource', effect: cardEffects[card], index }));
      item.className = `hand-card${power ? ' power' : ''}`;
      item.dataset.handIndex = String(index);
      item.setAttribute('aria-label', `${card}, ${power ? 'Power' : 'Resource'}. Inspect card.`);
      const type = document.createElement('span');
      type.textContent = power ? 'Power' : 'Resource';
      const cardName = document.createElement('strong');
      cardName.textContent = card;
      const art = document.createElement('span');
      art.className = 'card-art';
      art.dataset.card = card.toLowerCase().replaceAll(' ', '-');
      art.setAttribute('aria-hidden', 'true');
      art.append(cardArtwork(card));
      const effect = document.createElement('small');
      effect.className = 'hand-card-effect';
      effect.textContent = cardEffects[card];
      item.append(type, art, cardName, effect);
      hand.append(item);
    }
    if (!match.hand.resources.length) hand.textContent = 'No Resource or Power cards.';
    hand.dataset.cards = handKey;
    if (changed && focusedCard !== undefined) {
      const card = hand.querySelector(`[data-hand-index="${focusedCard}"]`);
      if (card) card.focus();
      else { $('#hand-panel h2').tabIndex = -1; $('#hand-panel h2').focus(); }
    }
  } else {
    delete hand.dataset.cards;
    hand.textContent = 'Reclaim a Seat to view your hand.';
  }
  renderEconomy(match, own, name);
  const supply = $('#supply');
  supply.replaceChildren();
  for (const card of match.supply) {
    const item = button('', () => inspectCard({ name: card.name, type: card.role, effect: card.effect,
      cost: `${cost} · ${buildCredits} space credits`, available: card.available }));
    const cost = Object.entries(card.cost).map(([resource, amount]) => `${amount} ${resource}`).join(', ');
    const buildCredits = card.buildCredits ?? card.credits;
    const payment = match.hand ? buildPayment(card, match.hand) : null;
    const unavailable = !card.available || (payment && !payment.affordable);
    item.className = `supply-card${unavailable ? ' unavailable' : ''}`;
    const text = document.createElement('span');
    const heading = document.createElement('strong');
    heading.textContent = card.name;
    const costs = document.createElement('span');
    costs.className = 'structure-costs';
    for (const [resource, amount] of [...Object.entries(card.cost), ['Space credits', buildCredits]]) {
      const badge = document.createElement('span');
      badge.className = 'structure-cost';
      badge.setAttribute('aria-label', `${amount} ${resource}`);
      badge.title = `${amount} ${resource}`;
      const icon = document.createElementNS($('.structure-symbols').namespaceURI, 'svg');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS(icon.namespaceURI, 'use');
      use.setAttribute('href', `#cost-${resource.toLowerCase().replaceAll(' ', '-')}`);
      icon.append(use);
      badge.append(icon, document.createTextNode(String(amount)));
      costs.append(badge);
    }
    const availability = !card.available ? 'Out of supply.' : payment ? paymentDescription(payment) : '';
    item.title = `${card.available} available. ${availability}`;
    item.setAttribute('aria-label', `${card.name}. ${cost}, ${buildCredits} Space credits. ${item.title}`);
    text.append(heading, costs);
    item.append(structureArtwork(card.name), text);
    supply.append(item);
  }
  $('#forfeit').hidden = (match.stage !== 'selection' && match.stage !== 'ready') || !own;
  renderCommandBoard(match, state.seats);
}

function renderBattle() {
  const view = $('#battle-view');
  view.hidden = !watching;
  if (!watching) return;
  const match = state.match;
  const myTurn = !!match?.viewerId && match.currentTurn === match.viewerId && match.stage === 'ready';
  $('#leave-battle').textContent = spectatorEntry ? 'Return to Lobby' : myTurn ? 'Your Turn - return to game' : match?.viewerId ? 'Back to command table' : 'Back to Lobby';
  $('#battle-status').textContent = myTurn
    ? 'Your Turn. Return to the game when you are ready.'
    : match ? $('#match-status').textContent : 'Waiting for the Host to start a Match.';
  stellarMap.render(match, state.seats);
  renderPublicBoard();
}

function setWatching(value) {
  watching = value;
  for (const animation of projectiles) animation.cancel();
  stellarMap.clearEffects();
  commandBoard?.clearEffects();
  publicBoard?.clearEffects();
  render();
  (value ? $('#battle-title') : state?.match ? $('#fleet-title') : $('#watch-battle')).focus();
}
function receiveState(data) {
  const watch = shouldWatchAfterTurn(state?.match, data.match);
  state = data;
  if (watch && !watching) setWatching(true);
  else render();
  updateOutcome(data.match);
}
for (const control of [$('#watch-battle'), $('#fleet-watch-battle')]) {
  control.addEventListener('click', () => setWatching(true));
}
$('#leave-battle').addEventListener('click', () => {
  if (spectatorEntry) location.assign('/');
  else setWatching(false);
});

async function copySpectatorLink(source) {
  const link = $('#spectator-link');
  link.href = spectatorUrl(source);
  link.textContent = link.href;
  link.hidden = false;
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(link.href);
    $('#spectator-copy-status').textContent = 'Spectator link copied. No Seat required.';
  } catch {
    const selection = getSelection();
    const range = document.createRange();
    range.selectNodeContents(link);
    selection?.removeAllRanges();
    selection?.addRange(range);
    $('#spectator-copy-status').textContent = 'Automatic copying is unavailable. Copy the spectator link below.';
  }
}
for (const control of document.querySelectorAll('[data-copy-spectator]')) {
  control.addEventListener('click', () => copySpectatorLink(spectatorInviteUrl));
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
  for (const [index, structure] of (target?.buildLocations || []).entries()) {
    const covered = target.coveredBuildLocations?.[index];
    const label = structure ? `${structure}${covered ? ` over ${covered}` : ''}` : 'empty';
    select.add(new Option(`Site ${index + 1}: ${label}`, `site:${index}`));
  }
  if ([...select.options].some((option) => option.value === previous)) select.value = previous;
}

function renderBuildLocations(match, own, design) {
  const select = $('#build-location');
  const previous = select.value;
  select.replaceChildren();
  for (const index of buildableLocations(match, own, design)) {
    const covered = own.coveredBuildLocations?.[index];
    const label = covered ? `Site ${index + 1}: cover ${covered}`
      : own.buildLocations[index] ? `Site ${index + 1}: overlay Defense`
        : `Site ${index + 1}`;
    select.add(new Option(label, String(index)));
  }
  if ([...select.options].some((option) => option.value === previous)) select.value = previous;
}

function updateAttackPayment(match, own) {
  const index = Number($('#attack-weapon').value);
  const weapon = installedNames(own, index).find((name) =>
    name === 'Pulse Cannon' || name === 'Attack Missile');
  const repeatedMissile = weapon === 'Attack Missile' && own.missileLaunches > 0;
  const energy = match.hand?.resources.filter((card) => card === 'Energy').length ?? 0;
  const crystals = match.hand?.resources.filter((card) => card === 'Crystal').length ?? 0;
  const affordable = !!weapon && energy >= (repeatedMissile ? 2 : 1) &&
    (!repeatedMissile || crystals >= 1);
  const cost = repeatedMissile
    ? 'Cost: 1 Energy to use the weapon, plus 1 Energy and 1 Crystal for a repeat missile.'
    : 'Cost: 1 Energy card to use this weapon.';
  const missing = [];
  if (energy < (repeatedMissile ? 2 : 1)) missing.push(`${(repeatedMissile ? 2 : 1) - energy} Energy`);
  if (repeatedMissile && crystals < 1) missing.push('1 Crystal');
  $('#attack-cost').textContent = `${cost}${missing.length ? ` Need ${missing.join(' and ')}.` : ''}`;
  $('#attack-form button[type="submit"]').disabled = !canTakeMainAction(match) ||
    !weapon || !$('#attack-target').options.length || !affordable;
}

function renderEconomy(match, own, name) {
  const active = match.stage === 'ready' && !match.paused && match.currentTurn === match.viewerId;
  const canAct = canTakeMainAction(match);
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
  actions.replaceChildren();
  exchangeActions.replaceChildren();
  if (own && match.stage === 'ready') {
    actions.append(button('Draw instead', () => send(playerSocket, { type: 'draw' }), !canAct));
    for (const [location] of (own.buildLocations || []).entries()) {
      if (!installedNames(own, location).includes('Greenhouse')) continue;
      const noCrystal = !match.hand?.resources.includes('Crystal');
      const atMaximum = own.life >= 4;
      const label = atMaximum ? `Life at maximum · Site ${location + 1}`
        : noCrystal ? `Need Crystal · Site ${location + 1}`
          : `Use Greenhouse · Site ${location + 1}`;
      actions.append(button(label, () => send(playerSocket, { type: 'use-greenhouse', location }),
        !canAct || noCrystal || atMaximum));
    }
    for (const [index, card] of match.hand.resources.entries()) {
      if (['Metal', 'Energy', 'Crystal'].includes(card)) {
        exchangeActions.append(button(`Exchange ${card} for credit`, () => send(playerSocket, { type: 'exchange', index }), !canAct));
      }
    }
  }
  const attack = $('#attack-form');
  attack.hidden = !own || match.stage !== 'ready';
  const weapon = $('#attack-weapon');
  const target = $('#attack-target');
  const oldWeapon = weapon.value;
  const oldTarget = target.value;
  const weapons = (own?.buildLocations || []).flatMap((_, index) => {
    const card = installedNames(own, index).find((name) =>
      name === 'Pulse Cannon' || name === 'Attack Missile');
    return card ? [{ card, index }] : [];
  });
  const energy = match.hand?.resources.filter((card) => card === 'Energy').length ?? 0;
  $('#attack-reason').textContent = !weapons.length ? 'Build a weapon to attack.'
    : energy < 1 ? 'Need an Energy card to launch a weapon.'
      : !adjacentLiving(match, match.viewerId).length ? 'No living targets in range.'
        : 'Select a weapon and a target in range.';
  const canBuildSomewhere = own && match.supply.some((design) => buildableLocations(match, own, design).length);
  $('#build-reason').textContent = match.stage !== 'ready' ? 'Choose a planet before building.'
    : own && !canBuildSomewhere
      ? 'No open site or eligible Defense overlay. Salvage a Structure to make room.'
      : 'Choose a Structure and an open site; a Defense can cover one non-Defense Structure.';
  weapon.replaceChildren();
  for (const entry of weapons) weapon.add(new Option(`Site ${entry.index + 1}: ${entry.card}`, String(entry.index)));
  if ([...weapon.options].some((option) => option.value === oldWeapon)) weapon.value = oldWeapon;
  target.replaceChildren();
  for (const id of adjacentLiving(match, match.viewerId)) target.add(new Option(name(id), id));
  if ([...target.options].some((option) => option.value === oldTarget)) target.value = oldTarget;
  renderAttackLocations(match, target.value);
  for (const input of attack.querySelectorAll('select')) {
    input.disabled = !canAct || !weapons.length || !target.options.length;
  }
  updateAttackPayment(match, own);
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
  structure.add(new Option('Choose a structure', ''));
  for (const card of match.supply) {
    const payment = match.hand ? buildPayment(card, match.hand) : null;
    const option = new Option(card.name, card.name);
    option.disabled = !card.available || !payment?.affordable;
    structure.add(option);
  }
  if ([...structure.options].some((option) => option.value === oldStructure && !option.disabled)) structure.value = oldStructure;
  renderBuildLocations(match, own, match.supply.find((card) => card.name === structure.value));
  if ([...location.options].some((option) => option.value === oldLocation)) location.value = oldLocation;
  updateBuildPayment(structure.value !== oldStructure || !$('#build-credits').value);
  for (const input of build.querySelectorAll('select, button, #build-credits')) input.disabled = !canAct;
  build.querySelector('button[type="submit"]').disabled = !canAct || !structure.value || !location.options.length;
  const salvage = $('#salvage-form');
  salvage.hidden = !own || match.stage !== 'ready';
  const salvageLocation = $('#salvage-location');
  const oldSalvage = salvageLocation.value;
  salvageLocation.replaceChildren();
  for (const [index, card] of (own?.buildLocations || []).entries()) {
    if (card) salvageLocation.add(new Option(`Site ${index + 1}: ${card}${own.coveredBuildLocations?.[index] ? ` over ${own.coveredBuildLocations[index]}` : ''}`, String(index)));
  }
  if ([...salvageLocation.options].some((option) => option.value === oldSalvage)) salvageLocation.value = oldSalvage;
  renderSalvageResources(match, own, canAct);
  for (const input of salvage.querySelectorAll('select, button')) input.disabled = !canAct || !salvageLocation.options.length;
  renderTradeForm(match, own, name);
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

const tradeCardTypes = ['Metal', 'Energy', 'Crystal', 'Supply Cache', 'Overcharge', 'Breach', 'Shield'];

function tradeOptions(select, options, placeholder) {
  const previous = select.value;
  const previousLabel = select.selectedOptions[0]?.textContent;
  const key = JSON.stringify(options);
  if (select.dataset.options !== key) {
    select.replaceChildren(new Option(placeholder, ''), ...options.map(([value, label]) => new Option(label, value)));
    select.dataset.options = key;
    if (options.some(([value, label]) => value === previous && label === previousLabel)) select.value = previous;
    else if (previous) return true;
  }
  return false;
}

function renderTradeForm(match, own, name) {
  const form = $('#trade-form');
  form.hidden = !own || match.stage !== 'ready';
  if (!own || match.stage !== 'ready') return;
  const playerSelect = $('#trade-player');
  let changed = tradeOptions(playerSelect, match.players.filter((player) => player.id !== match.viewerId && !player.forfeited)
    .map((player) => [player.id, name(player.id)]), 'Choose a player');
  const partner = match.players.find((player) => player.id === playerSelect.value && !player.forfeited);

  for (const prefix of ['offer', 'request']) {
    const container = $(`#trade-${prefix}-cards`);
    const counts = Object.fromEntries(tradeCardTypes.map((card) =>
      [card, match.hand.resources.filter((held) => held === card).length]));
    const types = prefix === 'offer' ? tradeCardTypes.filter((card) => counts[card] > 0) : tradeCardTypes;
    const key = JSON.stringify(types);
    if (container.dataset.types !== key) {
      const previous = Object.fromEntries([...container.querySelectorAll('input')].map((input) => [input.dataset.card, input.value]));
      if (Object.entries(previous).some(([card, quantity]) => Number(quantity) > 0 && !types.includes(card))) changed = true;
      container.replaceChildren();
      for (const card of types) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'number';
        input.min = '0';
        input.step = '1';
        if (prefix === 'request') input.max = card === 'Metal' || card === 'Energy' || card === 'Crystal' ? '20' : '4';
        input.value = previous[card] || '0';
        input.dataset.card = card;
        label.append(document.createTextNode(card), input);
        container.append(label);
      }
      if (!types.length) container.textContent = 'No cards available to offer.';
      container.dataset.types = key;
    }
    if (prefix === 'offer') {
      for (const input of container.querySelectorAll('input')) {
        input.max = String(counts[input.dataset.card]);
        if (Number(input.value) > Number(input.max)) { input.value = input.max; changed = true; }
      }
    }
  }
  const offeredCredits = $('#trade-offer-credits');
  offeredCredits.max = String(match.hand.credits);
  if (Number(offeredCredits.value) > match.hand.credits) { offeredCredits.value = String(match.hand.credits); changed = true; }

  const installed = (player) => (player?.buildLocations || []).flatMap((card, index) =>
    card ? [[String(index), `Site ${index + 1}: ${card}${player.coveredBuildLocations?.[index] ? ` over ${player.coveredBuildLocations[index]}` : ''}`]] : []);
  const open = (player) => (player?.buildLocations || []).flatMap((card, index) =>
    card === null ? [[String(index), `Site ${index + 1}`]] : []);
  changed = tradeOptions($('#trade-offer-site'), installed(own), 'No Structure') || changed;
  changed = tradeOptions($('#trade-request-site'), installed(partner), 'No Structure') || changed;
  changed = tradeOptions($('#trade-offer-destination'), open(partner), 'Choose an open site') || changed;
  changed = tradeOptions($('#trade-request-destination'), open(own), 'Choose an open site') || changed;
  const offerStructure = $('#trade-offer-site').value !== '';
  const requestStructure = $('#trade-request-site').value !== '';
  const structureAllowed = match.currentTurn === match.viewerId && match.turnStarted &&
    !match.mainActionTaken && !(match.surveyCandidates?.length);
  $('#trade-offer-destination').required = offerStructure;
  $('#trade-request-destination').required = requestStructure;
  $('#trade-help').textContent = (offerStructure || requestStructure) && !structureAllowed
    ? 'Structure trades require your Turn, an unused Main action and no pending Survey choice.'
    : changed ? 'Available items or sites changed. Review your trade before submitting.' : '';
  for (const input of form.querySelectorAll('input, select, button')) input.disabled = !!match.defenseChoice;
  $('#trade-offer-destination').disabled ||= !offerStructure;
  $('#trade-request-destination').disabled ||= !requestStructure;
  form.querySelector('button[type="submit"]').disabled ||= !partner || ((offerStructure || requestStructure) && !structureAllowed);
}

function updateBuildPayment(resetCredits) {
  const design = state.match.supply.find((card) => card.name === $('#build-structure').value);
  const credits = $('#build-credits');
  const hand = state.match.hand;
  const payment = design && hand ? buildPayment(design, hand) : null;
  $('#build-resources').textContent = design
    ? `Automatic resource payment: ${Object.entries(design.cost).map(([resource, count]) => `${count} ${resource}`).join(', ')}.`
    : 'Choose an affordable structure to see its resource payment.';
  credits.min = payment ? String(payment.credits) : '0';
  credits.max = hand ? String(hand.credits) : '0';
  if (resetCredits) credits.value = payment ? String(payment.credits) : '';
  const match = state.match;
  const own = match.players.find((player) => player.id === match.viewerId);
  $('#build-form button[type="submit"]').disabled = !canTakeMainAction(match) || !payment?.affordable ||
    !design.available || !buildableLocations(match, own, design).length;
}

function renderSalvageResources(match, own, canAct) {
  const container = $('#salvage-resources');
  container.replaceChildren();
  const name = own?.buildLocations[Number($('#salvage-location').value)];
  const design = match.supply.find((card) => card.name === name);
  const resources = design ? Object.entries(design.cost).flatMap(([card, count]) => Array(count).fill(card)) : [];
  const recycling = (own?.buildLocations || []).filter((card) => card === 'Recycling Centre').length +
    (own?.coveredBuildLocations || []).filter((card) => card === 'Recycling Centre').length;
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
    if (entries.length && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
      spectatorInviteUrl = entries[0].url;
    }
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
      const copyStatus = document.createElement('p');
      copyStatus.setAttribute('role', 'status');
      const copy = button('Copy invite link', async () => {
        const url = new URL(entry.url);
        url.hash = '';
        url.search = '';
        try {
          if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
          await navigator.clipboard.writeText(url.href);
          copyStatus.textContent = 'Player invite link copied.';
        } catch {
          const selection = getSelection();
          const range = document.createRange();
          range.selectNodeContents(link);
          selection?.removeAllRanges();
          selection?.addRange(range);
          copyStatus.textContent = 'Automatic copying is unavailable. Select and copy the player link above.';
        }
      });
      const copySpectator = button('Copy spectator link', () => copySpectatorLink(entry.url));
      card.append(link, copy, copySpectator, image, copyStatus);
      addresses.append(card);
    }
  } catch (error) {
    addresses.textContent = `Could not load joining addresses: ${error.message}`;
  }
}

function socketUrl() {
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/lobby`;
}

function resetForLobby(id) {
  if (resetLobbyId === id) return;
  resetLobbyId = id;
  resetOutcome();
  credentials = undefined;
  seatConnected = false;
  watching = spectatorEntry;
  requests = [];
  clearTimeout(playerRetry);
  stellarMap.clearEffects();
  for (const animation of projectiles) animation.cancel();
  message.textContent = `A new Lobby is open. Previous saves are still available to the Host.${outcomeStorageError ? ` ${outcomeStorageError}` : ''}`;
  try { if (!spectatorEntry) localStorage.removeItem('seat'); }
  catch (error) { message.textContent = `Could not clear the previous Seat: ${error.message}`; }
  $('#identity').textContent = 'A new Lobby is open. Request a Seat to join.';
  $('#private-code').hidden = true;
  $('#reclaim-name').value = '';
  $('#reclaim-code').value = '';
  $('#reset-code').hidden = true;
  $('#card-dialog').close();
  renderLog();
}

function connectPlayer() {
  clearTimeout(playerRetry);
  status.textContent = 'Connecting to the host...';
  const socket = new WebSocket(socketUrl());
  const previous = playerSocket;
  playerSocket = socket;
  previous?.close();
  socket.addEventListener('open', () => {
    if (playerSocket !== socket) return;
    status.textContent = 'Connected to the host';
    if (credentials) send(socket, { type: 'reclaim', ...credentials });
  });
  socket.addEventListener('message', (event) => {
    if (playerSocket !== socket) return;
    const data = JSON.parse(event.data);
    if (data.type === 'new-lobby') resetForLobby(data.id);
    if (data.type === 'lobby') count.textContent = `${data.connectedClients} ${data.connectedClients === 1 ? 'connection' : 'connections'} to the host`;
    if (data.type === 'state') receiveState(data);
    if (data.type === 'battle-history') {
      historySeats = data.seats;
      historyComplete = data.complete;
      historyPlanets = data.events.filter((entry) => entry.kind === 'planet')
        .map((entry) => ({ id: entry.player, planet: entry.planet }));
      const players = [...historyPlanets, ...(state?.match?.players || [])];
      historyEventCount = data.events.length;
      battleLog = data.events.map((entry, index) => battleEventText(entry, historySeats, players, index))
        .filter(Boolean).reverse();
      matchLog = [...battleLog];
      renderLog();
    }
    if (data.type === 'match-event') recordMatchEvent(data.event);
    if ((data.type === 'seat-left' || data.type === 'forfeit-complete') && exitPending) {
      finishExit();
      return;
    }
    if (data.type === 'identity') {
      seatConnected = true;
      message.textContent = outcomeStorageError;
      saveIdentity(data);
      render();
    }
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
      render();
    }
    if (data.type === 'requested') message.textContent = 'Seat requested; waiting for Host approval.';
    if (data.type === 'rejected') message.textContent = data.message || 'The Host rejected your request. You may request again.';
    if (data.type === 'host-stopping') message.textContent = data.message;
    if (data.type === 'error') {
      exitPending = false;
      message.textContent = data.message;
    }
  });
  socket.addEventListener('close', (event) => {
    if (playerSocket !== socket) return;
    if (exitPending) {
      exitPending = false;
      message.textContent = 'Could not confirm your exit with the host. Try again, or exit locally while disconnected.';
    }
    seatConnected = false;
    stellarMap.clearEffects();
    render();
    if (event.code === 4001 && event.reason === 'Loading saved Match.') {
      status.textContent = 'Saved Match loaded. Reconnecting...';
      playerRetry = setTimeout(connectPlayer, 0);
      return;
    }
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
      playerRetry = setTimeout(connectPlayer, 2000);
      return;
    }
    status.textContent = 'Disconnected from the host. Reconnecting...';
    $('#identity').textContent = 'Your Player connection is disconnected.';
    playerRetry = setTimeout(connectPlayer, 2000);
  });
}

function connectControl(password) {
  clearTimeout(controlRetry);
  if (!hostToken && !password) return;
  const socket = new WebSocket(socketUrl());
  const previous = controlSocket;
  controlSocket = socket;
  previous?.close();
  socket.addEventListener('open', () => {
    if (controlSocket !== socket) return;
    send(socket, password ? { type: 'host-password', password } : { type: 'host', token: hostToken });
    password = undefined;
  }, { once: true });
  socket.addEventListener('message', (event) => {
    if (controlSocket !== socket) return;
    const data = JSON.parse(event.data);
    if (data.type === 'host') {
      const nextSeatId = data.seat?.id;
      const switchedMatch = hostIdentityLoaded && !!hostSeatId && !!nextSeatId && hostSeatId !== nextSeatId;
      const claimSeat = !!nextSeatId && data.claimSeat !== false && (!hostIdentityLoaded || switchedMatch || !hostSeatId);
      if (switchedMatch) resetForLobby(data.seat.id);
      isHost = true;
      hostToken = data.token;
      try { sessionStorage.setItem('hostToken', hostToken); }
      catch (error) { message.textContent = `Could not remember Host access in this tab: ${error.message}`; }
      hostSeatId = nextSeatId;
      if (data.seat) $('#host-name').value = data.seat.name;
      hostPanel.hidden = false;
      $('#host-status').textContent = 'Host controls connected.';
      $('#host-login-status').textContent = '';
      $('#host-login-form button').disabled = false;
      const addresses = $('#host-addresses');
      addresses.replaceChildren();
      if (!data.hostEntries.length) {
        addresses.textContent = 'No LAN address is available. Connect the host computer to a network and restart.';
      }
      for (const entry of data.hostEntries) {
        const card = document.createElement('div');
        card.className = 'address';
        const link = document.createElement('a');
        link.href = entry.url;
        link.textContent = entry.url;
        const image = document.createElement('img');
        image.src = entry.qr;
        image.alt = 'Private host-control QR code';
        image.width = 180;
        image.height = 180;
        card.append(link, image);
        addresses.append(card);
      }
      if (claimSeat) {
        saveIdentity({ name: data.seat.name, code: data.code });
        connectPlayer();
      }
      hostIdentityLoaded = true;
      render();
    }
    if (data.type === 'state' && playerSocket?.readyState !== WebSocket.OPEN) receiveState(data);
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
    if (data.type === 'host-auth-error') {
      hostToken = undefined;
      isHost = false;
      try { sessionStorage.removeItem('hostToken'); }
      catch (error) { message.textContent = `Could not clear expired Host access: ${error.message}`; }
      $('#host-login-status').textContent = data.message;
      message.textContent = data.message;
      $('#host-login-form button').disabled = false;
      socket.close();
      render();
    }
    if (data.type === 'error') $('#host-status').textContent = data.message;
  });
  socket.addEventListener('close', () => {
    password = undefined;
    if (controlSocket !== socket) return;
    isHost = false;
    $('#host-status').textContent = 'Host controls disconnected. Reconnecting...';
    $('#host-login-form button').disabled = false;
    render();
    if (hostToken) controlRetry = setTimeout(() => connectControl(), 2000);
  });
}

$('#host-login-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $('#host-password');
  const password = input.value;
  input.value = '';
  $('#host-login-status').textContent = 'Checking host password...';
  $('#host-login-form button').disabled = true;
  connectControl(password);
});
$('#computer-form').addEventListener('submit', (event) => {
  event.preventDefault();
  send(controlSocket, { type: 'set-computers', count: Number($('#computer-count').value) });
});
$('#new-game').addEventListener('click', () => {
  if (confirm('Return everyone to a fresh Lobby? Previous saves remain at their last recoverable checkpoint; unfinished-Turn progress is not saved.')) {
    send(controlSocket, { type: 'new-game' });
  }
});
$('#join-host-seat').addEventListener('click', () => send(controlSocket, { type: 'join-host-seat' }));

function finishExit(localOnly = false) {
  exitPending = false;
  resetOutcome();
  clearTimeout(playerRetry);
  clearTimeout(controlRetry);
  const player = playerSocket;
  const control = controlSocket;
  playerSocket = undefined;
  controlSocket = undefined;
  player?.close();
  control?.close();
  credentials = undefined;
  hostToken = undefined;
  hostSeatId = undefined;
  hostIdentityLoaded = false;
  isHost = false;
  seatConnected = false;
  watching = false;
  state = undefined;
  requests = [];
  savedMatches = [];
  matchLog = [];
  battleLog = [];
  historyPlanets = [];
  historyEventCount = 0;
  stellarMap.clearEffects();
  stellarMap.render(null, []);
  commandBoard?.clearEffects();
  publicBoard?.clearEffects();
  for (const animation of projectiles) animation.cancel();
  const failures = [];
  try { if (!spectatorEntry) localStorage.removeItem('seat'); }
  catch { failures.push('Seat identity from local storage'); }
  try { if (!spectatorEntry) sessionStorage.removeItem('hostToken'); }
  catch { failures.push('Host access from session storage'); }
  for (const selector of ['#private-code', '#reset-code', '#identity', '#host-addresses', '#hand', '#hand-summary',
    '#trades', '#survey', '#build-resources', '#salvage-resources', '#match-log', '#battle-log', '#lobby-log',
    '#exit-reconnect', '#card-dialog-art', '#card-dialog-title', '#card-dialog-effect', '#card-dialog-cost', '#card-dialog-actions']) {
    $(selector).replaceChildren();
  }
  $('#trade-form').reset();
  for (const selector of ['#reclaim-name', '#reclaim-code', '#request-name', '#host-password',
    '#trade-offer-credits', '#trade-request-credits']) {
    $(selector).value = '';
  }
  for (const selector of ['#trade-offer-cards', '#trade-request-cards']) {
    $(selector).replaceChildren();
    delete $(selector).dataset.types;
  }
  for (const selector of ['#trade-player', '#trade-offer-site', '#trade-offer-destination', '#trade-request-site', '#trade-request-destination']) {
    delete $(selector).dataset.options;
  }
  $('#card-dialog').close();
  $('#guide-dialog').close();
  $('#exit-dialog').close();
  $('#fleet').hidden = true;
  $('#battle-view').hidden = true;
  hostPanel.hidden = true;
  $('#private-code').hidden = true;
  $('#reset-code').hidden = true;
  const notice = localOnly ? ' The host could not confirm a Seat release; your Seat may still be reserved.' : '';
  $('#session-exited-message').textContent = (failures.length
    ? `Exited, but could not remove ${failures.join(' or ')}. Clear your browser's site data before sharing this device.`
    : spectatorEntry ? 'Spectating ended. Your saved player and Host access are unchanged.'
      : 'This device is signed out. The server and other players remain online.') + notice +
    (outcomeStorageError ? ` ${outcomeStorageError}` : '');
  $('#session-exited').hidden = false;
  document.body.classList.add('session-exited');
  $('#session-exited-title').focus();
  void gameAudio.setEnabled(false).then(syncAudioControls).catch((error) => {
    $('#session-exited-message').textContent += ` Audio: ${error.message}`;
  });
}

for (const trigger of document.querySelectorAll('[data-exit-session]')) {
  trigger.addEventListener('click', () => {
    const connectedSeat = seatConnected && playerSocket?.readyState === WebSocket.OPEN;
    const active = connectedSeat && (state?.match?.stage === 'selection' || state?.match?.stage === 'ready');
    $('#exit-forfeit').hidden = !active;
    $('#exit-keep').textContent = active ? 'Leave and keep Seat' : 'Exit session';
    $('#exit-description').textContent = (active
      ? 'Leaving keeps your Seat but removes its code from this device. Save your reconnect code first. The Match waits when you are needed. You can instead permanently forfeit.'
      : connectedSeat && state?.phase === 'lobby'
        ? 'Leaving releases your Lobby Seat. Your saved Seat and Host access on this device will be cleared; the server stays online.'
        : credentials && !connectedSeat
          ? 'You are disconnected, so the Host cannot confirm releasing your Seat. Exiting clears this device only; your Seat may remain reserved.'
          : spectatorEntry ? 'End this spectator session. Saved Seat and Host access remain unchanged.'
            : 'Exiting clears saved Seat and Host access on this device. The server stays online.') +
      (isHost || hostToken ? ' This also signs out Host controls in this tab.' : '');
    $('#exit-reconnect').hidden = !active || !credentials;
    $('#exit-reconnect').textContent = active && credentials
      ? `Your reconnect name: ${credentials.name}. Private code: ${credentials.code}. Keep it safe.` : '';
    $('#exit-dialog').showModal();
  });
}
$('#exit-dialog').addEventListener('close', () => { $('#exit-reconnect').textContent = ''; });
$('#exit-cancel').addEventListener('click', () => $('#exit-dialog').close());
$('#exit-keep').addEventListener('click', () => {
  if (exitPending) return;
  if (seatConnected && playerSocket?.readyState === WebSocket.OPEN) {
    exitPending = true;
    $('#exit-dialog').close();
    send(playerSocket, { type: 'leave-seat' });
  } else finishExit(!!credentials);
});
$('#exit-forfeit').addEventListener('click', () => {
  if (exitPending || !confirm('Permanently forfeit your Seat and exit? You cannot rejoin this Match.')) return;
  if (!seatConnected || playerSocket?.readyState !== WebSocket.OPEN) {
    $('#exit-dialog').close();
    message.textContent = 'Connect to the host before forfeiting your Seat.';
    return;
  }
  exitPending = true;
  $('#exit-dialog').close();
  send(playerSocket, { type: 'forfeit' });
});
$('#return-to-game').addEventListener('click', () => {
  document.body.classList.remove('session-exited');
  $('#session-exited').hidden = true;
  watching = spectatorEntry;
  $('#identity').textContent = 'You do not have a Seat yet.';
  connectPlayer();
});

$('#request-form').addEventListener('submit', (event) => {
  event.preventDefault();
  send(playerSocket, { type: 'request', name: $('#request-name').value });
});
$('#reclaim-form').addEventListener('submit', (event) => {
  event.preventDefault();
  send(playerSocket, { type: 'reclaim', name: $('#reclaim-name').value, code: $('#reclaim-code').value });
});
$('#start').addEventListener('click', () => send(controlSocket, { type: 'start' }));
$('#build-structure').addEventListener('change', () => {
  const match = state?.match;
  const own = match?.players.find((player) => player.id === match.viewerId);
  const design = match?.supply.find((card) => card.name === $('#build-structure').value);
  if (match) renderBuildLocations(match, own, design);
  updateBuildPayment(true);
});
$('#attack-weapon').addEventListener('change', () => {
  const match = state?.match;
  const own = match?.players.find((player) => player.id === match.viewerId);
  if (match) updateAttackPayment(match, own);
});
$('#build-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const match = state?.match;
  const design = match?.supply.find((card) => card.name === $('#build-structure').value);
  const own = match?.players.find((player) => player.id === match.viewerId);
  const payment = design && match.hand ? buildPayment(design, match.hand) : null;
  const location = Number($('#build-location').value);
  const credits = Number($('#build-credits').value);
  if (!canTakeMainAction(match) || !design?.available || !payment?.affordable ||
      !$('#build-location').value || !own || !buildableLocations(match, own, design).includes(location) ||
      !Number.isSafeInteger(credits) || credits < payment.credits || credits > match.hand.credits) {
    message.textContent = 'The build is no longer available. Check the structure, site and payment.';
    return;
  }
  send(playerSocket, { type: 'build', structure: design.name, location, resources: payment.indices, credits });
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
for (const selector of ['#trade-player', '#trade-offer-site', '#trade-request-site']) {
  $(selector).addEventListener('change', () => {
    if (!state?.match) return;
    if (selector === '#trade-player') {
      for (const dependent of ['#trade-offer-destination', '#trade-request-site', '#trade-request-destination']) $(dependent).value = '';
    }
    const match = state.match;
    const own = match.players.find((player) => player.id === match.viewerId);
    renderTradeForm(match, own, (id) => state.seats.find((seat) => seat.id === id)?.name || 'Player');
  });
}
$('#trade-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const side = (prefix) => {
    const resources = [...$(`#trade-${prefix}-cards`).querySelectorAll('input')].flatMap((input) =>
      Array(Number(input.value) || 0).fill(input.dataset.card));
    const result = { resources, credits: Number($(`#trade-${prefix}-credits`).value) };
    const site = $(`#trade-${prefix}-site`).value;
    const destination = $(`#trade-${prefix}-destination`).value;
    if (site !== '') result.structure = { location: Number(site), destination: Number(destination) };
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
if (!spectatorEntry) connectControl();
fetch('/hosting.json').then((response) => {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}).then((settings) => {
  passwordEnabled = settings.passwordEnabled === true;
  $('#host-login').hidden = !passwordEnabled || isHost;
}).catch((error) => { message.textContent = `Could not load Host login settings: ${error.message}`; });
