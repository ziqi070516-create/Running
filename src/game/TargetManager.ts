import * as THREE from 'three';
import { makeGlowSprite } from './Effects';
import { GFX_SLICE } from './World';

export type TargetKind = 'gate' | 'lift' | 'shortcut' | 'sniper';

interface GateTarget {
  mesh: THREE.Mesh;
  gateId: number;
  kind: TargetKind;
  eventId: string;
  basePos: THREE.Vector3;
  bobPhase: number;
  alive: boolean;
  /** Scene-level dressing tied to this target (light pillar, drift track). */
  extras: THREE.Object3D[];
}

export interface HitOutcome {
  hit: boolean;
  destroyed: boolean;
  gateId: number;
  kind: TargetKind;
  eventId: string;
  remainingInGate: number;
  position: THREE.Vector3 | null;
}

/**
 * Floating gate targets. Shoot every target of a gate and the matching
 * bridge materializes. Targets bob and spin; later gates drift sideways.
 */
export class TargetManager {
  private readonly targets: GateTarget[] = [];
  private readonly scene: THREE.Scene;
  private readonly level: number;
  private time = 0;

  constructor(scene: THREE.Scene, level = 1) {
    this.scene = scene;
    this.level = level;
    if (level === 2) {
      // One gate of three targets before the bridge at z=-53.
      this.addTarget(-6.5, 9.2, -52, 0);
      this.addTarget(-3, 10.4, -54.5, 0);
      this.addTarget(0.5, 9.2, -52, 0);
      this.addTarget(7.6, 5.2, -7, -1, 'lift', 'l2-lift');
    } else if (level === 3) {
      // One gate of five drifting targets before the bridge at z=-33.5.
      this.addTarget(-5, 8.2, -32.5, 0);
      this.addTarget(-2.5, 9.4, -34.5, 0);
      this.addTarget(0, 8.2, -32.5, 0);
      this.addTarget(2.5, 9.4, -34.5, 0);
      this.addTarget(5, 8.2, -32.5, 0);
      this.addTarget(7.2, 3.6, -4, -1, 'lift', 'l3-lift');
      this.addTarget(0, 9.6, -56, -1, 'shortcut', 'l3-shortcut');
    } else if (level === 4) {
      this.addTarget(-2, 9.4, -67, 0);
      this.addTarget(1.5, 10.6, -69.5, 0);
      this.addTarget(5, 9.4, -67, 0);
      this.addTarget(1.5, 8.4, -65, 0);
      this.addTarget(-7.4, 4.0, -10.5, -1, 'lift', 'l4-lift');
      this.addTarget(-1, 9.0, -54, -1, 'shortcut', 'l4-shortcut');
    } else if (level === 5) {
      this.addTarget(-4, 5.2, -12, 0);
      this.addTarget(0, 6.4, -14.5, 0);
      this.addTarget(4, 5.2, -12, 0);
      this.addTarget(-5, 10.2, -80.5, 1);
      this.addTarget(-1, 11.4, -83, 1);
      this.addTarget(3, 10.2, -80.5, 1);
      this.addTarget(7.4, 4.4, -5, -1, 'lift', 'l5-lift');
      this.addTarget(-3, 14.0, -84, -1, 'sniper', 'l5-sniper');
      this.addTarget(0.5, 9.0, -46, -1, 'shortcut', 'l5-shortcut');
    } else if (level === 6) {
      this.addTarget(-4, 10.0, -59, 0);
      this.addTarget(0, 11.2, -61.5, 0);
      this.addTarget(4, 10.0, -59, 0);
      this.addTarget(0, 9.0, -57, 0);
      this.addTarget(7.4, 4.8, -27, -1, 'lift', 'l6-lift');
      this.addTarget(0.5, 12.4, -106, -1, 'shortcut', 'l6-shortcut');
    } else if (level === 7) {
      this.addTarget(-3, 12.4, -52.5, 0);
      this.addTarget(1, 13.6, -55, 0);
      this.addTarget(5, 12.4, -52.5, 0);
      this.addTarget(-9.2, 10.6, -32.5, -1, 'lift', 'l7-lift');
      this.addTarget(-2.5, 14.4, -118, -1, 'shortcut', 'l7-shortcut');
    } else if (level === 8) {
      this.addTarget(-4, 6.4, -32, 0);
      this.addTarget(0, 7.6, -34.5, 0);
      this.addTarget(4, 6.4, -32, 0);
      this.addTarget(-2.5, 13.2, -133.5, 1);
      this.addTarget(1.5, 14.4, -136, 1);
      this.addTarget(5.5, 13.2, -133.5, 1);
      this.addTarget(1.5, 12.2, -131.5, 1);
      this.addTarget(7.4, 5.6, -25, -1, 'lift', 'l8-lift');
      this.addTarget(0, 16.5, -156, -1, 'sniper', 'l8-sniper');
      this.addTarget(0, 12.8, -121, -1, 'shortcut', 'l8-shortcut');
    } else if (level === 9) {
      this.addTarget(-4, 5.6, -30.5, 0);
      this.addTarget(0, 6.8, -33, 0);
      this.addTarget(4, 5.6, -30.5, 0);
      this.addTarget(7.4, 4.8, -23.5, -1, 'lift', 'l9-lift');
      this.addTarget(-1.5, 11.0, -99, -1, 'shortcut', 'l9-shortcut');
    } else if (level === 10) {
      this.addTarget(-4, 5.8, -37, 0);
      this.addTarget(0, 7.0, -39.5, 0);
      this.addTarget(4, 5.8, -37, 0);
      this.addTarget(0, 4.8, -35, 0);
      this.addTarget(7.4, 5.0, -30, -1, 'lift', 'l10-lift');
      this.addTarget(-0.5, 12.2, -110, -1, 'shortcut', 'l10-shortcut');
    } else if (level === 11) {
      this.addTarget(-4, 19.8, -50, 0);
      this.addTarget(0, 21.0, -52.5, 0);
      this.addTarget(4, 19.8, -50, 0);
      this.addTarget(10.4, 14.0, -29, -1, 'lift', 'l11-lift');
      this.addTarget(-3.5, 18.0, -96, -1, 'sniper', 'l11-sniper');
      this.addTarget(-1.5, 16.4, -104, -1, 'shortcut', 'l11-shortcut');
    } else if (level === 12) {
      this.addTarget(-4, 15.2, -31, 0);
      this.addTarget(0, 16.4, -33.5, 0);
      this.addTarget(4, 15.2, -31, 0);
      this.addTarget(0, 14.2, -29, 0);
      this.addTarget(9.4, 14.4, -24, -1, 'lift', 'l12-lift');
      this.addTarget(0, 18.4, -81, -1, 'shortcut', 'l12-shortcut');
    } else if (level === 13) {
      this.addTarget(-4, 15.2, -69, 0);
      this.addTarget(0, 16.4, -71.5, 0);
      this.addTarget(4, 15.2, -69, 0);
      this.addTarget(-11.4, 9.4, -22, -1, 'lift', 'l13-lift');
      this.addTarget(3.5, 17.0, -98, -1, 'sniper', 'l13-sniper');
      this.addTarget(1, 16.4, -106, -1, 'shortcut', 'l13-shortcut');
    } else if (level === 14) {
      this.addTarget(-4, 5.0, -9.5, 0);
      this.addTarget(0, 6.2, -12, 0);
      this.addTarget(4, 5.0, -9.5, 0);
      this.addTarget(-4, 14.2, -76, 1);
      this.addTarget(0, 15.4, -78.5, 1);
      this.addTarget(4, 14.2, -76, 1);
      this.addTarget(0, 13.2, -74, 1);
      this.addTarget(-10.4, 8.0, -37, -1, 'lift', 'l14-lift');
      this.addTarget(1.5, 13.8, -123, -1, 'shortcut', 'l14-shortcut');
    } else if (level === 15) {
      this.addTarget(-4, 6.0, -33.5, 0);
      this.addTarget(0, 7.2, -36, 0);
      this.addTarget(4, 6.0, -33.5, 0);
      this.addTarget(-4, 16.4, -132, 1);
      this.addTarget(0, 17.6, -134.5, 1);
      this.addTarget(4, 16.4, -132, 1);
      this.addTarget(0, 15.4, -130, 1);
      this.addTarget(7.4, 5.2, -26.5, -1, 'lift', 'l15-lift');
      this.addTarget(0, 16.6, -149, -1, 'shortcut', 'l15-shortcut');
    } else {
      this.addTarget(-4.2, 4.2, -9.5, 0);
      this.addTarget(0, 5.6, -11.5, 0);
      this.addTarget(4.2, 4.2, -9.5, 0);
      this.addTarget(-7, 8.2, -74, 1);
      this.addTarget(-3, 9.4, -76.5, 1);
      this.addTarget(1, 8.2, -74, 1);
      this.addTarget(-3, 7.2, -72.5, 1);
      // Vertical slice (step 2): event targets decide the route.
      // Orange lift target beside the first checkpoint island: shoot it
      // and steps rise to the elevated pro line. Pink shortcut target
      // drifts over the bounce section: shoot it from the second
      // checkpoint island to open a straight shortcut bridge.
      this.addTarget(6.9, 4.4, -6, -1, 'lift', 'l1-lift');
      this.addTarget(-3.4, 7.8, -58, -1, 'shortcut', 'l1-shortcut');
      this.addTarget(-6, 13.0, -88, -1, 'sniper', 'l1-sniper');
    }
  }

  private addTarget(x: number, y: number, z: number, gateId: number,
                    kind: TargetKind = 'gate', eventId = ''): void {
    // Shape + icon + motion triple-coding (kiki's visual spec) so event
    // targets read even for color-blind players:
    // gate = white box, orange band, pink core, spins;
    // lift = orange diamond, white up-arrow, light pillar to the ghost
    //        steps below, gentle sway;
    // shortcut = purple hexagon, white door icon, visible drift track.
    const bodyColor = kind === 'lift' ? 0xff6b2c
      : kind === 'shortcut' ? 0x8b5cf6
      : kind === 'sniper' ? 0x8b5cf6 : 0xffffff;
    const size = kind === 'gate' ? 1.05 : 1.25;
    const geo = kind === 'lift'
      ? new THREE.OctahedronGeometry(0.78, 0)
      : kind === 'shortcut'
        ? new THREE.CylinderGeometry(0.78, 0.78, 0.36, 6)
        : kind === 'sniper'
          // Purple hexagon (spec): same shortcut language, but static
          // with a breathing glow + light pillar; never the orange
          // grapple diamond. Bigger radius = touch-scope friendly.
          ? new THREE.CylinderGeometry(1.05, 1.05, 0.4, 6)
          : new THREE.BoxGeometry(size, size, size);
    // Graphics layer-1 (all levels): spec §3.2 target roles —
    // slight metalness so targets pop off matte platforms, env capped
    // so pink/orange do not wash out. Shape/icon/motion coding unchanged.
    const slice = GFX_SLICE.materials && GFX_SLICE.levels.includes(this.level);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      color: bodyColor, roughness: slice ? 0.45 : 0.35,
      metalness: slice ? 0.1 : 0.05, envMapIntensity: slice ? 0.35 : 1,
      emissive: bodyColor, emissiveIntensity: kind === 'gate' ? 0.12 : 0.42,
      flatShading: kind !== 'gate',
    }));
    if (kind === 'lift') mesh.scale.y = 1.45;
    if (kind === 'shortcut' || kind === 'sniper') mesh.rotation.x = Math.PI / 2;
    if (kind === 'gate') {
      const band = new THREE.Mesh(
        new THREE.BoxGeometry(size + 0.04, 0.26, size + 0.04),
        new THREE.MeshStandardMaterial({
          color: 0xff6b2c, emissive: 0xff6b2c, emissiveIntensity: 0.4, roughness: 0.4,
        }));
      mesh.add(band);
    }
    const white = new THREE.MeshStandardMaterial({
      color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.4,
    });
    if (kind === 'lift') {
      // White up-arrow on the front face.
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.55, 0.1), white);
      shaft.position.set(0, -0.18, 0.52);
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.45, 4), white);
      head.position.set(0, 0.32, 0.52);
      head.rotation.y = Math.PI / 4;
      mesh.add(shaft, head);
    } else if (kind === 'shortcut') {
      // White door icon: frame + knob, on the hexagon face (local +y
      // after the mesh rotation becomes world +z).
      const frame = new THREE.Group();
      const mkBar = (w: number, h: number, px: number, py: number) => {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), white);
        bar.position.set(px, py, 0);
        frame.add(bar);
      };
      mkBar(0.62, 0.1, 0, 0.42); mkBar(0.62, 0.1, 0, -0.42);
      mkBar(0.1, 0.94, -0.31, 0); mkBar(0.1, 0.94, 0.31, 0);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), white);
      knob.position.set(0.18, 0, 0.06);
      frame.add(knob);
      frame.position.y = 0.24;
      frame.rotation.x = -Math.PI / 2;
      mesh.add(frame);
    }
    if (kind === 'sniper') {
      // White keyhole icon on the hexagon face.
      const hole = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), white);
      hole.position.set(0, 0.26, 0.12);
      const stem = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.08), white);
      stem.position.set(0, -0.22, 0.26);
      const frame = new THREE.Group();
      frame.add(hole, stem);
      frame.position.y = 0.26;
      frame.rotation.x = -Math.PI / 2;
      mesh.add(frame);
    }
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.3, 0),
      new THREE.MeshStandardMaterial({
        color: 0xff5c8a, emissive: 0xe11d48, emissiveIntensity: 0.45,
        roughness: slice ? 0.35 : 0.3, envMapIntensity: slice ? 0.3 : 1,
      }));
    core.position.z = kind === 'shortcut' || kind === 'sniper' ? 0 : size / 2 + 0.1;
    if (kind === 'shortcut') core.position.y = 0.3;
    core.name = 'weak-core';
    mesh.add(core);
    const glow = makeGlowSprite(bodyColor, kind === 'gate' ? 1.9 : 2.6, 0.32);
    mesh.add(glow);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    this.scene.add(mesh);

    const extras: THREE.Object3D[] = [];
    if (kind === 'sniper') {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.22, 4.6, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee, transparent: true, opacity: 0.3,
          side: THREE.DoubleSide, depthWrite: false,
        }));
      pillar.position.set(x, y - 3.0, z);
      pillar.name = 'event-pillar';
      this.scene.add(pillar);
      extras.push(pillar);
    } else if (kind === 'lift') {
      // Orange light pillar linking the target to the ghost steps.
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.3, 3.4, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xff8a3d, transparent: true, opacity: 0.35,
          side: THREE.DoubleSide, depthWrite: false,
        }));
      pillar.position.set(x, y - 2.2, z);
      pillar.name = 'event-pillar';
      this.scene.add(pillar);
      extras.push(pillar);
    } else if (kind === 'shortcut') {
      // Visible drift track so players can lead the moving target.
      const track = new THREE.Mesh(
        new THREE.BoxGeometry(5.2, 0.07, 0.07),
        new THREE.MeshBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.75 }));
      track.position.set(x, y, z);
      track.name = 'event-track';
      this.scene.add(track);
      extras.push(track);
      for (const sx of [-2.6, 2.6]) {
        const cap = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.16, 0),
          new THREE.MeshBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.9 }));
        cap.position.set(x + sx, y, z);
        this.scene.add(cap);
        extras.push(cap);
      }
    }
    this.targets.push({
      mesh, gateId, kind, eventId, basePos: new THREE.Vector3(x, y, z),
      bobPhase: Math.random() * Math.PI * 2, alive: true, extras,
    });
  }

  public getMeshes(): THREE.Object3D[] {
    return this.targets.filter((t) => t.alive).map((t) => t.mesh);
  }

  /** Nearest alive target (for the HUD direction indicator; kind drives
   *  the indicator color so event targets stand out). */
  public nearestAlive(from: THREE.Vector3):
    { pos: THREE.Vector3; dist: number; kind: TargetKind } | null {
    let best: { pos: THREE.Vector3; dist: number; kind: TargetKind } | null = null;
    for (const t of this.targets) {
      if (!t.alive) continue;
      const dist = t.mesh.position.distanceTo(from);
      if (!best || dist < best.dist) {
        best = { pos: t.mesh.position.clone(), dist, kind: t.kind };
      }
    }
    return best;
  }

  public get aliveCount(): number {
    return this.targets.filter((t) => t.alive).length;
  }

  public remainingInGate(gateId: number): number {
    return this.targets.filter((t) => t.gateId === gateId && t.alive).length;
  }

  /** Kind of a live target mesh (sniper-anchor weapon gating). */
  public kindOf(hitMesh: THREE.Object3D): TargetKind | null {
    return this.targets.find((t) => t.mesh === hitMesh && t.alive)?.kind ?? null;
  }

  public handleHit(hitMesh: THREE.Object3D): HitOutcome {
    const target = this.targets.find((t) => t.mesh === hitMesh && t.alive);
    if (!target) {
      return {
        hit: false, destroyed: false, gateId: -1, kind: 'gate', eventId: '',
        remainingInGate: 0, position: null,
      };
    }
    target.alive = false;
    target.mesh.visible = false;
    for (const e of target.extras) e.visible = false;
    return {
      hit: true,
      destroyed: true,
      gateId: target.gateId,
      kind: target.kind,
      eventId: target.eventId,
      remainingInGate: target.kind === 'gate' ? this.remainingInGate(target.gateId) : 0,
      position: target.mesh.position.clone(),
    };
  }

  /** Hide event targets when their event arrives from the network
   *  snapshot instead of a local shot. Idempotent. */
  public hideEventTargets(eventId: string): void {
    for (const t of this.targets) {
      if (t.eventId === eventId && t.alive) {
        t.alive = false;
        t.mesh.visible = false;
        for (const e of t.extras) e.visible = false;
      }
    }
  }

  /** Hide a gate's targets when its bridge event arrives remotely. */
  public hideGateTargets(gateId: number): void {
    for (const t of this.targets) {
      if (t.kind === 'gate' && t.gateId === gateId && t.alive) {
        t.alive = false;
        t.mesh.visible = false;
      }
    }
  }

  public reset(): void {
    for (const t of this.targets) {
      t.alive = true;
      t.mesh.visible = true;
      t.mesh.position.copy(t.basePos);
      for (const e of t.extras) e.visible = true;
    }
  }

  public update(dt: number): void {
    this.time += dt;
    for (const t of this.targets) {
      if (!t.alive) continue;
      const pulse = 1 + Math.sin(this.time * 4 + t.bobPhase) * 0.05;
      t.mesh.position.y = t.kind === 'sniper' ? t.basePos.y
        : t.basePos.y + Math.sin(this.time * 2.2 + t.bobPhase) * 0.35;
      if (t.kind === 'lift') {
        // Diamond sways gently so the up-arrow stays readable.
        t.mesh.rotation.y = Math.sin(this.time * 1.6 + t.bobPhase) * 0.45;
        t.mesh.scale.set(pulse, pulse * 1.45, pulse);
        t.mesh.position.x = t.basePos.x;
      } else if (t.kind === 'sniper') {
        // Static purple hexagon with breathing glow (spec): distinct
        // from the drifting shortcut hexagon and orange grapple orb.
        t.mesh.scale.setScalar(1 + Math.sin(this.time * 2 + t.bobPhase) * 0.06);
        t.mesh.position.x = t.basePos.x;
      } else if (t.kind === 'shortcut') {
        // Hexagon slides along its visible track.
        t.mesh.rotation.z = Math.sin(this.time * 2.4 + t.bobPhase) * 0.18;
        t.mesh.scale.setScalar(pulse);
        t.mesh.position.x = t.basePos.x + Math.sin(this.time * 1.15 + t.bobPhase) * 2.4;
      } else {
        t.mesh.rotation.y += dt * 1.4;
        t.mesh.scale.setScalar(pulse);
        if (t.gateId === 1 || this.targets.length >= 5) {
          t.mesh.position.x = t.basePos.x + Math.sin(this.time * 0.9 + t.bobPhase) * 1.1;
        }
      }
    }
  }
}
