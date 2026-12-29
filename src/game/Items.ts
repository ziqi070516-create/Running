import * as THREE from 'three';

/**
 * Item battle (道具战), combined design:
 * - 崽崽竞速版: item boxes on the course, pick up to gain.
 * - kiki靶场版: every 3 target hits charges one item.
 * Both channels share ONE held slot and one acquisition cooldown
 * (anti item-rain). Offensive/interference items (banana, smoke)
 * stay under half the pool weight even for the trailing racer.
 */

export type ItemId = 'boost' | 'banana' | 'shield' | 'smoke' | 'magnet' | 'grapple' | 'clone';

export interface ItemDef {
  id: ItemId;
  icon: string;
  name: string;
  desc: string;
  /** Hurts / hinders the opponent (online only). */
  offensive: boolean;
  weight: number;
}

export const ITEM_DEFS: Record<ItemId, ItemDef> = {
  boost:   { id: 'boost',   icon: '⚡', name: '加速鞋',   desc: '3 秒加速',                 offensive: false, weight: 12 },
  banana:  { id: 'banana',  icon: '🍌', name: '香蕉皮',   desc: '身后放皮，对方踩中打滑',   offensive: true,  weight: 9 },
  shield:  { id: 'shield',  icon: '🛡️', name: '护盾',     desc: '挡一次推挤/香蕉',          offensive: false, weight: 10 },
  smoke:   { id: 'smoke',   icon: '💨', name: '烟雾弹',   desc: '糊对方屏幕 2 秒',          offensive: true,  weight: 9 },
  magnet:  { id: 'magnet',  icon: '🧲', name: '磁铁',     desc: '6 秒自动吸附近星星',       offensive: false, weight: 10 },
  grapple: { id: 'grapple', icon: '🪝', name: '钩索超载', desc: '下次抓钩距离+50%拉力更强', offensive: false, weight: 10 },
  clone:   { id: 'clone',   icon: '🐾', name: '猫影分身', desc: '3 秒分身跟跑，星星双倍',   offensive: false, weight: 10 },
};

export const ITEM_IDS = Object.keys(ITEM_DEFS) as ItemId[];

/** Seconds between two grants (either channel) — anti item-rain. */
export const ITEM_GRANT_COOLDOWN = 7;
/** Target hits needed to charge one item (kiki channel). */
export const ITEM_CHARGE_HITS = 3;
/** Item box respawn seconds. */
export const ITEM_BOX_RESPAWN = 12;

/**
 * Weighted roll. `behind` = trailing the opponent: strong items
 * (boost / offensive / clone) get boosted, but offensive share
 * stays < 40% so the pool never turns into pure griefing.
 * Single player filters out opponent-only items (banana/smoke)
 * and shield (nothing to block solo).
 */
export function rollItem(online: boolean, behind: boolean,
                         rng: () => number = Math.random): ItemId {
  const pool = ITEM_IDS.filter((id) =>
    online || (!ITEM_DEFS[id].offensive && id !== 'shield'));
  let total = 0;
  const weights = pool.map((id) => {
    const def = ITEM_DEFS[id];
    let w = def.weight;
    if (behind) {
      if (def.offensive || id === 'boost' || id === 'clone') w *= 1.8;
    } else if (online) {
      // Leader: defensive/utility lean, less snowball.
      if (def.offensive) w *= 0.6;
      if (id === 'shield' || id === 'magnet' || id === 'grapple') w *= 1.4;
    }
    total += w;
    return w;
  });
  let r = rng() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

export function emojiSprite(emoji: string, size = 1): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '96px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, 64, 70);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false,
  }));
  sprite.scale.set(size, size, 1);
  return sprite;
}

/** Floating item box: frosted cube + 🎁 face, spins/bobs in Game. */
export function buildItemBox(): THREE.Group {
  const group = new THREE.Group();
  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 0.85, 0.85),
    new THREE.MeshStandardMaterial({
      color: 0xfff1e2, emissive: 0xff8a3d, emissiveIntensity: 0.55,
      roughness: 0.4, metalness: 0.1, envMapIntensity: 0.35, transparent: true, opacity: 0.92,
    }));
  cube.castShadow = true;
  group.add(cube);
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(cube.geometry),
    new THREE.LineBasicMaterial({ color: 0xff6b2c }));
  group.add(edges);
  const gift = emojiSprite('🎁', 0.95);
  gift.position.y = 0.05;
  group.add(gift);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.72, 0.045, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0xf43f7f, transparent: true, opacity: 0.85 }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -0.62;
  ring.name = 'box-ring';
  group.add(ring);
  return group;
}

/** Banana peel: yellow arc + tip, readable at speed. */
export function buildBanana(): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xfacc15, emissive: 0xa16207, emissiveIntensity: 0.35, roughness: 0.5,
  });
  const arc = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.11, 8, 14, Math.PI * 1.15), mat);
  arc.rotation.set(Math.PI / 2.4, 0, 0.5);
  arc.position.y = 0.16;
  arc.castShadow = true;
  group.add(arc);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 8),
    new THREE.MeshStandardMaterial({ color: 0x65a30d, roughness: 0.6 }));
  tip.position.set(0.3, 0.34, 0);
  tip.rotation.z = -0.7;
  group.add(tip);
  const icon = emojiSprite('🍌', 0.55);
  icon.position.y = 0.72;
  group.add(icon);
  return group;
}

/** Translucent shield bubble for the remote cat. */
export function buildShieldBubble(): THREE.Mesh {
  const bubble = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 20, 14),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc, transparent: true, opacity: 0.28,
      emissive: 0x38bdf8, emissiveIntensity: 0.5, depthWrite: false,
      side: THREE.DoubleSide,
    }));
  bubble.position.y = 0.95;
  bubble.name = 'shield-bubble';
  bubble.visible = false;
  return bubble;
}
