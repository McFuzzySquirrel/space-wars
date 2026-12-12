import * as THREE from 'three';

const variants = [
  { key: 'tabletop', label: 'TABLETOP ORBIT', camera: [0, 12, 16], targetHeight: 0 },
  { key: 'hologram', label: 'HOLOGRAPHIC COMMAND', camera: [0, 19, .01], targetHeight: -1 },
  { key: 'atlas', label: 'STRATEGIC ATLAS', camera: [0, 9, 20], targetHeight: 0 },
];

const planets = [
  {
    name: 'Endor', owner: 'Ada', color: 0x84cc9d, position: [-5.8, -2.6], life: 4, defense: 2,
    locations: 5, ability: 'More room to build', lore: 'Five Build locations instead of four; printed Structure credit costs apply.',
    buildings: ['Pulse cannon', 'Deflector array'],
  },
  {
    name: 'Hermes', owner: 'Mira', color: 0xe9b57d, position: [1.1, -5.2], life: 4, defense: 0,
    locations: 4, ability: 'Even-turn Resource draw', lore: 'Draw one extra Resource/Power card at the start of every even-numbered own Turn.',
    buildings: ['Credit foundry', 'Survey array'],
  },
  {
    name: 'Arak', owner: 'Jasper', color: 0xe595aa, position: [5.5, 2.2], life: 3, defense: 1,
    locations: 4, ability: 'Defense-breaking chance', lore: 'Each weapon strike has a 40% chance to ignore one active Defense. Defensive Structures cost 150%.',
    buildings: ['Attack missile', 'Ablative plating'],
  },
  {
    name: 'Gem', owner: 'Sol', color: 0xafa3ef, position: [-1.4, 5.2], life: 4, defense: 0,
    locations: 4, ability: 'Lower Structure costs', lore: 'Structures cost 65%; reduce the normal Turn-start Space-credit draw by one, minimum zero.',
    buildings: ['Mine'],
  },
];

const panels = new Map([...document.querySelectorAll('[data-variant-panel]')]
  .map((panel) => [panel.dataset.variantPanel, panel]));
const selectedParam = new URL(location.href).searchParams.get('variant');
let variantIndex = Math.max(0, variants.findIndex((variant) => variant.key === selectedParam));
let selectedPlanet = planets[0];
let motionEnabled = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let missileProgress = 0;
let missileActive = false;
let resizeObserver;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x0b1720, .018);
const camera = new THREE.PerspectiveCamera(42, 1, .1, 100);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.setAttribute('aria-hidden', 'true');
renderer.domElement.setAttribute('role', 'presentation');

scene.add(new THREE.AmbientLight(0xb9d7e6, 1.35));
const sunLight = new THREE.PointLight(0xffd692, 90, 34, 1.7);
sunLight.position.set(0, 4, 0);
scene.add(sunLight);

const board = new THREE.Group();
scene.add(board);

const deck = new THREE.Mesh(
  new THREE.CircleGeometry(9.6, 96),
  new THREE.MeshStandardMaterial({ color: 0x10212d, roughness: .82, metalness: .18, side: THREE.DoubleSide }),
);
deck.rotation.x = -Math.PI / 2;
deck.position.y = -.48;
board.add(deck);

for (const [radius, color, opacity] of [[3.5, 0x79a6ba, .4], [6.4, 0x6a9aac, .32], [8.8, 0x8e9fbd, .24]]) {
  const orbit = new THREE.Mesh(
    new THREE.TorusGeometry(radius, .018, 5, 144),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity }),
  );
  orbit.rotation.x = Math.PI / 2;
  orbit.position.y = -.35;
  board.add(orbit);
}

for (let index = 0; index < 36; index++) {
  const angle = index * Math.PI * 2 / 36;
  const marker = new THREE.Mesh(
    new THREE.BoxGeometry(.045, .025, .24),
    new THREE.MeshBasicMaterial({ color: index % 3 === 0 ? 0x8cb5c2 : 0x496777, transparent: true, opacity: .7 }),
  );
  marker.position.set(Math.cos(angle) * 9.35, -.43, Math.sin(angle) * 9.35);
  marker.rotation.y = -angle;
  board.add(marker);
}

const sun = new THREE.Mesh(
  new THREE.SphereGeometry(1.12, 32, 24),
  new THREE.MeshBasicMaterial({ color: 0xffd997 }),
);
sun.position.set(0, .24, 0);
board.add(sun);

const corona = new THREE.Mesh(
  new THREE.TorusGeometry(1.42, .035, 8, 64),
  new THREE.MeshBasicMaterial({ color: 0xffcc79, transparent: true, opacity: .72 }),
);
corona.rotation.x = Math.PI / 2;
corona.position.y = .24;
board.add(corona);

const starPositions = [];
for (let index = 0; index < 380; index++) {
  const angle = index * 2.39996;
  const distance = 10.5 + (index % 23) * .73;
  starPositions.push(Math.cos(angle) * distance, ((index % 11) - 5) * .28, Math.sin(angle) * distance);
}
const starGeometry = new THREE.BufferGeometry();
starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({
  color: 0xd5e8f4, size: .055, transparent: true, opacity: .7, sizeAttenuation: true,
}));
scene.add(stars);

const planetMeshes = new Map();
const selectionRings = new Map();
const pickTargets = [];
const structureMaterial = new THREE.MeshStandardMaterial({ color: 0xd8d0b5, roughness: .54, metalness: .45 });

for (const planet of planets) {
  const group = new THREE.Group();
  group.position.set(planet.position[0], .25, planet.position[1]);
  board.add(group);

  const material = new THREE.MeshStandardMaterial({
    color: planet.color, roughness: .76, metalness: .08, emissive: planet.color, emissiveIntensity: .12,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(.83, 32, 24), material);
  group.add(mesh);
  mesh.userData.planetName = planet.name;
  pickTargets.push(mesh);
  planetMeshes.set(planet.name, { group, mesh });

  const surfaceBand = new THREE.Mesh(
    new THREE.TorusGeometry(.86, .026, 5, 48),
    new THREE.MeshBasicMaterial({ color: planet.color, transparent: true, opacity: .68 }),
  );
  surfaceBand.rotation.set(.85, .3, .22);
  group.add(surfaceBand);

  for (let site = 0; site < planet.buildings.length; site++) {
    const angle = -Math.PI / 2 + site * Math.PI * 2 / Math.max(planet.buildings.length, 2);
    const radius = site % 2 === 0 ? 1.14 : 1.33;
    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(.075, .13, .32 + (site % 3) * .1, 6),
      structureMaterial,
    );
    tower.position.set(Math.cos(angle) * radius, .07, Math.sin(angle) * radius);
    tower.rotation.z = .1;
    group.add(tower);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(.07, 8, 6),
      new THREE.MeshBasicMaterial({ color: planet.color }),
    );
    beacon.position.set(tower.position.x, .27 + (site % 3) * .1, tower.position.z);
    group.add(beacon);
  }

  const selection = new THREE.Mesh(
    new THREE.TorusGeometry(1.72, .026, 5, 64),
    new THREE.MeshBasicMaterial({ color: 0xffe0a1, transparent: true, opacity: .9 }),
  );
  selection.rotation.x = Math.PI / 2;
  selection.position.y = -.29;
  selection.visible = false;
  group.add(selection);
  selectionRings.set(planet.name, selection);

  const orbitRadius = Math.hypot(...planet.position);
  const orbit = new THREE.Mesh(
    new THREE.TorusGeometry(orbitRadius, .012, 4, 128),
    new THREE.MeshBasicMaterial({ color: planet.color, transparent: true, opacity: .23 }),
  );
  orbit.rotation.x = Math.PI / 2;
  orbit.position.y = -.31;
  board.add(orbit);
}

const hermes = new THREE.Vector3(planets[1].position[0], .38, planets[1].position[1]);
const arak = new THREE.Vector3(planets[2].position[0], .38, planets[2].position[1]);
const flightCurve = new THREE.QuadraticBezierCurve3(
  hermes,
  new THREE.Vector3(8.7, 1.5, -1.5),
  arak,
);
const flightPath = new THREE.Mesh(
  new THREE.TubeGeometry(flightCurve, 64, .022, 5, false),
  new THREE.MeshBasicMaterial({ color: 0xff9a84, transparent: true, opacity: .42 }),
);
board.add(flightPath);

const missile = new THREE.Mesh(
  new THREE.ConeGeometry(.12, .48, 8),
  new THREE.MeshBasicMaterial({ color: 0xffd2a0 }),
);
missile.visible = false;
board.add(missile);

let targetPosition = new THREE.Vector3(0, 0, 0);
const targetCameraPosition = new THREE.Vector3(...variants[variantIndex].camera);
const cameraFocus = targetPosition.clone();
let activeVariant = variants[variantIndex];
camera.position.copy(targetCameraPosition);
camera.lookAt(targetPosition);

const sceneHost = document.querySelector('[data-scene-slot]');
sceneHost?.append(renderer.domElement);
const fallback = document.querySelector('.scene-fallback');
if (fallback) fallback.remove();

function resizeScene() {
  const host = document.querySelector('[data-variant-panel].is-active [data-scene-slot]');
  if (!host) return;
  const { width, height } = host.getBoundingClientRect();
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function moveSceneToActivePanel() {
  const host = panels.get(activeVariant.key)?.querySelector('[data-scene-slot]');
  if (!host) return;
  host.append(renderer.domElement);
  resizeObserver?.disconnect();
  resizeObserver = new ResizeObserver(resizeScene);
  resizeObserver.observe(host);
  resizeScene();
}

function renderPlanetDetails() {
  for (const button of document.querySelectorAll('[data-world]')) {
    button.setAttribute('aria-pressed', String(button.dataset.world === selectedPlanet.name));
  }
  for (const status of document.querySelectorAll('[data-inspect-status]')) {
    status.textContent = `Inspecting ${selectedPlanet.name} · public telemetry`;
  }
  for (const [selector, value] of [
    ['[data-selected-name]', selectedPlanet.name],
    ['[data-selected-owner]', `${selectedPlanet.owner}'s world`],
    ['[data-selected-life]', String(selectedPlanet.life)],
    ['[data-selected-defense]', String(selectedPlanet.defense)],
    ['[data-selected-sites]', `${selectedPlanet.buildings.length} / ${selectedPlanet.locations}`],
    ['[data-selected-ability]', selectedPlanet.ability],
    ['[data-selected-lore]', selectedPlanet.lore],
  ]) {
    for (const element of document.querySelectorAll(selector)) element.textContent = value;
  }
  for (const list of document.querySelectorAll('[data-selected-buildings]')) {
    list.replaceChildren(...selectedPlanet.buildings.map((name, index) => {
      const item = document.createElement('li');
      const icon = document.createElement('i');
      icon.className = `structure-icon ${index % 2 ? 'shield-icon' : 'cannon-icon'}`;
      const label = document.createElement('span');
      label.append(document.createTextNode(name));
      const site = document.createElement('small');
      site.textContent = `Site ${String(index + 1).padStart(2, '0')} · installation`;
      label.append(site);
      item.append(icon, label);
      return item;
    }));
  }
  for (const list of document.querySelectorAll('[data-atlas-buildings]')) {
    list.replaceChildren(...selectedPlanet.buildings.map((name, index) => {
      const icon = document.createElement('i');
      icon.className = `structure-icon ${index % 2 ? 'shield-icon' : 'cannon-icon'}`;
      const label = document.createElement('span');
      label.textContent = name;
      return [icon, label];
    }).flat());
  }

  for (const [name, ring] of selectionRings) ring.visible = name === selectedPlanet.name;
  const planetPosition = planetMeshes.get(selectedPlanet.name).group.position;
  targetPosition.set(planetPosition.x, 0, planetPosition.z);
  targetCameraPosition.set(
    planetPosition.x + activeVariant.camera[0],
    activeVariant.camera[1],
    planetPosition.z + activeVariant.camera[2],
  );
}

function selectPlanet(name) {
  const next = planets.find((planet) => planet.name === name);
  if (!next) return;
  selectedPlanet = next;
  renderPlanetDetails();
}

function setVariant(index) {
  variantIndex = (index + variants.length) % variants.length;
  activeVariant = variants[variantIndex];
  document.body.dataset.variant = activeVariant.key;
  for (const [key, panel] of panels) {
    const active = key === activeVariant.key;
    panel.hidden = !active;
    panel.classList.toggle('is-active', active);
  }
  document.querySelector('#variant-label').textContent =
    `${String(variantIndex + 1).padStart(2, '0')} / 03 · ${activeVariant.label}`;
  const url = new URL(location.href);
  url.searchParams.set('variant', activeVariant.key);
  history.replaceState(null, '', url);

  camera.up.set(0, 1, 0);
  if (activeVariant.key === 'hologram') camera.up.set(0, 0, -1);
  targetCameraPosition.set(
    selectedPlanet.position[0] + activeVariant.camera[0],
    activeVariant.camera[1],
    selectedPlanet.position[1] + activeVariant.camera[2],
  );
  if (activeVariant.key === 'hologram') targetPosition.set(0, -1, 0);
  else targetPosition.set(selectedPlanet.position[0], 0, selectedPlanet.position[1]);
  moveSceneToActivePanel();
  renderPlanetDetails();
}

function previewShot() {
  if (!motionEnabled) {
    missileActive = false;
    missile.visible = false;
    for (const status of document.querySelectorAll('[data-event-status]')) {
      status.textContent = 'Motion is off; missile animation skipped. The flight path remains visible.';
    }
    return;
  }
  missileProgress = 0;
  missileActive = true;
  missile.visible = true;
  for (const status of document.querySelectorAll('[data-event-status]')) {
    status.textContent = 'Missile preview: Hermes to Arak · no game state changed';
  }
}

document.querySelectorAll('[data-world]').forEach((button) => {
  button.addEventListener('click', () => selectPlanet(button.dataset.world));
});
document.querySelectorAll('[data-preview-shot]').forEach((button) => button.addEventListener('click', previewShot));
document.querySelectorAll('[data-step]').forEach((button) => {
  button.addEventListener('click', () => setVariant(variantIndex + Number(button.dataset.step)));
});
const motionToggle = document.querySelector('#motion-toggle');
motionToggle.textContent = motionEnabled ? 'Motion: On' : 'Motion: Off';
motionToggle.setAttribute('aria-pressed', String(!motionEnabled));
motionToggle.addEventListener('click', (event) => {
  motionEnabled = !motionEnabled;
  const button = event.currentTarget;
  button.setAttribute('aria-pressed', String(!motionEnabled));
  button.textContent = motionEnabled ? 'Motion: On' : 'Motion: Off';
  if (!motionEnabled && missileActive) {
    missileActive = false;
    missile.visible = false;
    for (const status of document.querySelectorAll('[data-event-status]')) {
      status.textContent = 'Motion is off; missile animation skipped. The flight path remains visible.';
    }
  }
});

document.addEventListener('keydown', (event) => {
  const target = event.target;
  if (target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    setVariant(variantIndex - 1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    setVariant(variantIndex + 1);
  }
});

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
renderer.domElement.addEventListener('pointerup', (event) => {
  const bounds = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
  pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(pickTargets, false)[0];
  if (hit) selectPlanet(hit.object.userData.planetName);
});
renderer.domElement.addEventListener('pointermove', (event) => {
  const bounds = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
  pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  renderer.domElement.style.cursor = raycaster.intersectObjects(pickTargets, false).length ? 'pointer' : 'grab';
});

setVariant(variantIndex);

let previousTime = 0;
function animate(time) {
  requestAnimationFrame(animate);
  const delta = Math.min((time - previousTime) / 1000, .05);
  previousTime = time;
  if (motionEnabled) {
    for (const planet of planets) {
      const entry = planetMeshes.get(planet.name);
      entry.mesh.rotation.y += delta * .11;
      entry.group.rotation.y += delta * .018;
    }
    if (missileActive) {
      missileProgress += delta / 2.1;
      const progress = Math.min(missileProgress, 1);
      missile.position.copy(flightCurve.getPoint(progress));
      const direction = flightCurve.getTangent(progress).normalize();
      missile.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
      if (missileProgress >= 1) {
        missileActive = false;
        missile.visible = false;
        for (const status of document.querySelectorAll('[data-event-status]')) {
          status.textContent = 'Missile preview complete · no game state changed';
        }
      }
    }
  }
  if (motionEnabled) {
    camera.position.lerp(targetCameraPosition, .035);
    cameraFocus.lerp(targetPosition, .045);
  } else {
    camera.position.copy(targetCameraPosition);
    cameraFocus.copy(targetPosition);
  }
  camera.lookAt(cameraFocus);
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
