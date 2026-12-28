import * as THREE from 'three';
import { createAllGuns, type GunId } from './guns.js';

/**
 * Online characters (step 3): only the two cats remain.
 * 崽崽 = golden British Shorthair （金渐层）, green eyes;
 * kiki = white cat. Round chibi bodies, ears, wagging tail
 * (animated by Game.updateRemoteAvatar via the 'tail' name).
 */
export type CharacterId = 'zaizai' | 'kiki';

export const CHARACTERS: Array<{ id: CharacterId; label: string }> = [
  { id: 'zaizai', label: '🐱 崽崽' },
  { id: 'kiki', label: '🤍 kiki' },
];

function mat(color: number, roughness = 0.65): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

function sphere(r: number, color: number, x = 0, y = 0, z = 0,
                sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat(color));
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}

function box(w: number, h: number, d: number, color: number,
             x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  return m;
}

interface CatPalette {
  fur: number;
  furDark: number; // stripes / ear tips / tail rings
  cream: number;
  eye: number;
  innerEar: number;
}

const PALETTES: Record<CharacterId, CatPalette> = {
  // 金渐层: warm golden coat, cream belly/muzzle, green eyes.
  zaizai: { fur: 0xf2a950, furDark: 0xd97c2b, cream: 0xfff3e0, eye: 0x2e9e5b, innerEar: 0xfda4af },
  // White cat: snow fur, soft grey-cream shading, blue eyes.
  kiki: { fur: 0xffffff, furDark: 0xd8dee9, cream: 0xf6f8fc, eye: 0x2e9e5b, innerEar: 0xffc2d1 },
};

function buildCat(id: CharacterId): THREE.Group {
  const p = PALETTES[id];
  const g = new THREE.Group();
  // Round body (children[0] is bobbed by the run animation; keep the
  // body first and its base y at 0.62).
  g.add(sphere(0.42, p.fur, 0, 0.62, 0, 1.02, 1.08, 0.96));
  g.add(sphere(0.29, p.cream, 0, 0.55, -0.26, 0.95, 1.15, 0.6)); // belly
  // Big round head with chubby cheeks.
  g.add(sphere(0.4, p.fur, 0, 1.32, 0, 1.08, 0.96, 0.98));
  g.add(sphere(0.19, p.cream, 0, 1.19, -0.31, 1.25, 0.75, 0.9)); // muzzle
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 4), mat(p.fur));
    ear.position.set(side * 0.25, 1.72, 0);
    ear.rotation.z = -side * 0.22;
    ear.name = side < 0 ? 'ear-l' : 'ear-r';
    g.add(ear);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.19, 4), mat(p.innerEar));
    inner.position.set(side * 0.25, 1.7, -0.06);
    inner.rotation.z = -side * 0.22;
    g.add(inner);
    // Eyes: colored iris + dark pupil + highlight.
    g.add(sphere(0.075, p.eye, side * 0.17, 1.42, -0.34));
    g.add(sphere(0.038, 0x1f2937, side * 0.17, 1.42, -0.4));
    g.add(sphere(0.024, 0xffffff, side * 0.145, 1.47, -0.405));
    // Blush.
    g.add(sphere(0.07, 0xffb3c1, side * 0.3, 1.26, -0.3, 1.1, 0.6, 0.5));
    const arm = sphere(0.12, p.fur, side * 0.46, 0.72, -0.05, 0.8, 1.25, 0.8);
    arm.rotation.z = side * 0.5;
    arm.name = side < 0 ? 'arm-l' : 'arm-r';
    g.add(arm);
    g.add(sphere(0.15, p.cream, side * 0.2, 0.09, -0.1, 1, 0.55, 1.35)); // feet
    // Forehead stripes (golden shading on 崽崽, faint grey on kiki).
    g.add(box(0.05, 0.15, 0.02, p.furDark, side * 0.14, 1.65, -0.31));
    g.add(box(0.05, 0.12, 0.02, p.furDark, side * 0.27, 1.6, -0.28));
  }
  g.add(box(0.05, 0.15, 0.02, p.furDark, 0, 1.67, -0.32));
  g.add(sphere(0.042, 0xf472b6, 0, 1.25, -0.48, 1.3, 0.8, 0.6)); // nose
  // Curled tail with darker rings; Game wags it via rotation.z.
  const tail = new THREE.Group();
  const tailCurve = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.075, 10, 22, Math.PI * 1.25), mat(p.fur));
  tail.add(tailCurve);
  const tip = sphere(0.085, p.furDark, -0.3, 0.18, 0);
  tail.add(tip);
  tail.position.set(0.28, 0.55, 0.36);
  tail.rotation.set(0.4, 0.6, 1.2);
  tail.name = 'tail';
  g.add(tail);
  // Sprint trail ribbon (spec: 1.5m orange->pink), toggled by Game.
  const trail = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 1.5),
    new THREE.MeshBasicMaterial({ color: 0xff6b2c, transparent: true,
      opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide }));
  trail.position.set(0, 0.75, 1.05);
  trail.rotation.x = Math.PI / 2 - 0.18;
  trail.name = 'sprint-trail';
  trail.visible = false;
  g.add(trail);
  return g;
}

export function buildCharacter(id: CharacterId): THREE.Group {
  const g = buildCat(id === 'zaizai' ? 'zaizai' : 'kiki'); // legacy ids -> kiki
  g.add(buildHeldWeapons());
  for (const cosmetic of COSMETICS) {
    if (cosmetic.id !== 'none') g.add(buildCosmetic(cosmetic.id));
  }
  g.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.castShadow = true;
  });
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
  mount.position.set(0.5, 0.82, -0.22);
  const guns = createAllGuns();
  for (const id of Object.keys(guns) as GunId[]) {
    const model = guns[id].group;
    model.name = `held-${id}`;
    model.scale.setScalar(id === 'pistol' ? 1.15 : 1.35);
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
      new THREE.TorusGeometry(0.33, 0.115, 12, 28), mat(0xff6b2c));
    ring.position.set(0, 1.04, -0.02);
    ring.rotation.x = Math.PI / 2 - 0.18;
    g.add(ring);
    const flap = box(0.17, 0.36, 0.05, 0xff6b2c, 0.24, 0.76, -0.3);
    flap.rotation.set(0.15, 0, 0.18);
    g.add(flap);
    const stripe = box(0.17, 0.06, 0.055, 0xfff3e0, 0.265, 0.63, -0.325);
    stripe.rotation.set(0.15, 0, 0.18);
    g.add(stripe);
  } else if (id === 'goggles') {
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.405, 0.035, 10, 32), mat(0x2b2d42));
    strap.position.set(0, 1.5, 0);
    strap.rotation.x = Math.PI / 2 - 0.12;
    strap.scale.set(1.05, 0.98, 1);
    g.add(strap);
    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.115, 0.028, 10, 24), mat(0xff6b2c));
      rim.position.set(side * 0.17, 1.5, -0.37);
      g.add(rim);
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.105, 0.105, 0.03, 24),
        new THREE.MeshStandardMaterial({ color: 0x8cdcff, roughness: 0.15,
          transparent: true, opacity: 0.75 }));
      lens.rotation.x = Math.PI / 2;
      lens.position.set(side * 0.17, 1.5, -0.37);
      g.add(lens);
    }
    g.add(box(0.1, 0.04, 0.04, 0x2b2d42, 0, 1.5, -0.38)); // bridge
  } else if (id === 'bow') {
    g.position.set(0.36, 1.8, -0.04);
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
    ring.position.set(0, 1.0, -0.02);
    ring.rotation.x = Math.PI / 2 - 0.15;
    g.add(ring);
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.1, 0),
      new THREE.MeshStandardMaterial({ color: 0xffc93c, roughness: 0.3,
        emissive: 0x8a5a00, emissiveIntensity: 0.35 }));
    star.scale.set(1, 1.15, 0.4);
    star.position.set(0, 0.84, -0.35);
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
