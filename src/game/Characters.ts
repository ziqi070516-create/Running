import * as THREE from 'three';
import { buildNailong } from './Nailong';

export type CharacterId = 'nailong' | 'cat' | 'shinchan' | 'squidward';

export const CHARACTERS: Array<{ id: CharacterId; label: string }> = [
  { id: 'nailong', label: '🐉 奶龙' },
  { id: 'cat', label: '🐱 猫咪' },
  { id: 'shinchan', label: '👦 蜡笔小新' },
  { id: 'squidward', label: '🐙 章鱼哥' },
];

function mat(color: number, roughness = 0.6): THREE.MeshStandardMaterial {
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

/** Cute orange cat with ears, stripes and a curled tail. */
function buildCat(): THREE.Group {
  const g = new THREE.Group();
  const orange = 0xfb923c;
  const cream = 0xfff7ed;
  const dark = 0x1f2937;
  g.add(sphere(0.4, orange, 0, 0.62, 0, 1, 1.1, 0.95)); // body
  g.add(sphere(0.28, cream, 0, 0.55, -0.25, 0.95, 1.15, 0.6)); // belly
  g.add(sphere(0.38, orange, 0, 1.3, 0, 1.05, 0.95, 0.98)); // head
  g.add(sphere(0.18, cream, 0, 1.18, -0.3, 1.2, 0.75, 0.9)); // muzzle
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.32, 4), mat(orange));
    ear.position.set(side * 0.24, 1.68, 0);
    ear.rotation.z = -side * 0.25;
    g.add(ear);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.18, 4), mat(0xfda4af));
    inner.position.set(side * 0.24, 1.66, -0.06);
    inner.rotation.z = -side * 0.25;
    g.add(inner);
    g.add(sphere(0.07, dark, side * 0.16, 1.4, -0.33)); // eyes
    g.add(sphere(0.026, 0xffffff, side * 0.14, 1.45, -0.39));
    const arm = sphere(0.12, orange, side * 0.44, 0.72, -0.05, 0.8, 1.25, 0.8);
    arm.rotation.z = side * 0.5;
    arm.name = side < 0 ? 'arm-l' : 'arm-r';
    g.add(arm);
    g.add(sphere(0.15, cream, side * 0.19, 0.09, -0.1, 1, 0.55, 1.35)); // feet
    // head stripes
    g.add(box(0.05, 0.14, 0.02, 0xea580c, side * 0.13, 1.62, -0.3));
  }
  g.add(box(0.05, 0.14, 0.02, 0xea580c, 0, 1.64, -0.31));
  g.add(sphere(0.04, 0xf472b6, 0, 1.24, -0.47, 1.3, 0.8, 0.6)); // nose
  const tail = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.07, 10, 20, Math.PI * 1.2), mat(orange));
  tail.position.set(0.25, 0.55, 0.35);
  tail.rotation.set(0.4, 0.6, 1.2);
  tail.name = 'tail';
  g.add(tail);
  return g;
}

/** Chibi boy in red shirt and yellow shorts with thick eyebrows. */
function buildShinchan(): THREE.Group {
  const g = new THREE.Group();
  const skin = 0xffd9b3;
  const dark = 0x1f2937;
  // Legs + shoes
  for (const side of [-1, 1]) {
    g.add(box(0.16, 0.34, 0.18, skin, side * 0.14, 0.28, 0));
    g.add(box(0.19, 0.1, 0.3, 0xffffff, side * 0.14, 0.05, -0.04));
    const arm = sphere(0.11, skin, side * 0.42, 0.78, 0, 0.8, 1.4, 0.8);
    arm.rotation.z = side * 0.45;
    arm.name = side < 0 ? 'arm-l' : 'arm-r';
    g.add(arm);
    g.add(sphere(0.065, dark, side * 0.15, 1.38, -0.36)); // eyes
    // Thick eyebrows
    const brow = box(0.2, 0.055, 0.03, dark, side * 0.16, 1.54, -0.37);
    brow.rotation.z = side * 0.12;
    g.add(brow);
    g.add(sphere(0.09, skin, side * 0.4, 1.32, 0, 0.5, 0.8, 0.8)); // ears
  }
  g.add(box(0.52, 0.3, 0.36, 0xfacc15, 0, 0.52, 0)); // yellow shorts
  g.add(sphere(0.36, 0xef4444, 0, 0.88, 0, 1.05, 0.95, 0.9)); // red shirt body
  g.add(sphere(0.42, skin, 0, 1.36, 0, 1.08, 0.98, 1)); // big head
  // Hair tuft
  g.add(sphere(0.43, dark, 0, 1.52, 0.06, 1.05, 0.62, 1));
  g.add(sphere(0.16, skin, 0, 1.2, -0.36, 1.15, 0.7, 0.8)); // cheeks/muzzle area
  g.add(sphere(0.05, 0xfda4af, -0.28, 1.24, -0.32, 1.2, 0.6, 0.4));
  g.add(sphere(0.05, 0xfda4af, 0.28, 1.24, -0.32, 1.2, 0.6, 0.4));
  return g;
}

/** Grumpy teal octopus with a long nose and brown shirt. */
function buildSquidward(): THREE.Group {
  const g = new THREE.Group();
  const teal = 0x5fb8ad;
  const dark = 0x1f2937;
  // Tentacle legs
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.5, 10), mat(teal));
    leg.position.set(side * 0.16, 0.25, 0);
    g.add(leg);
    g.add(sphere(0.14, teal, side * 0.16, 0.06, -0.06, 1, 0.5, 1.4));
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.55, 10), mat(teal));
    arm.position.set(side * 0.44, 0.82, 0);
    arm.rotation.z = side * 0.35;
    arm.name = side < 0 ? 'arm-l' : 'arm-r';
    g.add(arm);
    // Half-lidded eyes
    g.add(sphere(0.1, 0xffffff, side * 0.14, 1.52, -0.3, 0.85, 1.15, 0.7));
    g.add(sphere(0.04, dark, side * 0.14, 1.48, -0.39));
    g.add(box(0.19, 0.07, 0.03, teal, side * 0.14, 1.62, -0.36));
  }
  g.add(box(0.56, 0.55, 0.4, 0xb45309, 0, 0.78, 0)); // brown shirt
  g.add(sphere(0.34, teal, 0, 1.42, 0, 0.92, 1.25, 0.95)); // tall head
  // Long droopy nose
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.5, 12), mat(teal));
  nose.position.set(0, 1.28, -0.42);
  nose.rotation.x = 0.5;
  g.add(nose);
  g.add(sphere(0.1, teal, 0, 1.08, -0.52, 1, 0.9, 1));
  // Frown
  const mouth = box(0.2, 0.03, 0.02, dark, 0, 1.02, -0.36);
  mouth.rotation.z = 0.08;
  g.add(mouth);
  return g;
}

export function buildCharacter(id: CharacterId): THREE.Group {
  let g: THREE.Group;
  switch (id) {
    case 'cat': g = buildCat(); break;
    case 'shinchan': g = buildShinchan(); break;
    case 'squidward': g = buildSquidward(); break;
    default: g = buildNailong();
  }
  g.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.castShadow = true;
  });
  return g;
}
