// The low-poly world for the "How it works" film. Three islands (your house, the server's post
// office, their house) on a calm sea, plus the props: the note, a chest with two padlocks, a
// "quantum crowbar", keys, and a delivery drone.
//
// Everything here is a pure function of the film time `t` (shot index + progress within the shot),
// which journey.js's video player derives from its clock or scrubber. No state carries between
// frames, so seeking anywhere draws exactly that moment. Loaded on demand (three.js is its own chunk).
import * as THREE from 'three';

const C = {
  cream: 0xf8eee8, offWhite: 0xfdf8f5, sand: 0xf2e3da, beach: 0xead2ad, dirt: 0xc79c70,
  grass: 0x9dca6b, leaf: 0x5f9e55, leafDark: 0x4a8546, trunk: 0x8a5a3c, rock: 0xb8aca2,
  water: 0x8cc3d2, foam: 0xfdf8f5, orange: 0xff5400, ember: 0xba3a00, ink: 0x1e1e21,
  steel: 0xb7bcc3, steelDark: 0x5b6169, gold: 0xf2b134, violet: 0x7b5cff, wood: 0xd9a46a, woodDark: 0xc58a50,
  window: 0x9cc5d3, whatIf: 0xe6dff5,
};

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ease = (t) => t * t * (3 - 2 * t);
const seg = (u, a, b) => ease(clamp01((u - a) / (b - a)));
const bell = (u, a, b) => Math.sin(Math.PI * clamp01((u - a) / (b - a)));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const lerpV = (a, b, k) => a.clone().lerp(b, k);

function random(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

// Places (world units; island tops sit at y = 0.5).
const YOU = V(-16, 0, 3);
const THEM = V(16, 0, 3);
const POST = V(0, 0, -7);
const YOUR_CHEST = V(-16, 1, 6.2);
const THEIR_CHEST = V(16, 1, 6.2);
const ROOF_CHEST = V(0, 3.45, -7.5);
const YOUR_NOTE = V(-16, 2.2, 6.0);
const THEIR_NOTE = V(16, 2.3, 6.9);
const DOOR = V(-16.5, 1.1, 2.7);
const LIFT1 = V(-16, 3.6, 6.2);
const LIFT2 = V(16, 3.6, 6.2);
const DRONE_OFFSET = V(0, 1.6, 0);
const FLIGHT1 = new THREE.CubicBezierCurve3(LIFT1, V(-12, 8, 4), V(-2, 7.5, -7.5), ROOF_CHEST);
const FLIGHT2 = new THREE.CubicBezierCurve3(ROOF_CHEST, V(2, 7.5, -7.5), V(12, 8, 4), LIFT2);

/** Creates the world on `canvas`. Throws if WebGL is unavailable. */
export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const bgCalm = new THREE.Color(C.cream);
  const bgWhatIf = new THREE.Color(C.whatIf);
  scene.background = bgCalm.clone();
  scene.fog = new THREE.Fog(C.cream, 48, 120);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);

  scene.add(new THREE.HemisphereLight(0xfff6ee, 0xc9b39c, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 2.1);
  sun.position.set(14, 26, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 22, bottom: -22, near: 1, far: 80 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const mats = new Map();
  const mat = (color, extra = {}) => {
    const key = `${color}|${JSON.stringify(extra)}`;
    if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, metalness: 0, ...extra }));
    return mats.get(key);
  };
  const mesh = (geometry, material, { cast = true, receive = false } = {}) => {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = cast;
    m.receiveShadow = receive;
    return m;
  };

  // ----- sea, islands, scenery ---------------------------------------------------------------
  const sea = mesh(new THREE.PlaneGeometry(400, 400), mat(C.water, { roughness: 0.55 }), { cast: false, receive: true });
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -0.2;
  scene.add(sea);

  function island(center, r, seed, clear) {
    const rnd = random(seed);
    const g = new THREE.Group();
    g.position.copy(center);
    const beach = mesh(new THREE.CylinderGeometry(r * 1.14, r * 1.3, 0.6, 11), mat(C.beach), { cast: false, receive: true });
    beach.position.y = -0.35;
    const top = mesh(new THREE.CylinderGeometry(r, r * 1.05, 0.9, 11), [mat(C.dirt), mat(C.grass), mat(C.dirt)], { cast: false, receive: true });
    top.position.y = 0.05;
    const foam = mesh(new THREE.RingGeometry(r * 1.3, r * 1.45, 22), mat(C.foam, { transparent: true, opacity: 0.7 }), { cast: false });
    foam.rotation.x = -Math.PI / 2;
    foam.position.y = -0.17;
    g.add(beach, top, foam);
    for (let i = 0; i < 26; i += 1) {
      const a = rnd() * Math.PI * 2;
      const d = r * (0.35 + rnd() * 0.58);
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      if (clear.some(([cx, cz, cr]) => (x - cx) ** 2 + (z - cz) ** 2 < cr * cr)) continue;
      if (rnd() < 0.78) {
        const tree = new THREE.Group();
        const s = 0.75 + rnd() * 0.6;
        const trunk = mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.6, 5), mat(C.trunk));
        trunk.position.y = 0.3;
        const leaves = mesh(new THREE.ConeGeometry(0.72, 1.5, 6), mat(rnd() < 0.5 ? C.leaf : C.leafDark));
        leaves.position.y = 1.25;
        tree.add(trunk, leaves);
        tree.scale.setScalar(s);
        tree.position.set(x, 0.5, z);
        tree.rotation.y = rnd() * 3;
        g.add(tree);
      } else {
        const rock = mesh(new THREE.DodecahedronGeometry(0.32, 0), mat(C.rock));
        rock.scale.set(1 + rnd(), 0.6 + rnd() * 0.4, 1 + rnd() * 0.6);
        rock.position.set(x, 0.6, z);
        g.add(rock);
      }
    }
    scene.add(g);
    return g;
  }

  function house(at, roofColor) {
    const g = new THREE.Group();
    g.position.copy(at);
    const body = mesh(new THREE.BoxGeometry(2.4, 1.7, 2.2), mat(C.offWhite), { receive: true });
    body.position.y = 0.5 + 0.85;
    const roof = mesh(new THREE.ConeGeometry(2.0, 1.3, 4), mat(roofColor));
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 0.5 + 1.7 + 0.65;
    const door = mesh(new THREE.BoxGeometry(0.52, 0.92, 0.06), mat(C.ink));
    door.position.set(0, 0.5 + 0.46, 1.11);
    const chimney = mesh(new THREE.BoxGeometry(0.3, 0.7, 0.3), mat(C.ember));
    chimney.position.set(0.7, 3.05, -0.3);
    g.add(body, roof, door, chimney);
    for (const x of [-0.75, 0.75]) {
      const w = mesh(new THREE.BoxGeometry(0.42, 0.42, 0.06), mat(C.window, { roughness: 0.3 }));
      w.position.set(x, 1.55, 1.11);
      g.add(w);
    }
    scene.add(g);
  }

  function postOffice(at) {
    const g = new THREE.Group();
    g.position.copy(at);
    const body = mesh(new THREE.BoxGeometry(3.4, 2.2, 3), mat(C.sand), { receive: true });
    body.position.y = 0.5 + 1.1;
    const roof = mesh(new THREE.BoxGeometry(3.7, 0.25, 3.3), mat(C.ink), { receive: true });
    roof.position.y = 0.5 + 2.2 + 0.125;
    const pad = mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.05, 18), mat(C.offWhite), { receive: true });
    pad.position.set(0, 2.98, -0.5);
    const sign = mesh(new THREE.BoxGeometry(1.8, 0.5, 0.08), mat(C.orange));
    sign.position.set(0, 0.5 + 1.75, 1.54);
    const door = mesh(new THREE.BoxGeometry(0.8, 1.1, 0.06), mat(C.ink));
    door.position.set(0, 0.5 + 0.55, 1.52);
    const mast = mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.7, 6), mat(C.steelDark));
    mast.position.set(1.4, 3.8, -1.2);
    const beacon = mesh(new THREE.SphereGeometry(0.16, 8, 6), mat(C.orange, { emissive: C.orange, emissiveIntensity: 0.4 }));
    beacon.position.set(1.4, 4.7, -1.2);
    g.add(body, roof, pad, sign, door, mast, beacon);
    scene.add(g);
  }

  island(YOU, 6.5, 11, [[-0.5, -1.5, 2.8], [0, 3.2, 2.4]]);
  island(THEM, 6.5, 29, [[0.5, -1.5, 2.8], [0, 3.2, 2.4]]);
  island(POST, 5.5, 47, [[0, -0.5, 3.0]]);
  island(V(-3, 0, 14), 2.4, 63, []);
  island(V(30, 0, -12), 3.4, 71, []);
  house(V(-16.5, 0, 1.5), C.orange);
  house(V(16.5, 0, 1.5), C.ember);
  postOffice(V(0, 0, -7));

  const clouds = new THREE.Group();
  const cloudRnd = random(5);
  for (let i = 0; i < 7; i += 1) {
    const c = new THREE.Group();
    for (let j = 0; j < 4; j += 1) {
      const puff = mesh(new THREE.IcosahedronGeometry(0.9 + cloudRnd() * 0.8, 0), mat(C.offWhite), { cast: false });
      puff.position.set(j * 1.1 - 1.6, cloudRnd() * 0.5, cloudRnd() * 0.8);
      c.add(puff);
    }
    c.position.set(-40 + i * 13 + cloudRnd() * 6, 13 + cloudRnd() * 4, -20 + cloudRnd() * 30);
    clouds.add(c);
  }
  scene.add(clouds);

  // ----- props -------------------------------------------------------------------------------
  const anchors = {};
  const anchor = (name, parent, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); anchors[name] = o; return o; };

  // The note (the message itself).
  const note = new THREE.Group();
  const paperMat = new THREE.MeshStandardMaterial({ color: C.offWhite, flatShading: true, roughness: 0.9, emissive: 0xff8a3d, emissiveIntensity: 0 });
  note.add(mesh(new THREE.BoxGeometry(1.0, 0.05, 1.3), paperMat));
  const lines = [-0.35, -0.1, 0.15].map((z, i) => {
    const geo = new THREE.BoxGeometry(i === 2 ? 0.45 : 0.7, 0.06, 0.07);
    geo.translate((i === 2 ? 0.45 : 0.7) / 2, 0, 0);
    const line = mesh(geo, mat(C.ink), { cast: false });
    line.position.set(-0.35, 0.03, z);
    note.add(line);
    return line;
  });
  anchor('note', note, 0, 0.5, 0);
  scene.add(note);

  // The chest, its lid and two padlocks.
  const chest = new THREE.Group();
  chest.add(mesh(new THREE.BoxGeometry(1.6, 1.0, 1.2), mat(C.wood), { receive: true }));
  const trim = mesh(new THREE.BoxGeometry(1.64, 0.14, 1.24), mat(C.woodDark));
  trim.position.y = -0.43;
  chest.add(trim);
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.5, -0.6);
  const lid = mesh(new THREE.BoxGeometry(1.66, 0.32, 1.26), mat(C.woodDark));
  lid.position.set(0, 0.16, 0.6);
  lidPivot.add(lid);
  chest.add(lidPivot);
  const tag = mesh(new THREE.BoxGeometry(0.03, 0.34, 0.52), mat(C.offWhite));
  tag.position.set(0.82, 0.08, 0);
  chest.add(tag);
  const tagLines = mesh(new THREE.BoxGeometry(0.035, 0.05, 0.36), mat(C.ink), { cast: false });
  tagLines.position.set(0.83, 0.12, 0);
  chest.add(tagLines);
  anchor('tag', chest, 0.86, 0.1, 0);
  anchor('inside', chest, -0.25, -0.1, 0.62);

  function padlock(x, w, h, d, bodyColor, shackleColor, r, tube) {
    const g = new THREE.Group();
    g.position.set(x, 0.42, 0.66);
    const body = mesh(new THREE.BoxGeometry(w, h, d), mat(bodyColor, { roughness: 0.5, metalness: 0.2 }));
    body.position.y = -h / 2;
    const shackle = mesh(new THREE.TorusGeometry(r, tube, 8, 18, Math.PI), mat(shackleColor, { roughness: 0.35, metalness: 0.5 }));
    const hole = mesh(new THREE.BoxGeometry(w * 0.16, h * 0.32, 0.02), mat(C.ink), { cast: false });
    hole.position.set(0, -h * 0.55, d / 2 + 0.005);
    g.add(body, shackle, hole);
    chest.add(g);
    return { g, body, shackle, base: g.position.clone() };
  }
  const lockA = padlock(-0.38, 0.4, 0.36, 0.16, C.steelDark, C.steel, 0.13, 0.035);
  const lockB = padlock(0.38, 0.5, 0.46, 0.22, C.orange, C.ink, 0.16, 0.055);
  anchor('lockA', lockA.g, 0, -0.1, 0.1);
  anchor('lockB', lockB.g, 0, -0.1, 0.12);
  scene.add(chest);

  // The "quantum crowbar" (a future attacker), its shards, and the spark when it bounces off.
  const violet = new THREE.MeshStandardMaterial({ color: C.violet, emissive: 0x5a3cff, emissiveIntensity: 0.7, flatShading: true, roughness: 0.4 });
  const crowbar = new THREE.Group();
  const bar = new THREE.Group();
  const shaft = mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 6), violet);
  shaft.position.y = 0.95;
  const hook = mesh(new THREE.TorusGeometry(0.17, 0.05, 6, 12, Math.PI * 1.15), violet);
  hook.position.set(0.17, 1.9, 0);
  bar.add(shaft, hook);
  bar.rotation.z = 0.75;
  crowbar.add(bar);
  const shards = Array.from({ length: 8 }, () => {
    const s = mesh(new THREE.OctahedronGeometry(0.07, 0), violet, { cast: false });
    crowbar.add(s);
    return s;
  });
  anchor('crowbar', crowbar, -0.6, 1.2, 0);
  scene.add(crowbar);
  const spark = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), new THREE.MeshBasicMaterial({ color: C.orange, transparent: true }));
  scene.add(spark);

  // Keys: the one that is used and destroyed, and the next one.
  function makeKey(color) {
    const outer = new THREE.Group();
    const inner = new THREE.Group();
    const m = mat(color, { roughness: 0.35, metalness: 0.45 });
    const bow = mesh(new THREE.TorusGeometry(0.2, 0.06, 6, 14), m);
    const stem = mesh(new THREE.BoxGeometry(0.62, 0.08, 0.08), m);
    stem.position.x = 0.5;
    const t1 = mesh(new THREE.BoxGeometry(0.08, 0.16, 0.08), m);
    t1.position.set(0.66, -0.1, 0);
    const t2 = mesh(new THREE.BoxGeometry(0.08, 0.12, 0.08), m);
    t2.position.set(0.8, -0.08, 0);
    inner.add(bow, stem, t1, t2);
    outer.add(inner);
    scene.add(outer);
    return { outer, inner };
  }
  const key1 = makeKey(C.gold);
  const key2 = makeKey(C.orange);
  anchor('key1', key1.outer, 0, 0.25, 0);
  anchor('key2', key2.outer, 0, 0.3, 0);
  const dustDirs = Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2;
    return V(Math.cos(a), 0.4 + ((i * 7) % 5) * 0.2, Math.sin(a) * 0.6).normalize();
  });
  const dust = dustDirs.map(() => {
    const d = mesh(new THREE.TetrahedronGeometry(0.07, 0), mat(C.gold, { metalness: 0.4, roughness: 0.4 }), { cast: false });
    scene.add(d);
    return d;
  });

  // The delivery drone and its tether.
  const drone = new THREE.Group();
  drone.add(mesh(new THREE.BoxGeometry(0.9, 0.22, 0.9), mat(C.ink)));
  const light = mesh(new THREE.BoxGeometry(0.26, 0.1, 0.26), mat(C.orange, { emissive: C.orange, emissiveIntensity: 0.5 }));
  light.position.y = 0.15;
  drone.add(light);
  for (const r of [Math.PI / 4, -Math.PI / 4]) {
    const arm = mesh(new THREE.BoxGeometry(2.0, 0.07, 0.12), mat(C.ink));
    arm.rotation.y = r;
    drone.add(arm);
  }
  const rotors = [[0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([x, z]) => {
    const rotor = new THREE.Group();
    rotor.position.set(x, 0.12, z);
    const blade = mesh(new THREE.BoxGeometry(0.75, 0.025, 0.1), mat(C.steel), { cast: false });
    const blade2 = blade.clone();
    blade2.rotation.y = Math.PI / 2;
    const disc = mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.01, 16), mat(C.offWhite, { transparent: true, opacity: 0.35 }), { cast: false });
    rotor.add(blade, blade2, disc);
    drone.add(rotor);
    return rotor;
  });
  scene.add(drone);
  const rope = mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 5), mat(C.ink), { cast: false });
  scene.add(rope);

  // ----- one frame ---------------------------------------------------------------------------
  let width = 1;
  let height = 1;
  const tmp = new THREE.Vector3();

  function pose(t) {
    const s = Math.min(8, Math.max(0, Math.floor(t)));
    const u = clamp01(t - s);

    // The "what if" shot is tinted violet, fading in and out with the scroll.
    const tint = s === 3 ? Math.min(seg(u, 0, 0.12), 1 - seg(u, 0.9, 1)) : 0;
    scene.background.copy(bgCalm).lerp(bgWhatIf, tint);
    scene.fog.color.copy(scene.background);

    clouds.position.x = t * 0.9;

    // Chest position.
    let chestPos = YOUR_CHEST;
    if (s === 5) chestPos = u < 0.12 ? YOUR_CHEST : u < 0.25 ? lerpV(YOUR_CHEST, LIFT1, seg(u, 0.12, 0.25)) : FLIGHT1.getPoint(seg(u, 0.25, 1));
    else if (s === 6) chestPos = u < 0.55 ? ROOF_CHEST : FLIGHT2.getPoint(seg(u, 0.55, 1));
    else if (s === 7) chestPos = lerpV(LIFT2, THEIR_CHEST, seg(u, 0, 0.15));
    else if (s >= 8) chestPos = THEIR_CHEST;
    chest.visible = s >= 2;
    chest.position.copy(chestPos);
    const flying = (s === 5 && u > 0.25) || (s === 6 && u > 0.55);
    chest.rotation.z = flying ? Math.sin(t * 9) * 0.04 : 0;

    // Lid: open while the note goes in, closed in transit, open again at their house.
    const open = s === 2 ? 1 - seg(u, 0.25, 0.45) : s === 7 ? seg(u, 0.5, 0.68) : s >= 8 ? 1 : 0;
    lidPivot.rotation.x = -1.9 * open;

    // Padlocks.
    const setLock = (lock, k, { dz = 0, dy = 0 } = {}) => {
      lock.g.visible = k > 0.001;
      lock.g.position.set(lock.base.x, lock.base.y + dy, lock.base.z + dz);
      lock.g.scale.setScalar(Math.max(0.001, 0.55 + 0.45 * k));
    };
    lockA.shackle.position.set(0, 0, 0);
    lockA.shackle.rotation.set(0, 0, 0);
    lockA.body.rotation.set(0, 0, 0);
    lockB.g.rotation.set(0, 0, 0);
    if (s < 2 || s >= 8) { setLock(lockA, 0); setLock(lockB, 0); }
    else if (s === 2) {
      const a = seg(u, 0.45, 0.62);
      const b = seg(u, 0.62, 0.82);
      setLock(lockA, a, { dy: (1 - a) * 0.6 });
      setLock(lockB, b, { dy: (1 - b) * 0.6 });
      if (a === 0) lockA.g.visible = false;
      if (b === 0) lockB.g.visible = false;
    } else if (s === 7) {
      const a = 1 - seg(u, 0.25, 0.4);
      const b = 1 - seg(u, 0.33, 0.48);
      setLock(lockA, a, { dz: (1 - a) * 0.6, dy: -(1 - a) * 0.3 });
      setLock(lockB, b, { dz: (1 - b) * 0.6, dy: -(1 - b) * 0.3 });
      if (a === 0) lockA.g.visible = false;
      if (b === 0) lockB.g.visible = false;
    } else {
      setLock(lockA, 1);
      setLock(lockB, 1);
      if (s === 3) {
        // The classic lock is pried open: the shackle pops, then falls to the grass.
        const pop = seg(u, 0.45, 0.6);
        const fall = seg(u, 0.6, 0.78);
        lockA.shackle.position.set(fall * 0.35, pop * 0.32 - fall * 1.25, fall * 0.25);
        lockA.shackle.rotation.z = pop * 0.6 + fall * 2.2;
        lockA.body.rotation.z = seg(u, 0.6, 0.75) * 0.3;
        lockB.g.rotation.z = Math.sin((u - 0.78) * 60) * 0.12 * bell(u, 0.78, 0.92);
      }
    }

    // The note.
    note.visible = s === 1 || (s === 2 && u < 0.3) || (s === 7 && u > 0.6) || s >= 8;
    paperMat.emissiveIntensity = 0;
    lines.forEach((line) => { line.scale.x = 1; });
    if (s === 1) {
      const k = seg(u, 0, 0.45);
      note.position.copy(lerpV(DOOR, YOUR_NOTE, k));
      note.scale.setScalar(0.3 + 0.7 * k);
      note.rotation.set(1.2, Math.sin(u * 3) * 0.12, 0);
      lines.forEach((line, i) => { line.scale.x = Math.max(0.001, seg(u, 0.45 + i * 0.15, 0.6 + i * 0.15)); });
    } else if (s === 2) {
      const k = seg(u, 0, 0.3);
      note.position.copy(lerpV(YOUR_NOTE, YOUR_CHEST.clone().add(V(0, 0.2, 0)), k));
      note.scale.setScalar(1 - 0.55 * k);
      note.rotation.set(1.2 * (1 - k), 0, 0);
    } else if (s >= 7) {
      const k = s >= 8 ? 1 : seg(u, 0.65, 0.9);
      note.position.copy(lerpV(THEIR_CHEST.clone().add(V(0, 0.1, 0)), THEIR_NOTE, k));
      note.scale.setScalar(0.45 + 0.65 * k);
      note.rotation.set(1.2 * k, 0, 0);
      paperMat.emissiveIntensity = 0.45 * k;
    }

    // The crowbar ("what if").
    crowbar.visible = s === 3;
    spark.visible = false;
    if (s === 3) {
      const out = V(-13.4, 3.5, 8.8);
      const atA = V(-16.25, 1.45, 7.15);
      const atB = V(-15.5, 1.45, 7.2);
      let p = out;
      if (u < 0.3) p = lerpV(out, atA, seg(u, 0, 0.3));
      else if (u < 0.6) p = atA;
      else if (u < 0.75) p = lerpV(atA, atB, seg(u, 0.6, 0.75));
      else if (u < 0.82) p = lerpV(atB, atB.clone().add(V(0, 0, -0.12)), seg(u, 0.75, 0.8));
      else p = lerpV(atB, out, seg(u, 0.82, 1));
      crowbar.position.copy(p);
      crowbar.rotation.set(0, -0.5, bell(u, 0.3, 0.45) * 0.45 - seg(u, 0.82, 1) * 1.4);
      shards.forEach((sh, i) => {
        const a = t * 2.2 + (i / shards.length) * Math.PI * 2;
        sh.position.set(Math.cos(a) * 0.55 - 0.4, 0.9 + Math.sin(a * 1.3) * 0.35, Math.sin(a) * 0.55);
        sh.rotation.set(a, a * 0.7, 0);
      });
      const k = bell(u, 0.78, 0.92);
      spark.visible = k > 0.01;
      spark.position.set(-15.62, 1.25, 7.0);
      spark.scale.setScalar(0.3 + k * 1.2);
      spark.material.opacity = k;
      spark.rotation.set(u * 9, u * 7, 0);
    }

    // Keys.
    key1.outer.visible = s === 4 && u < 0.62;
    key2.outer.visible = s === 4 && u > 0.68;
    dust.forEach((d) => { d.visible = false; });
    if (s === 4) {
      const hole = YOUR_CHEST.clone().add(V(0.38, 0.13, 0.98));
      key1.outer.position.copy(lerpV(V(-15.3, 3.0, 8.2), hole, seg(u, 0, 0.2)));
      key1.outer.rotation.set(0, Math.PI / 2, 0);
      key1.inner.rotation.set(seg(u, 0.2, 0.35) * Math.PI / 2, 0, 0);
      const gone = seg(u, 0.4, 0.62);
      key1.inner.scale.setScalar(Math.max(0.001, 1 - gone));
      dust.forEach((d, i) => {
        d.visible = gone > 0 && gone < 1;
        d.position.copy(hole).addScaledVector(dustDirs[i], 0.2 + gone * 1.3).add(V(0, gone * 0.4, 0.4));
        d.scale.setScalar(Math.max(0.001, 1 - gone));
        d.rotation.set(gone * 6 + i, gone * 4, 0);
      });
      const next = seg(u, 0.68, 0.85);
      key2.outer.position.set(-15.0, 1.9 + next * 0.3, 7.6);
      key2.outer.rotation.set(0, -0.4 + u * 1.2, 0.3);
      key2.outer.scale.setScalar(Math.max(0.001, next));
    }

    // Drone.
    let dronePos = null;
    let carrying = false;
    if (s === 5) {
      dronePos = u < 0.12 ? lerpV(V(-16, 9, 4.5), YOUR_CHEST.clone().add(DRONE_OFFSET), seg(u, 0, 0.12)) : chestPos.clone().add(DRONE_OFFSET);
      carrying = u >= 0.12;
    } else if (s === 6) {
      dronePos = chestPos.clone().add(DRONE_OFFSET);
      carrying = true;
    } else if (s === 7 && u < 0.42) {
      dronePos = u < 0.15 ? chestPos.clone().add(DRONE_OFFSET) : lerpV(THEIR_CHEST.clone().add(DRONE_OFFSET), V(16, 9, 3), seg(u, 0.15, 0.4));
      carrying = u < 0.15;
    }
    drone.visible = Boolean(dronePos);
    if (dronePos) {
      drone.position.copy(dronePos);
      drone.rotation.set(flying ? 0.14 : 0, flying && s === 6 ? 0.5 : -0.4, flying ? Math.sin(t * 7) * 0.05 : 0);
      rotors.forEach((r, i) => { r.rotation.y = t * 40 + i; });
    }
    rope.visible = carrying;
    if (carrying) {
      const top = chestPos.y + 0.82;
      const bottom = dronePos.y - 0.11;
      rope.scale.y = Math.max(0.01, bottom - top);
      rope.position.set(chestPos.x, (top + bottom) / 2, chestPos.z);
    }

    // Camera.
    const shotCam = {
      0: [V(2, 30, 40), V(-4, 25, 35), V(0, 0, -1), V(-2, 0, 0)],
      1: [V(-12, 3.6, 12.2), V(-13.2, 3.0, 10.8), V(-16.2, 1.7, 4.5), V(-16, 1.9, 5.6)],
      2: [V(-13.6, 2.7, 9.6), V(-14.4, 2.3, 8.9), V(-16, 1.1, 6.2), V(-16, 1.1, 6.2)],
      3: [V(-18.7, 2.2, 9.4), V(-18.0, 1.9, 8.7), V(-16.1, 1.2, 6.4), V(-16.1, 1.2, 6.4)],
      4: [V(-15.4, 2.3, 10), V(-15.4, 2.0, 9.2), V(-15.7, 1.4, 6.6), V(-15.6, 1.4, 6.6)],
      7: [V(19.8, 3.8, 11.8), V(18.8, 3.1, 10.6), V(16, 1.5, 6.2), V(16, 1.6, 6.4)],
      8: [V(8, 22, 32), V(2, 30, 42), V(3, 0, 0), V(0, 0, -1)],
    };
    let pos;
    let target;
    // Close-ups sit back a little so the caption at the bottom never hides the subject.
    let near = { 1: 1.35, 2: 1.6, 3: 1.55, 4: 1.55, 7: 1.5 }[s] ?? 1;
    if (shotCam[s]) {
      const [p0, p1, t0, t1] = shotCam[s];
      pos = lerpV(p0, p1, u);
      target = lerpV(t0, t1, u);
    } else {
      const chasePos = chestPos.clone().add(V(3, 4.6, 9));
      const chaseTarget = chestPos.clone().add(V(0, 0.6, 0));
      if (s === 5) {
        const w = seg(u, 0.18, 0.36);
        pos = lerpV(lerpV(V(-11.6, 3.9, 12.6), V(-12.2, 4.6, 12.8), u), chasePos, w);
        target = lerpV(YOUR_CHEST.clone().add(V(0, 0.8, 0)), chaseTarget, w);
      } else {
        const w = seg(u, 0, 0.15) * (1 - seg(u, 0.55, 0.7));
        pos = lerpV(chasePos, V(4.4, 4.7, -3.2), w);
        target = lerpV(chaseTarget, ROOF_CHEST.clone().add(V(0.2, -0.3, 0)), w);
        near = 1 + 0.45 * w;
      }
    }
    // Portrait screens: pull back and widen so the subject still fits.
    const aspect = width / height;
    const pull = (aspect < 0.75 ? 1.6 : aspect < 1.1 ? 1.25 : 1) * near;
    camera.fov = aspect < 0.75 ? 50 : 38;
    camera.position.copy(target).add(pos.clone().sub(target).multiplyScalar(pull));
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }

  return {
    render(t) {
      pose(t);
      renderer.render(scene, camera);
    },
    resize(w, h) {
      width = Math.max(1, w);
      height = Math.max(1, h);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
    },
    /** Screen position (CSS px within the canvas) of a named anchor, for the HTML callouts. */
    project(name) {
      const o = anchors[name];
      if (!o) return null;
      let visible = true;
      for (let p = o; p; p = p.parent) if (!p.visible) visible = false;
      o.getWorldPosition(tmp);
      tmp.project(camera);
      return { x: (tmp.x + 1) / 2 * width, y: (1 - tmp.y) / 2 * height, visible: visible && tmp.z < 1 };
    },
    dispose() {
      scene.traverse((o) => {
        o.geometry?.dispose();
        const m = o.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose()); else m?.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
