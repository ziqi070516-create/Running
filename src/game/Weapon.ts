import * as THREE from 'three';

export interface FireResult {
  fired: boolean;
  hitTargetMesh: THREE.Object3D | null;
  hitTargetMeshes: THREE.Object3D[];
  hitPoint: THREE.Vector3 | null;
}

export interface WeaponSpec {
  id: string;
  name: string;
  maxAmmo: number; // -1 = infinite (knife)
  fireInterval: number;
  reloadDuration: number;
  pellets: number;
  spread: number;
  recoil: number;
  speedMultiplier: number;
}

export const WEAPONS: WeaponSpec[] = [
  { id: 'rifle', name: '🔫 步枪', maxAmmo: 30, fireInterval: 0.11, reloadDuration: 1.25, pellets: 1, spread: 0.004, recoil: 0.075, speedMultiplier: 1 },
  { id: 'pistol', name: '🔫 手枪', maxAmmo: 12, fireInterval: 0.22, reloadDuration: 0.9, pellets: 1, spread: 0.002, recoil: 0.05, speedMultiplier: 1.05 },
  { id: 'shotgun', name: '💥 霰弹枪', maxAmmo: 6, fireInterval: 0.75, reloadDuration: 1.8, pellets: 7, spread: 0.045, recoil: 0.16, speedMultiplier: 0.97 },
  { id: 'sniper', name: '🎯 狙击枪', maxAmmo: 5, fireInterval: 1.1, reloadDuration: 2.0, pellets: 1, spread: 0, recoil: 0.2, speedMultiplier: 0.95 },
  { id: 'knife', name: '🗡️ 匕首', maxAmmo: -1, fireInterval: 0.38, reloadDuration: 0, pellets: 0, spread: 0, recoil: 0, speedMultiplier: 1.18 },
];

/** Weapon inventory: rifle / pistol / shotgun / sniper / knife, free switching. */
export class Weapon {
  public currentIndex = 0;
  public isReloading = false;

  private readonly ammoByWeapon: number[] = WEAPONS.map((w) => Math.max(0, w.maxAmmo));
  private readonly gunGroup = new THREE.Group();
  private readonly models: THREE.Group[] = [];
  private readonly basePos = new THREE.Vector3(0.28, -0.25, -0.48);
  private muzzleMesh!: THREE.Mesh;
  private muzzleLight!: THREE.PointLight;
  private readonly raycaster = new THREE.Raycaster();

  private recoilZ = 0;
  private recoilPitch = 0;
  private muzzleTimer = 0;
  private fireCooldown = 0;
  private reloadTimer = 0;
  private swingTimer = 0;
  private switchTimer = 0;

  private scene: THREE.Scene;
  private readonly impacts: Array<{ mesh: THREE.Mesh; life: number }> = [];
  private readonly impactGeo = new THREE.SphereGeometry(0.055, 8, 8);

  constructor(camera: THREE.PerspectiveCamera, scene: THREE.Scene) {
    this.scene = scene;
    this.gunGroup.position.copy(this.basePos);
    for (const spec of WEAPONS) {
      const model = this.buildModel(spec.id);
      model.visible = false;
      this.models.push(model);
      this.gunGroup.add(model);
    }
    this.models[0].visible = true;
    this.muzzleLight = new THREE.PointLight(0xffaa33, 0, 5);
    this.muzzleLight.position.set(0, 0.05, -0.5);
    this.gunGroup.add(this.muzzleLight);
    camera.add(this.gunGroup);
  }

  public setScene(scene: THREE.Scene): void {
    this.scene = scene;
    this.impacts.length = 0;
  }

  public get spec(): WeaponSpec {
    return WEAPONS[this.currentIndex];
  }

  public get ammo(): number {
    return this.spec.maxAmmo < 0 ? -1 : this.ammoByWeapon[this.currentIndex];
  }

  public get maxAmmo(): number {
    return this.spec.maxAmmo;
  }

  public get isKnife(): boolean {
    return this.spec.id === 'knife';
  }

  public switchTo(index: number): boolean {
    const next = ((index % WEAPONS.length) + WEAPONS.length) % WEAPONS.length;
    if (next === this.currentIndex) return false;
    this.models[this.currentIndex].visible = false;
    this.currentIndex = next;
    this.models[next].visible = true;
    this.isReloading = false;
    this.fireCooldown = Math.max(this.fireCooldown, 0.18);
    this.switchTimer = 0.22;
    return true;
  }

  public cycle(dir: 1 | -1): boolean {
    return this.switchTo(this.currentIndex + dir);
  }

  private buildModel(id: string): THREE.Group {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.65 });
    const slideMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.75 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6, metalness: 0.5 });
    const accent = new THREE.MeshBasicMaterial({
      color: id === 'shotgun' ? 0xf97316 : id === 'sniper' ? 0xef4444 : 0x38bdf8,
    });

    if (id === 'knife') {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.012, 0.055, 0.34),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.15, metalness: 0.95 }));
      blade.position.set(0, 0.02, -0.24);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.1, 4),
        blade.material as THREE.Material);
      tip.rotation.x = -Math.PI / 2;
      tip.scale.x = 0.25;
      tip.position.set(0, 0.02, -0.46);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.14),
        new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.8 }));
      handle.position.set(0, 0, 0);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.015, 0.02), slideMat);
      guard.position.set(0, 0.01, -0.08);
      g.add(blade, tip, handle, guard);
      g.rotation.set(0.25, -0.35, 0.15);
      return g;
    }

    const scale = id === 'pistol' ? 0.62 : id === 'sniper' ? 1.25 : id === 'shotgun' ? 1.1 : 1;
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.1, 0.36 * scale), bodyMat);
    g.add(receiver);
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.04, 0.38 * scale), slideMat);
    slide.position.set(0, 0.065, -0.01);
    g.add(slide);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.012), accent);
    sight.position.set(0, 0.095, 0.14 * scale);
    g.add(sight);
    const barrelLen = id === 'sniper' ? 0.5 : id === 'shotgun' ? 0.34 : id === 'pistol' ? 0.12 : 0.28;
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(id === 'shotgun' ? 0.026 : 0.016, id === 'shotgun' ? 0.026 : 0.018, barrelLen, 12),
      darkMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.04, -0.18 * scale - barrelLen / 2);
    g.add(barrel);
    if (id === 'sniper') {
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.16, 12), darkMat);
      scope.rotation.x = Math.PI / 2;
      scope.position.set(0, 0.12, -0.02);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.024, 16),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      lens.position.set(0, 0.12, 0.065);
      g.add(scope, lens);
    }
    if (id === 'shotgun') {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.16),
        new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.8 }));
      pump.position.set(0, -0.03, -0.3);
      g.add(pump);
    }
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.14, 0.08), darkMat);
    grip.position.set(0, -0.09, 0.09 * scale);
    grip.rotation.x = 0.22;
    g.add(grip);
    if (id !== 'pistol') {
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.15, 0.075), slideMat);
      mag.position.set(0, -0.1, -0.05);
      mag.rotation.x = -0.12;
      g.add(mag);
    }
    const flash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.065, 0),
      new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, opacity: 0.92 }));
    flash.position.set(0, 0.04, -0.18 * scale - barrelLen - 0.05);
    flash.scale.set(1, 1, 1.8);
    flash.visible = false;
    flash.name = 'muzzle';
    g.add(flash);
    return g;
  }

  public startReload(): boolean {
    if (this.isKnife || this.isReloading || this.ammo >= this.maxAmmo) return false;
    this.isReloading = true;
    this.reloadTimer = this.spec.reloadDuration;
    return true;
  }

  public reset(): void {
    WEAPONS.forEach((w, i) => { this.ammoByWeapon[i] = Math.max(0, w.maxAmmo); });
    this.isReloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.recoilZ = 0;
    this.recoilPitch = 0;
    this.muzzleTimer = 0;
    this.swingTimer = 0;
    this.muzzleLight.intensity = 0;
    this.gunGroup.position.copy(this.basePos);
    this.gunGroup.rotation.set(0, 0, 0);
    for (const impact of this.impacts) this.scene.remove(impact.mesh);
    this.impacts.length = 0;
  }

  public fire(
    camera: THREE.PerspectiveCamera,
    targetMeshes: THREE.Object3D[],
    obstacleMeshes: THREE.Object3D[]
  ): FireResult {
    const none: FireResult = { fired: false, hitTargetMesh: null, hitTargetMeshes: [], hitPoint: null };
    if (this.isReloading || this.fireCooldown > 0) return none;

    if (this.isKnife) {
      this.fireCooldown = this.spec.fireInterval;
      this.swingTimer = 0.32;
      // Melee: raycast a short reach from the camera.
      this.raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      this.raycaster.far = 3.2;
      const hits = this.raycaster.intersectObjects([...targetMeshes, ...obstacleMeshes], true);
      this.raycaster.far = Infinity;
      let hitTargetMesh: THREE.Object3D | null = null;
      let hitPoint: THREE.Vector3 | null = null;
      if (hits.length > 0) {
        hitPoint = hits[0].point.clone();
        const targetSet = new Set(targetMeshes);
        let curr: THREE.Object3D | null = hits[0].object;
        while (curr) {
          if (targetSet.has(curr)) { hitTargetMesh = curr; break; }
          curr = curr.parent;
        }
        this.spawnImpact(hitPoint, hitTargetMesh !== null);
      }
      return {
        fired: true, hitTargetMesh,
        hitTargetMeshes: hitTargetMesh ? [hitTargetMesh] : [], hitPoint,
      };
    }

    if (this.ammo <= 0) {
      this.startReload();
      return none;
    }
    this.ammoByWeapon[this.currentIndex] -= 1;
    this.fireCooldown = this.spec.fireInterval;
    this.recoilZ = this.spec.recoil;
    this.recoilPitch = this.spec.recoil * 1.2;
    this.muzzleTimer = 0.055;
    const flash = this.models[this.currentIndex].getObjectByName('muzzle') as THREE.Mesh | undefined;
    if (flash) {
      this.muzzleMesh = flash;
      flash.visible = true;
      flash.rotation.z = Math.random() * Math.PI * 2;
    }
    this.muzzleLight.intensity = 3.0;

    const targetSet = new Set(targetMeshes);
    const hitMeshes: THREE.Object3D[] = [];
    let hitPoint: THREE.Vector3 | null = null;
    for (let pellet = 0; pellet < this.spec.pellets; pellet++) {
      const ndc = new THREE.Vector2(
        (Math.random() - 0.5) * 2 * this.spec.spread * 10,
        (Math.random() - 0.5) * 2 * this.spec.spread * 10);
      if (pellet === 0 && this.spec.pellets === 1) ndc.set(0, 0);
      this.raycaster.setFromCamera(ndc, camera);
      const intersects = this.raycaster.intersectObjects([...targetMeshes, ...obstacleMeshes], true);
      if (intersects.length === 0) continue;
      const first = intersects[0];
      if (!hitPoint) hitPoint = first.point.clone();
      let curr: THREE.Object3D | null = first.object;
      while (curr) {
        if (targetSet.has(curr)) {
          if (!hitMeshes.includes(curr)) hitMeshes.push(curr);
          break;
        }
        curr = curr.parent;
      }
      this.spawnImpact(first.point.clone(), hitMeshes.length > 0);
    }
    return {
      fired: true,
      hitTargetMesh: hitMeshes[0] ?? null,
      hitTargetMeshes: hitMeshes,
      hitPoint,
    };
  }

  private spawnImpact(point: THREE.Vector3, isTargetHit: boolean): void {
    const mesh = new THREE.Mesh(this.impactGeo, new THREE.MeshBasicMaterial({
      color: isTargetHit ? 0xff4d6d : 0xfacc15, transparent: true, opacity: 0.95,
    }));
    mesh.position.copy(point);
    this.scene.add(mesh);
    this.impacts.push({ mesh, life: 0.14 });
  }

  public update(dt: number, isMoving: boolean): boolean {
    let reloadCompleted = false;
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) {
        if (this.muzzleMesh) this.muzzleMesh.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }
    if (this.isReloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.isReloading = false;
        this.ammoByWeapon[this.currentIndex] = this.maxAmmo;
        reloadCompleted = true;
      }
    }
    const recover = Math.min(1, dt * 16);
    this.recoilZ += (0 - this.recoilZ) * recover;
    this.recoilPitch += (0 - this.recoilPitch) * recover;

    const time = performance.now() * 0.008;
    const bobX = isMoving ? Math.cos(time) * 0.008 : 0;
    const bobY = isMoving ? Math.abs(Math.sin(time)) * 0.008 : 0;
    const reloadTilt = this.isReloading ? -0.45 : 0;
    const reloadDrop = this.isReloading ? -0.07 : 0;

    // Knife swing arc + weapon-switch raise animation.
    let swingX = 0;
    let swingRotZ = 0;
    let swingRotY = 0;
    if (this.swingTimer > 0) {
      this.swingTimer = Math.max(0, this.swingTimer - dt);
      const t = 1 - this.swingTimer / 0.32;
      const arc = Math.sin(t * Math.PI);
      swingX = -arc * 0.22;
      swingRotZ = -arc * 1.5;
      swingRotY = arc * 0.7;
    }
    let switchDrop = 0;
    if (this.switchTimer > 0) {
      this.switchTimer = Math.max(0, this.switchTimer - dt);
      switchDrop = Math.sin((this.switchTimer / 0.22) * Math.PI) * 0.16;
    }

    this.gunGroup.position.set(
      this.basePos.x + bobX + swingX,
      this.basePos.y - bobY + reloadDrop - switchDrop,
      this.basePos.z + this.recoilZ
    );
    this.gunGroup.rotation.set(
      this.recoilPitch + reloadTilt, swingRotY,
      (this.isReloading ? 0.25 : 0) + swingRotZ);
    if (this.isKnife && this.swingTimer <= 0) {
      this.gunGroup.rotation.set(0.1, -0.2, 0.1);
    }

    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const impact = this.impacts[i];
      impact.life -= dt;
      if (impact.life <= 0) {
        this.scene.remove(impact.mesh);
        (impact.mesh.material as THREE.Material).dispose();
        this.impacts.splice(i, 1);
      } else {
        (impact.mesh.material as THREE.MeshBasicMaterial).opacity = impact.life / 0.14;
      }
    }
    return reloadCompleted;
  }
}
