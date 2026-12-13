const worlds = {
  Endor: { x: 290, y: 255, color: '#91d9b1' },
  Hermes: { x: 750, y: 195, color: '#efb77d' },
  Arak: { x: 810, y: 530, color: '#e498a9' },
  Gem: { x: 245, y: 530, color: '#b7acf0' },
};
const namespace = 'http://www.w3.org/2000/svg';

// Fictional comms add character after the factual report, never hidden card details.
const planetComms = {
  Hermes: {
    turn: ['New turn, new horizon. Let us see what is out there.', 'Charts open. I have a few ideas.'],
    build: ['Another piece of the expedition ready.', 'Good. That gives us somewhere to start.'],
    launch: ['Course set. Here goes.', 'Let us try a different route.'],
    hit: ['Rough landing. We still have a map.', 'Not the discovery I was hoping for.'],
    hold: ['Still here. Still curious.', 'We can work with that.'],
    result: ['There is a whole sky left to explore.'],
    elimination: ['Keep the charts. Someone will need them.'],
    other: ['One more possibility. Worth a look.', 'Let us see where this takes us.'],
  },
  Endor: {
    turn: ['Steady hands. One decision at a time.', 'Check the foundations before the next move.'],
    build: ['A little more shelter for the long night.', 'Built to look after what matters.'],
    launch: ['We would rather build. We are ready to answer.', 'No hurry. Commit when the order is given.'],
    hit: ['Take stock. Look after what remains.', 'A hard blow. We will count the cost.'],
    hold: ['Stand firm. That is enough for now.', 'The watch continues.'],
    result: ['We kept a home among the stars.'],
    elimination: ['The watch ends here. Take care out there.'],
    other: ['Think past this turn.', 'Make the next choice a careful one.'],
  },
  Arak: {
    turn: ['Enough waiting. Pick a move.', 'Eyes forward. Make it count.'],
    build: ['Ready. No ceremony needed.', 'That belongs on the front line.'],
    launch: ['Order given. No taking it back.', 'Your move after this.'],
    hit: ['That hurt. No pretending otherwise.', 'Count the damage. Keep your nerve.'],
    hold: ['Still standing. Next question.', 'Not today.'],
    result: ['Last one standing. That settles it.'],
    elimination: ['Out of the fight. Well played.'],
    other: ['A choice is better than a speech.', 'Keep it simple. Keep moving.'],
  },
  Gem: {
    turn: ['Let us see what this turn is worth.', 'A small budget. Plenty of ambition.'],
    build: ['I do like a useful investment.', 'Something tangible for the balance sheet.'],
    launch: ['An expensive message. I hope it is read.', 'Delivery arranged. Returns uncertain.'],
    hit: ['That was not in the forecast.', 'Write off the loss. Not the whole plan.'],
    hold: ['No life lost. I like those numbers.', 'A pleasantly uneventful invoice.'],
    result: ['The best return? Still having a planet.'],
    elimination: ['Closing the books. Good game.'],
    other: ['There may be a better deal yet.', 'Every choice has a price.'],
  },
};

export function battleEventText(event, seats, players = [], sequence = 0) {
  const report = eventReport(event, seats);
  if (!report) return null;
  const speaker = event.kind === 'result' ? event.winner
    : event.kind === 'strike' ? event.target : event.player;
  const planet = event.kind === 'planet' ? event.planet
    : players.find((player) => player.id === speaker)?.planet;
  const voice = planetComms[planet];
  if (!voice) return report;
  const mood = event.kind === 'strike'
    ? event.location !== undefined ? event.destroyed ? 'hit' : 'other' : event.damage ? 'hit' : 'hold'
    : event.kind;
  const lines = voice[mood] || voice.other;
  // The event ordinal is stable across live delivery and history replay.
  const quote = lines[sequence % lines.length];
  return `${report} ${planet} comms: "${quote}"`;
}

function eventReport(event, seats) {
  const name = (id) => seats.find((seat) => seat.id === id)?.name || 'A player';
  if (event.kind === 'planet') return `${name(event.player)} claims ${event.planet}; a new contender enters the stars.`;
  if (event.kind === 'turn') return `The command console lights up for ${name(event.player)}.`;
  if (event.kind === 'power') return `${name(event.player)} plays a Power card. The balance of battle shifts.`;
  if (event.kind === 'build') return `${name(event.player)} brings ${event.structure} online at site ${event.location + 1}; the surface takes shape.`;
  if (event.kind === 'salvage') return `${name(event.player)} dismantles ${event.structure} at site ${event.location + 1} for salvage, making way for a new plan.`;
  if (event.kind === 'exchange') return `${name(event.player)} exchanges a resource for credits, readying the next move.`;
  if (event.kind === 'greenhouse') return `${name(event.player)} uses a Greenhouse at site ${event.location + 1} and gains 1 life. Life returns to the planet.`;
  if (event.kind === 'launch') return event.delayed
    ? `${name(event.player)} launches a missile toward ${name(event.target)}. Impact awaits a later turn.`
    : `${name(event.player)} opens fire on ${name(event.target)}; the battlefield erupts.`;
  if (event.kind === 'redirect') return `A deflector turns the strike away from ${name(event.from)} and toward ${name(event.target)}!`;
  if (event.kind === 'elimination') return `${name(event.player)} is eliminated. Their planet falls silent.`;
  if (event.kind === 'forfeit') return `${name(event.player)} forfeits and leaves the battle. Their command ends here.`;
  if (event.kind === 'strike') {
    if (event.location !== undefined) return event.destroyed
      ? `Impact! ${name(event.target)} loses ${event.structure || 'the structure'} at site ${event.location + 1}${event.covered ? `; ${event.covered} remains intact` : ''}.`
      : `The strike at ${name(event.target)}'s site ${event.location + 1} destroys no structure. The dust settles.`;
    return event.damage
      ? `Impact! ${name(event.target)} loses ${event.damage} life.`
      : `${name(event.target)} withstands the strike without losing life. The planet holds.`;
  }
  if (event.kind === 'result') return event.winner
    ? `${name(event.winner)} wins the Match and stands alone among the stars!`
    : 'The battle ends in a draw; no planet remains.';
  return null;
}

export function shouldWatchAfterTurn(previous, next) {
  return !!previous?.viewerId && previous.viewerId === next?.viewerId &&
    previous.stage === 'ready' && next.stage === 'ready' &&
    previous.currentTurn === previous.viewerId && !!next.currentTurn &&
    next.currentTurn !== next.viewerId;
}

function svg(tag, attributes) {
  const element = document.createElementNS(namespace, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

function text(tag, value, className) {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

function trajectory(from, to) {
  return {
    x: (from.x + to.x) / 2 - (to.y - from.y) * .22,
    y: (from.y + to.y) / 2 + (to.x - from.x) * .22,
  };
}

function point(from, control, to, progress) {
  const remaining = 1 - progress;
  return {
    x: remaining ** 2 * from.x + 2 * remaining * progress * control.x + progress ** 2 * to.x,
    y: remaining ** 2 * from.y + 2 * remaining * progress * control.y + progress ** 2 * to.y,
  };
}

export class StellarMap {
  constructor(root, abilities) {
    this.root = root;
    this.abilities = abilities;
    this.nodes = new Map();
    this.animations = new Set();
    this.queue = [];
    this.arrivals = new Map();
    this.generation = 0;
    this.selected = 'Endor';
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.motion.addEventListener('change', () => this.clearEffects());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clearEffects();
    });
    const stars = this.find('#stellar-stars');
    for (let index = 0; index < 100; index++) {
      stars.append(svg('circle', {
        cx: (index * 367 + 41) % 1000, cy: (index * 193 + 17) % 760,
        r: index % 7 === 0 ? 1.6 : .8, fill: '#d3e6ff', opacity: .2 + (index % 5) * .13,
      }));
    }
    for (const [planet, position] of Object.entries(worlds)) {
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'stellar-world';
      node.style.left = `${position.x / 10}%`;
      node.style.top = `${position.y / 7.6}%`;
      node.style.setProperty('--world-color', position.color);
      const orb = text('span', '', 'world-orb');
      orb.setAttribute('aria-hidden', 'true');
      const art = text('span', '', 'planet-art');
      art.dataset.planet = planet.toLowerCase();
      orb.append(art, text('span', '', 'world-installations'));
      node.append(orb, text('strong', planet), text('span', 'Unclaimed', 'world-owner'),
        text('span', '', 'world-life'), text('span', '', 'world-turn'));
      node.addEventListener('click', () => {
        this.selected = planet;
        this.render(this.match, this.seats);
      });
      this.nodes.set(planet, node);
      this.find('#stellar-worlds').append(node);
    }
  }

  find(selector) { return this.root.querySelector(selector); }

  playerName(id) {
    return this.seats.find((seat) => seat.id === id)?.name || 'Unknown Player';
  }

  owner(planet) {
    const players = this.match?.players.filter((player) => player.planet === planet) || [];
    return players.find((player) => !player.forfeited) || players.at(-1);
  }

  position(id) {
    const player = this.match?.players.find((entry) => entry.id === id);
    return worlds[player?.planet];
  }

  render(match, seats) {
    const identity = match?.order.join(',');
    if (identity !== this.identity) {
      this.clearEffects();
      this.identity = identity;
      this.selected = 'Endor';
      this.activeKey = undefined;
    }
    const activePlayer = match?.stage === 'finished' ? undefined
      : match?.players.find((player) => player.id === (match.currentTurn || match.choosing));
    const activeKey = activePlayer ? `${activePlayer.id}:${activePlayer.planet || ''}` : undefined;
    if (activeKey !== this.activeKey) {
      if (activePlayer?.planet) this.selected = activePlayer.planet;
      this.activeKey = activeKey;
    }
    this.match = match;
    this.seats = seats;
    const living = match?.players.filter((player) => !player.forfeited && player.planet).length || 0;
    this.find('#stellar-summary').textContent = match ? `${living} active / ${match.players.length} Players` : 'Awaiting Match';
    const selectionStatus = this.find('#stellar-selection-status');
    const selectionText = `Inspecting ${this.selected} · public telemetry`;
    if (selectionStatus.textContent !== selectionText) selectionStatus.textContent = selectionText;
    for (const [planet, node] of this.nodes) {
      const player = this.owner(planet);
      const active = player && !player.forfeited && match.stage !== 'finished' &&
        (player.id === match.currentTurn || player.id === match.choosing);
      const activeLabel = active ? player.id === match.choosing ? 'Choosing a Planet' : 'Current Turn' : '';
      node.classList.toggle('is-current', !!active);
      node.classList.toggle('is-eliminated', !!player?.forfeited);
      node.classList.toggle('is-unclaimed', !player);
      const defenses = player && !player.forfeited
        ? player.buildLocations.flatMap((name, index) =>
          [name, player.coveredBuildLocations?.[index]].filter((structure) =>
            structure === 'Ablative Plating' || structure === 'Deflector Array')) : [];
      const protectedPlanet = !!player && !player.forfeited && (player.shielded || defenses.length > 0);
      node.classList.toggle('is-protected', protectedPlanet);
      const installations = node.querySelector('.world-installations');
      installations.replaceChildren();
      if (player && !player.forfeited) {
        player.buildLocations.forEach((structure, index) => {
          if (!structure) return;
          const angle = -Math.PI / 2 + 2 * Math.PI * index / player.buildLocations.length;
          const icon = svg('svg', { viewBox: '0 0 64 64', class: 'world-installation' });
          const covered = player.coveredBuildLocations?.[index];
          if (covered) {
            const title = svg('title', {});
            title.textContent = `${structure} protects ${covered}`;
            icon.append(title);
          }
          icon.style.left = `${50 + 50 * Math.cos(angle)}%`;
          icon.style.top = `${50 + 50 * Math.sin(angle)}%`;
          icon.append(svg('use', { href: `#structure-${(covered || structure).toLowerCase().replaceAll(' ', '-')}` }));
          if (covered) icon.append(svg('circle', {
            cx: 32, cy: 32, r: 29, fill: 'none', stroke: '#86dfff', 'stroke-width': 5,
          }));
          installations.append(icon);
        });
      }
      node.setAttribute('aria-pressed', String(this.selected === planet));
      node.querySelector('.world-owner').textContent = player ? this.playerName(player.id) : 'Unclaimed';
      node.querySelector('.world-life').textContent = player
        ? player.forfeited ? 'Eliminated' : `${player.life} life / ${player.defense} defense` : 'No Player';
      node.querySelector('.world-turn').textContent = activeLabel;
      const protection = [...new Set(defenses), ...(player?.shielded && !player.forfeited ? ['Shield Power card'] : [])];
      const overlays = player && !player.forfeited ? player.buildLocations.flatMap((structure, index) => {
        const covered = player.coveredBuildLocations?.[index];
        return structure && covered ? [`site ${index + 1}: ${structure} protects ${covered}`] : [];
      }) : [];
      node.setAttribute('aria-label', `${planet}, ${player ? `${this.playerName(player.id)}, ${player.forfeited ? 'eliminated' : `${player.life} life, ${player.defense} defense`}` : 'unclaimed'}${activeLabel ? `. ${activeLabel}` : ''}${protection.length ? `. Protected by ${protection.join(', ')}` : ''}${overlays.length ? `. ${overlays.join(', ')}` : ''}. View public telemetry.`);
    }
    this.renderTelemetry();
    this.renderFlights();
  }

  renderTelemetry() {
    const match = this.match;
    const player = this.owner(this.selected);
    const detail = this.find('#stellar-detail');
    detail.replaceChildren(text('p', 'Planet telemetry', 'stellar-eyebrow'), text('h2', this.selected));
    detail.style.setProperty('--world-color', worlds[this.selected].color);
    detail.append(text('p', player ? this.playerName(player.id) : 'Unclaimed world', 'telemetry-owner'));
    if (player) {
      const seat = this.seats.find((entry) => entry.id === player.id);
      detail.append(text('p', `${player.forfeited ? 'Eliminated' : seat?.computer ? 'Computer player' : seat?.connected ? 'Connected' : 'Disconnected'}${player.shielded ? ' / Shield active' : ''}`, 'telemetry-status'));
      const structures = player.buildLocations.flatMap((name, index) =>
        [name, player.coveredBuildLocations?.[index]].filter(Boolean));
      const weapons = structures.filter((name) => match.supply.some((card) => card.name === name && card.role === 'Weapon'));
      const stats = document.createElement('dl');
      stats.className = 'telemetry-stats';
      for (const [label, value] of [['Life', player.life], ['Defense', player.defense],
        ['Weapons', weapons.length], ['Structures', `${structures.length}/${player.locations}`]]) {
        const stat = document.createElement('div');
        stat.append(text('dt', label), text('dd', String(value)));
        stats.append(stat);
      }
      detail.append(stats, text('h3', 'Surface installations'));
      const sites = document.createElement('ol');
      sites.className = 'telemetry-sites';
      player.buildLocations.forEach((structure, index) => {
        const item = document.createElement('li');
        const covered = player.coveredBuildLocations?.[index];
        item.append(text('span', String(index + 1).padStart(2, '0')),
          text('span', structure ? `${structure}${covered ? ` over ${covered}` : ''}` : 'Empty site'));
        if (structure) item.className = 'occupied';
        sites.append(item);
      });
      detail.append(sites);
    }
    detail.append(text('p', this.abilities[this.selected], 'telemetry-ability'));
    const roster = this.find('#stellar-roster');
    roster.replaceChildren();
    for (const id of match?.order || []) {
      const entry = match.players.find((candidate) => candidate.id === id);
      const item = document.createElement('li');
      item.className = id === (match.currentTurn || match.choosing) ? 'is-current' : '';
      item.append(text('strong', this.playerName(id)), text('span',
        `${entry.planet || 'Choosing'} / ${entry.forfeited ? 'Eliminated' : entry.life === null ? 'Awaiting Planet' : `${entry.life} life / ${entry.defense} defense`}`));
      roster.append(item);
    }
  }

  renderFlights() {
    const layer = this.find('#stellar-flights');
    const list = this.find('#stellar-flight-list');
    layer.replaceChildren();
    list.replaceChildren();
    for (const flight of this.match?.flights || []) {
      const from = this.position(flight.player);
      const to = this.position(flight.target);
      if (from && to) {
        const control = trajectory(from, to);
        const middle = point(from, control, to, .5);
        layer.append(svg('path', { d: `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`, class: 'stellar-flight-path' }),
          svg('circle', { cx: middle.x, cy: middle.y, r: 5, class: 'stellar-flight-marker' }));
      }
      const item = text('li',
        `${this.playerName(flight.player)} to ${this.playerName(flight.target)}${flight.location === undefined ? '' : `, site ${flight.location + 1}`} / ${flight.awaitingDefense ? 'Awaiting Defense choice' : 'Missile in flight; resolves on attacker Turn'}`);
      list.append(item);
    }
    if (!list.children.length) list.append(text('li', 'No pending strikes. All sectors clear.'));
  }

  clearEffects() {
    this.generation++;
    this.queue = [];
    this.arrivals.clear();
    for (const animation of this.animations) animation.cancel();
    this.find('#stellar-effects').replaceChildren();
  }

  enqueue(event) {
    if (this.root.hidden || document.hidden || !['launch', 'redirect', 'strike', 'build', 'elimination', 'forfeit'].includes(event.kind)) return;
    if (this.motion.matches || document.documentElement.classList.contains('no-motion')) return;
    if (this.queue.length > 16) this.clearEffects();
    this.queue.push(event);
    if (this.queue.length === 1) void this.play(this.generation);
  }

  animate(element, frames, options) {
    const animation = element.animate(frames, options);
    this.animations.add(animation);
    return new Promise((resolve) => {
      animation.onfinish = animation.oncancel = () => {
        this.animations.delete(animation);
        resolve();
      };
    });
  }

  async fly(from, to, delayed = false) {
    const layer = this.find('#stellar-effects');
    const control = trajectory(from, to);
    const route = svg('path', { d: `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`, class: 'stellar-shot-path' });
    const missile = svg('g', { class: 'stellar-missile' });
    missile.append(svg('path', { d: 'M -32 -2 L 0 -3 L 9 0 L 0 3 L -32 2 Z', fill: '#ffe1a3' }),
      svg('circle', { cx: -20, cy: 0, r: 7, fill: '#ffb361', opacity: .35 }));
    layer.append(route, missile);
    const frames = Array.from({ length: 31 }, (_, index) => {
      const progress = index / 30 * (delayed ? .5 : 1);
      const position = point(from, control, to, progress);
      const angle = Math.atan2((1 - progress) * (control.y - from.y) + progress * (to.y - control.y),
        (1 - progress) * (control.x - from.x) + progress * (to.x - control.x)) * 180 / Math.PI;
      return { transform: `translate(${position.x}px, ${position.y}px) rotate(${angle}deg)`, opacity: 1 - (delayed ? index / 45 : 0) };
    });
    await this.animate(missile, frames, { duration: delayed ? 700 : 950, easing: 'linear', fill: 'forwards' });
    route.remove();
    missile.remove();
  }

  async play(generation) {
    while (this.queue.length && generation === this.generation) {
      const event = this.queue[0];
      const from = this.position(event.kind === 'redirect' ? event.from : event.player);
      const to = this.position(event.target);
      if (event.kind === 'launch' || event.kind === 'redirect') {
        if (from && to) await this.fly(from, to, event.kind === 'launch' && event.delayed);
        if (generation !== this.generation) return;
        if (!event.delayed) this.arrivals.set(event.flightId, event.target);
      } else if (event.kind === 'strike') {
        if (from && to && this.arrivals.get(event.flightId) !== event.target) await this.fly(from, to);
        if (generation !== this.generation) return;
        this.arrivals.delete(event.flightId);
        const impact = to && svg('circle', { cx: to.x, cy: to.y, r: 12, class: event.damage ? 'stellar-impact' : 'stellar-block' });
        if (impact) {
          this.find('#stellar-effects').append(impact);
          await this.animate(impact, [{ r: '12px', opacity: 1 }, { r: '85px', opacity: 0 }], { duration: 650 });
          impact.remove();
        }
      } else {
        const player = this.match?.players.find((entry) => entry.id === event.player);
        const art = this.nodes.get(player?.planet)?.querySelector('.planet-art');
        if (art) await this.animate(art, event.kind === 'elimination' || event.kind === 'forfeit'
          ? [{ filter: 'brightness(3)', scale: '1' }, { filter: 'brightness(.4)', scale: '.65' }]
          : [{ filter: 'brightness(2)' }, { filter: 'brightness(1)' }], { duration: 650 });
      }
      if (generation !== this.generation) return;
      this.queue.shift();
    }
  }
}
