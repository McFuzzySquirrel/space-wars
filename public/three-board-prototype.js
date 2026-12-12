import * as THREE from 'three';

const variants = [
  { key: 'tabletop', label: 'TABLETOP ORBIT', camera: [0, 16, 24] },
  { key: 'hologram', label: 'HOLOGRAPHIC COMMAND', camera: [0, 27, .01] },
  { key: 'atlas', label: 'STRATEGIC ATLAS', camera: [0, 14, 24] },
];

const planets = [
  {
    name: 'Endor', owner: 'Ada', color: 0x84cc9d, position: [-6.1, -3.4], life: 4, defense: 2,
    spin: .09,
    locations: 5, ability: 'More room to build', lore: 'Five Build locations instead of four; printed Structure credit costs apply.',
    buildings: ['Pulse cannon', 'Deflector array'],
  },
  {
    name: 'Hermes', owner: 'Mira', color: 0xe9b57d, position: [1, -5], life: 4, defense: 0,
    spin: .064,
    locations: 4, ability: 'Even-turn Resource draw', lore: 'Draw one extra Resource/Power card at the start of every even-numbered own Turn.',
    buildings: ['Credit foundry', 'Survey array'],
  },
  {
    name: 'Arak', owner: 'Jasper', color: 0xe595aa, position: [8.6, 2.4], life: 3, defense: 1,
    spin: .12,
    locations: 4, ability: 'Defense-breaking chance', lore: 'Each weapon strike has a 40% chance to ignore one active Defense. Defensive Structures cost 150%.',
    buildings: ['Attack missile', 'Ablative plating'],
  },
  {
    name: 'Gem', owner: 'Sol', color: 0xafa3ef, position: [-3.6, 10.1], life: 4, defense: 0,
    spin: .052,
    locations: 4, ability: 'Lower Structure costs', lore: 'Structures cost 65%; reduce the normal Turn-start Space-credit draw by one, minimum zero.',
    buildings: ['Mine'],
  },
];

const structureIconPaths = {
  'Pulse cannon': ['M4 18h16', 'M7 18v-3h10v3', 'M11 15V6h2v9', 'M9 8l3-3 3 3'],
  'Deflector array': ['M12 3 20 6v5c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6l8-3Z', 'm8 12 2.5 2.5L16 9'],
  'Credit foundry': ['M4 20V10l5 3V9l5 4V6h5v14H4Z', 'M16 9h1', 'M7 17h2', 'M12 17h2'],
  'Survey array': ['M12 12 5 5', 'M12 12l8-2', 'M12 12l-2 8', 'M4 4l3-1 1 3', 'M18 7l3 2-3 2', 'M8 18l2 3 2-3', 'M12 12h.01'],
  'Attack missile': ['M12 3 16 11l-2 2v5h-4v-5l-2-2 4-8Z', 'm9 13-3 4h4', 'm15 13 3 4h-4', 'M10 18l2 3 2-3'],
  'Ablative plating': ['M12 3 20 6v5c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6l8-3Z', 'M8 8l8 6', 'M7 12l7 5', 'M11 6l7 5'],
  Mine: ['m12 3 3 4 5 1-2 5 1 5-6 3-6-3 1-5-2-5 5-1 1-4Z', 'm9 12 2 2 4-4'],
};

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

function solarTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 384;
  const context = canvas.getContext('2d');
  const surface = context.createLinearGradient(0, 0, 0, canvas.height);
  surface.addColorStop(0, '#f0802c');
  surface.addColorStop(.22, '#ffb941');
  surface.addColorStop(.5, '#ffd568');
  surface.addColorStop(.78, '#fba238');
  surface.addColorStop(1, '#d95827');
  context.fillStyle = surface;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const random = (seed) => {
    const value = Math.sin(seed * 91.73 + 17.31) * 41317.19;
    return value - Math.floor(value);
  };
  for (let index = 0; index < 1500; index++) {
    const x = random(index + 1) * canvas.width;
    const y = random(index + 1601) * canvas.height;
    const radius = 1 + random(index + 3201) * 3.8;
    context.beginPath();
    context.ellipse(x, y, radius * 1.8, radius, random(index + 4801), 0, Math.PI * 2);
    context.fillStyle = index % 3 ? '#fff1aa4f' : '#c9471e55';
    context.fill();
  }

  for (let index = 0; index < 8; index++) {
    const x = 56 + random(index + 7001) * 650;
    const y = 30 + random(index + 7101) * 320;
    const radius = 8 + random(index + 7201) * 16;
    const spot = context.createRadialGradient(x, y, 1, x, y, radius);
    spot.addColorStop(0, '#7b2c1cdd');
    spot.addColorStop(.48, '#bd482477');
    spot.addColorStop(1, '#ffb14500');
    context.fillStyle = spot;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.arc(x, y, radius * 1.08, 0, Math.PI * 2);
    context.strokeStyle = '#fff0a677';
    context.lineWidth = 2;
    context.stroke();
  }

  context.strokeStyle = '#fff2b577';
  context.lineWidth = 2;
  for (let index = 0; index < 13; index++) {
    const y = 16 + index * 29;
    context.beginPath();
    context.moveTo(0, y);
    context.bezierCurveTo(170, y - 17, 290, y + 15, 430, y);
    context.bezierCurveTo(560, y - 14, 660, y + 17, 768, y - 4);
    context.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
  return texture;
}

function solarGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  const glow = context.createRadialGradient(64, 64, 5, 64, 64, 64);
  glow.addColorStop(0, '#fff0adbb');
  glow.addColorStop(.18, '#ffd2648c');
  glow.addColorStop(.48, '#ff972c3b');
  glow.addColorStop(1, '#ff7b1800');
  context.fillStyle = glow;
  context.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const solarSystem = new THREE.Group();
solarSystem.position.set(0, .24, 0);
board.add(solarSystem);

const sun = new THREE.Mesh(
  new THREE.SphereGeometry(1.12, 48, 32),
  new THREE.MeshBasicMaterial({ map: solarTexture(), toneMapped: false }),
);
solarSystem.add(sun);

const corona = new THREE.Mesh(
  new THREE.SphereGeometry(1.32, 40, 28),
  new THREE.MeshBasicMaterial({
    color: 0xffa33b, transparent: true, opacity: .13, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false,
  }),
);
solarSystem.add(corona);

const solarGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: solarGlowTexture(), transparent: true, opacity: .48, blending: THREE.AdditiveBlending,
  depthWrite: false, toneMapped: false,
}));
solarGlow.position.copy(solarSystem.position);
solarGlow.scale.set(5.2, 5.2, 1);
scene.add(solarGlow);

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
const cloudLayers = new Map();
const planetPreviewImages = new Map();
const pickTargets = [];
const structureMaterial = new THREE.MeshStandardMaterial({ color: 0xd8d0b5, roughness: .54, metalness: .45 });

function surfaceTexture(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 384;
  const context = canvas.getContext('2d');
  const random = (seed) => {
    const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return value - Math.floor(value);
  };
  if (name === 'Endor') {
    const ocean = context.createLinearGradient(0, 0, 0, canvas.height);
    ocean.addColorStop(0, '#214e59');
    ocean.addColorStop(.5, '#183d4b');
    ocean.addColorStop(1, '#29535a');
    context.fillStyle = ocean;
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < 19; index++) {
      const x = 46 + random(index + 1) * 676;
      const y = 18 + random(index + 21) * 348;
      context.beginPath();
      context.ellipse(
        x, y, 22 + random(index + 41) * 64, 10 + random(index + 61) * 29,
        random(index + 81) * Math.PI, 0, Math.PI * 2,
      );
      context.fillStyle = ['#497a53', '#639362', '#88a76a'][index % 3];
      context.fill();
    }
    context.strokeStyle = '#d7e3c344';
    context.lineWidth = 5;
    for (let index = 0; index < 9; index++) {
      const y = 28 + index * 39;
      context.beginPath();
      context.moveTo(12, y);
      context.bezierCurveTo(180, y - 25, 230, y + 22, 380, y);
      context.bezierCurveTo(520, y - 22, 610, y + 18, 756, y - 3);
      context.stroke();
    }
  } else if (name === 'Hermes') {
    const bands = ['#d19a61', '#b97a4e', '#e3b576', '#aa6d4d', '#d89b5d', '#c17d51'];
    bands.forEach((color, index) => {
      const y = index * 64;
      context.beginPath();
      context.moveTo(0, y);
      context.bezierCurveTo(180, y + 28, 430, y - 18, canvas.width, y + 9);
      context.lineTo(canvas.width, y + 66);
      context.bezierCurveTo(480, y + 43, 210, y + 83, 0, y + 62);
      context.closePath();
      context.fillStyle = color;
      context.fill();
    });
    for (let index = 0; index < 5; index++) {
      context.beginPath();
      context.ellipse(118 + index * 137, 54 + (index % 2) * 180, 39, 12, -.18, 0, Math.PI * 2);
      context.strokeStyle = '#f0d09a77';
      context.lineWidth = 4;
      context.stroke();
    }
  } else if (name === 'Arak') {
    const crust = context.createLinearGradient(0, 0, canvas.width, canvas.height);
    crust.addColorStop(0, '#713b4d');
    crust.addColorStop(.52, '#4a2939');
    crust.addColorStop(1, '#8a4b55');
    context.fillStyle = crust;
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < 22; index++) {
      const x = 24 + random(index + 5) * 720;
      const y = 14 + random(index + 35) * 356;
      const radius = 4 + random(index + 65) * 17;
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
    for (let index = 0; index < 10; index++) {
      const x = 18 + index * 79;
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x + 24, 76);
      context.lineTo(x - 10, 141);
      context.lineTo(x + 18, 223);
      context.lineTo(x - 8, 384);
      context.stroke();
    }
  } else {
    const facets = ['#8878c7', '#7060ae', '#a69bdc', '#574c91', '#c1b6e6', '#786db5'];
    const cellWidth = 64;
    const cellHeight = 48;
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
        context.lineWidth = 1;
        context.stroke();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
  return texture;
}

function cloudTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 384;
  const context = canvas.getContext('2d');
  context.strokeStyle = '#e2f6e477';
  context.lineWidth = 15;
  for (let index = 0; index < 10; index++) {
    const y = 24 + index * 37;
    context.beginPath();
    context.moveTo(10, y);
    context.bezierCurveTo(190, y - 24, 260, y + 25, 420, y);
    context.bezierCurveTo(560, y - 23, 640, y + 18, 758, y - 2);
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
  return texture;
}

for (const planet of planets) {
  const group = new THREE.Group();
  group.position.set(planet.position[0], .25, planet.position[1]);
  board.add(group);

  const texture = surfaceTexture(planet.name);
  const preview = document.createElement('canvas');
  preview.width = 128;
  preview.height = 64;
  preview.getContext('2d').drawImage(texture.image, 0, 0, preview.width, preview.height);
  planetPreviewImages.set(planet.name, preview.toDataURL());

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: texture,
    roughness: .82,
    metalness: .025,
    emissive: planet.color,
    emissiveIntensity: .055,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(.83, 48, 32), material);
  group.add(mesh);
  mesh.userData.planetName = planet.name;
  pickTargets.push(mesh);
  planetMeshes.set(planet.name, { group, mesh });

  if (planet.name === 'Endor') {
    const clouds = new THREE.Mesh(
      new THREE.SphereGeometry(.849, 48, 32),
      new THREE.MeshStandardMaterial({
        map: cloudTexture(), transparent: true, opacity: .62, depthWrite: false, roughness: 1,
      }),
    );
    mesh.add(clouds);
    cloudLayers.set(planet.name, clouds);
  }

  if (planet.name === 'Hermes') {
    const rings = new THREE.Mesh(
      new THREE.RingGeometry(1.02, 1.42, 72),
      new THREE.MeshStandardMaterial({
        color: 0xe1b779, roughness: .7, metalness: .16, transparent: true, opacity: .7,
        side: THREE.DoubleSide,
      }),
    );
    rings.rotation.set(Math.PI / 2 + .22, 0, .13);
    rings.position.y = .02;
    group.add(rings);
  }

  if (planet.name === 'Gem') {
    const facets = new THREE.Mesh(
      new THREE.SphereGeometry(.847, 12, 8),
      new THREE.MeshBasicMaterial({
        color: 0xd9d2ff, wireframe: true, transparent: true, opacity: .2,
      }),
    );
    mesh.add(facets);
  }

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
    new THREE.MeshBasicMaterial({ color: planet.color, transparent: true, opacity: .15 }),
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

const missile = new THREE.Group();
const missileBody = new THREE.Mesh(
  new THREE.CylinderGeometry(.065, .065, .34, 10),
  new THREE.MeshStandardMaterial({ color: 0xcbd6dc, roughness: .34, metalness: .68 }),
);
missile.add(missileBody);

const missileNose = new THREE.Mesh(
  new THREE.ConeGeometry(.082, .2, 10),
  new THREE.MeshStandardMaterial({ color: 0xd96f55, roughness: .4, metalness: .3 }),
);
missileNose.position.y = .27;
missile.add(missileNose);

const missileNozzle = new THREE.Mesh(
  new THREE.CylinderGeometry(.084, .065, .075, 10),
  new THREE.MeshStandardMaterial({ color: 0x495963, roughness: .55, metalness: .5 }),
);
missileNozzle.position.y = -.2;
missile.add(missileNozzle);

const missileBand = new THREE.Mesh(
  new THREE.TorusGeometry(.067, .012, 6, 16),
  new THREE.MeshStandardMaterial({ color: 0xf0c57c, roughness: .42, metalness: .55 }),
);
missileBand.rotation.x = Math.PI / 2;
missileBand.position.y = .09;
missile.add(missileBand);

const finShape = new THREE.Shape();
finShape.moveTo(.035, -.055);
finShape.lineTo(.18, -.21);
finShape.lineTo(.07, -.19);
finShape.lineTo(.025, -.08);
const finGeometry = new THREE.ExtrudeGeometry(finShape, { depth: .025, bevelEnabled: false });
const finMaterial = new THREE.MeshStandardMaterial({
  color: 0xd96f55, roughness: .46, metalness: .28, side: THREE.DoubleSide,
});
for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
  const fin = new THREE.Mesh(finGeometry, finMaterial);
  fin.rotation.y = angle;
  missile.add(fin);
}

const missileExhaust = new THREE.Mesh(
  new THREE.ConeGeometry(.045, .15, 8),
  new THREE.MeshBasicMaterial({
    color: 0xffa145, transparent: true, opacity: .8, blending: THREE.AdditiveBlending,
  }),
);
missileExhaust.rotation.z = Math.PI;
missileExhaust.position.y = -.31;
missile.add(missileExhaust);
missile.visible = false;
board.add(missile);

let targetPosition = new THREE.Vector3(0, 0, 0);
const targetCameraPosition = new THREE.Vector3(...variants[variantIndex].camera);
const cameraFocus = targetPosition.clone();
const mapPan = new THREE.Vector3();
let mapZoom = 1;
let activeVariant = variants[variantIndex];
camera.position.copy(targetCameraPosition);
camera.lookAt(targetPosition);

const sceneHost = document.querySelector('[data-scene-slot]');
const mapControls = document.querySelector('#map-controls');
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
  host.append(renderer.domElement, mapControls);
  mapControls.classList.add('is-mounted');
  resizeObserver?.disconnect();
  resizeObserver = new ResizeObserver(resizeScene);
  resizeObserver.observe(host);
  resizeScene();
}

function updateViewTargets() {
  const planetPosition = planetMeshes.get(selectedPlanet.name).group.position;
  targetPosition.set(planetPosition.x, 0, planetPosition.z).add(mapPan);
  targetCameraPosition.set(...activeVariant.camera).multiplyScalar(mapZoom).add(targetPosition);
  document.querySelector('#map-zoom-level').textContent = `${Math.round(100 / mapZoom)}%`;
}

function createStructureIcon(name) {
  const paths = structureIconPaths[name];
  if (!paths) throw new Error(`Missing icon paths for structure: ${name}`);
  const icon = document.createElement('span');
  icon.className = 'structure-icon';
  icon.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const pathData of paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', pathData);
    svg.append(path);
  }
  icon.append(svg);
  return icon;
}

function renderPlanetDetails() {
  for (const button of document.querySelectorAll('[data-world]')) {
    button.setAttribute('aria-pressed', String(button.dataset.world === selectedPlanet.name));
  }
  for (const status of document.querySelectorAll('[data-inspect-status]')) {
    status.textContent = `Inspecting ${selectedPlanet.name} · public telemetry`;
  }
  const inspectorOrb = document.querySelector('.inspector-orb');
  inspectorOrb.dataset.planet = selectedPlanet.name;
  inspectorOrb.style.setProperty('--planet-texture', `url("${planetPreviewImages.get(selectedPlanet.name)}")`);
  inspectorOrb.style.setProperty(
    '--planet-glow',
    `#${selectedPlanet.color.toString(16).padStart(6, '0')}`,
  );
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
      const icon = createStructureIcon(name);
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
    list.replaceChildren(...selectedPlanet.buildings.map((name) => {
      const icon = createStructureIcon(name);
      const label = document.createElement('span');
      label.textContent = name;
      return [icon, label];
    }).flat());
  }

  for (const [name, ring] of selectionRings) ring.visible = name === selectedPlanet.name;
  updateViewTargets();
}

function selectPlanet(name) {
  const next = planets.find((planet) => planet.name === name);
  if (!next) return;
  selectedPlanet = next;
  renderPlanetDetails();
}

function zoomMap(factor) {
  mapZoom = THREE.MathUtils.clamp(mapZoom * factor, .55, 2.2);
  updateViewTargets();
}

function panMap(deltaX, deltaY) {
  camera.updateMatrixWorld(true);
  const scale = camera.position.distanceTo(cameraFocus) / Math.max(renderer.domElement.clientHeight, 1);
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const screenUp = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  right.y = 0;
  screenUp.y = 0;
  if (!right.lengthSq() || !screenUp.lengthSq()) return;
  const translation = right.normalize().multiplyScalar(-deltaX * scale)
    .add(screenUp.normalize().multiplyScalar(deltaY * scale));
  mapPan.add(translation);
  updateViewTargets();
}

function resetMapView() {
  mapPan.set(0, 0, 0);
  mapZoom = 1;
  updateViewTargets();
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
  mapPan.set(0, 0, 0);
  mapZoom = 1;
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

mapControls.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-map-action]');
  if (!button) return;
  if (button.dataset.mapAction === 'zoom-in') zoomMap(.82);
  if (button.dataset.mapAction === 'zoom-out') zoomMap(1.22);
  if (button.dataset.mapAction === 'reset') resetMapView();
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
renderer.domElement.style.touchAction = 'none';
renderer.domElement.style.cursor = 'grab';
let pointerStart;
let isPanning = false;

function setPointerRay(event) {
  const bounds = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
  pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
}

renderer.domElement.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  pointerStart = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY };
  isPanning = false;
  renderer.domElement.setPointerCapture(event.pointerId);
});
renderer.domElement.addEventListener('pointermove', (event) => {
  if (pointerStart?.id === event.pointerId) {
    if (Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 4) isPanning = true;
    if (isPanning) {
      panMap(event.clientX - pointerStart.lastX, event.clientY - pointerStart.lastY);
      renderer.domElement.style.cursor = 'grabbing';
    }
    pointerStart.lastX = event.clientX;
    pointerStart.lastY = event.clientY;
    return;
  }
  setPointerRay(event);
  renderer.domElement.style.cursor = raycaster.intersectObjects(pickTargets, false).length ? 'pointer' : 'grab';
});
renderer.domElement.addEventListener('pointerup', (event) => {
  if (pointerStart?.id !== event.pointerId) return;
  if (!isPanning) {
    setPointerRay(event);
    const hit = raycaster.intersectObjects(pickTargets, false)[0];
    if (hit) selectPlanet(hit.object.userData.planetName);
  }
  pointerStart = undefined;
  isPanning = false;
  renderer.domElement.style.cursor = 'grab';
});
renderer.domElement.addEventListener('pointercancel', () => {
  pointerStart = undefined;
  isPanning = false;
  renderer.domElement.style.cursor = 'grab';
});
renderer.domElement.addEventListener('wheel', (event) => {
  event.preventDefault();
  zoomMap(Math.exp(event.deltaY * .001));
}, { passive: false });

setVariant(variantIndex);

let previousTime = 0;
function animate(time) {
  requestAnimationFrame(animate);
  const delta = Math.min((time - previousTime) / 1000, .05);
  previousTime = time;
  if (motionEnabled) {
    sun.rotation.y += delta * .024;
    solarSystem.rotation.y += delta * .006;
    for (const planet of planets) {
      const entry = planetMeshes.get(planet.name);
      entry.mesh.rotation.y += delta * planet.spin;
      const clouds = cloudLayers.get(planet.name);
      if (clouds) clouds.rotation.y -= delta * .02;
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
