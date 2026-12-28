import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  spin: THREE.Vector3;
  gravity: number;
}

interface Tracer {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

/** Lightweight pooled-feel particle bursts + additive tracers. */
export class Effects {
  private scene: THREE.Scene;
  private readonly particles: Particle[] = [];
  private readonly tracers: Tracer[] = [];
  private readonly shardGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
  private readonly sparkGeo = new THREE.SphereGeometry(0.035, 6, 6);
  /** 0..1 multiplier from the quality setting. */
  public particleScale = 1;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public setScene(scene: THREE.Scene): void {
    this.scene = scene;
    this.particles.length = 0;
    this.tracers.length = 0;
  }

  public burst(pos: THREE.Vector3, color: number, count = 18, speed = 4.5,
               shard = true, gravity = 7): void {
    const n = Math.max(2, Math.round(count * this.particleScale));
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 1,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const mesh = new THREE.Mesh(shard ? this.shardGeo : this.sparkGeo, mat);
      mesh.position.copy(pos);
      mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const dir = new THREE.Vector3(
        Math.random() * 2 - 1, Math.random() * 1.6 - 0.4, Math.random() * 2 - 1,
      ).normalize().multiplyScalar(speed * (0.35 + Math.random() * 0.9));
      const life = 0.45 + Math.random() * 0.55;
      this.scene.add(mesh);
      this.particles.push({
        mesh, vel: dir, life, maxLife: life,
        spin: new THREE.Vector3(Math.random() * 12 - 6, Math.random() * 12 - 6, Math.random() * 12 - 6),
        gravity,
      });
    }
    // Cap runaway particle counts on low-end devices.
    while (this.particles.length > 420) {
      const old = this.particles.shift()!;
      this.scene.remove(old.mesh);
      (old.mesh.material as THREE.Material).dispose();
    }
  }

  public sparks(pos: THREE.Vector3, color = 0xffd166): void {
    this.burst(pos, color, 10, 3.2, false, 5);
  }

  public tracer(from: THREE.Vector3, to: THREE.Vector3, color = 0xffe08a): void {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 0.5) return;
    const geo = new THREE.CylinderGeometry(0.012, 0.012, len, 5, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(from).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    this.scene.add(mesh);
    this.tracers.push({ mesh, life: 0.09, maxLife: 0.09 });
  }

  public update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      const k = p.life / p.maxLife;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, k * 1.6);
      const s = 0.5 + k * 0.7;
      p.mesh.scale.setScalar(s);
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        (t.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (t.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (t.life / t.maxLife);
      }
    }
  }
}

/** Radial-gradient glow sprite texture (shared). */
let glowTex: THREE.Texture | null = null;
export function getGlowTexture(): THREE.Texture {
  if (!glowTex) makeGlowSprite(0xffffff, 1, 0);
  return glowTex!;
}
export function makeGlowSprite(color: number, size: number, opacity = 0.55): THREE.Sprite {
  if (!glowTex) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    glowTex = new THREE.CanvasTexture(canvas);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  sprite.scale.setScalar(size);
  return sprite;
}
