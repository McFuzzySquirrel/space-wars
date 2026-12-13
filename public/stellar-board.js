import * as THREE from '/vendor/three.module.js';
import { getStellarWorlds, stellarWorlds as worlds } from './stellar-board-state.js';

export { getStellarWorlds } from './stellar-board-state.js';

function random(seed) {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function planetTexture(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (name === 'Endor') {
    const ocean = context.createLinearGradient(0, 0, 0, canvas.height);
    ocean.addColorStop(0, '#214e59');
    ocean.addColorStop(.5, '#183d4b');
    ocean.addColorStop(1, '#29535a');
    context.fillStyle = ocean;
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < 17; index++) {
      context.beginPath();
      context.ellipse(
        24 + random(index + 1) * 464, 12 + random(index + 21) * 232,
        18 + random(index + 41) * 48, 9 + random(index + 61) * 21,
        random(index + 81) * Math.PI, 0, Math.PI * 2,
      );
      context.fillStyle = ['#497a53', '#639362', '#88a76a'][index % 3];
      context.fill();
    }
    context.strokeStyle = '#d7e3c344';
    context.lineWidth = 3;
    for (let index = 0; index < 7; index++) {
      const y = 18 + index * 36;
      context.beginPath();
      context.moveTo(6, y);
      context.bezierCurveTo(120, y - 18, 245, y + 18, 506, y - 2);
      context.stroke();
    }
  } else if (name === 'Hermes') {
    ['#d19a61', '#b97a4e', '#e3b576', '#aa6d4d', '#d89b5d', '#c17d51'].forEach((color, index) => {
      const y = index * 44;
      context.beginPath();
      context.moveTo(0, y);
      context.bezierCurveTo(130, y + 20, 310, y - 14, canvas.width, y + 6);
      context.lineTo(canvas.width, y + 48);
      context.bezierCurveTo(320, y + 35, 130, y + 57, 0, y + 43);
      context.closePath();
      context.fillStyle = color;
      context.fill();
    });
  } else if (name === 'Arak') {
    const crust = context.createLinearGradient(0, 0, canvas.width, canvas.height);
    crust.addColorStop(0, '#713b4d');
    crust.addColorStop(.52, '#4a2939');
    crust.addColorStop(1, '#8a4b55');
    context.fillStyle = crust;
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < 19; index++) {
      const x = 14 + random(index + 5) * 484;
      const y = 8 + random(index + 35) * 240;
      const radius = 4 + random(index + 65) * 12;
      context.beginPath();
      context.ellipse(x, y, radius * 1.25, radius * .72, random(index + 95), 0, Math.PI * 2);
      context.fillStyle = '#321e30aa';
      context.fill();
      context.beginPath();
      context.ellipse(x - 2, y - 2, radius * .72, radius * .4, random(index + 125), Math.PI, Math.PI * 2);
      context.strokeStyle = '#ef9b7377';
      context.lineWidth = 2;
      context.stroke();
    }
    context.strokeStyle = '#f18c6388';
    context.lineWidth = 2;
    for (let index = 0; index < 8; index++) {
      const x = 12 + index * 68;
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x + 19, 52);
      context.lineTo(x - 8, 100);
      context.lineTo(x + 14, 162);
      context.lineTo(x - 6, 256);
      context.stroke();
    }
  } else {
    const facets = ['#8878c7', '#7060ae', '#a69bdc', '#574c91', '#c1b6e6', '#786db5'];
    const cellWidth = 48;
    const cellHeight = 32;
    for (let row = 0; row < Math.ceil(canvas.height / cellHeight); row++) {
      for (let column = 0; column < Math.ceil(canvas.width / cellWidth); column++) {
        const x = column * cellWidth;
        const y = row * cellHeight;
        context.fillStyle = facets[Math.floor(random(row * 73 + column * 3) * facets.length)];
        context.beginPath();
        if (random(row * 41 + column) > .5) {
          context.moveTo(x, y);
          context.lineTo(x + cellWidth, y);
          context.lineTo(x + cellWidth, y + cellHeight);
        } else {
          context.moveTo(x, y);
          context.lineTo(x + cellWidth, y + cellHeight);
          context.lineTo(x, y + cellHeight);
        }
        context.closePath();
        context.fill();
        context.strokeStyle = '#d9d1ff44';
        context.stroke();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function solarTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  const surface = context.createLinearGradient(0, 0, 0, canvas.height);
  surface.addColorStop(0, '#f0802c');
  surface.addColorStop(.25, '#ffb941');
  surface.addColorStop(.5, '#ffd568');
  surface.addColorStop(.78, '#fba238');
  surface.addColorStop(1, '#d95827');
  context.fillStyle = surface;
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (let index = 0; index < 800; index++) {
    const x = random(index + 1) * canvas.width;
    const y = random(index + 1601) * canvas.height;
    const radius = 1 + random(index + 3201) * 3;
    context.beginPath();
    context.ellipse(x, y, radius * 1.8, radius, random(index + 4801), 0, Math.PI * 2);
    context.fillStyle = index % 3 ? '#fff1aa4f' : '#c9471e55';
    context.fill();
  }
  for (let index = 0; index < 6; index++) {
    const x = 35 + random(index + 7001) * 440;
    const y = 20 + random(index + 7101) * 210;
    const radius = 7 + random(index + 7201) * 12;
    const spot = context.createRadialGradient(x, y, 1, x, y, radius);
    spot.addColorStop(0, '#7b2c1cdd');
    spot.addColorStop(.5, '#bd482477');
    spot.addColorStop(1, '#ffb14500');
    context.fillStyle = spot;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function material(color, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: .55, metalness: .32, ...options });
}

function disposeObject(object) {
  object.traverse((child) => {
    child.geometry?.dispose();
    if (Array.isArray(child.material)) child.material.forEach((value) => value.dispose());
    else child.material?.dispose();
  });
}

function structureMarker(name, color) {
  const marker = new THREE.Group();
  marker.add(new THREE.Mesh(new THREE.CylinderGeometry(.13, .18, .1, 8), material(0x39464b)));
  const type = name.toLowerCase();
  const accent = material(color, { roughness: .4, metalness: .45 });
  if (type.includes('cannon')) {
    const mount = new THREE.Mesh(new THREE.CylinderGeometry(.09, .11, .13, 8), accent);
    mount.position.y = .1;
    marker.add(mount);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.035, .045, .28, 8), accent);
    barrel.position.set(0, .28, -.02);
    barrel.rotation.x = -.35;
    marker.add(barrel);
  } else if (type.includes('missile')) {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(.055, .055, .23, 8), accent);
    body.position.y = .2;
    marker.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(.06, .13, 8), accent);
    nose.position.y = .38;
    marker.add(nose);
  } else if (type.includes('deflector') || type.includes('plating')) {
    const shield = new THREE.Mesh(new THREE.SphereGeometry(.18, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), accent);
    shield.position.y = .1;
    marker.add(shield);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(.17, .018, 5, 16), material(0xbde9ff));
    ring.position.y = .1;
    marker.add(ring);
  } else if (type.includes('survey')) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(.025, .04, .25, 6), accent);
    mast.position.y = .16;
    marker.add(mast);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), accent);
    dish.position.set(0, .3, -.04);
    dish.rotation.x = -.5;
    marker.add(dish);
  } else if (type.includes('mine')) {
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(.15, 0), accent);
    crystal.position.y = .19;
    marker.add(crystal);
  } else {
    const factory = new THREE.Mesh(new THREE.BoxGeometry(.2, .22, .2), accent);
    factory.position.y = .16;
    marker.add(factory);
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(.035, .045, .15, 6), material(0x60757b));
    stack.position.set(.05, .34, -.03);
    marker.add(stack);
  }
  return marker;
}

export class StellarBoard {
  constructor(root, { onSelect, overview = false } = {}) {
    this.root = root;
    this.onSelect = onSelect;
    this.overview = overview;
    this.sceneHost = root.querySelector('[data-board-scene]');
    this.worldList = root.querySelector('[data-board-worlds]');
    this.status = root.querySelector('[data-board-status]');
    this.buttons = new Map();
    this.meshes = new Map();
    this.effects = [];
    this.pendingFlights = new Map();
    this.selected = 'Endor';
    this.manualSelection = false;
    this.worldStates = getStellarWorlds(undefined, []);
    this.zoom = 1;
    this.pan = new THREE.Vector3();
    this.motion = true;
    this.media = matchMedia('(prefers-reduced-motion: reduce)');
    this.media.addEventListener('change', () => {
      if (this.media.matches) this.clearEffects();
    });

    for (const world of worlds) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'stellar-board-world';
      button.setAttribute('aria-pressed', 'false');
      const name = document.createElement('strong');
      const summary = document.createElement('span');
      const turn = document.createElement('small');
      button.append(name, summary, turn);
      button.addEventListener('click', () => this.selectPlanet(world.name));
      this.worldList.append(button);
      this.buttons.set(world.name, { button, name, summary, turn });
    }

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x0b1720, .018);
    this.camera = new THREE.PerspectiveCamera(42, 1, .1, 100);
    this.camera.position.set(0, 16, 24);
    this.targetPosition = new THREE.Vector3();
    this.cameraFocus = new THREE.Vector3();
    this.targetCameraPosition = new THREE.Vector3(0, 16, 24);
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch (error) {
      this.root.classList.add('is-unavailable');
      this.errorMessage = `3D board unavailable: ${error.message}. Use the battlefield controls below.`;
      this.status.textContent = this.errorMessage;
      console.error('Could not initialize the Three.js battlefield board:', error);
      return;
    }

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.renderer.domElement.setAttribute('role', 'presentation');
    this.sceneHost.append(this.renderer.domElement);
    this.root.classList.add('is-ready');

    this.scene.add(new THREE.AmbientLight(0xb9d7e6, 1.35));
    const sunLight = new THREE.PointLight(0xffd692, 90, 34, 1.7);
    sunLight.position.set(0, 4, 0);
    this.scene.add(sunLight);

    this.board = new THREE.Group();
    this.scene.add(this.board);
    this.createSolarSystem();
    this.createWorlds();
    this.createControls();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.sceneHost);
    this.visibilityHandler = () => {
      if (document.hidden) this.clearEffects();
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
    this.animate = this.animate.bind(this);
    this.frame = requestAnimationFrame(this.animate);
  }

  createSolarSystem() {
    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(1.12, 40, 28),
      new THREE.MeshBasicMaterial({ map: solarTexture(), toneMapped: false }),
    );
    this.board.add(sun);
    this.sun = sun;
    const corona = new THREE.Mesh(
      new THREE.SphereGeometry(1.3, 32, 24),
      new THREE.MeshBasicMaterial({
        color: 0xffa33b, transparent: true, opacity: .13,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }),
    );
    this.board.add(corona);

    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 64;
    glowCanvas.height = 64;
    const context = glowCanvas.getContext('2d');
    const glow = context.createRadialGradient(32, 32, 3, 32, 32, 32);
    glow.addColorStop(0, '#fff0adbb');
    glow.addColorStop(.3, '#ffd2647a');
    glow.addColorStop(1, '#ff7b1800');
    context.fillStyle = glow;
    context.fillRect(0, 0, 64, 64);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(glowCanvas), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    sprite.scale.set(5, 5, 1);
    this.scene.add(sprite);

    for (const world of worlds) {
      const radius = Math.hypot(...world.position);
      const orbit = new THREE.Mesh(
        new THREE.TorusGeometry(radius, .012, 4, 112),
        new THREE.MeshBasicMaterial({ color: world.color, transparent: true, opacity: .2 }),
      );
      orbit.rotation.x = Math.PI / 2;
      orbit.position.y = -.34;
      this.board.add(orbit);
    }

    const starPositions = [];
    for (let index = 0; index < 260; index++) {
      const angle = index * 2.39996;
      const distance = 10.5 + (index % 23) * .73;
      starPositions.push(Math.cos(angle) * distance, ((index % 11) - 5) * .28, Math.sin(angle) * distance);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    this.scene.add(new THREE.Points(starGeometry, new THREE.PointsMaterial({
      color: 0xd5e8f4, size: .055, transparent: true, opacity: .7,
    })));
  }

  createWorlds() {
    for (const world of worlds) {
      const group = new THREE.Group();
      group.position.set(world.position[0], .25, world.position[1]);
      this.board.add(group);

      const texture = planetTexture(world.name);
      const planet = new THREE.Mesh(
        new THREE.SphereGeometry(.83, 40, 28),
        new THREE.MeshStandardMaterial({
          color: 0xffffff, map: texture, roughness: .82, metalness: .025,
          emissive: world.color, emissiveIntensity: .055,
        }),
      );
      planet.userData.planetName = world.name;
      group.add(planet);
      const clouds = world.name === 'Endor' ? new THREE.Mesh(
        new THREE.SphereGeometry(.849, 36, 24),
        new THREE.MeshStandardMaterial({
          color: 0xd8f4df, transparent: true, opacity: .17, roughness: 1, depthWrite: false,
        }),
      ) : null;
      if (clouds) group.add(clouds);

      if (world.name === 'Hermes') {
        const rings = new THREE.Mesh(
          new THREE.RingGeometry(1.02, 1.42, 64),
          new THREE.MeshStandardMaterial({
            color: 0xe1b779, roughness: .7, metalness: .16, transparent: true,
            opacity: .7, side: THREE.DoubleSide,
          }),
        );
        rings.rotation.set(Math.PI / 2 + .22, 0, .13);
        rings.position.y = .02;
        group.add(rings);
      }
      if (world.name === 'Gem') {
        planet.add(new THREE.Mesh(
          new THREE.SphereGeometry(.847, 12, 8),
          new THREE.MeshBasicMaterial({ color: 0xd9d2ff, wireframe: true, transparent: true, opacity: .2 }),
        ));
      }

      const selection = new THREE.Mesh(
        new THREE.TorusGeometry(1.72, .026, 5, 64),
        new THREE.MeshBasicMaterial({ color: 0xffe0a1, transparent: true, opacity: .9 }),
      );
      selection.rotation.x = Math.PI / 2;
      selection.position.y = -.29;
      selection.visible = false;
      group.add(selection);

      const structures = new THREE.Group();
      group.add(structures);
      const shield = new THREE.Mesh(
        new THREE.SphereGeometry(.96, 24, 16),
        new THREE.MeshBasicMaterial({
          color: 0x83d8ff, transparent: true, opacity: .14,
          wireframe: true, depthWrite: false,
        }),
      );
      shield.visible = false;
      group.add(shield);
      this.meshes.set(world.name, { group, planet, clouds, selection, structures, shield });
    }
  }

  createControls() {
    this.root.addEventListener('click', (event) => {
      const button = event.target.closest('[data-board-action]');
      if (!button) return;
      if (button.dataset.boardAction === 'zoom-in') this.zoomBy(.82);
      if (button.dataset.boardAction === 'zoom-out') this.zoomBy(1.22);
      if (button.dataset.boardAction === 'reset') this.resetView();
    });
    const canvas = this.renderer.domElement;
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pickTargets = [...this.meshes.values()].map(({ planet }) => planet);
    this.pointerStart = null;
    this.isPanning = false;
    this.setPointerRay = (event) => {
      const bounds = canvas.getBoundingClientRect();
      this.pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
      this.pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
    };
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      this.pointerStart = {
        id: event.pointerId, x: event.clientX, y: event.clientY,
        lastX: event.clientX, lastY: event.clientY,
      };
      this.isPanning = false;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (this.pointerStart?.id === event.pointerId) {
        if (Math.hypot(event.clientX - this.pointerStart.x, event.clientY - this.pointerStart.y) > 4) {
          this.isPanning = true;
        }
        if (this.isPanning) {
          this.panBy(event.clientX - this.pointerStart.lastX, event.clientY - this.pointerStart.lastY);
          canvas.style.cursor = 'grabbing';
        }
        this.pointerStart.lastX = event.clientX;
        this.pointerStart.lastY = event.clientY;
        return;
      }
      this.setPointerRay(event);
      canvas.style.cursor = this.raycaster.intersectObjects(this.pickTargets, false).length ? 'pointer' : 'grab';
    });
    canvas.addEventListener('pointerup', (event) => {
      if (this.pointerStart?.id !== event.pointerId) return;
      if (!this.isPanning) {
        this.setPointerRay(event);
        const hit = this.raycaster.intersectObjects(this.pickTargets, false)[0];
        if (hit) this.selectPlanet(hit.object.userData.planetName);
      }
      this.pointerStart = null;
      this.isPanning = false;
      canvas.style.cursor = 'grab';
    });
    canvas.addEventListener('pointercancel', () => {
      this.pointerStart = null;
      this.isPanning = false;
      canvas.style.cursor = 'grab';
    });
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.zoomBy(Math.exp(event.deltaY * .001));
    }, { passive: false });
  }

  resize() {
    const { width, height } = this.sceneHost.getBoundingClientRect();
    if (!width || !height) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.updateTargets();
    this.updateLabels();
  }

  updateTargets() {
    const world = worlds.find((entry) => entry.name === this.selected) || worlds[0];
    if (this.overview) this.targetPosition.set(0, 0, 2).add(this.pan);
    else this.targetPosition.set(world.position[0], 0, world.position[1]).add(this.pan);
    const fitScale = Math.max(1, 1.2 / this.camera.aspect);
    this.targetCameraPosition.set(0, 16, 24).multiplyScalar(this.zoom * fitScale).add(this.targetPosition);
  }

  updateLabels() {
    if (!this.renderer) return;
    const bounds = this.sceneHost.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    for (const world of worlds) {
      const label = this.buttons.get(world.name).button;
      const position = new THREE.Vector3(world.position[0], .9, world.position[1]).project(this.camera);
      label.hidden = position.z <= -1 || position.z >= 1;
      if (label.hidden) continue;
      const x = (position.x + 1) * bounds.width / 2;
      const y = (1 - position.y) * bounds.height / 2;
      const minX = Math.min(label.offsetWidth / 2 + 4, bounds.width / 2);
      const maxX = Math.max(minX, bounds.width - label.offsetWidth / 2 - 4);
      const minY = Math.min(label.offsetHeight / 2 + 4, bounds.height / 2);
      const maxY = Math.max(minY, bounds.height - label.offsetHeight / 2 - 4);
      label.style.left = `${THREE.MathUtils.clamp(x, minX, maxX)}px`;
      label.style.top = `${THREE.MathUtils.clamp(y - label.offsetHeight / 2 - 18, minY, maxY)}px`;
    }
  }

  updateReadout() {
    const world = this.worldStates.find((entry) => entry.name === this.selected);
    if (!world) return;
    const details = world.life === null
      ? `${world.name} · ${world.owner}`
      : `${world.name} · ${world.owner} · ${world.life} life · ${world.defense} defense`;
    const structures = world.sites.flatMap(({ structure, covered }, index) => structure
      ? [`Site ${index + 1}: ${covered ? `${structure} protecting ${covered}` : structure}`] : []).join(', ');
    const status = world.status !== 'Waiting' && world.status !== 'Unclaimed' ? ` · ${world.status}` : '';
    const text = `${this.errorMessage ? `${this.errorMessage} ` : ''}${details}${structures ? ` · ${structures}` : ''}${status}`;
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  selectPlanet(name, notify = true) {
    this.selected = name;
    this.manualSelection = true;
    for (const world of worlds) {
      const mesh = this.meshes.get(world.name);
      if (mesh) mesh.selection.visible = world.name === name;
      this.buttons.get(world.name).button.setAttribute('aria-pressed', String(world.name === name));
    }
    this.updateTargets();
    this.updateReadout();
    if (notify) this.onSelect?.(name);
  }

  render(match, seats) {
    if (!match) {
      this.status.textContent = 'Waiting for a Match.';
      return;
    }
    const own = match.players.find((player) => player.id === match.viewerId);
    if (this.matchIdentity !== match.order.join(',')) {
      this.matchIdentity = match.order.join(',');
      this.manualSelection = false;
      this.selected = own?.planet || match.players.find((player) => player.id === match.currentTurn)?.planet || 'Endor';
    } else if (!this.manualSelection && own?.planet) {
      this.selected = own.planet;
    }
    this.worldStates = getStellarWorlds(match, seats);
    for (const world of this.worldStates) {
      const entry = this.buttons.get(world.name);
      entry.name.textContent = world.name;
      entry.summary.textContent = world.life === null ? world.owner : `${world.owner} · ${world.life} life`;
      entry.turn.textContent = world.status === 'Waiting' || world.status === 'Unclaimed' ? '' : world.status;
      entry.button.classList.toggle('is-current', world.status === 'Current Turn' || world.status === 'Choosing a Planet');
      const sites = world.sites.flatMap(({ structure, covered }, index) => structure
        ? [`site ${index + 1}: ${covered ? `${structure} protecting ${covered}` : structure}`] : []);
      entry.button.setAttribute('aria-label',
        `${world.name}, ${world.owner}${world.life === null ? '' : `, ${world.life} life, ${world.defense} defense`}${sites.length ? `, ${sites.join(', ')}` : ''}${world.status === 'Waiting' || world.status === 'Unclaimed' ? '' : `, ${world.status}`}. Inspect planet.`);
      entry.button.setAttribute('aria-pressed', String(world.name === this.selected));
      const mesh = this.meshes.get(world.name);
      if (!mesh) continue;
      mesh.selection.visible = world.name === this.selected;
      mesh.shield.visible = world.protected;
      mesh.planet.material.emissiveIntensity = world.status === 'Current Turn' ? .2 : .055;
      const structureKey = JSON.stringify(world.sites);
      if (mesh.structureKey !== structureKey) {
        for (const child of mesh.structures.children) {
          child.traverse((object) => {
            object.geometry?.dispose();
            if (Array.isArray(object.material)) object.material.forEach((value) => value.dispose());
            else object.material?.dispose();
          });
        }
        mesh.structures.clear();
        world.sites.forEach(({ structure, covered }, index) => {
          if (!structure) return;
          const angle = -Math.PI / 2 + index * Math.PI * 2 / Math.max(world.sites.length, 2);
          const radius = index % 2 === 0 ? 1.14 : 1.33;
          const marker = structureMarker(covered || structure, worlds.find((entry) => entry.name === world.name).color);
          if (covered) {
            const dome = new THREE.Mesh(
              new THREE.SphereGeometry(.4, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
              new THREE.MeshBasicMaterial({ color: 0x86dfff, transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false }),
            );
            dome.position.y = .08;
            marker.add(dome);
          }
          marker.position.set(Math.cos(angle) * radius, .07, Math.sin(angle) * radius);
          mesh.structures.add(marker);
        });
        mesh.structureKey = structureKey;
      }
    }
    if (!this.renderer) {
      this.updateReadout();
      return;
    }
    this.updateTargets();
    this.updateReadout();
    this.updateLabels();
    this.updateFlights(match);
  }

  zoomBy(factor) {
    this.zoom = THREE.MathUtils.clamp(this.zoom * factor, .55, 2.2);
    this.updateTargets();
    this.updateZoomReadout();
  }

  updateZoomReadout() {
    const output = this.root.querySelector('[data-board-zoom-level]');
    if (output) output.textContent = `${Math.round(100 / this.zoom)}%`;
  }

  panBy(deltaX, deltaY) {
    this.camera.updateMatrixWorld(true);
    const scale = this.camera.position.distanceTo(this.cameraFocus) / Math.max(this.renderer.domElement.clientHeight, 1);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const screenUp = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    right.y = 0;
    screenUp.y = 0;
    if (!right.lengthSq() || !screenUp.lengthSq()) return;
    this.pan.add(right.normalize().multiplyScalar(-deltaX * scale)
      .add(screenUp.normalize().multiplyScalar(deltaY * scale)));
    this.updateTargets();
  }

  resetView() {
    this.pan.set(0, 0, 0);
    this.zoom = 1;
    this.updateTargets();
    this.updateZoomReadout();
  }

  setMotion(enabled) {
    this.motion = enabled;
    if (!enabled || this.media.matches) this.clearEffects();
  }

  playEvent(event, match) {
    if (!this.renderer || this.media.matches || !this.motion || document.hidden ||
        !['launch', 'redirect', 'strike', 'build', 'power'].includes(event.kind) ||
        !this.sceneHost.getBoundingClientRect().width) return;
    if (['strike', 'build', 'power'].includes(event.kind)) {
      const id = event.kind === 'strike' ? event.target : event.player;
      const planet = match.players.find((player) => player.id === id)?.planet;
      const world = worlds.find((entry) => entry.name === planet);
      if (!world) return;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.05, .055, 6, 48),
        new THREE.MeshBasicMaterial({
          color: event.kind === 'strike' ? 0xff956c : event.kind === 'power' ? 0xcbb4ff : 0xb5f3c2,
          transparent: true, opacity: .85, depthWrite: false,
        }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(world.position[0], .3, world.position[1]);
      this.board.add(ring);
      this.effects.push({ missile: ring, pulse: true, startedAt: performance.now(), duration: 700 });
      return;
    }
    const fromId = event.kind === 'launch' ? event.player : event.from;
    const fromPlanet = match.players.find((player) => player.id === fromId)?.planet;
    const toPlanet = match.players.find((player) => player.id === event.target)?.planet;
    const from = worlds.find((world) => world.name === fromPlanet);
    const to = worlds.find((world) => world.name === toPlanet);
    if (!from || !to) return;
    const start = new THREE.Vector3(from.position[0], .65, from.position[1]);
    const end = new THREE.Vector3(to.position[0], .65, to.position[1]);
    const control = start.clone().add(end).multiplyScalar(.5);
    control.y += 4;
    const curve = new THREE.QuadraticBezierCurve3(start, control, end);
    const missile = this.createMissile();
    this.board.add(missile);
    this.effects.push({ curve, missile, startedAt: performance.now(), duration: 1800 });
  }

  createMissile() {
    const missile = new THREE.Group();
    missile.add(new THREE.Mesh(new THREE.CylinderGeometry(.055, .055, .28, 8), material(0xcbd6dc)));
    const nose = new THREE.Mesh(new THREE.ConeGeometry(.07, .16, 8), material(0xd96f55));
    nose.position.y = .22;
    missile.add(nose);
    for (let index = 0; index < 4; index++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(.015, .12, .12), material(0xd96f55));
      fin.position.y = -.1;
      fin.rotation.y = index * Math.PI / 2;
      missile.add(fin);
    }
    const exhaust = new THREE.Mesh(
      new THREE.ConeGeometry(.04, .12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffa145, transparent: true, opacity: .8 }),
    );
    exhaust.rotation.z = Math.PI;
    exhaust.position.y = -.2;
    missile.add(exhaust);
    return missile;
  }

  updateFlights(match) {
    const visible = new Set();
    for (const flight of match.flights || []) {
      const key = String(flight.id);
      const fromPlanet = match.players.find((player) => player.id === flight.player)?.planet;
      const toPlanet = match.players.find((player) => player.id === flight.target)?.planet;
      const from = worlds.find((world) => world.name === fromPlanet);
      const to = worlds.find((world) => world.name === toPlanet);
      if (!from || !to) continue;
      visible.add(key);
      const signature = `${from.name}:${to.name}`;
      let visual = this.pendingFlights.get(key);
      if (visual && visual.signature !== signature) {
        this.board.remove(visual.line, visual.missile);
        disposeObject(visual.line);
        disposeObject(visual.missile);
        this.pendingFlights.delete(key);
        visual = undefined;
      }
      if (!visual) {
        const start = new THREE.Vector3(from.position[0], .65, from.position[1]);
        const end = new THREE.Vector3(to.position[0], .65, to.position[1]);
        const control = start.clone().add(end).multiplyScalar(.5);
        control.y += 4;
        const curve = new THREE.QuadraticBezierCurve3(start, control, end);
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)),
          new THREE.LineDashedMaterial({
            color: 0xffc878, dashSize: .16, gapSize: .12, transparent: true, opacity: .68,
          }),
        );
        line.computeLineDistances();
        const missile = this.createMissile();
        missile.position.copy(curve.getPoint(.5));
        const direction = curve.getTangent(.5).normalize();
        missile.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
        this.board.add(line, missile);
        visual = { signature, line, missile };
        this.pendingFlights.set(key, visual);
      }
    }
    for (const [key, visual] of this.pendingFlights) {
      if (visible.has(key)) continue;
      this.board.remove(visual.line, visual.missile);
      disposeObject(visual.line);
      disposeObject(visual.missile);
      this.pendingFlights.delete(key);
    }
  }

  clearEffects() {
    for (const effect of this.effects) {
      this.board?.remove(effect.missile);
      disposeObject(effect.missile);
    }
    this.effects = [];
  }

  animate(time) {
    this.frame = requestAnimationFrame(this.animate);
    if (!this.renderer || document.hidden) return;
    const bounds = this.sceneHost.getBoundingClientRect();
    if (!bounds.width || !bounds.height) {
      this.previousTime = time;
      return;
    }
    const delta = Math.min((time - (this.previousTime || time)) / 1000, .05);
    this.previousTime = time;
    const animationsEnabled = this.motion && !this.media.matches &&
      !document.documentElement.classList.contains('no-motion');
    if (animationsEnabled) {
      this.sun.rotation.y += delta * .05;
      for (const world of worlds) {
        const mesh = this.meshes.get(world.name);
        mesh.planet.rotation.y += delta * world.spin;
        if (mesh.clouds) mesh.clouds.rotation.y -= delta * .02;
      }
      for (const effect of [...this.effects]) {
        const progress = Math.min((time - effect.startedAt) / effect.duration, 1);
        if (effect.pulse) {
          effect.missile.scale.setScalar(1 + progress * .7);
          effect.missile.material.opacity = .85 * (1 - progress);
        } else {
          effect.missile.position.copy(effect.curve.getPoint(progress));
          const direction = effect.curve.getTangent(progress).normalize();
          effect.missile.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
        }
        if (progress >= 1) {
          this.effects.splice(this.effects.indexOf(effect), 1);
          this.board.remove(effect.missile);
          disposeObject(effect.missile);
        }
      }
    } else {
      this.previousTime = time;
    }
    this.camera.position.lerp(this.targetCameraPosition, animationsEnabled ? .035 : 1);
    this.cameraFocus.lerp(this.targetPosition, animationsEnabled ? .045 : 1);
    this.camera.lookAt(this.cameraFocus);
    this.updateLabels();
    this.renderer.render(this.scene, this.camera);
  }
}
