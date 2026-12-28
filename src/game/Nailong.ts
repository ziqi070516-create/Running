import * as THREE from 'three';

/**
 * Cute chubby yellow dragon avatar (奶龙风格) built from primitives:
 * round yellow body, cream belly, big head, orange horns, tiny wings,
 * tail and stubby arms/legs. Used for the remote player in online races
 * and shown at spawn in single player menu previews if needed.
 */
export function buildNailong(): THREE.Group {
  const g = new THREE.Group();
  const yellow = new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.55 });
  const cream = new THREE.MeshStandardMaterial({ color: 0xfff7d6, roughness: 0.7 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xfb923c, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.4 });
  const pink = new THREE.MeshBasicMaterial({ color: 0xfda4af });

  // Chubby body
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 18), yellow);
  body.scale.set(1, 1.12, 0.95);
  body.position.y = 0.62;
  g.add(body);

  // Cream belly
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 16), cream);
  belly.scale.set(0.95, 1.15, 0.62);
  belly.position.set(0, 0.55, -0.24);
  g.add(belly);

  // Big head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 24, 18), yellow);
  head.scale.set(1.05, 0.95, 0.98);
  head.position.y = 1.32;
  g.add(head);

  // Muzzle
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), cream);
  muzzle.scale.set(1.15, 0.75, 0.9);
  muzzle.position.set(0, 1.2, -0.32);
  g.add(muzzle);

  // Nostrils
  for (const side of [-1, 1]) {
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), dark);
    nostril.position.set(side * 0.07, 1.26, -0.5);
    g.add(nostril);
  }

  // Eyes (big, glossy) with highlights
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), dark);
    eye.position.set(side * 0.17, 1.42, -0.34);
    g.add(eye);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff }));
    shine.position.set(side * 0.15, 1.47, -0.4);
    g.add(shine);
    // Blush
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), pink);
    blush.scale.set(1.2, 0.6, 0.4);
    blush.position.set(side * 0.3, 1.28, -0.3);
    g.add(blush);
    // Orange horns
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 12), orange);
    horn.position.set(side * 0.24, 1.72, 0.02);
    horn.rotation.z = -side * 0.35;
    g.add(horn);
    // Tiny wings
    const wing = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 4), orange);
    wing.scale.set(1, 1, 0.35);
    wing.position.set(side * 0.42, 0.98, 0.28);
    wing.rotation.set(0.5, 0, side * 1.15);
    wing.name = side < 0 ? 'wing-l' : 'wing-r';
    g.add(wing);
    // Stubby arms
    const arm = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), yellow);
    arm.scale.set(0.8, 1.25, 0.8);
    arm.position.set(side * 0.46, 0.72, -0.05);
    arm.rotation.z = side * 0.5;
    arm.name = side < 0 ? 'arm-l' : 'arm-r';
    g.add(arm);
    // Feet
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), orange);
    foot.scale.set(1, 0.55, 1.35);
    foot.position.set(side * 0.2, 0.09, -0.1);
    g.add(foot);
  }

  // Tail with orange tip
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.65, 12), yellow);
  tail.position.set(0, 0.42, 0.55);
  tail.rotation.x = 1.9;
  tail.name = 'tail';
  g.add(tail);
  const tailTip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 4), orange);
  tailTip.position.set(0, 0.3, 0.85);
  tailTip.rotation.x = 1.9;
  g.add(tailTip);

  g.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.castShadow = true;
  });
  return g;
}

/** Floating name label sprite above the avatar. */
export function buildNameSprite(text: string, color = '#fde68a'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(15,23,42,0.55)';
  const w = ctx.measureText(text).width + 36;
  ctx.beginPath();
  ctx.roundRect((256 - w) / 2, 8, w, 48, 24);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 34);
  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, transparent: true, depthTest: false,
  }));
  sprite.scale.set(1.7, 0.425, 1);
  sprite.position.y = 2.15;
  return sprite;
}
