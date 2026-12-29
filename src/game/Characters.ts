import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { createAllGuns, type GunId } from './guns.js';

/**
 * Online characters: only the two cats.
 * 崽崽 = golden British Shorthair （金渐层）, green eyes;
 * kiki = white/grey tabby, green eyes.
 *
 * Full procedural modeling: a jointed hierarchy (body-root ->
 * head / arm-l/r with elbows / leg-l/r with knees / segmented tail)
 * so Game's pose state machine (run swing, sprint lean, jump tuck,
 * land squash, shove stagger, reload reach, knife swing, item-use
 * poses) moves real limbs instead of floating spheres. The cat
 * faces -Z; total height ~1.9 (name label sits at y=2.15).
 *
 * Fine detail (whiskers, stripes, toe beans, ear tufts) is tagged
 * userData.detailHigh and hidden on the low quality tier via
 * setCharacterDetail / setDefaultCharacterDetail.
 */
export type CharacterId = 'zaizai' | 'kiki';

export const CHARACTERS: Array<{ id: CharacterId; label: string }> = [
  { id: 'zaizai', label: '🐱 崽崽' },
  { id: 'kiki', label: '🤍 kiki' },
];

interface CatPalette {
  fur: number;
  furLight: number; // cheeks / chest / socks
  saddle: number; // back two-tone
  stripe: number;
  cream: number; // belly / muzzle / paws
  eye: number;
  eyeDark: number;
  innerEar: number;
  nose: number;
  pad: number;
}

const PALETTES: Record<CharacterId, CatPalette> = {
  // 金渐层: warm golden coat, cream belly/muzzle, orange-brown tabby
  // stripes, green eyes.
  zaizai: {
    fur: 0xf0a24a, furLight: 0xf7c177, saddle: 0xe08a35,
    stripe: 0xc96a1e, cream: 0xfff1dd, eye: 0x35b567,
    eyeDark: 0x1e7a46, innerEar: 0xfda4af, nose: 0xf472b6, pad: 0xfb9eb4,
  },
  // kiki: snow-white coat, grey tabby saddle/stripes/ear tips/tail
  // rings, green eyes, pink nose.
  kiki: {
    fur: 0xf7f5f2, furLight: 0xffffff, saddle: 0xdde3ea,
    stripe: 0x8d99a9, cream: 0xfff8ee, eye: 0x35b567,
    eyeDark: 0x1e7a46, innerEar: 0xffc2d1, nose: 0xf472b6, pad: 0xfb9eb4,
  },
};

/** Per-cat material cache: shared materials, fewer shader programs. */
class Kit {
  private cache = new Map<string, THREE.MeshStandardMaterial>();
  constructor() {}

  mat(color: number, roughness = 0.92): THREE.MeshStandardMaterial {
    const key = `${color}/${roughness}`;
    let m = this.cache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, envMapIntensity: 0.35 });
      this.cache.set(key, m);
    }
    return m;
  }

  sph(r: number, color: number, x = 0, y = 0, z = 0,
      sx = 1, sy = 1, sz = 1, detail = false): THREE.Mesh {
    const seg = r >= 0.16 ? [22, 16] : r >= 0.07 ? [16, 12] : [12, 9];
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(r, seg[0], seg[1]), this.mat(color));
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    if (detail) m.userData.detailHigh = true;
    return m;
  }

  /** Capsule along Y, centered. */
  cap(r: number, len: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
    const m = new THREE.Mesh(
      new THREE.CapsuleGeometry(r, len, 6, 14), this.mat(color));
    m.position.set(x, y, z);
    return m;
  }

  cone(r: number, h: number, color: number, x = 0, y = 0, z = 0,
       detail = false): THREE.Mesh {
    const m = new THREE.Mesh(
      new THREE.ConeGeometry(r, h, 20), this.mat(color));
    m.position.set(x, y, z);
    if (detail) m.userData.detailHigh = true;
    return m;
  }

  box(w: number, h: number, d: number, color: number,
      x = 0, y = 0, z = 0, detail = false): THREE.Mesh {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d), this.mat(color));
    m.position.set(x, y, z);
    if (detail) m.userData.detailHigh = true;
    return m;
  }

  torus(r: number, tube: number, color: number, x = 0, y = 0, z = 0,
        arc = Math.PI * 2, detail = false): THREE.Mesh {
    const m = new THREE.Mesh(
      new THREE.TorusGeometry(r, tube, 10, 28, arc), this.mat(color));
    m.position.set(x, y, z);
    if (detail) m.userData.detailHigh = true;
    return m;
  }
}


/** Small helpers kept for cosmetics (not palette-shared). */
function mat(color: number, roughness = 0.9): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, envMapIntensity: 0.35 });
}
function sphere(r: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat(color));
  m.position.set(x, y, z);
  return m;
}
function box(w: number, h: number, d: number, color: number,
             x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  return m;
}

function buildHead(p: CatPalette, k: Kit): THREE.Group {
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 1.3, 0);
  // Skull + lighter forehead dome.
  head.add(k.sph(0.4, p.fur, 0, 0, 0, 1.06, 0.94, 0.96));
  head.add(k.sph(0.31, p.furLight, 0, 0.12, -0.15, 1.0, 0.68, 0.82));
  for (const side of [-1, 1]) {
    // Chubby cheeks + cheek fluff points.
    head.add(k.sph(0.2, p.furLight, side * 0.27, -0.14, -0.19, 0.92, 0.85, 0.9));
    const fluff = k.cone(0.11, 0.26, p.furLight, side * 0.42, -0.17, -0.04);
    fluff.rotation.z = -side * 1.95;
    fluff.scale.set(1, 1, 0.55);
    head.add(fluff);
    // Cheek stripes.
    for (let i = 0; i < 2; i++) {
      const s = k.box(0.015, 0.035, 0.15, p.stripe,
        side * 0.415, -0.05 - i * 0.11, -0.17 + i * 0.03, true);
      s.rotation.set(0.15, side * 0.5, side * 0.25);
      head.add(s);
    }
    // Eye: dark rim, green iris, vertical pupil, double highlight,
    // upper lid + liner arc.
    const eye = new THREE.Group();
    eye.position.set(side * 0.165, 0.05, -0.34);
    eye.rotation.y = side * 0.18;
    eye.add(k.sph(0.09, p.eyeDark, 0, 0, 0.008, 0.94, 1.1, 0.52));
    eye.add(k.sph(0.082, p.eye, 0, 0, -0.012, 0.92, 1.08, 0.55));
    eye.add(k.sph(0.034, 0x14201a, 0, 0, -0.052, 0.55, 1.55, 0.4));
    eye.add(k.sph(0.023, 0xffffff, -0.026, 0.034, -0.062));
    eye.add(k.sph(0.011, 0xffffff, 0.024, -0.036, -0.06, 1, 1, 1, true));
    const lid = k.sph(0.094, p.fur, 0, 0.062, 0.012, 1.0, 0.52, 0.55);
    eye.add(lid);
    const liner = k.torus(0.088, 0.009, 0x4a3428, 0, 0.004, -0.038, Math.PI, true);
    liner.scale.set(0.95, 1.08, 1);
    eye.add(liner);
    head.add(eye);
    // Ear: outer shell, pink inner, white inner fluff, dark tip tuft.
    const ear = new THREE.Group();
    ear.name = side < 0 ? 'ear-l' : 'ear-r';
    ear.position.set(side * 0.24, 0.29, 0.02);
    const outer = k.cone(0.175, 0.4, p.fur, 0, 0.15, 0);
    outer.rotation.z = -side * 0.17;
    outer.scale.set(1, 1, 0.58);
    ear.add(outer);
    const tip = k.cone(0.04, 0.1, p.stripe, side * 0.058, 0.345, 0, true);
    tip.rotation.z = -side * 0.17;
    tip.scale.set(1, 1, 0.55);
    ear.add(tip);
    const inner = k.cone(0.105, 0.25, p.innerEar, side * 0.012, 0.11, -0.055);
    inner.rotation.z = -side * 0.17;
    inner.scale.set(1, 1, 0.38);
    ear.add(inner);
    const earFluff = k.cone(0.06, 0.17, p.cream, side * 0.01, 0.08, -0.085, true);
    earFluff.rotation.z = -side * 0.1;
    earFluff.scale.set(1, 1, 0.35);
    ear.add(earFluff);
    head.add(ear);
    // Whiskers: three per side fanning from the muzzle.
    for (let i = 0; i < 3; i++) {
      const w = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0035, 0.0018, 0.36, 5),
        k.mat(0xffffff, 0.4));
      w.position.set(side * 0.31, -0.09 - i * 0.045, -0.37);
      w.rotation.set(0, -side * 0.32, side * (1.32 + (i - 1) * 0.16));
      w.userData.detailHigh = true;
      head.add(w);
    }
    // Blush.
    const blush = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 14, 10),
      new THREE.MeshStandardMaterial({ color: 0xffa8bc, roughness: 1,
        transparent: true, opacity: 0.55 }));
    blush.position.set(side * 0.3, -0.13, -0.3);
    blush.scale.set(1.15, 0.6, 0.45);
    head.add(blush);
  }
  // Forehead "M" tabby stripes hugging the skull.
  const mStripes: Array<[number, number, number, number]> = [
    // x, y, z, tiltZ
    [0, 0.29, -0.27, 0], [-0.11, 0.28, -0.285, 0.18],
    [0.11, 0.28, -0.285, -0.18], [-0.21, 0.245, -0.275, 0.38],
    [0.21, 0.245, -0.275, -0.38],
  ];
  for (const [x, y, z, tz] of mStripes) {
    const s = k.box(0.034, 0.115, 0.016, p.stripe, x, y, z, true);
    s.rotation.set(-0.85, 0, tz);
    head.add(s);
  }
  // Muzzle: two cream lobes, chin, nose, philtrum, ω mouth.
  for (const side of [-1, 1]) {
    head.add(k.sph(0.102, p.cream, side * 0.09, -0.17, -0.315, 1.05, 0.8, 0.85));
    const mouth = k.torus(0.042, 0.0085, 0x9a5b4f,
      side * 0.042, -0.195, -0.405, Math.PI * 0.85, true);
    mouth.rotation.z = Math.PI * 1.08 + side * 0.12;
    head.add(mouth);
  }
  head.add(k.sph(0.09, p.cream, 0, -0.255, -0.29, 1.15, 0.68, 0.8));
  head.add(k.sph(0.044, p.nose, 0, -0.095, -0.41, 1.35, 0.78, 0.62));
  head.add(k.box(0.013, 0.05, 0.012, 0xd97b8f, 0, -0.155, -0.412, true));
  return head;
}

function buildArm(p: CatPalette, k: Kit, side: -1 | 1): THREE.Group {
  const arm = new THREE.Group();
  arm.name = side < 0 ? 'arm-l' : 'arm-r';
  arm.position.set(side * 0.4, 0.96, -0.04);
  arm.add(k.sph(0.145, p.fur, 0, 0.01, 0, 0.95, 1.05, 0.95)); // shoulder
  const upper = k.cap(0.105, 0.13, p.fur, side * 0.025, -0.13, 0);
  upper.rotation.z = side * 0.14;
  arm.add(upper);
  const band = k.torus(0.106, 0.013, p.stripe, side * 0.038, -0.17, 0,
    Math.PI * 2, true);
  band.rotation.x = Math.PI / 2;
  band.rotation.z = side * 0.14;
  arm.add(band);
  // Elbow: forearm bends forward (rotation.x > 0 brings the paw to
  // the front). Right paw rests near the held-weapon grip; Game
  // drives the shoulder, the elbow keeps its natural bend.
  const elbow = new THREE.Group();
  elbow.name = side < 0 ? 'elbow-l' : 'elbow-r';
  elbow.position.set(side * 0.05, -0.24, 0);
  elbow.rotation.x = side > 0 ? 0.85 : 0.4;
  elbow.add(k.sph(0.095, p.fur, 0, 0, 0));
  elbow.add(k.cap(0.088, 0.1, p.furLight, 0, -0.1, 0)); // sock forearm
  const paw = new THREE.Group();
  paw.position.set(0, -0.21, -0.01);
  paw.add(k.sph(0.115, p.cream, 0, 0, 0, 0.95, 0.82, 1.12));
  // Toe beans on the front of the paw.
  paw.add(k.sph(0.046, p.pad, 0, -0.035, -0.095, 1.15, 0.85, 0.5, true));
  for (const dx of [-0.055, 0, 0.055]) {
    paw.add(k.sph(0.021, p.pad, dx, 0.035, -0.1, 1, 1.15, 0.55, true));
  }
  elbow.add(paw);
  arm.add(elbow);
  return arm;
}

function buildLeg(p: CatPalette, k: Kit, side: -1 | 1): THREE.Group {
  const leg = new THREE.Group();
  leg.name = side < 0 ? 'leg-l' : 'leg-r';
  leg.position.set(side * 0.2, 0.46, 0.03);
  // Haunch + thigh.
  leg.add(k.sph(0.175, p.fur, side * 0.06, 0.03, 0.05, 0.92, 1.18, 1.08));
  const thigh = k.cap(0.135, 0.11, p.fur, side * 0.02, -0.12, 0);
  thigh.rotation.z = side * 0.08;
  leg.add(thigh);
  const knee = new THREE.Group();
  knee.name = side < 0 ? 'knee-l' : 'knee-r';
  knee.position.set(side * 0.035, -0.25, 0);
  knee.add(k.sph(0.1, p.fur, 0, 0, 0));
  knee.add(k.cap(0.095, 0.07, p.furLight, 0, -0.08, 0)); // sock shin
  const band = k.torus(0.096, 0.012, p.stripe, 0, -0.045, 0,
    Math.PI * 2, true);
  band.rotation.x = Math.PI / 2;
  knee.add(band);
  // Foot pointing forward with toe bumps + front pads.
  const foot = new THREE.Group();
  foot.position.set(0, -0.16, -0.05);
  foot.add(k.sph(0.13, p.cream, 0, 0, 0, 0.95, 0.55, 1.45));
  for (const dx of [-0.065, 0, 0.065]) {
    foot.add(k.sph(0.048, p.cream, dx, -0.015, -0.165, 1, 0.72, 1));
    foot.add(k.sph(0.02, p.pad, dx, -0.045, -0.195, 1, 0.7, 0.6, true));
  }
  knee.add(foot);
  leg.add(knee);
  return leg;
}

function buildTail(p: CatPalette, k: Kit): THREE.Group {
  // Segmented chain curling up over the back; Game wags the base
  // (rotation.y) and waves the mid segments. Each segment extends
  // along +Z from its joint, tapering, with a stripe ring.
  const tail = new THREE.Group();
  tail.name = 'tail';
  tail.position.set(0.1, 0.54, 0.34);
  tail.rotation.x = -0.55;
  const radii = [0.088, 0.082, 0.074, 0.064];
  const curls = [0, -0.32, -0.42, -0.5];
  let parent: THREE.Group = tail;
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Group();
    seg.name = `tail-${i + 1}`;
    if (i > 0) seg.position.set(0, 0, 0.19);
    seg.rotation.x = curls[i];
    const body = k.cap(radii[i], 0.12, p.fur, 0, 0, 0.095);
    body.rotation.x = Math.PI / 2;
    seg.add(body);
    if (i < 3) {
      const ring = k.torus(radii[i] + 0.002, 0.012, p.stripe, 0, 0, 0.155);
      seg.add(ring);
    }
    parent.add(seg);
    parent = seg;
  }
  const tip = k.sph(0.062, p.stripe, 0, 0, 0.19, 1, 1, 1.3);
  parent.add(tip);
  return tail;
}

function buildCat(id: CharacterId): THREE.Group {
  const p = PALETTES[id];
  const k = new Kit();
  // children[0] of the avatar: whole-cat root Game bobs / leans /
  // squashes (pivot at the feet).
  const root = new THREE.Group();
  root.name = 'body-root';
  // Torso: hips + chest, cream belly bib, two-tone back saddle,
  // neck ruff, flank + back stripes.
  root.add(k.sph(0.4, p.fur, 0, 0.52, 0.02, 1.02, 0.98, 0.96));
  root.add(k.sph(0.38, p.fur, 0, 0.84, -0.02, 1.0, 1.06, 0.93));
  root.add(k.sph(0.39, p.saddle, 0, 0.8, 0.13, 0.97, 1.12, 0.82));
  root.add(k.sph(0.3, p.cream, 0, 0.66, -0.23, 0.88, 1.28, 0.6));
  root.add(k.sph(0.22, p.cream, 0, 1.0, -0.24, 0.95, 1.0, 0.62));
  const ruff = k.torus(0.3, 0.105, p.furLight, 0, 1.08, -0.02);
  ruff.rotation.x = Math.PI / 2 - 0.12;
  ruff.scale.set(1, 0.92, 0.8);
  root.add(ruff);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const s = k.box(0.018, 0.045, 0.2, p.stripe,
        side * 0.395, 0.6 + i * 0.17, 0.06, true);
      s.rotation.set(0.1, side * 0.35, side * 0.15);
      root.add(s);
    }
  }
  for (let i = 0; i < 3; i++) {
    const s = k.box(0.24 - i * 0.04, 0.04, 0.018, p.stripe,
      0, 0.68 + i * 0.18, 0.465 - i * 0.04, true);
    s.rotation.x = 0.35 + i * 0.18;
    root.add(s);
  }
  root.add(buildHead(p, k));
  root.add(buildArm(p, k, -1));
  root.add(buildArm(p, k, 1));
  root.add(buildLeg(p, k, -1));
  root.add(buildLeg(p, k, 1));
  root.add(buildTail(p, k));
  // Sprint trail ribbon (spec: 1.5m orange), toggled by Game.
  const trail = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 1.5),
    new THREE.MeshBasicMaterial({ color: 0xff6b2c, transparent: true,
      opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide }));
  trail.position.set(0, 0.75, 1.05);
  trail.rotation.x = Math.PI / 2 - 0.18;
  trail.name = 'sprint-trail';
  trail.visible = false;
  root.add(trail);
  return root;
}

let defaultDetailHigh = true;

/** Quality hook: low tier hides fine detail on future avatars. */
export function setDefaultCharacterDetail(high: boolean): void {
  defaultDetailHigh = high;
}

/** Show/hide fine detail (whiskers, stripes, toe beans) on an avatar. */
export function setCharacterDetail(avatar: THREE.Group, high: boolean): void {
  if (avatar.userData.aiModel) return; // procedural detail is gone
  avatar.traverse((obj) => {
    if (obj.userData.detailHigh) obj.visible = high;
  });
}

/**
 * AI-generated cat models (Hunyuan3D-2.1, meshopt-compressed GLBs,
 * ~18k tris, base64 in zaizaiModel.ts / kikiModel.ts). Static
 * meshes, no skeleton: Game's whole-body pose (bob / lean /
 * squash / stagger) drives them. The procedural cat stays visible
 * until the GLB loads and remains the fallback if loading fails.
 */
const aiModels = new Map<CharacterId, Promise<THREE.Group>>();

function loadAiModel(id: CharacterId): Promise<THREE.Group> {
  let cached = aiModels.get(id);
  if (!cached) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const source = id === 'zaizai'
      ? import('./zaizaiModel').then((m) => m.ZAIZAI_GLB_BASE64)
      : import('./kikiModel').then((m) => m.KIKI_GLB_BASE64);
    cached = source.then(async (base64) => {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return loader.parseAsync(bytes.buffer, '');
    }).then((gltf) => {
      const model = gltf.scene;
      // Models face +Z with feet near y=-1: face -Z like the
      // procedural cat, scale height to ~1.85, feet on y=0,
      // centered on x/z (bbox-normalized, same for both cats).
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const s = 1.85 / size.y;
      model.scale.setScalar(s);
      model.rotation.y = Math.PI;
      model.position.set(center.x * s, -box.min.y * s, center.z * s);
      model.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          if (!obj.geometry.getAttribute('normal')) {
            obj.geometry.computeVertexNormals();
          }
          const m = obj.material as THREE.MeshStandardMaterial;
          if (m && 'envMapIntensity' in m) {
            // Spec §3.4: matte fur, texture kept; drop stray COLOR_0
            // vertex colors that can darken patches of the GLB.
            m.envMapIntensity = 0.4;
            m.roughness = 0.92;
            m.metalness = 0;
            if (obj.geometry.getAttribute('color')) m.vertexColors = false;
          }
        }
      });
      const wrap = new THREE.Group();
      wrap.name = 'ai-cat';
      wrap.add(model);
      return wrap;
    });
    // A failed load must not poison later avatars forever, but also
    // must not spam retries within a session: keep the rejection
    // cached; procedural fallback covers it.
    cached.catch(() => { /* fallback stays */ });
    aiModels.set(id, cached);
  }
  return cached;
}

function attachAiModel(id: CharacterId, avatar: THREE.Group, root: THREE.Group): void {
  loadAiModel(id).then((model) => {
    const ai = model.clone(true);
    // Remove procedural body parts outright (hiding was not enough:
    // setCharacterDetail re-showed detailHigh stripes, which then
    // floated beside the AI cat). Keep sprint trail + cosmetics.
    for (const child of [...root.children]) {
      if (child.name !== 'sprint-trail' &&
          !child.name.startsWith('cosmetic-')) {
        root.remove(child);
      }
    }
    root.add(ai);
    avatar.userData.aiModel = true;
    const mount = avatar.getObjectByName('held-weapon');
    // Grip in the AI cat's right paw (paw centre ~x0.30, y0.60,
    // front z-0.34), not floating beside the wider body.
    if (mount) mount.position.set(0.36, 0.7, -0.48);
    if (mount) mount.rotation.y = -0.12;;
    if (avatar.userData.ghost) makeGhost(avatar);
  }).catch(() => { /* keep procedural fallback */ });
}

export function buildCharacter(id: CharacterId): THREE.Group {
  const g = new THREE.Group();
  const isZaizai = id === 'zaizai';
  const root = buildCat(isZaizai ? 'zaizai' : 'kiki'); // legacy ids -> kiki
  g.add(root);
  g.add(buildHeldWeapons());
  for (const cosmetic of COSMETICS) {
    if (cosmetic.id !== 'none') root.add(buildCosmetic(cosmetic.id));
  }
  g.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.castShadow = true;
  });
  if (!defaultDetailHigh) setCharacterDetail(g, false);
  attachAiModel(isZaizai ? 'zaizai' : 'kiki', g, root);
  return g;
}
/**
 * Held weapon mount (online/ghost): all five gun models scaled to cat
 * size on the right paw, toggled by setHeldWeapon. Gun forward is -Z,
 * same as the cat's face, so yaw follows the avatar root. Hip pose at
 * (0.5, 0.82, -0.22); Game lerps the mount up for the aim pose. The
 * name label sits at y=2.15, well clear of the gun.
 */
function buildHeldWeapons(): THREE.Group {
  const mount = new THREE.Group();
  mount.name = 'held-weapon';
  mount.position.set(0.38, 0.72, -0.44);
  mount.rotation.y = -0.12;
  const guns = createAllGuns();
  // Per-weapon grip offsets: each model's grip sits at a different
  // local point, so one shared mount left the knife hanging beside
  // the leg and the sniper poking too far forward. Knife also cants
  // blade-up so it reads as held, not dangling.
  const gripPose: Record<GunId, { pos: [number, number, number]; rotX: number; rotZ: number }> = {
    knife: { pos: [0, 0.04, 0.14], rotX: 0.75, rotZ: 0.3 },
    pistol: { pos: [0, 0.03, 0.08], rotX: 0, rotZ: 0 },
    rifle: { pos: [0, 0, 0], rotX: 0, rotZ: 0 },
    shotgun: { pos: [0, 0.01, 0.04], rotX: 0, rotZ: 0 },
    sniper: { pos: [0, 0.02, 0.14], rotX: 0, rotZ: 0 },
  };
  for (const id of Object.keys(guns) as GunId[]) {
    const model = guns[id].group;
    model.name = `held-${id}`;
    model.scale.setScalar(id === 'pistol' ? 1.05 : id === 'knife' ? 1.15 : 1.2);
    const pose = gripPose[id];
    model.position.set(...pose.pos);
    model.rotation.x += pose.rotX;
    model.rotation.z += pose.rotZ;
    model.visible = id === 'rifle';
    // Muzzle flash for the remote firing state, at the gun's marker.
    const flash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.09, 0),
      new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, opacity: 0.95 }));
    flash.scale.set(1, 1, 1.8);
    flash.name = 'held-flash';
    flash.visible = false;
    guns[id].muzzle.add(flash);
    mount.add(model);
  }
  // Knife slash trail: translucent arc swept in front of the cat,
  // shown (opacity by swing phase) while the peer's swing animates.
  const trail = new THREE.Mesh(
    new THREE.TorusGeometry(0.85, 0.05, 8, 28, 2.0),
    new THREE.MeshBasicMaterial({ color: 0xbfefff, transparent: true,
      opacity: 0, depthWrite: false }));
  trail.name = 'knife-trail';
  trail.position.set(0.1, 0.05, -0.35);
  trail.rotation.set(0.3, 0.5, -0.6);
  trail.visible = false;
  mount.add(trail);
  return mount;
}

/** Knife trail intensity 0..1 (0 hides it) for the remote swing anim. */
export function setKnifeTrail(avatar: THREE.Group, k: number): void {
  const trail = avatar.getObjectByName('knife-trail');
  if (!trail) return;
  trail.visible = k > 0.02;
  if (trail instanceof THREE.Mesh) {
    (trail.material as THREE.MeshBasicMaterial).opacity = 0.75 * k;
  }
}

const GUN_IDS: GunId[] = ['knife', 'pistol', 'rifle', 'shotgun', 'sniper'];

/** Show one held weapon; unknown/legacy ids fall back to the rifle. */
export function setHeldWeapon(avatar: THREE.Group, weaponId: string | undefined): string {
  const id = GUN_IDS.includes(weaponId as GunId) ? (weaponId as GunId) : 'rifle';
  for (const gunId of GUN_IDS) {
    const model = avatar.getObjectByName(`held-${gunId}`);
    if (model) model.visible = gunId === id;
  }
  return id;
}

/** Toggle the muzzle flash on whichever weapon is currently held. */
export function setHeldFlash(avatar: THREE.Group, on: boolean): void {
  avatar.traverse((obj) => {
    if (obj.name === 'held-flash') obj.visible = on && !!obj.parent?.parent?.visible;
  });
}

/**
 * Cosmetics (step 4, kiki spec §3.4): star-unlocked, no currency.
 * `stars` = cumulative level-rating stars needed (max 45).
 */
export type CosmeticId = 'none' | 'scarf' | 'goggles' | 'bow' | 'collar';

export const COSMETICS: Array<{ id: CosmeticId; label: string; stars: number }> = [
  { id: 'none', label: '无装扮', stars: 0 },
  { id: 'scarf', label: '🧣 橙色围巾', stars: 5 },
  { id: 'goggles', label: '🥽 护目镜', stars: 12 },
  { id: 'bow', label: '🎀 粉色蝴蝶结', stars: 22 },
  { id: 'collar', label: '⭐ 星星项圈', stars: 35 },
];

function buildCosmetic(id: Exclude<CosmeticId, 'none'>): THREE.Group {
  const g = new THREE.Group();
  g.name = `cosmetic-${id}`;
  g.visible = false;
  if (id === 'scarf') {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.335, 0.085, 12, 28), mat(0xff6b2c));
    ring.position.set(0, 1.07, -0.02);
    ring.rotation.x = Math.PI / 2 - 0.18;
    g.add(ring);
    const flap = box(0.16, 0.3, 0.05, 0xff6b2c, 0.24, 0.82, -0.37);
    flap.rotation.set(0.15, 0, 0.18);
    g.add(flap);
    const stripe = box(0.16, 0.055, 0.055, 0xfff3e0, 0.262, 0.71, -0.392);
    stripe.rotation.set(0.15, 0, 0.18);
    g.add(stripe);
  } else if (id === 'goggles') {
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.405, 0.035, 10, 32), mat(0x2b2d42));
    strap.position.set(0, 1.43, 0);
    strap.rotation.x = Math.PI / 2 - 0.12;
    strap.scale.set(1.05, 0.98, 1);
    g.add(strap);
    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.115, 0.028, 10, 24), mat(0xff6b2c));
      rim.position.set(side * 0.165, 1.4, -0.4);
      g.add(rim);
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.105, 0.105, 0.03, 24),
        new THREE.MeshStandardMaterial({ color: 0x8cdcff, roughness: 0.15,
          transparent: true, opacity: 0.75 }));
      lens.rotation.x = Math.PI / 2;
      lens.position.set(side * 0.165, 1.4, -0.4);
      g.add(lens);
    }
    g.add(box(0.1, 0.04, 0.04, 0x2b2d42, 0, 1.4, -0.41)); // bridge
  } else if (id === 'bow') {
    g.position.set(0.34, 1.74, -0.02);
    g.rotation.z = -0.25;
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(
        new THREE.ConeGeometry(0.11, 0.24, 12), mat(0xff5c8a));
      wing.position.set(side * 0.12, 0.02, 0);
      wing.rotation.z = side * (Math.PI / 2 + 0.35);
      wing.scale.set(1, 1, 0.55);
      g.add(wing);
    }
    g.add(sphere(0.065, 0xff8fab, 0, 0, -0.02));
  } else {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.325, 0.045, 10, 28), mat(0xff5c8a));
    ring.position.set(0, 1.04, -0.02);
    ring.rotation.x = Math.PI / 2 - 0.15;
    g.add(ring);
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.1, 0),
      new THREE.MeshStandardMaterial({ color: 0xffc93c, roughness: 0.3,
        emissive: 0x8a5a00, emissiveIntensity: 0.35 }));
    star.scale.set(1, 1.15, 0.4);
    star.position.set(0, 0.87, -0.41);
    g.add(star);
  }
  return g;
}

/** Show one cosmetic; unknown ids fall back to none. */
export function setCosmetic(avatar: THREE.Group, cosmeticId: string | undefined): void {
  for (const cosmetic of COSMETICS) {
    if (cosmetic.id === 'none') continue;
    const group = avatar.getObjectByName(`cosmetic-${cosmetic.id}`);
    if (group) group.visible = cosmetic.id === cosmeticId;
  }
}

/** Turn an avatar into a translucent ghost (best-run replay). */
export function makeGhost(avatar: THREE.Group): void {
  avatar.userData.ghost = true;
  avatar.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      const material = (obj.material as THREE.Material).clone();
      material.transparent = true;
      material.opacity = 0.35;
      material.depthWrite = false;
      obj.material = material;
    }
  });
  const trail = avatar.getObjectByName('sprint-trail');
  if (trail) trail.visible = false;
}
