import * as THREE from 'three';

interface GateTarget {
  mesh: THREE.Mesh;
  gateId: number;
  basePos: THREE.Vector3;
  bobPhase: number;
  alive: boolean;
}

export interface HitOutcome {
  hit: boolean;
  destroyed: boolean;
  gateId: number;
  remainingInGate: number;
}

/**
 * Floating gate targets. Shoot every target of a gate and the matching
 * bridge materializes. Targets bob and spin; later gates drift sideways.
 */
export class TargetManager {
  private readonly targets: GateTarget[] = [];
  private readonly scene: THREE.Scene;
  private time = 0;

  constructor(scene: THREE.Scene, level = 1) {
    this.scene = scene;
    if (level === 2) {
      // One gate of three targets before the bridge at z=-53.
      this.addTarget(-6.5, 9.2, -52, 0);
      this.addTarget(-3, 10.4, -54.5, 0);
      this.addTarget(0.5, 9.2, -52, 0);
    } else if (level === 3) {
      // One gate of five drifting targets before the bridge at z=-33.5.
      this.addTarget(-5, 8.2, -32.5, 0);
      this.addTarget(-2.5, 9.4, -34.5, 0);
      this.addTarget(0, 8.2, -32.5, 0);
      this.addTarget(2.5, 9.4, -34.5, 0);
      this.addTarget(5, 8.2, -32.5, 0);
    } else if (level === 4) {
      this.addTarget(-2, 9.4, -67, 0);
      this.addTarget(1.5, 10.6, -69.5, 0);
      this.addTarget(5, 9.4, -67, 0);
      this.addTarget(1.5, 8.4, -65, 0);
    } else if (level === 5) {
      this.addTarget(-4, 5.2, -12, 0);
      this.addTarget(0, 6.4, -14.5, 0);
      this.addTarget(4, 5.2, -12, 0);
      this.addTarget(-5, 10.2, -80.5, 1);
      this.addTarget(-1, 11.4, -83, 1);
      this.addTarget(3, 10.2, -80.5, 1);
    } else if (level === 6) {
      this.addTarget(-4, 10.0, -59, 0);
      this.addTarget(0, 11.2, -61.5, 0);
      this.addTarget(4, 10.0, -59, 0);
      this.addTarget(0, 9.0, -57, 0);
    } else if (level === 7) {
      this.addTarget(-3, 12.4, -52.5, 0);
      this.addTarget(1, 13.6, -55, 0);
      this.addTarget(5, 12.4, -52.5, 0);
    } else if (level === 8) {
      this.addTarget(-4, 6.4, -32, 0);
      this.addTarget(0, 7.6, -34.5, 0);
      this.addTarget(4, 6.4, -32, 0);
      this.addTarget(-2.5, 13.2, -133.5, 1);
      this.addTarget(1.5, 14.4, -136, 1);
      this.addTarget(5.5, 13.2, -133.5, 1);
      this.addTarget(1.5, 12.2, -131.5, 1);
    } else if (level === 9) {
      this.addTarget(-4, 5.6, -30.5, 0);
      this.addTarget(0, 6.8, -33, 0);
      this.addTarget(4, 5.6, -30.5, 0);
    } else if (level === 10) {
      this.addTarget(-4, 5.8, -37, 0);
      this.addTarget(0, 7.0, -39.5, 0);
      this.addTarget(4, 5.8, -37, 0);
      this.addTarget(0, 4.8, -35, 0);
    } else if (level === 11) {
      this.addTarget(-4, 19.8, -50, 0);
      this.addTarget(0, 21.0, -52.5, 0);
      this.addTarget(4, 19.8, -50, 0);
    } else if (level === 12) {
      this.addTarget(-4, 15.2, -31, 0);
      this.addTarget(0, 16.4, -33.5, 0);
      this.addTarget(4, 15.2, -31, 0);
      this.addTarget(0, 14.2, -29, 0);
    } else if (level === 13) {
      this.addTarget(-4, 15.2, -69, 0);
      this.addTarget(0, 16.4, -71.5, 0);
      this.addTarget(4, 15.2, -69, 0);
    } else if (level === 14) {
      this.addTarget(-4, 5.0, -9.5, 0);
      this.addTarget(0, 6.2, -12, 0);
      this.addTarget(4, 5.0, -9.5, 0);
      this.addTarget(-4, 14.2, -76, 1);
      this.addTarget(0, 15.4, -78.5, 1);
      this.addTarget(4, 14.2, -76, 1);
      this.addTarget(0, 13.2, -74, 1);
    } else if (level === 15) {
      this.addTarget(-4, 6.0, -33.5, 0);
      this.addTarget(0, 7.2, -36, 0);
      this.addTarget(4, 6.0, -33.5, 0);
      this.addTarget(-4, 16.4, -132, 1);
      this.addTarget(0, 17.6, -134.5, 1);
      this.addTarget(4, 16.4, -132, 1);
      this.addTarget(0, 15.4, -130, 1);
    } else {
      this.addTarget(-4.2, 4.2, -9.5, 0);
      this.addTarget(0, 5.6, -11.5, 0);
      this.addTarget(4.2, 4.2, -9.5, 0);
      this.addTarget(-7, 8.2, -74, 1);
      this.addTarget(-3, 9.4, -76.5, 1);
      this.addTarget(1, 8.2, -74, 1);
      this.addTarget(-3, 7.2, -72.5, 1);
    }
  }

  private addTarget(x: number, y: number, z: number, gateId: number): void {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 1.05, 1.05),
      new THREE.MeshStandardMaterial({
        color: 0xef4444, roughness: 0.4, metalness: 0.15,
        emissive: 0x991b1b, emissiveIntensity: 0.45,
      }));
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(1.09, 0.26, 1.09),
      new THREE.MeshStandardMaterial({
        color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.55, roughness: 0.4,
      }));
    mesh.add(band);
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.3, 0),
      new THREE.MeshStandardMaterial({
        color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.8, roughness: 0.3,
      }));
    core.position.z = 0.62;
    mesh.add(core);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    this.scene.add(mesh);
    this.targets.push({
      mesh, gateId, basePos: new THREE.Vector3(x, y, z),
      bobPhase: Math.random() * Math.PI * 2, alive: true,
    });
  }

  public getMeshes(): THREE.Object3D[] {
    return this.targets.filter((t) => t.alive).map((t) => t.mesh);
  }

  public remainingInGate(gateId: number): number {
    return this.targets.filter((t) => t.gateId === gateId && t.alive).length;
  }

  public handleHit(hitMesh: THREE.Object3D): HitOutcome {
    const target = this.targets.find((t) => t.mesh === hitMesh && t.alive);
    if (!target) return { hit: false, destroyed: false, gateId: -1, remainingInGate: 0 };
    target.alive = false;
    target.mesh.visible = false;
    return {
      hit: true,
      destroyed: true,
      gateId: target.gateId,
      remainingInGate: this.remainingInGate(target.gateId),
    };
  }

  public reset(): void {
    for (const t of this.targets) {
      t.alive = true;
      t.mesh.visible = true;
      t.mesh.position.copy(t.basePos);
    }
  }

  public update(dt: number): void {
    this.time += dt;
    for (const t of this.targets) {
      if (!t.alive) continue;
      t.mesh.rotation.y += dt * 1.4;
      t.mesh.position.y = t.basePos.y + Math.sin(this.time * 2.2 + t.bobPhase) * 0.35;
      if (t.gateId === 1 || this.targets.length >= 5) {
        t.mesh.position.x = t.basePos.x + Math.sin(this.time * 0.9 + t.bobPhase) * 1.1;
      }
    }
  }
}
