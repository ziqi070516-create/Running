import * as THREE from 'three';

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
  g.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.castShadow = true;
  });
  return g;
}
