import * as THREE from 'three';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

/* ------------------------------------------------------------------ *
 *  Monopoly Topacı — altı yüzlü topaç.
 *  Sonuç önce güvenli rastgele sayı üreteciyle seçilir; animasyon o
 *  yüz üstte kalacak şekilde hesaplanır.
 * ------------------------------------------------------------------ */

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const rand = (a, b) => a + Math.random() * (b - a); // yalnızca görsel çeşitlilik için
const v2 = (x, y) => new THREE.Vector2(x, y);

/** Adil yüz seçimi: 0..5, eşit olasılık. */
function randFace() {
  const b = new Uint8Array(1);
  do { crypto.getRandomValues(b); } while (b[0] >= 252);
  return b[0] % 6;
}

const DEBUG = ['localhost', '127.0.0.1'].includes(location.hostname);
const params = new URLSearchParams(location.search);
const FREEZE = DEBUG && params.has('at') ? parseFloat(params.get('at')) : null;
const FORCE = DEBUG && params.has('force') ? params.get('force').split(',').map(Number) : null;

/* ---------- topaç ölçüleri (uç noktası yerel orijin) ---------- */
const R = 0.8;                         // altıgen köşe yarıçapı
const RIN = R * Math.cos(Math.PI / 6); // yüz ortasına uzaklık
const S0 = 0.55;                       // alt sivri kısım
const H = 0.95;                        // gövde (yüzlerin olduğu kısım)
const CAP = 0.14;
const STEM = 0.7;
const KNOB = 0.13;
const HC = S0 + H / 2;                 // gövde merkezi
const TOP_Y = S0 + H + CAP + STEM + KNOB;
const REFF = R / (Math.PI / 3);        // yan yatmış yuvarlanma yarıçapı
const FACE_ANGLE = (k) => Math.PI / 6 + (k * Math.PI) / 3;

const HULL = [0, 0, 0, 0, TOP_Y, 0];
for (let k = 0; k < 6; k++) {
  const a = (k * Math.PI) / 3;
  HULL.push(R * Math.sin(a), S0, R * Math.cos(a), R * Math.sin(a), S0 + H, R * Math.cos(a));
}

/* ---------- topaç tanımları ---------- */
const num = (value) => ({ kind: 'num', value });
const money = (value) => ({ kind: 'money', value });
const cards = (value) => ({ kind: 'cards', value });
const POLICE = { kind: 'police' };

const DEFS = {
  a: {
    faces: [1, 2, 3, 6, 5, 4].map(num),
    body: 0x14b8a6, accent: 0x2dd4bf, plate: '#06191b', ink: '#8cf7e6', edge: '#2dd4bf', hud: '#0d9488',
  },
  b: {
    faces: [1, 2, 3, 6, 5, 4].map(num),
    body: 0xf59e0b, accent: 0xfbbf24, plate: '#1d1405', ink: '#ffdc8f', edge: '#fbbf24', hud: '#f59e0b',
  },
  heist: {
    faces: [money(100), money(50), POLICE, money(200), money(50), POLICE],
    body: 0x2563eb, accent: 0x60a5fa, plate: '#071a45', ink: '#e0ecff', edge: '#60a5fa', hud: '#60a5fa',
  },
  escape: {
    faces: [cards(1), POLICE, cards(1), POLICE, cards(2), POLICE],
    body: 0xdc2626, accent: 0xfb7185, plate: '#38090c', ink: '#ffe6e8', edge: '#fb7185', hud: '#fb7185',
  },
};
const POLICE_BG = '#f97316';
const FONT = 'ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/* ================================================================== *
 *  Sahne
 * ================================================================== */
const canvas = document.getElementById('stage');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  document.getElementById('caption').textContent = 'Bu tarayıcı 3B çizimi (WebGL) açamadı.';
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x86bb97);
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();
}

const FOV = 36;
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 220);
const fitCam = new THREE.PerspectiveCamera(FOV, 1, 0.5, 220);
const ELEV = THREE.MathUtils.degToRad(57);
const look = new THREE.Vector3(0, 0.7, 0);
const lookTarget = look.clone();
let camDist = 24, camDistTarget = 24, zoom = 1, zoomTarget = 1;

/* ---------- ışıklar ---------- */
scene.add(new THREE.HemisphereLight(0xc4d6ff, 0x0a0e18, 0.55));
const sun = new THREE.DirectionalLight(0xffffff, 2.3);
sun.position.set(5, 12, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -9; sun.shadow.camera.right = 9;
sun.shadow.camera.top = 9; sun.shadow.camera.bottom = -9;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 40;
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xfff4e2, 0.55); fill.position.set(-6, 5, -4); scene.add(fill);
const alarmR = new THREE.PointLight(0xff2a2a, 0, 40, 1.6); alarmR.position.set(-5, 3.5, 2.5); scene.add(alarmR);
const alarmB = new THREE.PointLight(0x2a6bff, 0, 40, 1.6); alarmB.position.set(5, 3.5, 2.5); scene.add(alarmB);
let alarmT = 0;

/* ---------- zemin ---------- */
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
/* ---------- oyun tahtası ---------- */
const BOARD_EDGE = '#86bb97';
const boardTex = canvasTex(512, 512, (g, w) => {
  const c = w / 2, grad = g.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, '#9ccdab'); grad.addColorStop(0.28, '#8fc3a0');
  grad.addColorStop(0.7, BOARD_EDGE); grad.addColorStop(1, BOARD_EDGE);
  g.fillStyle = grad; g.fillRect(0, 0, w, w);
});
const matte = (extra) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, envMapIntensity: 0.25, ...extra });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), matte({ map: boardTex }));
floor.rotation.x = -HALF_PI; floor.receiveShadow = true; scene.add(floor);
const floorFar = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), matte({ color: BOARD_EDGE }));
floorFar.rotation.x = -HALF_PI; floorFar.position.y = -0.004; scene.add(floorFar);

// tahtaya basılı halkalar
const printMat = matte({ color: 0x5f9a75, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
[1.5, 3, 4.5, 6, 7.5, 9].forEach((r, i) => {
  const hw = i % 2 ? 0.012 : 0.022;
  const m = new THREE.Mesh(new THREE.RingGeometry(r - hw, r + hw, 128), printMat);
  m.rotation.x = -HALF_PI; m.position.y = 0.002; m.receiveShadow = true; scene.add(m);
});

// iki yanda oyun kareleri: düz baskı, topaçlar üstünden geçebilir
function roundedRect(w, h, r) {
  const sh = new THREE.Shape(), x = -w / 2, y = -h / 2;
  sh.moveTo(x + r, y); sh.lineTo(x + w - r, y); sh.quadraticCurveTo(x + w, y, x + w, y + r);
  sh.lineTo(x + w, y + h - r); sh.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  sh.lineTo(x + r, y + h); sh.quadraticCurveTo(x, y + h, x, y + h - r);
  sh.lineTo(x, y + r); sh.quadraticCurveTo(x, y, x + r, y);
  const geo = new THREE.ShapeGeometry(sh, 6); geo.rotateX(-HALF_PI); return geo;
}
const TILE_W = 1.55, TILE_L = 1.3, TILE_GAP = 0.09, TILES_SIDE = 17, TILE_N = TILES_SIDE * 2;
const tileLayer = (geo, color) => {
  const m = new THREE.InstancedMesh(geo, matte({ color }), TILE_N);
  m.receiveShadow = true; m.frustumCulled = false; scene.add(m); return m;
};
const tileOutline = tileLayer(roundedRect(TILE_W + 0.07, TILE_L + 0.07, 0.15), 0x3f6259);
const tileBase = tileLayer(roundedRect(TILE_W, TILE_L, 0.12), 0xfbf6e6);
const tileBand = tileLayer(roundedRect(0.42, TILE_L - 0.18, 0.08), 0xffffff);
const TILE_COLORS = [
  0x0d9488, 0x0d9488, 0xf59e0b, 0xf59e0b, 0xf59e0b, 0x2563eb, 0x2563eb, 0xdc2626, 0xdc2626,
  0xdc2626, 0x7c3aed, 0x7c3aed, 0xdb2777, 0xdb2777, 0xdb2777, 0x65a30d, 0x65a30d,
].map((c) => new THREE.Color(c));
for (let i = 0; i < TILE_N; i++) {
  const side = i < TILES_SIDE ? 0 : 1, k = i % TILES_SIDE;
  tileBand.setColorAt(i, TILE_COLORS[(side ? k + 7 : k) % TILE_COLORS.length]);
}
const _tile = new THREE.Object3D();
let tileX = 5, tileXTarget = 5;
function placeTiles(xIn) {
  for (let i = 0; i < TILE_N; i++) {
    const sign = i < TILES_SIDE ? -1 : 1, k = i % TILES_SIDE;
    const x = sign * (xIn + TILE_W / 2), z = -13.5 + k * (TILE_L + TILE_GAP);
    _tile.position.set(x, 0.003, z); _tile.updateMatrix(); tileOutline.setMatrixAt(i, _tile.matrix);
    _tile.position.y = 0.006; _tile.updateMatrix(); tileBase.setMatrixAt(i, _tile.matrix);
    _tile.position.set(x - sign * (TILE_W / 2 - 0.3), 0.009, z); _tile.updateMatrix(); tileBand.setMatrixAt(i, _tile.matrix);
  }
  tileOutline.instanceMatrix.needsUpdate = tileBase.instanceMatrix.needsUpdate = tileBand.instanceMatrix.needsUpdate = true;
}

const glowTex = canvasTex(128, 128, (g, w) => {
  const c = w / 2, grad = g.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,.45)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, w, w);
});

/* ================================================================== *
 *  Kıvılcım ve konfeti
 * ================================================================== */
const SPARKS = 240;
const sparkData = Array.from({ length: SPARKS }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, shown: false }));
let sparkCursor = 0;
const sparks = new THREE.InstancedMesh(
  new THREE.IcosahedronGeometry(0.05, 0),
  new THREE.MeshBasicMaterial({ toneMapped: false }),
  SPARKS,
);
sparks.frustumCulled = false; scene.add(sparks);
const _sparkM = new THREE.Matrix4();
for (let i = 0; i < SPARKS; i++) { sparks.setMatrixAt(i, _sparkM.makeScale(0, 0, 0)); sparks.setColorAt(i, new THREE.Color(0xffffff)); }

function emitSpark(x, y, z, color, speed) {
  const i = sparkCursor; sparkCursor = (sparkCursor + 1) % SPARKS;
  const d = sparkData[i], a = Math.random() * TAU, s = speed * rand(0.5, 1.2);
  d.vx = Math.cos(a) * s; d.vz = Math.sin(a) * s; d.vy = rand(0.5, 1.9) * Math.min(1.4, speed);
  d.max = d.life = rand(0.3, 0.7); d.x = x; d.y = y; d.z = z; d.shown = true;
  sparks.setColorAt(i, color); sparks.instanceColor.needsUpdate = true;
}
function updateSparks(dt) {
  let dirty = false;
  for (let i = 0; i < SPARKS; i++) {
    const d = sparkData[i];
    if (!d.shown) continue;
    dirty = true; d.life -= dt;
    if (d.life <= 0) { d.shown = false; sparks.setMatrixAt(i, _sparkM.makeScale(0, 0, 0)); continue; }
    d.vy -= 5.5 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
    if (d.y < 0.04) { d.y = 0.04; d.vy *= -0.35; }
    const f = d.life / d.max;
    sparks.setMatrixAt(i, _sparkM.makeScale(f, f, f).setPosition(d.x, d.y, d.z));
  }
  if (dirty) sparks.instanceMatrix.needsUpdate = true;
}

const CONFETTI = 150;
const confetti = new THREE.InstancedMesh(
  new THREE.PlaneGeometry(0.13, 0.22),
  new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }),
  CONFETTI,
);
confetti.frustumCulled = false; confetti.count = 0; scene.add(confetti);
const confData = Array.from({ length: CONFETTI }, () => ({
  p: new THREE.Vector3(), v: new THREE.Vector3(), e: new THREE.Euler(), w: new THREE.Vector3(), life: 0,
}));
const CONF_COLORS = [0x0d9488, 0xf59e0b, 0xdb2777, 0x2563eb, 0x7c3aed, 0xdc2626].map((c) => new THREE.Color(c));
const _dummy = new THREE.Object3D();
let confAlive = 0;
function burstConfetti(cx, cz) {
  confetti.count = CONFETTI; confAlive = CONFETTI;
  confData.forEach((d, i) => {
    const a = Math.random() * TAU, s = rand(1, 4.6);
    d.p.set(cx + rand(-0.6, 0.6), rand(0.6, 1.4), cz + rand(-0.6, 0.6));
    d.v.set(Math.cos(a) * s, rand(5, 10.5), Math.sin(a) * s);
    d.e.set(rand(0, TAU), rand(0, TAU), rand(0, TAU));
    d.w.set(rand(-9, 9), rand(-9, 9), rand(-9, 9));
    d.life = rand(1.5, 2.5);
    confetti.setColorAt(i, CONF_COLORS[i % CONF_COLORS.length]);
  });
  confetti.instanceColor.needsUpdate = true;
}
function updateConfetti(dt) {
  if (!confAlive) return;
  confAlive = 0;
  confData.forEach((d, i) => {
    if (d.life > 0) {
      d.life -= dt; confAlive++;
      d.v.y -= 11 * dt; d.v.multiplyScalar(1 - 0.9 * dt);
      d.p.addScaledVector(d.v, dt);
      if (d.p.y < 0.03) { d.p.y = 0.03; d.v.set(0, 0, 0); d.w.set(0, 0, 0); }
      d.e.x += d.w.x * dt; d.e.y += d.w.y * dt; d.e.z += d.w.z * dt;
      _dummy.position.copy(d.p); _dummy.rotation.copy(d.e);
      _dummy.scale.setScalar(Math.min(1, d.life * 3));
    } else { _dummy.scale.setScalar(0); }
    _dummy.updateMatrix(); confetti.setMatrixAt(i, _dummy.matrix);
  });
  confetti.instanceMatrix.needsUpdate = true;
  if (!confAlive) confetti.count = 0;
}

/* ================================================================== *
 *  Ses
 * ================================================================== */
const sfx = (() => {
  let ctx = null, master, noise, whirrGain, whirrFilter;
  let on = true;
  try { on = localStorage.getItem('topac.ses') !== '0'; } catch { /* özel sekme */ }
  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = on ? 0.9 : 0; master.connect(ctx.destination);
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    whirrFilter = ctx.createBiquadFilter(); whirrFilter.type = 'bandpass'; whirrFilter.Q.value = 1.4;
    whirrGain = ctx.createGain(); whirrGain.gain.value = 0;
    src.connect(whirrFilter).connect(whirrGain).connect(master); src.start();
  }
  function resume() { init(); if (ctx && ctx.state === 'suspended') ctx.resume(); }
  function whirr(omega) {
    if (!ctx) return;
    const g = Math.min(1, omega / 34);
    whirrGain.gain.setTargetAtTime(0.13 * g * g, ctx.currentTime, 0.06);
    whirrFilter.frequency.setTargetAtTime(240 + omega * 46, ctx.currentTime, 0.06);
  }
  function clack(v = 1) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.5 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    src.connect(f).connect(g).connect(master); src.start(t, Math.random()); src.stop(t + 0.12);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(80, t + 0.12);
    const og = ctx.createGain(); og.gain.setValueAtTime(0.4 * v, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    o.connect(og).connect(master); o.start(t); o.stop(t + 0.16);
  }
  function tone(freq, at, dur, type = 'sine', vol = 0.2) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.03);
  }
  function chime(kind) {
    if (!ctx) return;
    if (kind === 'double') [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.085, 0.5, 'triangle', 0.2));
    else if (kind === 'money') [784, 988, 1175].forEach((f, i) => tone(f, i * 0.07, 0.4, 'triangle', 0.2));
    else if (kind === 'police') for (let i = 0; i < 6; i++) tone(i % 2 ? 466 : 622, i * 0.15, 0.15, 'square', 0.075);
    else [659, 880].forEach((f, i) => tone(f, i * 0.09, 0.4, 'sine', 0.22));
  }
  function setOn(v) {
    on = v;
    try { localStorage.setItem('topac.ses', v ? '1' : '0'); } catch { /* özel sekme */ }
    if (ctx) master.gain.setTargetAtTime(v ? 0.9 : 0, ctx.currentTime, 0.03);
  }
  return { resume, whirr, clack, chime, setOn, get on() { return on; } };
})();
const buzz = (p) => { try { navigator.vibrate?.(p); } catch { /* desteklenmiyor */ } };

/* ================================================================== *
 *  Topaç
 * ================================================================== */
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function plateTexture(face, def) {
  return canvasTex(256, 288, (g, w, h) => {
    const police = face.kind === 'police';
    g.fillStyle = police ? POLICE_BG : def.plate;
    roundRect(g, 6, 6, w - 12, h - 12, 30); g.fill();
    g.lineWidth = 7; g.strokeStyle = police ? '#ffc38a' : def.edge; g.stroke();
    g.fillStyle = police ? '#2b1203' : def.ink;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (police) {
      // parmaklık simgesi
      const bx = 68, by = 52, bw = 120, bh = 116;
      g.lineWidth = 12; g.strokeStyle = '#2b1203'; g.lineJoin = 'round';
      roundRect(g, bx, by, bw, bh, 16); g.stroke();
      for (let i = 1; i <= 3; i++) { const x = bx + (bw * i) / 4; g.beginPath(); g.moveTo(x, by); g.lineTo(x, by + bh); g.stroke(); }
      g.font = `800 42px ${FONT}`; g.fillText('KODES', w / 2, 224);
    } else if (face.kind === 'num') {
      g.font = `800 204px ${FONT}`; g.fillText(String(face.value), w / 2, h / 2 + 10);
    } else {
      const big = face.kind === 'money' ? 112 : 168;
      g.font = `800 ${big}px ${FONT}`; g.fillText(String(face.value), w / 2, h / 2 - 22);
      g.globalAlpha = 0.8; g.font = `800 36px ${FONT}`;
      g.fillText(face.kind === 'money' ? 'PARA' : 'KART', w / 2, 230);
    }
  });
}

const Y_AXIS = new THREE.Vector3(0, 1, 0), X_AXIS = new THREE.Vector3(1, 0, 0);
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();
/** yön = sapma(φ, dünya Y) · eğim(θ, X) · dönüş(ψ, kendi ekseni) */
function composeQuat(out, phi, theta, psi) {
  _qa.setFromAxisAngle(Y_AXIS, phi); _qb.setFromAxisAngle(X_AXIS, theta); _qc.setFromAxisAngle(Y_AXIS, psi);
  return out.copy(_qa).multiply(_qb).multiply(_qc);
}
const _m = new THREE.Matrix4();
function minHullY(q) {
  const e = _m.makeRotationFromQuaternion(q).elements;
  let min = Infinity;
  for (let i = 0; i < HULL.length; i += 3) {
    const y = e[1] * HULL[i] + e[5] * HULL[i + 1] + e[9] * HULL[i + 2];
    if (y < min) min = y;
  }
  return min;
}
/** Verilen yönde hangi yüz en çok yukarı bakıyor? */
function upFace(q) {
  const e = _m.makeRotationFromQuaternion(q).elements;
  let best = -1, bestY = -Infinity;
  for (let k = 0; k < 6; k++) {
    const a = FACE_ANGLE(k), y = e[1] * Math.sin(a) + e[9] * Math.cos(a);
    if (y > bestY) { bestY = y; best = k; }
  }
  return { face: best, y: bestY };
}

const W0 = 34, W1 = 7, WC = 5;       // dönüş hızları (rad/sn)
const T_UP = 0.62, T_BLEND = 0.5;     // havalanma
const HOVER = 0.9;
const DT = 1 / 240;

function liftAt(t) {
  if (t < T_UP) return HOVER * easeOutCubic(clamp01(t / (T_UP * 0.75)));
  const x = (t - T_UP) / 0.2; if (x < 1) return HOVER * (1 - x * x);
  const b = (t - T_UP - 0.2) / 0.26; if (b < 1) return 0.13 * Math.sin(Math.PI * b) * (1 - b);
  return 0;
}

/**
 * Bir çevirişin tüm hareketini önceden hesaplar. Açılar ileriye doğru
 * toplanır, sonra bitişte istenen yüz tam üstte kalsın diye kaydırılır.
 */
function buildTimeline(faceIdx, bodyTarget, sigma, extra, wanderR) {
  const t1 = T_UP + rand(1.9, 2.6) + extra;  // dik dönüş biter
  const t2 = t1 + 0.44;                       // yere yatar
  const t3 = t2 + rand(0.8, 1.05);            // durur
  const n = Math.ceil(t3 / DT) + 2;
  const PSI = new Float32Array(n), PHI = new Float32Array(n), TH = new Float32Array(n);
  const OM = new Float32Array(n), PX = new Float32Array(n), PZ = new Float32Array(n);
  const thB = rand(0.36, 0.46);
  let psi = 0, phi = 0;
  for (let i = 0; i < n; i++) {
    const t = Math.min(i * DT, t3);
    let w, wp, th;
    if (t < T_UP) {
      const u = t / T_UP; w = W0 * u * u; wp = 1.0; th = 0.03;
    } else if (t < t1) {
      const u = (t - T_UP) / (t1 - T_UP);
      w = W1 + (W0 - W1) * Math.pow(1 - u, 2); wp = 1.0 + 7.0 * u * u;
      th = 0.03 + (thB - 0.03) * Math.pow(u, 2.6) + 0.012 * Math.sin(t * 11) * 4 * u * (1 - u);
    } else if (t < t2) {
      const s = (t - t1) / (t2 - t1);
      w = W1 + (WC - W1) * s; wp = 8.0 + (2.6 - 8.0) * s; th = thB + (HALF_PI - thB) * s * s;
    } else {
      const s = Math.min(1, (t - t2) / (t3 - t2)), e = (1 - s) * (1 - s);
      w = WC * e; wp = 2.6 * e;
      const b = clamp01((t - t2) / 0.34);
      th = HALF_PI - 0.11 * Math.sin(Math.PI * b) * (1 - b);
    }
    PSI[i] = psi; PHI[i] = phi; TH[i] = th; OM[i] = w;
    psi += sigma * w * DT; phi += sigma * wp * DT;
  }
  const phiF = Math.PI + rand(-0.22, 0.22);        // sap kameradan uzağa baksın: yazı düz okunur
  const psiF = Math.PI - FACE_ANGLE(faceIdx);      // seçilen yüz üstte
  const psiOff = psiF - PSI[n - 1], phiOff = phiF - PHI[n - 1];
  let x = 0, z = 0;
  for (let i = 0; i < n; i++) {
    PX[i] = x; PZ[i] = z;
    const ph = PHI[i] + phiOff, v = REFF * sigma * OM[i] * smooth(1.15, 1.5, TH[i]) * DT;
    x += -Math.cos(ph) * v; z += Math.sin(ph) * v;
  }
  const offX = bodyTarget.x - Math.sin(phiF) * HC - PX[n - 1];
  const offZ = bodyTarget.y - Math.cos(phiF) * HC - PZ[n - 1];
  const beta0 = rand(0, TAU);
  return {
    T: t3, t1, t2,
    sample(tt, out) {
      const t = Math.min(Math.max(tt, 0), t3), f = t / DT, i = Math.min(Math.floor(f), n - 2), a = f - i;
      let rock = 0;
      if (t > t2) { const s = (t - t2) / (t3 - t2); rock = sigma * 0.2 * Math.sin(s * TAU * 2.3) * Math.exp(-5 * s) * (1 - s); }
      const wr = wanderR * (1 - smooth(T_UP, t1, t)), be = beta0 + sigma * 1.9 * t;
      out.psi = lerp(PSI[i], PSI[i + 1], a) + psiOff + rock;
      out.phi = lerp(PHI[i], PHI[i + 1], a) + phiOff;
      out.th = lerp(TH[i], TH[i + 1], a);
      out.om = lerp(OM[i], OM[i + 1], a);
      out.x = lerp(PX[i], PX[i + 1], a) + offX + Math.cos(be) * wr;
      out.z = lerp(PZ[i], PZ[i + 1], a) + offZ + Math.sin(be) * wr;
      return out;
    },
  };
}

const _S = { psi: 0, phi: 0, th: 0, om: 0, x: 0, z: 0 };
const _Q = new THREE.Quaternion();

class Top {
  constructor(key) {
    this.key = key; this.def = DEFS[key];
    this.group = new THREE.Group(); this.group.visible = false;
    this.state = 'hidden'; this.scale = 0; this.scaleTarget = 0;
    this.tip = v2(0, 0); this.slot = v2(0, 0); this.lift = 0; this.omega = 0;
    this.seed = Math.random() * 10; this.idleSpin = 0; this.sparkAcc = 0;
    this.result = 0; this.pulse = 0; this.ripple = 0; this.tl = null; this.t = 0;
    this.accent = new THREE.Color(this.def.body);
    this.build();
    scene.add(this.group);
  }

  build() {
    const d = this.def, g = this.group;
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: d.body, metalness: 0.4, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.18, flatShading: true,
    });
    const metal = new THREE.MeshStandardMaterial({ color: 0xe8edf5, metalness: 1, roughness: 0.2 });
    const add = (geo, mat, y, shadow = true) => {
      const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = shadow; g.add(m); return m;
    };
    add(new THREE.CylinderGeometry(R, R, H, 6), bodyMat, S0 + H / 2);
    add(new THREE.CylinderGeometry(R, 0.03, S0, 6), bodyMat, S0 / 2);
    add(new THREE.CylinderGeometry(R * 0.46, R, CAP, 6), bodyMat, S0 + H + CAP / 2);
    add(new THREE.CylinderGeometry(0.07, 0.095, STEM, 20), metal, S0 + H + CAP + STEM / 2);
    add(new THREE.SphereGeometry(KNOB, 24, 16), metal, S0 + H + CAP + STEM);
    add(new THREE.SphereGeometry(0.06, 16, 12), metal, 0.045);
    const collar = add(new THREE.TorusGeometry(0.19, 0.04, 12, 32), metal, S0 + H + CAP + 0.01);
    collar.rotation.x = HALF_PI;

    this.plates = d.faces.map((face, k) => {
      const tex = plateTexture(face, d);
      const mat = new THREE.MeshStandardMaterial({
        map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.42, roughness: 0.42, metalness: 0,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      const a = FACE_ANGLE(k);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.86, H * 0.9), mat);
      p.position.set(Math.sin(a) * (RIN + 0.004), S0 + H / 2, Math.cos(a) * (RIN + 0.004));
      p.rotation.y = a; g.add(p);
      return mat;
    });

    // hızlı dönerken görünen bulanık kabuk
    const body = new THREE.Color(d.body), plate = new THREE.Color(d.plate), ink = new THREE.Color(d.ink);
    const policeShare = d.faces.filter((f) => f.kind === 'police').length / 6;
    const mid = plate.clone().lerp(new THREE.Color(POLICE_BG), policeShare);
    const css = (c) => `#${c.getHexString()}`;
    const blurTex = canvasTex(4, 128, (c2, w, h) => {
      const gr = c2.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, css(body)); gr.addColorStop(0.06, css(body)); gr.addColorStop(0.1, css(mid));
      gr.addColorStop(0.5, css(mid.clone().lerp(ink, 0.42))); gr.addColorStop(0.9, css(mid));
      gr.addColorStop(0.94, css(body)); gr.addColorStop(1, css(body));
      c2.fillStyle = gr; c2.fillRect(0, 0, w, h);
    });
    this.shellMat = new THREE.MeshStandardMaterial({
      map: blurTex, emissive: 0xffffff, emissiveMap: blurTex, emissiveIntensity: 0.3,
      transparent: true, opacity: 0, depthWrite: false, roughness: 0.3, metalness: 0.25,
    });
    this.shellPlain = new THREE.MeshStandardMaterial({
      color: d.body, transparent: true, opacity: 0, depthWrite: false, roughness: 0.3, metalness: 0.35,
    });
    this.shell = new THREE.Group();
    const sAdd = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; this.shell.add(m); };
    sAdd(new THREE.CylinderGeometry(R * 0.99, R * 0.99, H, 48, 1, true), this.shellMat, S0 + H / 2);
    sAdd(new THREE.CylinderGeometry(R * 0.99, 0.03, S0, 48, 1, true), this.shellPlain, S0 / 2);
    sAdd(new THREE.CylinderGeometry(R * 0.47, R * 0.99, CAP, 48, 1, true), this.shellPlain, S0 + H + CAP / 2);
    this.shell.visible = false; g.add(this.shell);

    // zeminde parıltı ve dalga halkası
    this.glow = new THREE.Mesh(new THREE.CircleGeometry(1.9, 40), new THREE.MeshBasicMaterial({
      map: glowTex, color: d.body, transparent: true, opacity: 0, depthWrite: false,
    }));
    this.glow.rotation.x = -HALF_PI; this.glow.position.y = 0.012; this.glow.renderOrder = 1; scene.add(this.glow);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.955, 1, 72), new THREE.MeshBasicMaterial({
      color: d.body, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.ring.rotation.x = -HALF_PI; this.ring.position.y = 0.016; this.ring.visible = false; this.ring.renderOrder = 1; scene.add(this.ring);
  }

  enterIdle(slot) {
    this.state = 'idle'; this.slot.copy(slot); this.tip.copy(slot);
    this.scaleTarget = 1; this.pulse = 0; this.setPlateGlow(-1);
  }
  hide() { this.state = 'hidden'; this.scaleTarget = 0; }
  setPlateGlow(winner) {
    this.plates.forEach((m, k) => { m.emissiveIntensity = winner < 0 ? 0.42 : (k === winner ? 0.95 : 0.26); });
  }

  startSpin(faceIdx, bodyTarget, sigma, extra, wanderR) {
    this.result = faceIdx;
    this.tl = buildTimeline(faceIdx, bodyTarget, sigma, extra, wanderR);
    this.tl.q0 = this.group.quaternion.clone(); this.tl.p0 = this.tip.clone(); this.tl.lift0 = this.lift;
    this.tl.landed = false; this.tl.clacked = false;
    this.t = 0; this.state = 'spin'; this.pulse = 0; this.setPlateGlow(-1);
  }

  bodyXZ(out) {
    // gövde merkezinin zemindeki izdüşümü
    out.set(0, HC, 0).applyQuaternion(this.group.quaternion);
    return out.set(this.tip.x + out.x * this.scale, 0, this.tip.y + out.z * this.scale);
  }

  update(dt, time) {
    this.scale += (this.scaleTarget - this.scale) * (1 - Math.exp(-dt * 11));
    if (this.scaleTarget === 0 && this.scale < 0.004) {
      this.group.visible = false; this.glow.material.opacity = 0; this.omega = 0; return;
    }
    const g = this.group; g.visible = true; g.scale.setScalar(this.scale);

    if (this.state === 'idle') {
      this.idleSpin += dt * 1.5;
      composeQuat(g.quaternion, time * 0.7 + this.seed, 0.1, this.idleSpin);
      this.tip.lerp(this.slot, 1 - Math.exp(-dt * 7));
      this.lift = 0.32 + 0.07 * Math.sin(time * 2.1 + this.seed);
      this.omega = 1.5;
    } else if (this.state === 'spin') {
      const tl = this.tl;
      this.t = FREEZE != null ? Math.min(FREEZE, tl.T) : this.t + dt;
      const t = Math.min(this.t, tl.T);
      tl.sample(t, _S); composeQuat(_Q, _S.phi, _S.th, _S.psi);
      const k = easeInOut(clamp01(t / T_BLEND));
      if (k < 1) {
        g.quaternion.slerpQuaternions(tl.q0, _Q, k);
        this.tip.set(lerp(tl.p0.x, _S.x, k), lerp(tl.p0.y, _S.z, k));
        this.lift = lerp(tl.lift0, liftAt(t), k);
      } else {
        g.quaternion.copy(_Q); this.tip.set(_S.x, _S.z); this.lift = liftAt(t);
      }
      this.omega = _S.om;
      if (!tl.landed && t >= T_UP + 0.2) {
        tl.landed = true; sfx.clack(0.35);
        for (let i = 0; i < 16; i++) emitSpark(this.tip.x, 0.04, this.tip.y, this.accent, 2.6);
      }
      if (tl.landed && this.lift < 0.04 && _S.th < 0.7 && _S.om > 8) {
        this.sparkAcc += _S.om * 1.5 * dt;
        while (this.sparkAcc > 1) { this.sparkAcc -= 1; emitSpark(this.tip.x, 0.04, this.tip.y, this.accent, 1.5); }
      }
      if (!tl.clacked && t >= tl.t2) {
        tl.clacked = true; sfx.clack(1); buzz(18); this.ripple = 0.001;
      }
      if (this.t >= tl.T) {
        this.state = 'rest'; this.omega = 0; this.pulse = 1; this.setPlateGlow(this.result);
        onTopSettled(this);
      }
    }

    g.position.set(this.tip.x, -minHullY(g.quaternion) * this.scale + this.lift, this.tip.y);

    // bulanık kabuk
    const blur = smooth(11, 28, this.omega);
    this.shell.visible = blur > 0.01;
    this.shellMat.opacity = blur * 0.92; this.shellPlain.opacity = blur * 0.85;

    // zemin parıltısı
    const idleGlow = this.state === 'idle' ? 0.14 : 0;
    this.glow.position.x = this.tip.x; this.glow.position.z = this.tip.y;
    this.glow.material.opacity = Math.max(idleGlow, 0.42 * smooth(3, 30, this.omega)) * this.scale;

    // kazanan yüz parlaması
    if (this.pulse > 0 && this.state === 'rest') {
      this.pulse = Math.max(0, this.pulse - dt * 1.6);
      this.plates[this.result].emissiveIntensity = 0.95 + 1.3 * this.pulse;
    }
    // dalga halkası
    if (this.ripple > 0) {
      this.ripple += dt / 0.75;
      if (this.ripple >= 1) { this.ripple = 0; this.ring.visible = false; } else {
        this.bodyXZ(this.ring.position); this.ring.position.y = 0.016;
        this.ring.visible = true; this.ring.scale.setScalar(0.8 + 1.2 * easeOutCubic(this.ripple));
        this.ring.material.opacity = 0.6 * (1 - this.ripple) * (1 - this.ripple);
      }
    }
  }
}

const tops = { a: new Top('a'), b: new Top('b'), heist: new Top('heist'), escape: new Top('escape') };
const modeTops = { move: [tops.a, tops.b], heist: [tops.heist], escape: [tops.escape] };

/* ================================================================== *
 *  Yerleşim ve kamera
 * ================================================================== */
function getLayout(mode) {
  const portrait = window.innerWidth / window.innerHeight < 0.9;
  if (mode === 'move') {
    return portrait
      ? { slots: [v2(-0.62, -1.4), v2(0.62, 1.25)], sigma: [-1, 1], wander: 0.38, box: { hx: 1.95, z0: -2.9, z1: 3.2 } }
      : { slots: [v2(-1.4, 0), v2(1.4, 0)], sigma: [1, -1], wander: 0.6, box: { hx: 4.0, z0: -1.7, z1: 2.3 } };
  }
  return portrait
    ? { slots: [v2(0, -0.2)], sigma: [0], wander: 0.45, box: { hx: 2.5, z0: -1.9, z1: 2.1 } }
    : { slots: [v2(0, 0)], sigma: [0], wander: 0.7, box: { hx: 3.0, z0: -1.7, z1: 2.3 } };
}

const resultEl = document.getElementById('result');
const dockEl = document.getElementById('dock');
const _corner = new THREE.Vector3();
const _camDir = new THREE.Vector3();

function fitCamera(snap) {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = fitCam.aspect = w / h;
  const topPx = resultEl.getBoundingClientRect().bottom + 6;
  const botPx = h - dockEl.getBoundingClientRect().top + 6;
  const safeH = Math.max(140, h - topPx - botPx);
  camera.setViewOffset(w, h, 0, (botPx - topPx) / 2, w, h); // sahneyi boş alana ortala
  fitCam.updateProjectionMatrix();
  const box = getLayout(mode).box;
  lookTarget.set(0, 0.7, (box.z0 + box.z1) / 2);
  const xLim = 0.93, yLim = (safeH / h) * 0.95;
  const fits = (d) => {
    fitCam.position.set(lookTarget.x, lookTarget.y + Math.sin(ELEV) * d, lookTarget.z + Math.cos(ELEV) * d);
    fitCam.lookAt(lookTarget); fitCam.updateMatrixWorld(true);
    for (const x of [-box.hx, box.hx]) for (const z of [box.z0, box.z1]) for (const y of [0, 1.4]) {
      _corner.set(x, y, z).project(fitCam);
      if (Math.abs(_corner.x) > xLim || Math.abs(_corner.y) > yLim) return false;
    }
    return true;
  };
  let lo = 4, hi = 120;
  for (let i = 0; i < 26; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
  camDistTarget = hi;
  // kareler ekranın iki yanından içeri baksın
  const half = hi * 0.93 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * (w / h);
  tileXTarget = Math.max(half - 1.75, Math.min(box.hx + 0.25, half - 0.5));
  if (snap) { camDist = hi; look.copy(lookTarget); tileX = tileXTarget; placeTiles(tileX); }
}

function updateCamera(dt, time) {
  const k = 1 - Math.exp(-dt * 4);
  camDist += (camDistTarget - camDist) * k;
  zoom += (zoomTarget - zoom) * (1 - Math.exp(-dt * 2.6));
  look.lerp(lookTarget, k);
  const sway = 0.05 * Math.sin(time * 0.23), d = camDist * zoom;
  _camDir.set(Math.sin(sway) * Math.cos(ELEV), Math.sin(ELEV), Math.cos(sway) * Math.cos(ELEV));
  camera.position.copy(look).addScaledVector(_camDir, d);
  camera.lookAt(look);
}

/* ================================================================== *
 *  Oyun akışı ve arayüz
 * ================================================================== */
const $ = (id) => document.getElementById(id);
const partsEl = $('parts'), bigEl = $('big'), captionEl = $('caption'), historyEl = $('history');
const spinLabel = $('spinLabel'), alarmEl = $('alarm');
const HINT = {
  move: 'Çevir, toplam kadar ilerle',
  heist: 'Kamu Fonu karesine gelince çevir',
  escape: 'Şans karesine gelince çevir',
};

let mode = 'move';
let busy = false;
let pending = 0;
const history = [];

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function setMode(next, force) {
  if ((busy || next === mode) && !force) return;
  modeTops[mode].forEach((t) => t.hide());
  mode = next;
  document.body.dataset.mode = mode;
  document.querySelectorAll('#modes button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
  const L = getLayout(mode);
  modeTops[mode].forEach((t, i) => t.enterIdle(L.slots[i]));
  partsEl.replaceChildren('\u00a0'); bigEl.textContent = '?'; bigEl.className = 'big ghost';
  captionEl.textContent = HINT[mode];
  resultEl.classList.remove('pop', 'spinning');
  zoomTarget = 1;
  fitCamera(false);
}

function spin() {
  if (busy) return;
  busy = true; document.body.classList.add('busy');
  sfx.resume();
  spinLabel.textContent = 'DÖNÜYOR';
  resultEl.classList.remove('pop'); resultEl.classList.add('spinning');
  zoomTarget = 1;
  const L = getLayout(mode), list = modeTops[mode];
  pending = list.length;
  list.forEach((top, i) => {
    const face = FORCE && Number.isInteger(FORCE[i]) ? FORCE[i] % 6 : randFace();
    const sigma = L.sigma[i] || (Math.random() < 0.5 ? -1 : 1);
    top.startSpin(face, L.slots[i], sigma, i === 0 ? 0 : rand(0.3, 0.55), L.wander);
  });
}

function onTopSettled() {
  pending -= 1;
  if (pending === 0) showResult();
}

function showResult() {
  const list = modeTops[mode];
  const faces = list.map((t) => t.def.faces[t.result]);
  partsEl.replaceChildren(); bigEl.className = 'big';
  let chip, chipCls = mode;

  if (mode === 'move') {
    const [a, b] = faces.map((f) => f.value), dbl = a === b;
    list.forEach((t, i) => {
      if (i) partsEl.append(el('span', '', '+'));
      const c = el('span', 'chip'); const dot = el('i'); dot.style.background = t.def.hud;
      c.append(dot, String(faces[i].value)); partsEl.append(c);
    });
    if (dbl) partsEl.append(el('span', 'badge', 'ÇİFT'));
    bigEl.textContent = String(a + b);
    captionEl.textContent = dbl ? 'Çift geldi · ilerle, sonra bir daha çevir' : `${a + b} kare ilerle`;
    chip = String(a + b); if (dbl) chipCls += ' dbl';
    if (dbl) {
      const c = new THREE.Vector3(), d = new THREE.Vector3();
      list[0].bodyXZ(c); list[1].bodyXZ(d);
      burstConfetti((c.x + d.x) / 2, (c.z + d.z) / 2);
      sfx.chime('double'); buzz([30, 50, 30, 50, 60]);
    } else { sfx.chime('ok'); }
  } else {
    const f = faces[0];
    partsEl.append(el('span', '', mode === 'heist' ? 'Soygun' : 'Kaçış'));
    if (f.kind === 'police') {
      bigEl.textContent = 'KODES'; bigEl.classList.add('word', 'jail');
      captionEl.textContent = 'Yakalandın · doğruca Kodese git';
      chip = 'Kodes'; chipCls += ' jail';
      alarmT = 1.7; alarmEl.classList.remove('on'); void alarmEl.offsetWidth; alarmEl.classList.add('on');
      sfx.chime('police'); buzz([80, 60, 80, 60, 80]);
    } else if (f.kind === 'money') {
      bigEl.textContent = String(f.value);
      captionEl.textContent = `Soygun başarılı · bankadan ${f.value} al`;
      chip = `+${f.value}`; sfx.chime('money');
    } else {
      bigEl.textContent = `${f.value} kart`; bigEl.classList.add('word');
      captionEl.textContent = `Kaçtın · ${f.value} Yolsuzluk kartı çek`;
      chip = `${f.value} kart`; sfx.chime('money');
    }
  }

  history.unshift({ text: chip, cls: chipCls });
  if (history.length > 7) history.pop();
  historyEl.replaceChildren(...history.map((hst) => el('span', hst.cls, hst.text)));

  resultEl.classList.remove('spinning'); void resultEl.offsetWidth; resultEl.classList.add('pop');
  spinLabel.textContent = 'ÇEVİR';
  zoomTarget = 0.93;
  busy = false; document.body.classList.remove('busy');
}

/* ---------- girişler ---------- */
$('spinBtn').addEventListener('click', spin);
document.querySelectorAll('#modes button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
const soundBtn = $('soundBtn');
soundBtn.setAttribute('aria-pressed', String(sfx.on));
soundBtn.addEventListener('click', () => {
  const v = !sfx.on; sfx.setOn(v); soundBtn.setAttribute('aria-pressed', String(v));
  if (v) sfx.resume();
});
const help = $('help');
$('helpBtn').addEventListener('click', () => help.showModal());
help.addEventListener('click', (e) => { if (e.target === help) help.close(); });

window.addEventListener('keydown', (e) => {
  if (help.open || e.repeat) return;
  if (e.code === 'Space' || e.code === 'Enter') {
    if (e.target instanceof HTMLButtonElement) return; // düğmenin kendi tıklaması yeter
    e.preventDefault(); spin();
  } else if (e.key === '1') setMode('move');
  else if (e.key === '2') setMode('heist');
  else if (e.key === '3') setMode('escape');
});

let swipe = null;
canvas.addEventListener('pointerdown', (e) => { swipe = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointerup', (e) => {
  if (!swipe) return;
  const d = Math.hypot(e.clientX - swipe.x, e.clientY - swipe.y), ms = performance.now() - swipe.t;
  swipe = null;
  if (d > 36 && ms < 800) spin();
});
canvas.addEventListener('pointercancel', () => { swipe = null; });

let resizeRaf = 0;
function onResize() {
  cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    fitCamera(false);
    const L = getLayout(mode);
    modeTops[mode].forEach((t, i) => { if (t.state === 'idle') t.slot.copy(L.slots[i]); });
  });
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', onResize);

/* ================================================================== *
 *  Döngü
 * ================================================================== */
let last = performance.now(), time = 0;
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now; time += dt;
  let maxOmega = 0;
  for (const key in tops) {
    const t = tops[key]; t.update(dt, time);
    if (t.state === 'spin' && t.lift < 0.3) maxOmega = Math.max(maxOmega, t.omega);
  }
  sfx.whirr(maxOmega);
  updateSparks(dt); updateConfetti(dt);
  if (alarmT > 0) {
    alarmT = Math.max(0, alarmT - dt);
    const ph = Math.sin(time * 22) > 0 ? 1 : 0, env = Math.min(1, alarmT / 0.5);
    alarmR.intensity = 70 * env * ph; alarmB.intensity = 70 * env * (1 - ph);
  } else { alarmR.intensity = alarmB.intensity = 0; }
  if (Math.abs(tileXTarget - tileX) > 0.002) { tileX += (tileXTarget - tileX) * (1 - Math.exp(-dt * 4)); placeTiles(tileX); }
  updateCamera(dt, time);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

const startMode = DEBUG && ['move', 'heist', 'escape'].includes(params.get('mode')) ? params.get('mode') : 'move';
mode = startMode; setMode(startMode, true); fitCamera(true);
requestAnimationFrame(frame);

/* ---------- yerel sınama kancaları (yalnızca localhost) ---------- */
if (DEBUG) {
  window.__topac = { spin, setMode, tops, upFace, get busy() { return busy; } };
  if (params.has('auto')) setTimeout(spin, 300);
  if (params.has('selftest')) {
    const errors = [], s = { psi: 0, phi: 0, th: 0, om: 0, x: 0, z: 0 }, q = new THREE.Quaternion();
    let checked = 0;
    for (let rep = 0; rep < 40; rep++) {
      for (let k = 0; k < 6; k++) for (const sigma of [-1, 1]) {
        const target = v2(rand(-2, 2), rand(-2, 2));
        const tl = buildTimeline(k, target, sigma, rand(0, 0.5), 0.6);
        tl.sample(tl.T, s); composeQuat(q, s.phi, s.th, s.psi);
        const up = upFace(q); checked++;
        if (up.face !== k || up.y < 0.999) errors.push(`yüz ${k}/${sigma}: üstte ${up.face} (${up.y.toFixed(4)})`);
        const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
        if (Math.abs(axis.y) > 1e-3 || axis.z > -0.9) errors.push(`yüz ${k}: eksen ${axis.toArray().map((n) => n.toFixed(2))}`);
        const bx = s.x + axis.x * HC, bz = s.z + axis.z * HC;
        if (Math.hypot(bx - target.x, bz - target.y) > 1e-3) errors.push(`yüz ${k}: hedef kaçtı`);
        if (Math.abs(minHullY(q) + RIN) > 1e-3) errors.push(`yüz ${k}: zemine oturmadı ${minHullY(q).toFixed(4)}`);
        for (let t = 0; t < tl.T; t += 0.05) { // hiçbir an zemini delmemeli, tablo sürekli olmalı
          tl.sample(t, s);
          if (!Number.isFinite(s.psi + s.phi + s.th + s.x + s.z)) { errors.push(`yüz ${k}: sayı değil t=${t}`); break; }
        }
      }
    }
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 60000; i++) counts[randFace()]++;
    if (counts.some((c) => Math.abs(c - 10000) > 500)) errors.push(`dağılım: ${counts}`);
    const msg = errors.length ? `SELFTEST FAIL ${errors.slice(0, 6).join(' | ')}` : `SELFTEST OK ${checked} çeviriş, dağılım ${counts}`;
    document.title = msg; document.body.dataset.selftest = msg;
  }
}
