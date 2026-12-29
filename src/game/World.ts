import * as THREE from 'three';
import { makeGlowSprite, getGlowTexture } from './Effects';

export interface Checkpoint {
  position: THREE.Vector3;
  yaw: number;
  ring: THREE.Mesh;
  activated: boolean;
  /** Route this checkpoint tags the run with (dual-route levels). */
  route?: 'safe' | 'pro';
}

interface EventPlatform {
  mesh: THREE.Mesh;
  collider: THREE.Box3;
  eventId: string;
  topY: number;
  active: boolean;
  riseT: number; // 0 sunk/ghost .. 1 fully raised
  delay: number;
}

export interface Star {
  mesh: THREE.Mesh;
  taken: boolean;
}

export interface Pad {
  x: number;
  z: number;
  topY: number;
  radius: number;
}

interface MovingPlatform {
  mesh: THREE.Mesh;
  collider: THREE.Box3;
  base: THREE.Vector3;
  axis: 'x' | 'z' | 'y';
  amplitude: number;
  speed: number;
  phase: number;
  prevPos: THREE.Vector3;
}

export interface Portal {
  position: THREE.Vector3;
  exit: THREE.Vector3;
  exitYaw: number;
  ring: THREE.Mesh;
}

export interface Zone {
  box: THREE.Box3;
  force: THREE.Vector3;
}

interface BlinkPlatform {
  mesh: THREE.Mesh;
  collider: THREE.Box3;
  offset: number;
  solid: boolean;
}

interface GateBridge {
  mesh: THREE.Mesh;
  collider: THREE.Box3;
  active: boolean;
}

/**
 * Neon parkour course floating over lava: hop platforms, ride moving
 * platforms, walk beams, bounce and speed pads, and shoot target gates
 * to materialize bridges.
 */
/**
 * Graphics upgrade layer-1 (2026-12-29, kiki spec). Level-6 slice
 * confirmed by the user, rolled out to all 15 levels; environment
 * colors follow each chapter palette. Master switches: flip any to
 * false to roll that piece back alone.
 */
export const GFX_SLICE = {
  levels: [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15] as number[],
  materials: true,
  environment: true,
  shadowFollow: true,
};

export class World {
  public readonly halfSize = 175;
  public readonly colliders: THREE.Box3[] = [];
  public readonly obstacles: THREE.Object3D[] = [];
  public readonly checkpoints: Checkpoint[] = [];
  public readonly stars: Star[] = [];
  public readonly bouncePads: Pad[] = [];
  public readonly speedPads: Pad[] = [];
  public readonly portals: Portal[] = [];
  public readonly windZones: Zone[] = [];
  public readonly lowGravZones: THREE.Box3[] = [];
  public readonly wallRunWalls: THREE.Box3[] = [];
  public readonly grappleAnchors: THREE.Vector3[] = [];
  public readonly iceZones: THREE.Box3[] = [];
  public readonly conveyorZones: Zone[] = [];
  public readonly updraftZones: THREE.Box3[] = [];
  public readonly level: number;
  public readonly startPos = new THREE.Vector3(0, 0, 19);
  public readonly startYaw = 0;
  public readonly finishPos = new THREE.Vector3(-3, 5.6, -81);

  private readonly scene: THREE.Scene;
  private readonly moving: MovingPlatform[] = [];
  private dirLight: THREE.DirectionalLight | null = null;
  private readonly renderer: THREE.WebGLRenderer | null;
  private envTex: THREE.Texture | null = null;
  /** True when this level runs the graphics layer-1 slice path. */
  public readonly gfxSlice: boolean;
  private groundTex: THREE.CanvasTexture | null = null;
  private groundMat: THREE.MeshStandardMaterial | null = null;
  private readonly pulsingGlows: Array<{ sprite: THREE.Sprite; base: number; phase: number }> = [];
  private readonly anchorMeshes: THREE.Object3D[] = [];
  private ambientParticles: THREE.Points | null = null;
  private ambientBase: Float32Array | null = null;
  private readonly blinking: BlinkPlatform[] = [];
  private readonly bridges: GateBridge[] = [];
  private readonly eventPlatforms: EventPlatform[] = [];
  private readonly shortcutDoors = new Map<string, { group: THREE.Group; open: number }>();
  private time = 0;

  /** Chapter of a level: 1-5 晨光城市, 6-10 蜜桃黄昏海岛, 11-15 薄荷森林工厂. */
  public static chapterOf(level: number): number {
    return level <= 5 ? 1 : level <= 10 ? 2 : 3;
  }
  private get chapter(): number { return World.chapterOf(this.level); }

  /** Light chapter palette matching the frosted-glass + orange-pink UI. */
  private palette() {
    const palettes = [
      null,
      { // 1 晨光城市: light blue sky, cream platforms, orange-pink accent
        zenith: 0x4f9fd8, mid: 0x93c8e8, horizon: 0xf2ddba, fog: 0xbcd9ec, sun: 0xf7e3b0,
        sunPos: [-85, 95, -185], sunScale: 40,
        platBase: '#f0e7da', platSeam: '#eebd9c', altBase: '#e9dfd0', altSeam: '#ffd9c2',
        edge: 0xff6b2c, edgeEmissive: 0xff6b2c, beam: 0xffb25e, beamEmissive: 0xff9e57,
        under: 0xc4ab94, silhouette: 0x86b4d4, silhouetteFar: 0xa9c8de, propDark: 0x6f93b4,
        groundBase: '#cfe2ee', groundBlobs: ['#eef3f0', '#f2ddba', '#a9c8de', '#eec39a'],
        groundEmissive: 0x93b8d0, accent: 0xff6b2c, accent2: 0x2ec4b6,
        hemiSky: 0xbcd9ec, hemiGround: 0xe8c9a4, particle: 0xffb37a,
      },
      { // 2 蜜桃黄昏海岛: pink-violet dusk, low sun, pure white platforms, orange trim (B2)
        zenith: 0x9d7cc9, mid: 0xe88ca6, horizon: 0xf2cfa4, fog: 0xe3b3c0, sun: 0xf2bd7e,
        sunPos: [0, 30, -210], sunScale: 74,
        platBase: '#f0e7da', platSeam: '#eebd9c', altBase: '#e9dfd0', altSeam: '#ffd9c2',
        edge: 0xff6b2c, edgeEmissive: 0xff6b2c, beam: 0xffb25e, beamEmissive: 0xff9e57,
        under: 0xc4ab94, silhouette: 0x9a7fc0, silhouetteFar: 0xb7a0d0, propDark: 0x866fa8,
        groundBase: '#ecd3d8', groundBlobs: ['#f2cfa4', '#f3ece2', '#e3b3c0', '#e8ac72'],
        groundEmissive: 0xd69cae, accent: 0xff6b2c, accent2: 0xff5c8a,
        hemiSky: 0xdcc2e8, hemiGround: 0xe8bd94, particle: 0xffc4a3,
      },
      { // 3 薄荷森林工厂: mint sky, white platforms, orange accent
        zenith: 0x4cb598, mid: 0x93d4ba, horizon: 0xdcead2, fog: 0xaed8c4, sun: 0xf2e3ae,
        sunPos: [85, 92, -185], sunScale: 40,
        platBase: '#f0e7da', platSeam: '#eebd9c', altBase: '#e9dfd0', altSeam: '#ffd9c2',
        edge: 0xff6b2c, edgeEmissive: 0xff6b2c, beam: 0xffb25e, beamEmissive: 0xff9e57,
        under: 0xc4ab94, silhouette: 0x72b294, silhouetteFar: 0x97c4ac, propDark: 0x5c8f74,
        groundBase: '#c4e2d2', groundBlobs: ['#eef3ec', '#eee0ba', '#97c4ac', '#eec39a'],
        groundEmissive: 0x82bfa0, accent: 0xff6b2c, accent2: 0x14b8a6,
        hemiSky: 0xb8dcc8, hemiGround: 0xe8cfa4, particle: 0xa8e6c8,
      },
    ];
    return palettes[this.chapter]!;
  }

  private readonly matPlatform = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.72, metalness: 0.05,
  });
  private readonly matPlatformAlt = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.66, metalness: 0.05,
  });

  /** Procedural panel texture: brushed noise + glowing seam grid. */
  private static platformTexture(base: string, seam: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const v = Math.random();
      ctx.fillStyle = v > 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(160,120,90,0.07)';
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
    ctx.strokeStyle = 'rgba(120,90,70,0.4)';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 248, 248);
    ctx.strokeStyle = seam;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 14, 228, 228);
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    ctx.moveTo(128, 14); ctx.lineTo(128, 242);
    ctx.moveTo(14, 128); ctx.lineTo(242, 128);
    ctx.stroke();
    ctx.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  private readonly matEdge = new THREE.MeshStandardMaterial({
    color: 0xff7a2f, roughness: 0.4, metalness: 0.1,
    emissive: 0xff6b2c, emissiveIntensity: 0.32,
  });
  private readonly matBeam = new THREE.MeshStandardMaterial({
    color: 0xffb37a, roughness: 0.6, metalness: 0.05,
    emissive: 0xff8a3d, emissiveIntensity: 0.28,
  });

  /** Recolor shared platform/edge/beam materials for this level's chapter. */
  private applyChapterPalette(): void {
    const pal = this.palette();
    this.matPlatform.map = World.platformTexture(pal.platBase, pal.platSeam);
    this.matPlatformAlt.map = World.platformTexture(pal.altBase, pal.altSeam);
    this.matPlatform.needsUpdate = true;
    this.matPlatformAlt.needsUpdate = true;
    this.matEdge.color.set(pal.edge);
    this.matEdge.emissive.set(pal.edgeEmissive);
    this.matBeam.color.set(pal.beam);
    this.matBeam.emissive.set(pal.beamEmissive);
  }

  /**
   * Layer-1 PBR roles for the slice level (spec §3): matte platforms so
   * white does not blow out, calmer orange trim emissive (readability
   * without bloom), low env intensity on big surfaces. Colors unchanged.
   */
  private applySliceMaterials(): void {
    Object.assign(this.matPlatform, { roughness: 0.9, metalness: 0, envMapIntensity: 0.3 });
    Object.assign(this.matPlatformAlt, { roughness: 0.88, metalness: 0, envMapIntensity: 0.25 });
    Object.assign(this.matEdge, { roughness: 0.55, metalness: 0, envMapIntensity: 0.4, emissiveIntensity: 0.15 });
    Object.assign(this.matBeam, { roughness: 0.55, metalness: 0, envMapIntensity: 0.35, emissiveIntensity: 0.12 });
  }

  /**
   * Procedural PMREM environment from the chapter sky (spec §4.1):
   * gradient dome + warm sun blob + low ground bounce, no HDR download.
   * Scene-level intensity stays conservative for the eye-comfort cap;
   * ambient/hemi are lowered in setupLighting to compensate.
   */
  private setupSliceEnvironment(): void {
    if (!this.renderer || !GFX_SLICE.environment) return;
    try {
      const [zenith, horizon, fog] = this.skyPalette();
      const pal = this.palette();
      const env = new THREE.Scene();
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(50, 16, 12),
        new THREE.ShaderMaterial({
          side: THREE.BackSide, depthWrite: false,
          uniforms: {
            top: { value: new THREE.Color(zenith) },
            mid: { value: new THREE.Color(pal.mid) },
            horizon: { value: new THREE.Color(horizon) },
            bottom: { value: new THREE.Color(fog) },
          },
          vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
          fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 bottom;
            void main(){ float h = normalize(vP).y;
              vec3 c = h > 0.25 ? mix(mid, top, pow((h - 0.25) / 0.75, 0.6))
                : h > 0.0 ? mix(horizon, mid, pow(h / 0.25, 0.7))
                : mix(horizon, bottom, pow(-h, 0.6));
              gl_FragColor = vec4(c * 0.85, 1.0); }`,
        }));
      env.add(dome);
      const sun = new THREE.Mesh(
        new THREE.SphereGeometry(6, 12, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(pal.sun).multiplyScalar(2.2) }));
      sun.position.set(pal.sunPos[0] * 0.2, Math.max(6, pal.sunPos[1] * 0.25), pal.sunPos[2] * 0.2);
      env.add(sun);
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(48, 24),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(pal.hemiGround).multiplyScalar(0.55) }));
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -8;
      env.add(ground);
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envTex = pmrem.fromScene(env, 0.04).texture;
      pmrem.dispose();
      this.scene.environment = this.envTex;
      this.scene.environmentIntensity = 0.35;
    } catch {
      // Environment is an enhancement only; materials stay readable without it.
      this.scene.environment = null;
    }
  }

  constructor(scene: THREE.Scene, level = 1, renderer: THREE.WebGLRenderer | null = null) {
    this.scene = scene;
    this.level = level;
    this.renderer = renderer;
    this.gfxSlice = GFX_SLICE.levels.includes(level);
    if (this.gfxSlice && GFX_SLICE.materials) this.applySliceMaterials();
    this.applyChapterPalette();
    this.setupEnvironment();
    this.setupLighting();
    if (this.gfxSlice) this.setupSliceEnvironment();
    this.buildLava();
    if (this.level === 2) this.buildCourse2();
    else if (this.level === 3) this.buildCourse3();
    else if (this.level === 4) this.buildCourse4();
    else if (this.level === 5) this.buildCourse5();
    else if (this.level === 6) this.buildCourse6();
    else if (this.level === 7) this.buildCourse7();
    else if (this.level === 8) this.buildCourse8();
    else if (this.level === 9) this.buildCourse9();
    else if (this.level === 10) this.buildCourse10();
    else if (this.level === 11) this.buildCourse11();
    else if (this.level === 12) this.buildCourse12();
    else if (this.level === 13) this.buildCourse13();
    else if (this.level === 14) this.buildCourse14();
    else if (this.level === 15) this.buildCourse15();
    else this.buildCourse();
    this.buildSkyDressing();
    this.buildThemeProps();
    this.buildAmbientParticles();
  }

  /** Shadow map size / on-off from the quality setting. */
  public setShadowQuality(mapSize: number, enabled: boolean): void {
    if (!this.dirLight) return;
    this.dirLight.castShadow = enabled;
    if (enabled && this.dirLight.shadow.mapSize.x !== mapSize) {
      this.dirLight.shadow.mapSize.set(mapSize, mapSize);
      if (this.dirLight.shadow.map) {
        this.dirLight.shadow.map.dispose();
        this.dirLight.shadow.map = null;
      }
    }
  }

  /** Free GPU resources of a discarded level scene. */
  public static disposeScene(scene: THREE.Scene): void {
    scene.environment?.dispose();
    scene.environment = null;
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); });
      else if (mat) { (mat as THREE.MeshStandardMaterial).map?.dispose(); mat.dispose(); }
    });
  }

  /** Chapter sky palette with a slight per-level theme tint: [zenith, horizon, fog]. */
  private skyPalette(): [number, number, number] {
    const pal = this.palette();
    const tints: Record<number, number> = {
      1: 0xffb37a, 2: 0xa78bfa, 3: 0x67e8f9, 4: 0xfda4af, 5: 0xfbbf24,
      6: 0x7dd3fc, 7: 0xc4b5fd, 8: 0xfca5a5, 9: 0xbae6fd, 10: 0xfcd34d,
      11: 0x86efac, 12: 0xc4b5fd, 13: 0xf9a8d4, 14: 0xfdba74, 15: 0xfde68a,
    };
    const tint = new THREE.Color(tints[this.level] ?? 0xffffff);
    const zenith = new THREE.Color(pal.zenith).lerp(tint, 0.1);
    const horizon = new THREE.Color(pal.horizon).lerp(tint, 0.22);
    const fog = new THREE.Color(pal.fog).lerp(tint, 0.1);
    return [zenith.getHex(), horizon.getHex(), fog.getHex()];
  }

  private setupEnvironment(): void {
    const [zenith, horizon, fog] = this.skyPalette();
    const mid = new THREE.Color(this.palette().mid).lerp(new THREE.Color(horizon), 0.25);
    this.scene.background = new THREE.Color(zenith);
    this.scene.fog = new THREE.Fog(fog, 66, 205);
    // Gradient sky dome (shader, follows nothing — big enough for the course).
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(240, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: {
          top: { value: new THREE.Color(zenith) },
          mid: { value: mid },
          horizon: { value: new THREE.Color(horizon) },
          bottom: { value: new THREE.Color(fog) },
        },
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 bottom;
          void main(){ float h = normalize(vP).y;
            vec3 c = h > 0.28 ? mix(mid, top, pow((h - 0.28) / 0.72, 0.6))
              : h > 0.0 ? mix(horizon, mid, pow(h / 0.28, 0.7))
              : mix(horizon, bottom, pow(-h, 0.6));
            gl_FragColor = vec4(c, 1.0); }`,
      }));
    dome.position.set(0, 0, -60);
    this.scene.add(dome);
  }

  /** Soft clouds, chapter sun, distant silhouettes and floating islets. */
  private buildSkyDressing(): void {
    const pal = this.palette();
    // Puffy flat-white clouds drifting beside the course.
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xece2d4, transparent: true, opacity: 0.72, fog: false, depthWrite: false,
    });
    for (let i = 0; i < 18; i++) {
      const cloud = new THREE.Group();
      const puffs = 3 + Math.floor(Math.random() * 3);
      for (let j = 0; j < puffs; j++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(2.6 + Math.random() * 2.6, 14, 10), cloudMat);
        puff.position.set(j * 3.1 - puffs * 1.5, Math.random() * 1.1, (Math.random() - 0.5) * 2.4);
        puff.scale.y = 0.52;
        cloud.add(puff);
      }
      const side = i % 2 === 0 ? -1 : 1;
      cloud.position.set(
        side * (34 + Math.random() * 55),
        24 + Math.random() * 30,
        30 - i * 13 - Math.random() * 10);
      cloud.name = 'cloud';
      cloud.userData.baseX = cloud.position.x;
      cloud.userData.phase = Math.random() * Math.PI * 2;
      this.scene.add(cloud);
    }
    // Chapter sun: warm glow + soft disc (low and big at peach dusk).
    const sun = makeGlowSprite(pal.sun, pal.sunScale, 0.38);
    sun.position.set(pal.sunPos[0], pal.sunPos[1], pal.sunPos[2]);
    (sun.material as THREE.SpriteMaterial).fog = false;
    this.scene.add(sun);
    const sunCore = new THREE.Mesh(
      new THREE.CircleGeometry(this.chapter === 2 ? 11 : 6.5, 36),
      new THREE.MeshBasicMaterial({ color: 0xf7dfae, fog: false, transparent: true, opacity: 0.78 }));
    sunCore.position.copy(sun.position);
    this.scene.add(sunCore);
    // Distant mountain silhouettes ringing the course, tinted per chapter.
    const silMat = new THREE.MeshStandardMaterial({
      color: pal.silhouette, roughness: 1, flatShading: true,
    });
    const silFarMat = new THREE.MeshStandardMaterial({
      color: pal.silhouetteFar, roughness: 1, flatShading: true,
    });
    for (let i = 0; i < 26; i++) {
      const angle = (i / 26) * Math.PI * 2 + Math.random() * 0.15;
      const dist = 125 + Math.random() * 45;
      const h = 20 + Math.random() * 36;
      const sx = Math.cos(angle) * dist;
      const sz = -62 + Math.sin(angle) * dist;
      // Never block the course sight-line (the -z corridor).
      if (Math.abs(sx) < 58 && sz < 30) continue;
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(12 + Math.random() * 15, h, 5), dist > 148 ? silFarMat : silMat);
      spire.position.set(sx, h / 2 - 9, sz);
      spire.rotation.y = Math.random() * Math.PI;
      this.scene.add(spire);
    }
    // Far floating islets with orange rims.
    for (let i = 0; i < 14; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (26 + Math.random() * 34);
      const y = 4 + Math.random() * 22;
      const z = 24 - i * 13 - Math.random() * 8;
      const w = 4 + Math.random() * 6;
      const isle = new THREE.Mesh(new THREE.BoxGeometry(w, 0.8, w), this.matPlatform);
      isle.position.set(x, y, z);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.12, w + 0.1), this.matEdge);
      rim.position.y = 0.36;
      isle.add(rim);
      const under = new THREE.Mesh(
        new THREE.ConeGeometry(w * 0.4, 3.2, 4), silMat);
      under.rotation.x = Math.PI; under.rotation.y = Math.PI / 4;
      under.position.y = -2;
      isle.add(under);
      isle.name = 'far-isle';
      isle.userData.baseY = y;
      isle.userData.phase = Math.random() * Math.PI * 2;
      this.scene.add(isle);
    }
  }

  /** Drifting embers / dust motes around the course. */
  private buildAmbientParticles(): void {
    const count = 260;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 46;
      positions[i * 3 + 1] = Math.random() * 20 - 2;
      positions[i * 3 + 2] = 26 - Math.random() * 190;
    }
    this.ambientBase = positions.slice();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const color = this.level === 13 ? 0xf9a8d4 : this.palette().particle;
    this.ambientParticles = new THREE.Points(geo, new THREE.PointsMaterial({
      color, size: 0.32, map: getGlowTexture(), transparent: true, opacity: 0.55,
      depthWrite: false,
    }));
    this.scene.add(this.ambientParticles);
  }

  private setupLighting(): void {
    // Slice: IBL adds fill, so ambient/hemi step down to hold the
    // eye-comfort brightness baseline (spec §4.2/§5).
    const slice = this.gfxSlice && GFX_SLICE.environment;
    this.scene.add(new THREE.AmbientLight(0xffffff, slice ? 0.3 : 0.52));
    const hemi = new THREE.HemisphereLight(this.palette().hemiSky, this.palette().hemiGround, slice ? 0.45 : 0.7);
    hemi.position.set(0, 30, -30);
    this.scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xfff4e0, 1.02);
    dir.position.set(25, 40, 5);
    dir.target.position.set(0, 0, -35);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048);
    dir.shadow.camera.near = 1;
    dir.shadow.camera.far = 140;
    // Slice: tighter 70m shadow box that follows the player (spec §4.3)
    // instead of one static 140m box for the whole course.
    const half = this.gfxSlice && GFX_SLICE.shadowFollow ? 35 : 70;
    dir.shadow.camera.left = -half;
    dir.shadow.camera.right = half;
    dir.shadow.camera.top = half;
    dir.shadow.camera.bottom = -half;
    dir.shadow.bias = this.gfxSlice ? -0.0002 : -0.0005;
    dir.shadow.normalBias = this.gfxSlice ? 0.03 : 0;
    this.dirLight = dir;
    this.scene.add(dir, dir.target);
    // Soft chapter accent point lights warm the white platforms.
    const pal = this.palette();
    for (let i = 0; i < 3; i++) {
      const pt = new THREE.PointLight(i % 2 ? pal.accent2 : pal.accent, slice ? 10 : 15, 46, 1.8);
      pt.position.set(i % 2 ? 9 : -9, 9 + i * 2, 4 - i * 52);
      this.scene.add(pt);
    }
  }

  /** Chapter ground far below: a soft cloud sea tinted per chapter, theme blobs per level. */
  private buildLava(): void {
    const pal = this.palette();
    const themeBlobs: Record<number, string[]> = {
      9: ['#bae6fd', '#ffffff', '#7dd3fc', '#e0f2fe'],
      10: ['#fcd34d', '#ffffff', '#f59e0b', '#fde68a'],
      11: ['#86efac', '#ffffff', '#4ade80', '#bbf7d0'],
      12: ['#c4b5fd', '#ffffff', '#a78bfa', '#ddd6fe'],
      13: ['#f9a8d4', '#fde68a', '#f472b6', '#fff7ed'],
      3: ['#a5f3fc', '#ffffff', '#67e8f9', '#cffafe'],
      7: ['#c4b5fd', '#ffffff', '#a78bfa', '#ede9fe'],
      14: ['#fdba74', '#ffffff', '#fb923c', '#ffedd5'],
    };
    const theme = {
      base: pal.groundBase,
      blobs: themeBlobs[this.level] ?? pal.groundBlobs,
      emissive: pal.groundEmissive,
      glow: 0.16,
      grid: this.level === 10 ? '#f59e0b' : this.level === 13 ? '#f472b6' : undefined,
    };
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = theme.base;
    ctx.fillRect(0, 0, 512, 512);
    // Flowing blobs + bright cracks.
    for (let i = 0; i < 210; i++) {
      ctx.fillStyle = theme.blobs[i % theme.blobs.length];
      ctx.globalAlpha = 0.16 + Math.random() * 0.34;
      ctx.beginPath();
      ctx.ellipse(Math.random() * 512, Math.random() * 512,
        16 + Math.random() * 74, 7 + Math.random() * 26, Math.random() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = theme.blobs[2];
    for (let i = 0; i < 26; i++) {
      ctx.lineWidth = 1 + Math.random() * 2.4;
      ctx.beginPath();
      let x = Math.random() * 512; let y = Math.random() * 512;
      ctx.moveTo(x, y);
      for (let j = 0; j < 5; j++) { x += (Math.random() - 0.5) * 130; y += (Math.random() - 0.5) * 130; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    if (theme.grid) {
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = theme.grid;
      ctx.lineWidth = 3;
      for (let i = 0; i <= 4; i++) {
        ctx.beginPath(); ctx.moveTo(i * 128, 0); ctx.lineTo(i * 128, 512); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i * 128); ctx.lineTo(512, i * 128); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(9, 9);
    tex.anisotropy = 8;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.groundTex = tex;
    this.groundMat = new THREE.MeshStandardMaterial({
      map: tex, emissive: theme.emissive, emissiveIntensity: theme.glow,
      emissiveMap: tex, roughness: 0.9, metalness: 0.05,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 320), this.groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -4.5, -60);
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  /** Platform whose walkable top surface is at topY. Returns the mesh. */
  private addPlatform(
    x: number, topY: number, z: number, w: number, d: number,
    mat: THREE.Material = this.matPlatform, edge = true
  ): THREE.Mesh {
    const thickness = 0.7;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, thickness, d), mat);
    mesh.position.set(x, topY - thickness / 2, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.obstacles.push(mesh);
    this.colliders.push(new THREE.Box3().setFromObject(mesh));
    if (edge) {
      const rim = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.06, 0.09, d + 0.06), this.matEdge);
      rim.position.set(x, topY - 0.05, z);
      this.scene.add(rim);
    }
    const under = new THREE.Mesh(
      new THREE.ConeGeometry(Math.min(w, d) * 0.42, 2.4, 4),
      new THREE.MeshStandardMaterial({ color: this.palette().under, roughness: 0.95, flatShading: true }));
    under.rotation.x = Math.PI;
    under.rotation.y = Math.PI / 4;
    under.position.set(x, topY - thickness - 1.2, z);
    this.scene.add(under);
    return mesh;
  }

  private addMovingPlatform(
    x: number, topY: number, z: number, axis: 'x' | 'z' | 'y',
    amplitude: number, speed: number, phase = 0
  ): void {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.7, 3.4),
      new THREE.MeshStandardMaterial({
        color: 0xffffff, roughness: 0.55, metalness: 0.05,
        emissive: this.palette().accent2, emissiveIntensity: 0.32,
      }));
    mesh.position.set(x, topY - 0.35, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.09, 3.46), this.matEdge);
    rim.position.y = 0.3;
    mesh.add(rim);
    this.scene.add(mesh);
    this.obstacles.push(mesh);
    const collider = new THREE.Box3().setFromObject(mesh);
    this.colliders.push(collider);
    this.moving.push({
      mesh, collider, base: mesh.position.clone(), axis, amplitude, speed, phase,
      prevPos: mesh.position.clone(),
    });
  }

  private addBridge(x: number, topY: number, z: number, w: number, d: number): void {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.6, d),
      new THREE.MeshStandardMaterial({
        color: 0xffe3c2, roughness: 0.4, metalness: 0.05,
        emissive: 0xff8a3d, emissiveIntensity: 0.5, transparent: true, opacity: 0.94,
      }));
    mesh.position.set(x, topY - 0.3, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = false;
    this.scene.add(mesh);
    this.obstacles.push(mesh);
    this.bridges.push({ mesh, collider: new THREE.Box3().setFromObject(mesh), active: false });
  }

  public activateBridge(index: number): void {
    const bridge = this.bridges[index];
    if (!bridge || bridge.active) return;
    bridge.active = true;
    bridge.mesh.visible = true;
    this.colliders.push(bridge.collider);
  }

  /**
   * Platform raised by an event target. Before activation it shows as a
   * translucent ghost outline (no collider) so players see where it will
   * appear; on activation it rises into place and solidifies.
   */
  private addEventPlatform(x: number, topY: number, z: number, w: number, d: number,
                           eventId: string, delay = 0): void {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.6, d),
      new THREE.MeshStandardMaterial({
        color: 0xffe3c2, roughness: 0.4, metalness: 0.05,
        emissive: 0xff8a3d, emissiveIntensity: 0.16,
        transparent: true, opacity: 0.22, depthWrite: false,
      }));
    mesh.position.set(x, topY - 0.3, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.06, 0.09, d + 0.06),
      new THREE.MeshStandardMaterial({
        color: 0xff6b2c, emissive: 0xff6b2c, emissiveIntensity: 0.5,
        transparent: true, opacity: 0.55,
      }));
    rim.position.y = 0.26;
    mesh.add(rim);
    this.scene.add(mesh);
    this.obstacles.push(mesh);
    this.eventPlatforms.push({
      mesh, collider: new THREE.Box3().setFromObject(mesh),
      eventId, topY, active: false, riseT: 0, delay,
    });
  }

  /** Activate every platform bound to an event. Idempotent; returns
   *  true only on the first activation. */
  public activateEventPlatforms(eventId: string): boolean {
    let changed = false;
    for (const ep of this.eventPlatforms) {
      if (ep.eventId !== eventId || ep.active) continue;
      ep.active = true;
      changed = true;
      const mat = ep.mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = 0.96;
      mat.depthWrite = true;
      const rim = ep.mesh.children[0] as THREE.Mesh;
      (rim.material as THREE.MeshStandardMaterial).opacity = 1;
      // Collider at the final raised position from the start: the rise
      // animation is visual, landing math stays stable.
      ep.collider.setFromObject(ep.mesh);
      this.colliders.push(ep.collider);
    }
    const door = this.shortcutDoors.get(eventId);
    if (door) door.open = Math.max(door.open, 0.001);
    return changed;
  }

  public isEventActive(eventId: string): boolean {
    return this.eventPlatforms.some((ep) => ep.eventId === eventId && ep.active);
  }

  /** Centroid of an event's platforms (beam destination / indicator). */
  public eventAnchor(eventId: string): THREE.Vector3 | null {
    const eps = this.eventPlatforms.filter((ep) => ep.eventId === eventId);
    if (!eps.length) return null;
    const c = new THREE.Vector3();
    for (const ep of eps) c.add(ep.mesh.position);
    c.divideScalar(eps.length);
    c.y += 1.2;
    return c;
  }

  /**
   * Dual-route divergence (step 2 rollout): ghost lift steps raised by
   * the orange diamond target, then an elevated pro line (first line
   * platform carries the pink pro checkpoint that tags the run).
   * Points are [x, topY, z]; line platforms get 2 stars spread along.
   */
  private addLiftLine(eventId: string,
                      steps: Array<[number, number, number]>,
                      line: Array<[number, number, number]>,
                      size = 3.0): void {
    steps.forEach(([x, y, z], i) =>
      this.addEventPlatform(x, y, z, 2.6, 2.6, eventId, i * 0.18));
    line.forEach(([x, y, z], i) => {
      this.addPlatform(x, y, z, size, size,
        i % 2 ? this.matPlatform : this.matPlatformAlt);
      if (i === 0) this.addCheckpoint(x, y, z, 0, 'pro');
      if (i === 1 || i === line.length - 2) this.addStar(x, y + 1.6, z);
    });
  }

  /** Purple-hexagon shortcut: glass door + straight event bridge. */
  private addShortcut(eventId: string,
                      bridge: [number, number, number, number, number],
                      door: [number, number, number]): void {
    const [bx, by, bz, bw, bd] = bridge;
    this.addEventPlatform(bx, by, bz, bw, bd, eventId, 0);
    this.addShortcutDoor(door[0], door[1], door[2], eventId);
  }

  /** Sniper door (step 3): cyan glass door + straight bridge, opened
   *  only by shooting the far cyan scope-ring anchor with the sniper.
   *  Bridges land at/after the next checkpoint, never past one. */
  private addSniperDoor(eventId: string,
                        bridge: [number, number, number, number, number],
                        door: [number, number, number]): void {
    const [bx, by, bz, bw, bd] = bridge;
    this.addEventPlatform(bx, by, bz, bw, bd, eventId, 0);
    this.addShortcutDoor(door[0], door[1], door[2], eventId, true);
  }

  /** Glass shortcut door with orange frame, double chevron and a lock
   *  marker; slides open when the shortcut event fires. */
  private addShortcutDoor(x: number, topY: number, z: number, eventId = 'l1-shortcut', sniper = false): void {
    const group = new THREE.Group();
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 3.4, 0.12),
      new THREE.MeshStandardMaterial({
        color: sniper ? 0xede9fe : 0xe9d5ff, transparent: true, opacity: 0.38, roughness: 0.15,
        emissive: 0x8b5cf6, emissiveIntensity: 0.25, depthWrite: false,
      }));
    glass.position.y = 1.7;
    glass.name = 'door-glass';
    group.add(glass);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0xff6b2c, emissive: 0xff6b2c, emissiveIntensity: 0.55, roughness: 0.4,
    });
    const mkBar = (w: number, h: number, px: number, py: number) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.18), frameMat);
      bar.position.set(px, py, 0);
      group.add(bar);
    };
    mkBar(3.3, 0.22, 0, 3.5); mkBar(0.22, 3.6, -1.6, 1.75); mkBar(0.22, 3.6, 1.6, 1.75);
    // Double chevron pointing through the door.
    for (const cy of [2.2, 1.55]) {
      for (const s of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.16, 0.1), frameMat);
        arm.position.set(s * 0.3, cy, 0.14);
        arm.rotation.z = s * -0.7;
        group.add(arm);
      }
    }
    // Lock marker: purple shackle + body = "shoot the purple target first".
    const lockMat = new THREE.MeshStandardMaterial({
      color: 0x8b5cf6,
      emissive: 0x8b5cf6, emissiveIntensity: 0.6, roughness: 0.35,
    });
    const lockBody = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.18), lockMat);
    lockBody.position.set(0, 0.75, 0.16);
    lockBody.name = 'door-lock';
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.07, 8, 18, Math.PI), lockMat);
    shackle.position.set(0, 1.0, 0.16);
    shackle.name = 'door-lock';
    group.add(lockBody, shackle);
    group.position.set(x, topY, z);
    group.userData.baseY = topY;
    this.scene.add(group);
    this.shortcutDoors.set(eventId, { group, open: 0 });
  }

  /** Floating tutorial sign (canvas texture) for the slice level. */
  private addSign(x: number, y: number, z: number, lines: string[]): void {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(255,250,244,0.92)';
    ctx.beginPath();
    ctx.roundRect(6, 6, 500, 244, 28);
    ctx.fill();
    ctx.strokeStyle = '#ff6b2c'; ctx.lineWidth = 6; ctx.stroke();
    ctx.fillStyle = '#7c2d12';
    ctx.textAlign = 'center';
    lines.forEach((line, i) => {
      ctx.font = i === 0 ? 'bold 44px sans-serif' : '36px sans-serif';
      ctx.fillText(line, 256, 84 + i * 58);
    });
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 1.7),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }));
    sign.position.set(x, y, z);
    sign.name = 'tutorial-sign';
    this.scene.add(sign);
  }

  private addCheckpoint(x: number, topY: number, z: number, yaw: number,
                        route?: 'safe' | 'pro'): void {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.5, 0.09, 10, 36),
      new THREE.MeshStandardMaterial({
        color: route === 'pro' ? 0xff5c8a : 0xffffff,
        emissive: route === 'pro' ? 0xff5c8a : 0xffd9c2,
        emissiveIntensity: 0.45, roughness: 0.4,
      }));
    ring.position.set(x, topY + 1.6, z);
    this.scene.add(ring);
    const padMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.3, 1.3, 0.08, 28),
      new THREE.MeshStandardMaterial({
        color: 0xdbeafe, emissive: 0x93c5fd, emissiveIntensity: 0.4, roughness: 0.5,
      }));
    padMesh.position.set(x, topY + 0.04, z);
    this.scene.add(padMesh);
    const glow = makeGlowSprite(this.palette().accent2, 3.0, 0.3);
    glow.position.copy(ring.position);
    this.scene.add(glow);
    this.pulsingGlows.push({ sprite: glow, base: 3.0, phase: x + z });
    this.checkpoints.push({
      position: new THREE.Vector3(x, topY + 0.1, z), yaw, ring, activated: false, route,
    });
  }

  public markCheckpoint(index: number): void {
    const cp = this.checkpoints[index];
    if (!cp) return;
    cp.activated = true;
    const mat = cp.ring.material as THREE.MeshStandardMaterial;
    mat.color.set(0xff6b2c);
    mat.emissive.set(0xff6b2c);
    mat.emissiveIntensity = 0.35;
  }

  /** Daily-challenge seeded stars, placed by Game near checkpoints. */
  public addDailyStars(positions: Array<[number, number, number]>): void {
    for (const [x, y, z] of positions) this.addStar(x, y, z);
  }

  private addStar(x: number, y: number, z: number): void {
    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshStandardMaterial(this.gfxSlice && GFX_SLICE.materials ? {
        // Spec §3.2: metallic gold + env sparkle, #E8890C outline kept below.
        color: 0xffc93c, emissive: 0xffc93c, emissiveIntensity: 0.3,
        roughness: 0.3, metalness: 0.6, envMapIntensity: 0.9,
      } : {
        color: 0xffc93c, emissive: 0xffc93c, emissiveIntensity: 0.38,
        roughness: 0.25, metalness: 0.5,
      }));
    mesh.position.set(x, y, z);
    mesh.scale.y = 1.5;
    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(mesh.geometry),
      new THREE.LineBasicMaterial({ color: 0xe8890c }));
    mesh.add(outline);
    const glow = makeGlowSprite(0xffd166, 1.45, 0.35);
    mesh.add(glow);
    this.scene.add(mesh);
    this.stars.push({ mesh, taken: false });
  }

  private addPad(x: number, topY: number, z: number, kind: 'bounce' | 'speed'): void {
    const color = kind === 'bounce' ? 0xff5c8a : 0xff6b2c;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.05, 1.15, 0.16, 24),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 }));
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 0.2, 24),
      new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.4, roughness: 0.4,
      }));
    core.position.y = 0.03;
    mesh.add(core);
    mesh.position.set(x, topY + 0.08, z);
    this.scene.add(mesh);
    const pad = { x, z, topY, radius: 1.15 };
    (kind === 'bounce' ? this.bouncePads : this.speedPads).push(pad);
  }

  private addBlinkPlatform(x: number, topY: number, z: number, offset: number, size = 3.4): void {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(size, 0.6, size),
      new THREE.MeshStandardMaterial({
        color: 0xf3e8ff, roughness: 0.4, metalness: 0.05,
        emissive: 0xc084fc, emissiveIntensity: 0.55, transparent: true, opacity: 1,
      }));
    mesh.position.set(x, topY - 0.3, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.obstacles.push(mesh);
    const collider = new THREE.Box3().setFromObject(mesh);
    this.colliders.push(collider);
    this.blinking.push({ mesh, collider, offset, solid: true });
  }

  private addPortal(x: number, topY: number, z: number,
                    exit: THREE.Vector3, exitYaw: number): void {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.4, 0.11, 12, 40),
      new THREE.MeshStandardMaterial({
        color: 0xff5c8a, emissive: 0xff5c8a, emissiveIntensity: 0.4, roughness: 0.3,
      }));
    ring.position.set(x, topY + 1.6, z);
    this.scene.add(ring);
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(1.3, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd9c2, transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
    disc.position.copy(ring.position);
    this.scene.add(disc);
    this.portals.push({ position: new THREE.Vector3(x, topY, z), exit, exitYaw, ring });
  }

  private addWindZone(cx: number, cy: number, cz: number,
                      sx: number, sy: number, sz: number, force: THREE.Vector3): void {
    this.windZones.push({
      box: new THREE.Box3(
        new THREE.Vector3(cx - sx / 2, cy - sy / 2, cz - sz / 2),
        new THREE.Vector3(cx + sx / 2, cy + sy / 2, cz + sz / 2)),
      force,
    });
    // Visible gust streaks.
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
    for (let i = 0; i < 14; i++) {
      const streak = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.04, 0.04), mat);
      streak.position.set(
        cx + (Math.random() - 0.5) * sx,
        cy + (Math.random() - 0.5) * sy * 0.7,
        cz + (Math.random() - 0.5) * sz);
      if (Math.abs(force.z) > Math.abs(force.x)) streak.rotation.y = Math.PI / 2;
      streak.name = 'wind-streak';
      this.scene.add(streak);
    }
  }

  private addLowGravZone(cx: number, cy: number, cz: number,
                         sx: number, sy: number, sz: number): void {
    this.lowGravZones.push(new THREE.Box3(
      new THREE.Vector3(cx - sx / 2, cy - sy / 2, cz - sz / 2),
      new THREE.Vector3(cx + sx / 2, cy + sy / 2, cz + sz / 2)));
    const bubble = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(sx, sz) * 0.42, 24, 16),
      new THREE.MeshBasicMaterial({
        color: 0xf9a8d4, transparent: true, opacity: 0.1, side: THREE.DoubleSide,
        depthWrite: false,
      }));
    bubble.position.set(cx, cy, cz);
    this.scene.add(bubble);
  }

  private addFinishRing(): void {
    const finishRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.0, 0.13, 12, 44),
      new THREE.MeshStandardMaterial({
        color: 0xff6b2c, emissive: 0xff6b2c, emissiveIntensity: 0.38, roughness: 0.3,
      }));
    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.72, 0.07, 10, 40),
      new THREE.MeshStandardMaterial({
        color: 0xff5c8a, emissive: 0xff5c8a, emissiveIntensity: 0.38, roughness: 0.3,
      }));
    finishRing.add(innerRing);
    finishRing.position.set(this.finishPos.x, this.finishPos.y + 2.0, this.finishPos.z);
    finishRing.name = 'finish-ring';
    const glow = makeGlowSprite(0xffa25e, 5.4, 0.45);
    glow.position.copy(finishRing.position);
    this.scene.add(glow);
    this.pulsingGlows.push({ sprite: glow, base: 5.4, phase: 0 });
    this.scene.add(finishRing);
  }


  /** Low-poly themed dressing beside the course (visual only, no colliders). */
  private buildThemeProps(): void {
    const lvl = this.level;
    const accentColors = [0x38bdf8, 0x38bdf8, 0xa855f7, 0x22d3ee, 0xf43f5e, 0xf97316,
      0x38bdf8, 0xa78bfa, 0xef4444, 0x7dd3fc, 0xf59e0b, 0x4ade80, 0xa78bfa,
      0xf472b6, 0xfb923c, 0xfacc15];
    const accent = accentColors[lvl] ?? 0x38bdf8;
    const dark = new THREE.MeshStandardMaterial({ color: this.palette().propDark, roughness: 0.85, flatShading: true });
    const glowMat = (c: number, i = 0.65) => new THREE.MeshStandardMaterial({
      color: c, emissive: c, emissiveIntensity: i, roughness: 0.4 });
    const add = (mesh: THREE.Mesh, x: number, y: number, z: number) => {
      mesh.position.set(x, y, z); this.scene.add(mesh); return mesh;
    };

    if (lvl === 13) {
      // Neon night market: stalls, lantern strings, glowing signs.
      const signColors = [0xf472b6, 0x22d3ee, 0xfacc15, 0x4ade80, 0xa78bfa, 0xfb923c];
      for (let i = 0; i < 9; i++) {
        const z = 14 - i * 18;
        const y = Math.min(11, i * 1.6);
        for (const side of [-1, 1]) {
          const x = side * (10.5 + (i % 2) * 2);
          const stall = new THREE.Group();
          const counter = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.5, 2),
            new THREE.MeshStandardMaterial({ color: 0xf7e8d4, roughness: 0.85 }));
          counter.position.y = 0.75; stall.add(counter);
          const roof = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.18, 3.1),
            glowMat(signColors[(i + (side > 0 ? 3 : 0)) % signColors.length], 0.3));
          roof.rotation.z = side * 0.14; roof.position.y = 3.05; stall.add(roof);
          const awning = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.1, 1.1),
            glowMat(signColors[(i + 2) % signColors.length], 0.5));
          awning.rotation.x = 0.5; awning.position.set(0, 2.62, side > 0 ? -1.5 : 1.5);
          stall.add(awning);
          for (const px of [-1.5, 1.5]) {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 6), dark);
            post.position.set(px, 1.3, 0.8); stall.add(post);
          }
          const sign = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 0.12),
            glowMat(signColors[(i * 2 + (side > 0 ? 1 : 0)) % signColors.length], 0.95));
          sign.position.set(0, 2.35, side > 0 ? -1.05 : 1.05);
          stall.add(sign);
          const lantern = makeGlowSprite(0xffb066, 2.2, 0.5);
          lantern.position.y = 2.2; stall.add(lantern);
          stall.position.set(x, y, z);
          stall.rotation.y = side > 0 ? -0.35 : 0.35;
          this.scene.add(stall);
        }
        // Lantern string across the course.
        for (let j = 0; j <= 8; j++) {
          const t = j / 8;
          const lx = -10 + t * 20;
          const ly = y + 8.5 - Math.sin(t * Math.PI) * 1.6;
          const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8),
            glowMat(signColors[j % signColors.length], 0.85));
          bulb.scale.y = 1.25;
          add(bulb, lx, ly, z - 6);
          if (j % 2 === 0) {
            const g = makeGlowSprite(signColors[j % signColors.length], 0.8, 0.3);
            g.position.set(lx, ly, z - 6); this.scene.add(g);
            this.pulsingGlows.push({ sprite: g, base: 0.8, phase: j });
          }
        }
      }
      return;
    }

    // Generic per-theme side dressing along the whole course.
    for (let i = 0; i < 11; i++) {
      const z = 16 - i * 16;
      const y = Math.min(12, i * 1.35);
      for (const side of [-1, 1]) {
        const x = side * (13.5 + (i % 3) * 2.6);
        if (lvl === 9) {
          // Ice crystals
          const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.5 + (i % 3) * 0.5, 0),
            new THREE.MeshStandardMaterial({ color: 0xbae6fd, emissive: 0x38bdf8,
              emissiveIntensity: 0.55, roughness: 0.15, metalness: 0.1, flatShading: true,
              transparent: true, opacity: 0.92 }));
          crystal.scale.y = 2.3;
          crystal.rotation.z = side * 0.18;
          add(crystal, x, y + 1.6, z);
        } else if (lvl === 10) {
          // Factory: crates + pipe + warning light
          add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 2.4),
            new THREE.MeshStandardMaterial({ color: 0xe8cf9f, roughness: 0.85 })), x, y + 1.2, z);
          const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 5.5, 10),
            new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.45, metalness: 0.6 }));
          pipe.rotation.z = Math.PI / 2;
          add(pipe, x, y + 3.1, z);
          add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), glowMat(0xf59e0b, 1.1)), x, y + 2.75, z);
        } else if (lvl === 14 || lvl === 5 || lvl === 1 || lvl === 8) {
          // Volcanic rock spires with lava cracks (glow core)
          const rock = new THREE.Mesh(new THREE.ConeGeometry(1.7, 5.6, 6),
            new THREE.MeshStandardMaterial({ color: 0xe6cdb0, roughness: 1, flatShading: true }));
          rock.rotation.z = side * 0.12;
          add(rock, x, y + 2.2, z);
          add(new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), glowMat(0xf97316, 1.0)), x, y + 4.6, z);
          const g = makeGlowSprite(0xf97316, 3, 0.4);
          g.position.set(x, y + 4.6, z); this.scene.add(g);
        } else if (lvl === 11) {
          // Elevator tower frames
          const frame = new THREE.Mesh(new THREE.BoxGeometry(0.35, 9, 0.35), dark);
          add(frame, x, y + 4.5, z);
          add(new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 0.35), glowMat(accent, 0.9)), x, y + 8.6, z);
          add(new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.1, 1.7),
            new THREE.MeshStandardMaterial({ color: 0xd9f2e2, emissive: 0x4ade80, emissiveIntensity: 0.3, roughness: 0.5 })), x, y + 3 + (i % 4), z);
        } else {
          // White pillars with an accent strip for the remaining themes.
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 7.5, 0.9), this.matPlatform);
          add(pillar, x, y + 3.2, z);
          const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 6.8, 0.16), glowMat(accent, 0.9));
          add(strip, x - side * 0.55, y + 3.2, z);
          const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), glowMat(accent, 0.9));
          orb.name = 'theme-orb';
          add(orb, x, y + 7.6, z);
          const g = makeGlowSprite(accent, 3.2, 0.35);
          g.position.set(x, y + 7.6, z); this.scene.add(g);
          this.pulsingGlows.push({ sprite: g, base: 3.2, phase: i * 1.3 + (side > 0 ? 2 : 0) });
        }
      }
    }
  }

  /** Level 2: blinking platforms + portals. */
  private buildCourse2(): void {
    this.finishPos.set(3, 6.4, -82);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addPlatform(2, 0.5, 11, 3.6, 3.6, this.matPlatformAlt);
    this.addBlinkPlatform(-1, 1.0, 6, 0);
    this.addBlinkPlatform(2, 1.5, 1, 0.35);
    this.addStar(2, 3.2, 1);
    this.addBlinkPlatform(-1.5, 2.0, -4, 0.7);
    this.addPlatform(0, 2.4, -9.5, 7, 6);
    this.addCheckpoint(0, 2.4, -8.5, 0);
    this.addPortal(0, 2.4, -11.5, new THREE.Vector3(6, 8.2, -30), 0);
    // Divergence: orange lift -> pro line to the portal high island.
    this.addLiftLine('l2-lift',
      [[5.2, 3.4, -6.5], [6.2, 4.6, -10]],
      [[6.4, 5.8, -14], [5.8, 6.6, -19], [5.2, 7.4, -24.5]]);
    this.addStar(-2.5, 4.2, -11);
    // High island reached by portal.
    this.addPlatform(6, 8.0, -31, 6, 6, this.matPlatformAlt);
    this.addStar(6, 9.8, -31);
    this.addPlatform(1, 7.4, -36.5, 3.4, 3.4);
    this.addMovingPlatform(-3, 6.8, -41, 'x', 3.4, 1.0);
    this.addPlatform(-3, 6.4, -46.5, 7, 6);
    this.addCheckpoint(-4, 6.4, -45.5, 0);
    this.addBridge(-3, 6.4, -53, 3.4, 7);
    this.addPlatform(-3, 6.6, -59, 6, 5, this.matPlatformAlt);
    this.addPad(-3, 6.6, -60, 'bounce');
    this.addPlatform(2, 10.2, -65, 4.6, 4.6);
    this.addStar(0, 11.4, -62.5);
    this.addBlinkPlatform(4.5, 9.4, -70, 0);
    this.addBlinkPlatform(1, 8.6, -74.5, 0.35);
    this.addPlatform(3, 6.4, -82, 9, 8, this.matPlatformAlt);
    this.addStar(3, 8.2, -78);
    this.addFinishRing();
  }

  /** Level 3: wind gusts + low gravity + everything mixed. */
  private buildCourse3(): void {
    this.finishPos.set(0, 7.0, -82);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addPlatform(0, 0.4, 11.5, 3, 6, this.matBeam);
    // Wind bridge: gust pushes you sideways, compensate or fall.
    this.addPlatform(0, 0.8, 3, 2.2, 10, this.matPlatformAlt);
    this.addWindZone(0, 2.5, 3, 10, 6, 11, new THREE.Vector3(7, 0, 0));
    this.addStar(0, 2.6, 3);
    this.addPlatform(0, 1.2, -4.5, 7, 6);
    this.addCheckpoint(0, 1.2, -3.5, 0);
    // Low-gravity moon hops: huge floaty jumps.
    // Divergence: orange lift -> pro line above the low-gravity hops.
    this.addLiftLine('l3-lift',
      [[5.0, 2.1, -3], [5.8, 3.3, -6.5]],
      [[6.0, 4.5, -10.5], [5.6, 5.1, -16], [5.0, 5.7, -21.5]]);
    this.addLowGravZone(0, 5, -16, 22, 16, 22);
    this.addPlatform(-3, 1.8, -10.5, 3.4, 3.4);
    this.addPlatform(3, 3.2, -16, 3.4, 3.4, this.matPlatformAlt);
    this.addStar(0, 5.5, -13.5);
    this.addPlatform(-2, 4.6, -21.5, 3.4, 3.4);
    this.addPlatform(0, 5.2, -27, 7, 6);
    this.addCheckpoint(0, 5.2, -26, 0);
    this.addBridge(0, 5.2, -33.5, 3.4, 7);
    this.addPlatform(0, 5.4, -39.5, 6, 5, this.matPlatformAlt);
    this.addMovingPlatform(0, 5.8, -45, 'x', 4, 1.25);
    this.addPlatform(-4, 6.0, -48.5, 5, 5);
    this.addCheckpoint(-4, 6.0, -48.5, 0);
    this.addBlinkPlatform(-1, 6.3, -52, 0, 4.4);
    // Shortcut: purple target opens a straight bridge over the blinks.
    this.addShortcut('l3-shortcut', [-1, 6.6, -56, 3.2, 13], [-2.5, 6.0, -50.5]);
    this.addBlinkPlatform(2, 6.5, -56, 0.35, 4.4);
    this.addStar(2, 8.2, -56);
    this.addBlinkPlatform(4, 6.8, -60, 0.7, 4.4);
    this.addPlatform(4, 7.2, -64, 6, 5);
    this.addPad(4, 7.2, -65, 'speed');
    this.addWindZone(2, 9, -70, 14, 7, 10, new THREE.Vector3(-6, 0, -4));
    this.addPlatform(0, 7.0, -72.5, 4.6, 4.6, this.matPlatformAlt);
    this.addStar(2, 9.2, -69);
    this.addPlatform(0, 7.0, -82, 9, 8, this.matPlatformAlt);
    this.addStar(0, 8.8, -77.5);
    this.addFinishRing();
  }

  private addWallRunWall(x: number, baseY: number, z: number, length: number): void {
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 7.5, length),
      new THREE.MeshStandardMaterial({
        color: 0xffc2d1, roughness: 0.45, metalness: 0.05,
        emissive: 0xf43f7f, emissiveIntensity: 0.4,
      }));
    wall.position.set(x, baseY + 3.75, z);
    wall.castShadow = true;
    this.scene.add(wall);
    this.obstacles.push(wall);
    const collider = new THREE.Box3().setFromObject(wall);
    this.colliders.push(collider);
    this.wallRunWalls.push(collider);
    // Chevron stripes so the runnable surface reads clearly.
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf43f7f });
    for (let i = 0; i < Math.floor(length / 2); i++) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 1.1), stripeMat);
      stripe.position.set(x + (x < 0 ? 0.34 : -0.34), baseY + 2.2, z - length / 2 + 1 + i * 2);
      stripe.rotation.x = 0.6;
      this.scene.add(stripe);
    }
  }

  private addGrappleAnchor(x: number, y: number, z: number): void {
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshStandardMaterial({
        color: 0xff6b2c, emissive: 0xff6b2c, emissiveIntensity: 0.4, roughness: 0.25,
      }));
    orb.position.set(x, y, z);
    orb.name = 'grapple-anchor';
    orb.scale.setScalar(1.35);
    orb.userData.baseScale = 1.35;
    const glow = makeGlowSprite(0xf59e0b, 3.4, 0.5);
    orb.add(glow);
    this.scene.add(orb);
    this.anchorMeshes.push(orb);
    // Light pillar so the anchor is findable from far away.
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.34, 14, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.22,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    pillar.position.set(x, y - 7, z);
    this.scene.add(pillar);
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.05, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.7 }));
    halo.position.copy(orb.position);
    halo.name = 'grapple-anchor';
    halo.scale.setScalar(1.4);
    halo.userData.baseScale = 1.4;
    this.scene.add(halo);
    this.anchorMeshes.push(halo);
    this.grappleAnchors.push(new THREE.Vector3(x, y, z));
  }

  /** Level 4: wall-running + grapple anchors + mixed finale. */
  private buildCourse4(): void {
    this.finishPos.set(0, 6.8, -82);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addPlatform(0, 0.4, 12, 4, 4, this.matPlatformAlt);
    // Wall-run corridor: sprint, jump toward the red wall, keep running.
    this.addWallRunWall(-2.5, 0.4, 2, 16);
    this.addWallRunWall(2.5, 0.4, 2, 16);
    this.addStar(0, 3.4, 2);
    this.addPlatform(0, 1.6, -11.5, 7, 6);
    this.addCheckpoint(0, 1.6, -10.5, 0);
    // Grapple chasm: press E aiming at the golden anchor.
    // Divergence: orange lift -> pro line over the grapple chasm.
    this.addLiftLine('l4-lift',
      [[-5.2, 2.5, -10], [-6.0, 3.7, -13.5]],
      [[-6.2, 4.9, -17.5], [-5.6, 5.3, -23], [-4.8, 5.7, -28.5]]);
    this.addGrappleAnchor(0, 9, -24);
    this.addStar(0, 6.5, -24);
    this.addPlatform(0, 3.2, -32, 6, 6, this.matPlatformAlt);
    this.addCheckpoint(0, 3.2, -31, 0);
    this.addGrappleAnchor(-5, 11, -41);
    this.addPlatform(-5, 5.0, -47, 5.5, 5.5);
    this.addBlinkPlatform(-1, 5.4, -52, 0, 4.4);
    // Shortcut: purple target bridges straight over the blink chain.
    this.addShortcut('l4-shortcut', [-1, 5.9, -54.5, 3.2, 13], [-3.5, 5.0, -49]);
    this.addBlinkPlatform(3, 5.8, -56.5, 0.35, 4.4);
    this.addStar(3, 7.6, -56.5);
    this.addPlatform(3, 6.2, -62, 6.5, 5.5);
    this.addBridge(1.5, 6.5, -68, 3.4, 7);
    this.addPlatform(0, 6.8, -74, 5, 4.5, this.matPlatformAlt);
    this.addPad(0, 6.8, -74.5, 'bounce');
    this.addStar(0, 9.6, -77.5);
    this.addPlatform(0, 6.8, -82, 9, 8, this.matPlatformAlt);
    this.addFinishRing();
  }

  /** Level 5: long lava expedition (~140m). */
  private buildCourse5(): void {
    this.finishPos.set(0, 8.0, -138);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addPlatform(2, 0.5, 11, 3.6, 3.6, this.matPlatformAlt);
    this.addPlatform(-2, 1.0, 6, 3.6, 3.6);
    this.addStar(0, 2.8, 8.5);
    this.addMovingPlatform(0, 1.5, 0, 'x', 3.5, 1.0);
    this.addPlatform(0, 2.0, -6, 7, 6);
    this.addCheckpoint(0, 2.0, -5, 0);
    this.addBridge(0, 2.0, -13, 3.4, 8);
    // Divergence: orange lift -> pro line above bridge/bounce/beam.
    this.addLiftLine('l5-lift',
      [[5.2, 2.9, -4.5], [6.0, 4.1, -8]],
      [[6.2, 5.3, -12], [5.8, 5.7, -17.5], [5.2, 6.1, -23],
       [4.4, 6.3, -28.5], [3.4, 6.2, -34]]);
    this.addPlatform(0, 2.4, -20, 6, 5, this.matPlatformAlt);
    this.addPad(0, 2.4, -21, 'bounce');
    this.addPlatform(3, 6.0, -27, 4.6, 4.6);
    this.addStar(1.5, 7.2, -24);
    this.addPlatform(-1, 5.4, -32, 1.3, 7, this.matBeam);
    this.addPlatform(-3.5, 5.0, -38, 6.5, 5.5);
    this.addCheckpoint(-4, 5.0, -37, 0);
    this.addBlinkPlatform(0, 5.4, -43.5, 0, 4.4);
    // Shortcut: purple target bridges over the blink pair.
    this.addShortcut('l5-shortcut', [0.5, 5.9, -46, 3.2, 12], [-1.5, 5.0, -40.5]);
    // Sniper door: from the speed-pad platform over the moving
    // platform to the checkpoint island (anchor far above it).
    this.addSniperDoor('l5-sniper', [0.2, 6.5, -64, 3.2, 16], [2, 6.2, -56.5]);
    this.addBlinkPlatform(3.5, 5.8, -48, 0.35, 4.4);
    this.addStar(3.5, 7.6, -48);
    this.addPlatform(3.5, 6.2, -54, 6.5, 5.5, this.matPlatformAlt);
    this.addPad(3.5, 6.2, -55, 'speed');
    this.addPlatform(0, 6.0, -62, 4.6, 4.6);
    this.addStar(1.5, 8.0, -58.5);
    this.addMovingPlatform(-3, 6.4, -68, 'x', 4, 1.2);
    this.addPlatform(-3, 6.8, -74.5, 7, 6);
    this.addCheckpoint(-4, 6.8, -73.5, 0);
    this.addBridge(-1, 7.0, -81.5, 3.4, 8);
    this.addPlatform(1, 7.4, -88.5, 6, 5, this.matPlatformAlt);
    this.addPortal(1, 7.4, -88.5, new THREE.Vector3(-4, 10.3, -105), 0);
    this.addPlatform(-4, 10.0, -105, 10, 10);
    this.addCheckpoint(-5, 10.0, -104, 0);
    this.addStar(-4, 11.8, -105);
    this.addPlatform(0, 9.4, -110.5, 4.2, 4.2);
    this.addPlatform(3.5, 8.6, -116, 3.6, 3.6, this.matPlatformAlt);
    this.addBlinkPlatform(0, 8.2, -121, 0, 4.4);
    this.addPlatform(0, 8.0, -127, 6.5, 5.5);
    this.addPad(0, 8.0, -128, 'speed');
    this.addStar(0, 9.8, -132);
    this.addPlatform(0, 8.0, -138, 9, 8, this.matPlatformAlt);
    this.addFinishRing();
  }

  /** Level 6: long wind canyon with low gravity and wall-running. */
  private buildCourse6(): void {
    this.finishPos.set(0, 9.0, -140);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addPlatform(0, 0.4, 11, 2.4, 6, this.matBeam);
    this.addPlatform(0, 0.8, 2, 2.4, 11, this.matPlatformAlt);
    this.addWindZone(0, 2.5, 2, 10, 6, 12, new THREE.Vector3(7, 0, 0));
    this.addStar(0, 2.6, 2);
    this.addPlatform(0, 1.2, -6.5, 7, 6);
    this.addCheckpoint(0, 1.2, -5.5, 0);
    this.addWallRunWall(-2.5, 1.2, -17, 15);
    this.addWallRunWall(2.5, 1.2, -17, 15);
    this.addStar(0, 4.4, -17);
    this.addPlatform(0, 2.4, -28, 7, 6);
    this.addCheckpoint(0, 2.4, -27, 0);
    this.addLowGravZone(0, 6, -42, 24, 16, 26);
    // Divergence: orange lift -> pro line above the low-gravity hops.
    this.addSign(-3.4, 5.2, -29.5, ['🟠 橙靶 → 高手路线', '🟣 紫靶 → 捷径门']);
    this.addLiftLine('l6-lift',
      [[5.2, 3.3, -26.5], [6.0, 4.5, -30]],
      [[6.2, 5.7, -34], [5.8, 6.3, -39.5], [5.2, 6.9, -45], [4.4, 7.3, -50]]);
    this.addPlatform(-3, 3.0, -35, 3.6, 3.6);
    this.addPlatform(3, 4.6, -41, 3.6, 3.6, this.matPlatformAlt);
    this.addStar(0, 7.0, -38);
    this.addPlatform(-2, 6.2, -47, 3.6, 3.6);
    this.addPlatform(0, 6.8, -53, 7, 6);
    this.addCheckpoint(0, 6.8, -52, 0);
    this.addBridge(0, 6.8, -60, 3.4, 8);
    this.addPlatform(0, 7.2, -67, 6, 5, this.matPlatformAlt);
    this.addGrappleAnchor(0, 13, -76);
    this.addStar(0, 10.5, -76);
    this.addPlatform(0, 8.4, -84, 6, 6);
    this.addCheckpoint(0, 8.4, -83, 0);
    this.addPlatform(0, 8.6, -91, 2.4, 8, this.matBeam);
    this.addWindZone(0, 10.5, -91, 10, 6, 9, new THREE.Vector3(-7, 0, 0));
    this.addPlatform(-3, 8.8, -98.5, 6.5, 5.5);
    this.addBlinkPlatform(0.5, 9.2, -104, 0, 4.4);
    // Shortcut: purple target bridges over the blink pair.
    this.addShortcut('l6-shortcut', [0.5, 9.2, -106, 3.2, 14], [-1, 8.8, -99.5]);
    this.addBlinkPlatform(3.5, 9.6, -108.5, 0.35, 4.4);
    this.addStar(3.5, 11.4, -108.5);
    this.addPlatform(3, 9.4, -114.5, 6.5, 5.5, this.matPlatformAlt);
    this.addCheckpoint(2, 9.4, -113.5, 0);
    this.addPad(3, 9.4, -115.5, 'bounce');
    this.addPlatform(-1, 12.6, -121, 4.6, 4.6);
    this.addPlatform(2, 11.4, -127, 3.6, 3.6);
    this.addPlatform(0, 10.2, -132.5, 5, 4.5, this.matPlatformAlt);
    this.addStar(0, 12.0, -136);
    this.addPlatform(0, 9.0, -140, 9, 8, this.matPlatformAlt);
    this.addFinishRing();
  }

  /** Level 7: long portal maze with grapples and blink chains. */
  private buildCourse7(): void {
    this.finishPos.set(0, 10.0, -142);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addBlinkPlatform(0, 0.6, 11, 0, 4.4);
    this.addBlinkPlatform(3, 1.1, 6, 0.35, 4.4);
    this.addPlatform(0, 1.6, 0, 7, 6);
    this.addCheckpoint(0, 1.6, 1, 0);
    this.addPortal(0, 1.6, -2, new THREE.Vector3(5, 7.2, -18), 0);
    this.addPlatform(5, 7.0, -19, 6, 6, this.matPlatformAlt);
    this.addStar(5, 8.8, -19);
    this.addGrappleAnchor(0, 12.5, -27);
    this.addPlatform(-4, 8.2, -34, 5.5, 5.5);
    this.addCheckpoint(-4, 8.2, -33, 0);
    this.addMovingPlatform(0, 8.6, -40, 'x', 4, 1.15);
    // Divergence: orange lift -> pro line above mover/bridge section.
    this.addLiftLine('l7-lift',
      [[-7.6, 9.1, -32], [-8.2, 10.3, -35.5]],
      [[-8.0, 11.5, -39.5], [-7.0, 11.9, -45], [-5.8, 12.3, -50.5], [-4.4, 12.5, -56]]);
    this.addPlatform(3, 9.0, -46.5, 6.5, 5.5);
    this.addBridge(1, 9.2, -53.5, 3.4, 8);
    this.addPlatform(-1, 9.6, -60.5, 6, 5, this.matPlatformAlt);
    this.addPortal(-1, 9.6, -62, new THREE.Vector3(4, 13.2, -76), 0);
    this.addPlatform(4, 13.0, -77, 6, 6);
    this.addCheckpoint(3, 13.0, -76, 0);
    this.addStar(4, 14.8, -77);
    this.addPlatform(0, 12.2, -83, 1.3, 7, this.matBeam);
    this.addPlatform(-3.5, 11.6, -89.5, 6.5, 5.5);
    this.addBlinkPlatform(0, 11.8, -95, 0, 4.4);
    this.addBlinkPlatform(3.5, 11.4, -99.5, 0.35, 4.4);
    this.addBlinkPlatform(0, 11.0, -104, 0.7, 4.4);
    this.addStar(0, 12.8, -104);
    this.addPlatform(0, 10.8, -110, 7, 6, this.matPlatformAlt);
    this.addCheckpoint(0, 10.8, -109, 0);
    this.addGrappleAnchor(-5, 16, -118);
    // Shortcut: purple target bridges past the grapple chasm.
    this.addShortcut('l7-shortcut', [-2.5, 11.2, -118, 3.2, 13], [-1, 10.8, -112]);
    this.addPlatform(-5, 11.4, -125, 5.5, 5.5);
    this.addPad(-5, 11.4, -126, 'speed');
    this.addPlatform(0, 11.0, -133, 4.6, 4.6);
    this.addStar(-2.5, 12.8, -129);
    this.addPlatform(0, 10.0, -142, 9, 8, this.matPlatformAlt);
    this.addFinishRing();
  }

  /** Level 8: ultimate trial, everything mixed, longest route. */
  private buildCourse8(): void {
    this.finishPos.set(0, 11.0, -150);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addPlatform(2.5, 0.5, 11, 3.4, 3.4, this.matPlatformAlt);
    this.addBlinkPlatform(-1, 1.0, 6, 0, 4.2);
    this.addBlinkPlatform(2, 1.5, 1, 0.35, 4.2);
    this.addPlatform(0, 2.0, -5, 7, 6);
    this.addCheckpoint(0, 2.0, -4, 0);
    this.addWallRunWall(-2.5, 2.0, -15.5, 14);
    this.addWallRunWall(2.5, 2.0, -15.5, 14);
    this.addStar(0, 5.2, -15.5);
    this.addPlatform(0, 3.2, -26, 7, 6);
    this.addCheckpoint(0, 3.2, -25, 0);
    this.addBridge(0, 3.2, -33, 3.4, 8);
    // Divergence: orange lift -> pro line above bridge/bounce/grapple.
    this.addLiftLine('l8-lift',
      [[5.2, 4.1, -24.5], [6.0, 5.3, -28]],
      [[6.2, 6.5, -32], [5.6, 7.1, -37.5], [4.8, 7.7, -43],
       [3.8, 8.1, -48.5], [2.4, 8.4, -54], [0.6, 8.6, -58.5]]);
    this.addPlatform(0, 3.6, -40, 6, 5, this.matPlatformAlt);
    this.addPad(0, 3.6, -41, 'bounce');
    this.addPlatform(3.5, 7.2, -47, 4.6, 4.6);
    this.addGrappleAnchor(-2, 12.5, -54);
    this.addPlatform(-4, 8.4, -61, 5.5, 5.5);
    this.addCheckpoint(-4, 8.4, -60, 0);
    this.addStar(-2, 10.5, -54);
    this.addPlatform(0, 8.8, -67, 2.4, 8, this.matBeam);
    this.addWindZone(0, 10.5, -67, 10, 6, 9, new THREE.Vector3(7, 0, 0));
    this.addPlatform(3, 9.2, -74.5, 6.5, 5.5);
    this.addLowGravZone(0, 13, -88, 24, 16, 26);
    this.addPlatform(-3, 9.8, -81, 3.6, 3.6);
    this.addPlatform(3, 11.4, -87, 3.6, 3.6, this.matPlatformAlt);
    this.addStar(0, 14.0, -84);
    this.addPlatform(-2, 12.8, -93, 3.6, 3.6);
    this.addPlatform(0, 13.2, -99, 7, 6);
    this.addCheckpoint(0, 13.2, -98, 0);
    this.addPortal(0, 13.2, -101, new THREE.Vector3(-4, 9.2, -114), 0);
    this.addPlatform(-4, 9.0, -115, 6, 6, this.matPlatformAlt);
    this.addMovingPlatform(0, 9.4, -121, 'x', 4, 1.3);
    // Shortcut: purple target bridges past the moving platform.
    this.addShortcut('l8-shortcut', [0, 9.6, -121, 3.2, 12], [-2.5, 9.0, -116.5]);
    // Sniper door: last checkpoint island straight to the finish
    // platform, skipping the bounce-pad segment.
    this.addSniperDoor('l8-sniper', [1.5, 10.4, -139, 3.2, 18], [2.5, 9.8, -130.5]);
    this.addPlatform(3.5, 9.8, -127.5, 6.5, 5.5);
    this.addCheckpoint(2.5, 9.8, -126.5, 0);
    this.addBridge(1.5, 10.0, -134.5, 3.4, 8);
    this.addPlatform(0, 10.4, -141.5, 5, 4.5, this.matPlatformAlt);
    this.addPad(0, 10.4, -142, 'bounce');
    this.addStar(0, 13.4, -145.5);
    this.addPlatform(0, 11.0, -150, 9, 8, this.matPlatformAlt);
    this.addFinishRing();
  }

  private addIcePlatform(x: number, topY: number, z: number, w: number, d: number): void {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.6, d),
      new THREE.MeshStandardMaterial({
        color: 0xbae6fd, roughness: 0.12, metalness: 0.1,
        emissive: 0x38bdf8, emissiveIntensity: 0.35, transparent: true, opacity: 0.94,
      }));
    mesh.position.set(x, topY - 0.3, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.obstacles.push(mesh);
    this.colliders.push(new THREE.Box3().setFromObject(mesh));
    this.iceZones.push(new THREE.Box3(
      new THREE.Vector3(x - w / 2, topY - 0.2, z - d / 2),
      new THREE.Vector3(x + w / 2, topY + 0.6, z + d / 2)));
  }

  private addConveyor(x: number, topY: number, z: number, w: number, d: number,
                      force: THREE.Vector3): void {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.6, d),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7, metalness: 0.2 }));
    mesh.position.set(x, topY - 0.3, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.obstacles.push(mesh);
    this.colliders.push(new THREE.Box3().setFromObject(mesh));
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0xf26d1d });
    const alongZ = Math.abs(force.z) >= Math.abs(force.x);
    const count = Math.floor((alongZ ? d : w) / 1.6);
    for (let i = 0; i < count; i++) {
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.8, 4), arrowMat);
      const t = -((alongZ ? d : w) / 2) + 0.9 + i * 1.6;
      arrow.position.set(alongZ ? x : x + t, topY + 0.03, alongZ ? z + t : z);
      arrow.rotation.x = alongZ ? (force.z < 0 ? -Math.PI / 2 : Math.PI / 2) : 0;
      arrow.rotation.z = alongZ ? 0 : (force.x < 0 ? Math.PI / 2 : -Math.PI / 2);
      arrow.scale.y = 1;
      arrow.name = 'conveyor-arrow';
      this.scene.add(arrow);
    }
    this.conveyorZones.push({
      box: new THREE.Box3(
        new THREE.Vector3(x - w / 2, topY - 0.2, z - d / 2),
        new THREE.Vector3(x + w / 2, topY + 0.8, z + d / 2)),
      force,
    });
  }

  private addUpdraft(x: number, baseY: number, z: number, height = 14): void {
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(1.9, 2.3, height, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc, transparent: true, opacity: 0.16,
        side: THREE.DoubleSide, depthWrite: false,
      }));
    column.position.set(x, baseY + height / 2, z);
    this.scene.add(column);
    const fan = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.9, 0.5, 20),
      new THREE.MeshStandardMaterial({
        color: 0xbfe3f7, emissive: 0x38bdf8, emissiveIntensity: 0.55, roughness: 0.4,
      }));
    fan.position.set(x, baseY + 0.25, z);
    this.scene.add(fan);
    this.updraftZones.push(new THREE.Box3(
      new THREE.Vector3(x - 2.1, baseY, z - 2.1),
      new THREE.Vector3(x + 2.1, baseY + height, z + 2.1)));
  }

  /** Level 9: ice slideway. */
  private buildCourse9(): void {
    this.finishPos.set(0, 7.0, -132);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addIcePlatform(0, 0.4, 8, 5, 12);
    this.addStar(0, 2.4, 8);
    this.addPlatform(0, 0.8, -1, 7, 6);
    this.addCheckpoint(0, 0.8, 0, 0);
    this.addIcePlatform(-2, 1.2, -9, 4.5, 8);
    this.addIcePlatform(2.5, 1.8, -17, 4.5, 7);
    this.addStar(0, 3.6, -13);
    this.addPlatform(0, 2.4, -24.5, 7, 6, this.matPlatformAlt);
    this.addCheckpoint(0, 2.4, -23.5, 0);
    this.addBridge(0, 2.4, -31.5, 3.4, 8);
    // Divergence: orange lift -> dry pro line above the ice slideway.
    this.addLiftLine('l9-lift',
      [[5.2, 3.3, -23], [6.0, 4.5, -26.5]],
      [[6.2, 5.7, -30.5], [5.8, 6.1, -36], [5.2, 6.5, -41.5],
       [4.4, 6.9, -47], [3.4, 7.1, -52.5], [2.2, 7.1, -58]]);
    this.addIcePlatform(0, 2.8, -40, 6, 9);
    this.addPad(0, 2.8, -43, 'bounce');
    this.addPlatform(3, 6.4, -49, 4.6, 4.6);
    this.addIcePlatform(-1, 6.0, -56, 5, 8);
    this.addStar(1, 7.8, -52.5);
    this.addPlatform(-3, 6.4, -63.5, 6.5, 5.5);
    this.addCheckpoint(-4, 6.4, -62.5, 0);
    this.addMovingPlatform(0, 6.8, -70, 'x', 3.5, 1.1);
    this.addIcePlatform(0, 7.2, -77, 5.5, 9);
    this.addBlinkPlatform(3.5, 7.6, -85, 0, 4.4);
    this.addPlatform(0, 7.8, -91, 7, 6, this.matPlatformAlt);
    this.addCheckpoint(0, 7.8, -90, 0);
    this.addIcePlatform(0, 7.6, -99, 4, 9);
    // Shortcut: purple target bridges over the windy ice stretch.
    this.addShortcut('l9-shortcut', [-1.5, 7.8, -99, 3.2, 13], [-1, 7.8, -93]);
    this.addWindZone(0, 9.5, -99, 10, 6, 10, new THREE.Vector3(5, 0, 0));
    this.addPlatform(-3, 7.4, -107.5, 6.5, 5.5);
    this.addPad(-3, 7.4, -108.5, 'speed');
    this.addIcePlatform(0, 7.2, -116, 5, 8);
    this.addStar(0, 9.0, -120);
    this.addPlatform(0, 7.0, -124, 6, 5, this.matPlatformAlt);
    this.addPlatform(0, 7.0, -132, 9, 8, this.matPlatformAlt);
    this.addFinishRing();
  }

  /** Level 10: conveyor factory. */
  private buildCourse10(): void {
    this.finishPos.set(0, 8.0, -134);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addConveyor(0, 0.4, 8, 5, 12, new THREE.Vector3(0, 0, -14.4));
    this.addStar(0, 2.4, 8);
    this.addPlatform(0, 0.8, -1, 7, 6);
    this.addCheckpoint(0, 0.8, 0, 0);
    this.addConveyor(-2, 1.2, -9, 4.5, 9, new THREE.Vector3(9.600000000000001, 0, -9.600000000000001));
    this.addPlatform(3, 1.8, -17, 5.5, 5.5, this.matPlatformAlt);
    this.addConveyor(0, 2.2, -24, 6, 8, new THREE.Vector3(0, 0, 11.200000000000001));
    this.addPlatform(0, 2.6, -31, 7, 6);
    this.addCheckpoint(0, 2.6, -30, 0);
    this.addBridge(0, 2.6, -38, 3.4, 8);
    // Divergence: orange lift -> pro line above the conveyor line.
    this.addLiftLine('l10-lift',
      [[5.2, 3.5, -29.5], [6.0, 4.7, -33]],
      [[6.2, 5.9, -37], [5.8, 6.3, -42.5], [5.2, 6.7, -48],
       [4.4, 7.1, -53.5], [3.4, 7.5, -59], [2.2, 7.7, -64.5], [1.2, 7.7, -70]]);
    this.addConveyor(0, 3.0, -46, 5, 9, new THREE.Vector3(-9.600000000000001, 0, -11.200000000000001));
    this.addPlatform(-3.5, 3.6, -54, 6, 5.5);
    this.addPad(-3.5, 3.6, -55, 'bounce');
    this.addPlatform(1, 7.2, -60, 4.6, 4.6);
    this.addStar(-1, 8.4, -57);
    this.addConveyor(2, 7.0, -67, 5, 8, new THREE.Vector3(0, 0, -16));
    this.addPlatform(0, 7.4, -74.5, 7, 6, this.matPlatformAlt);
    this.addCheckpoint(0, 7.4, -73.5, 0);
    this.addBlinkPlatform(-3.5, 7.8, -81, 0, 4.4);
    this.addBlinkPlatform(0.5, 8.2, -85.5, 0.35, 4.4);
    this.addConveyor(2, 8.4, -92, 5.5, 8, new THREE.Vector3(-11.200000000000001, 0, -8));
    this.addStar(2, 10.2, -92);
    this.addPlatform(-2, 8.6, -99.5, 6.5, 5.5);
    this.addCheckpoint(-3, 8.6, -98.5, 0);
    this.addMovingPlatform(1, 9.0, -106, 'x', 3.5, 1.2);
    // Shortcut: purple target bridges past mover + conveyor.
    this.addShortcut('l10-shortcut', [-0.5, 9.0, -110, 3.2, 15], [-1.5, 8.6, -101.5]);
    this.addConveyor(0, 9.2, -113, 5, 8, new THREE.Vector3(0, 0, -14.4));
    this.addPlatform(0, 9.0, -120, 6, 5, this.matPlatformAlt);
    this.addPad(0, 9.0, -121, 'speed');
    this.addStar(0, 10.8, -125);
    this.addPlatform(0, 8.0, -134, 9, 8, this.matPlatformAlt);
    this.addFinishRing();
  }

  /** Level 11: elevator tower. */
  private buildCourse11(): void {
    this.finishPos.set(0, 16.0, -128);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addPlatform(0, 0.5, 11, 4, 4, this.matPlatformAlt);
    this.addMovingPlatform(0, 2.5, 5, 'y', 2.2, 0.9);
    this.addPlatform(0, 5.2, -2, 7, 6);
    this.addCheckpoint(0, 5.2, -1, 0);
    this.addStar(0, 7.0, 2);
    this.addMovingPlatform(-3.5, 7.5, -9, 'y', 2.4, 1.0);
    this.addPlatform(-3.5, 10.4, -16, 6, 5.5, this.matPlatformAlt);
    this.addGrappleAnchor(2, 15, -23);
    this.addPlatform(3.5, 11.6, -30, 5.5, 5.5);
    this.addCheckpoint(3.5, 11.6, -29, 0);
    this.addMovingPlatform(0, 13.5, -37, 'y', 2.6, 1.1);
    // Divergence: orange lift -> narrow pro line above the elevators.
    this.addSign(0.5, 14.2, -31.5, ['🟠 橙靶 → 高手路线', '🟣 紫靶 → 捷径门']);
    this.addLiftLine('l11-lift',
      [[8.2, 12.5, -28.5], [9.0, 13.7, -32]],
      [[9.2, 14.9, -36], [8.4, 15.5, -41.5], [7.4, 16.1, -47],
       [6.2, 16.5, -52.5], [4.8, 16.7, -57.5]], 2.6);
    this.addPlatform(0, 16.6, -44, 7, 6);
    this.addStar(0, 18.4, -40);
    this.addBridge(0, 16.6, -51, 3.4, 8);
    this.addPlatform(0, 16.2, -58, 6, 5, this.matPlatformAlt);
    this.addCheckpoint(0, 16.2, -57, 0);
    this.addMovingPlatform(3.5, 14.5, -65, 'y', 2.8, 1.15);
    this.addPlatform(3.5, 12.0, -72, 6, 5.5);
    this.addBlinkPlatform(0, 12.4, -78.5, 0, 4.4);
    this.addBlinkPlatform(-3.5, 12.8, -83, 0.35, 4.4);
    this.addPlatform(-3.5, 13.2, -89.5, 6.5, 5.5, this.matPlatformAlt);
    this.addCheckpoint(-4.5, 13.2, -88.5, 0);
    this.addStar(-3.5, 15.0, -89.5);
    // Shortcut: purple target bridges past elevator + portal.
    this.addShortcut('l11-shortcut', [-1.5, 13.0, -104, 3.2, 22], [-2.5, 13.2, -91.5]);
    // Sniper door: over the blink pair to the checkpoint island.
    this.addSniperDoor('l11-sniper', [0, 12.8, -81, 3.2, 16], [2, 12.0, -74.5]);
    this.addMovingPlatform(0, 15.0, -96, 'y', 2.4, 1.2);
    this.addPlatform(0, 17.6, -103, 7, 6);
    this.addPortal(0, 17.6, -104.5, new THREE.Vector3(0, 12.3, -117), 0);
    this.addPlatform(0, 12.0, -118, 7, 6, this.matPlatformAlt);
    this.addPad(0, 12.0, -119, 'bounce');
    this.addStar(0, 15.5, -123);
    this.addPlatform(0, 16.0, -128, 9, 8, this.matPlatformAlt);
    this.addFinishRing();
  }

  /** Level 12: updraft fans. */
  private buildCourse12(): void {
    this.finishPos.set(0, 12.0, -130);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addPlatform(0, 0.4, 11.5, 5, 5, this.matPlatformAlt);
    this.addUpdraft(0, 0.4, 5, 13);
    this.addPlatform(0, 8.0, -4, 7, 6);
    this.addCheckpoint(0, 8.0, -3, 0);
    this.addStar(0, 10.5, 0);
    this.addPlatform(3.5, 7.4, -11, 3.6, 3.6);
    this.addUpdraft(5, 2, -17, 15);
    this.addPlatform(2, 12.0, -25, 6.5, 5.5, this.matPlatformAlt);
    this.addCheckpoint(1, 12.0, -24, 0);
    this.addBridge(0, 12.0, -32, 3.4, 8);
    // Divergence: orange lift -> narrow pro line above bridge/updraft.
    this.addLiftLine('l12-lift',
      [[7.2, 12.9, -23.5], [8.0, 14.1, -27]],
      [[8.2, 15.3, -31], [7.6, 15.9, -36.5], [6.8, 16.3, -42],
       [5.8, 16.5, -47.5], [4.6, 16.5, -52.5]], 2.6);
    this.addPlatform(-2, 11.6, -39, 6, 5);
    this.addUpdraft(-4, 4, -46, 16);
    this.addPlatform(-1, 15.0, -54, 6.5, 5.5);
    this.addStar(-2.5, 17.0, -50);
    this.addBlinkPlatform(2.5, 14.6, -60.5, 0, 4.4);
    this.addPlatform(4, 14.2, -66.5, 6, 5.5, this.matPlatformAlt);
    this.addCheckpoint(3, 14.2, -65.5, 0);
    this.addUpdraft(6, 6, -73, 15);
    // Shortcut: purple target bridges past updraft + grapple.
    this.addShortcut('l12-shortcut', [-1, 15.2, -81, 3.2, 24], [2.5, 14.2, -68.5]);
    this.addPlatform(1, 16.0, -81, 6.5, 5.5);
    this.addGrappleAnchor(-4, 20, -88);
    this.addPlatform(-4, 15.4, -95, 5.5, 5.5);
    this.addCheckpoint(-4, 15.4, -94, 0);
    this.addStar(-4, 17.2, -95);
    this.addPlatform(0, 14.6, -101.5, 1.3, 7, this.matBeam);
    this.addUpdraft(3, 7, -108, 14);
    this.addPlatform(0, 15.0, -116, 7, 6, this.matPlatformAlt);
    this.addPad(0, 15.0, -117, 'speed');
    this.addStar(0, 16.8, -121);
    this.addPlatform(0, 12.0, -130, 9, 8, this.matPlatformAlt);
    this.addFinishRing();
  }

  /** Level 13: neon night market mix. */
  private buildCourse13(): void {
    this.finishPos.set(0, 9.0, -138);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addConveyor(0, 0.4, 9, 5, 11, new THREE.Vector3(0, 0, -12.8));
    this.addIcePlatform(2, 1.0, 0, 5, 8);
    this.addPlatform(0, 1.6, -7, 7, 6);
    this.addCheckpoint(0, 1.6, -6, 0);
    this.addStar(1, 3.4, -3.5);
    this.addPortal(0, 1.6, -8.5, new THREE.Vector3(-4, 7.2, -22), 0);
    this.addPlatform(-4, 7.0, -23, 7, 6, this.matPlatformAlt);
    this.addCheckpoint(-5, 7.0, -22, 0);
    this.addBlinkPlatform(0, 7.4, -29.5, 0, 4.4);
    // Divergence: orange lift -> narrow pro line over the market roofs.
    this.addLiftLine('l13-lift',
      [[-9.2, 7.9, -21.5], [-10.0, 9.1, -25]],
      [[-10.2, 10.3, -29], [-9.6, 10.9, -34.5], [-8.8, 11.5, -40],
       [-7.8, 12.1, -45.5], [-6.6, 12.7, -51], [-5.2, 13.1, -56.5],
       [-3.6, 13.3, -61.5]], 2.6);
    this.addBlinkPlatform(3.5, 7.8, -34, 0.35, 4.4);
    this.addConveyor(2, 8.2, -41, 5.5, 8, new THREE.Vector3(-9.600000000000001, 0, -9.600000000000001));
    this.addPlatform(-2, 8.6, -48.5, 6.5, 5.5);
    this.addStar(0, 10.4, -44.5);
    this.addUpdraft(-4, 3, -55, 14);
    this.addPlatform(0, 12.0, -63, 7, 6, this.matPlatformAlt);
    this.addCheckpoint(0, 12.0, -62, 0);
    this.addBridge(0, 12.0, -70, 3.4, 8);
    this.addIcePlatform(0, 11.6, -78, 5.5, 8);
    this.addMovingPlatform(3.5, 11.2, -85.5, 'y', 2.2, 1.1);
    this.addPlatform(3.5, 13.8, -92, 6, 5.5);
    this.addCheckpoint(2.5, 13.8, -91, 0);
    this.addGrappleAnchor(-2, 18, -99);
    // Shortcut: purple target bridges past grapple + conveyor.
    this.addShortcut('l13-shortcut', [1, 13.2, -106, 3.2, 20], [2, 13.8, -94]);
    // Sniper door: checkpoint island over ice + elevator to the
    // next checkpoint island.
    this.addSniperDoor('l13-sniper', [1.5, 13.0, -78, 3.2, 24], [0.5, 12.0, -66.5]);
    this.addPlatform(-4, 13.0, -106, 5.5, 5.5, this.matPlatformAlt);
    this.addStar(-2, 15.5, -102);
    this.addConveyor(-1, 12.6, -113, 5, 8, new THREE.Vector3(8, 0, -11.200000000000001));
    this.addPlatform(2.5, 12.2, -120, 6, 5.5);
    this.addPad(2.5, 12.2, -121, 'speed');
    this.addIcePlatform(0, 11.6, -127.5, 5, 7);
    this.addStar(0, 13.4, -131);
    this.addPlatform(0, 9.0, -138, 9, 8, this.matPlatformAlt);
    this.addFinishRing();
  }

  /** Level 14: heart of the volcano. */
  private buildCourse14(): void {
    this.finishPos.set(0, 10.0, -140);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addWallRunWall(-2.5, 0.4, 7, 15);
    this.addWallRunWall(2.5, 0.4, 7, 15);
    this.addStar(0, 3.6, 7);
    this.addPlatform(0, 1.8, -3.5, 7, 6);
    this.addCheckpoint(0, 1.8, -2.5, 0);
    this.addBridge(0, 1.8, -10.5, 3.4, 8);
    this.addPlatform(0, 2.2, -17.5, 6, 5, this.matPlatformAlt);
    this.addPad(0, 2.2, -18.5, 'bounce');
    this.addPlatform(3.5, 5.8, -24.5, 4.6, 4.6);
    this.addPlatform(0, 5.2, -30.5, 2.2, 8, this.matBeam);
    this.addWindZone(0, 7, -30.5, 10, 6, 9, new THREE.Vector3(7, 0, 0));
    this.addPlatform(-3, 5.6, -38, 6.5, 5.5);
    this.addCheckpoint(-4, 5.6, -37, 0);
    this.addStar(0, 7.4, -34);
    // Divergence: orange lift -> narrow pro line above blinks/updraft.
    this.addLiftLine('l14-lift',
      [[-8.2, 6.5, -36.5], [-9.0, 7.7, -40]],
      [[-9.2, 8.9, -44], [-8.6, 9.5, -49.5], [-7.8, 10.1, -55],
       [-6.8, 10.7, -60.5], [-5.6, 11.1, -65.5]], 2.6);
    this.addBlinkPlatform(0.5, 6.0, -44.5, 0, 4.4);
    this.addBlinkPlatform(3.5, 6.4, -49, 0.35, 4.4);
    this.addPlatform(3, 6.8, -55.5, 6.5, 5.5, this.matPlatformAlt);
    this.addUpdraft(5, 2, -62, 14);
    this.addPlatform(0, 11.0, -70, 7, 6);
    this.addCheckpoint(0, 11.0, -69, 0);
    this.addBridge(0, 11.0, -77, 3.4, 8);
    this.addPlatform(0, 11.4, -84, 6, 5, this.matPlatformAlt);
    this.addGrappleAnchor(-5, 16, -91);
    this.addPlatform(-5, 11.8, -98, 5.5, 5.5);
    this.addStar(-5, 13.6, -98);
    this.addConveyor(-1, 11.4, -105, 5.5, 8, new THREE.Vector3(9.600000000000001, 0, -9.600000000000001));
    this.addPlatform(3, 11.0, -112.5, 6.5, 5.5);
    this.addCheckpoint(2, 11.0, -111.5, 0);
    this.addIcePlatform(0, 10.6, -120, 5, 8);
    // Shortcut: purple target bridges past ice + moving platform.
    this.addShortcut('l14-shortcut', [1.5, 10.6, -123, 3.2, 16], [2, 11.0, -114.5]);
    this.addMovingPlatform(-3.5, 10.2, -127, 'x', 3.5, 1.25);
    this.addPlatform(0, 10.0, -133.5, 6, 5, this.matPlatformAlt);
    this.addStar(0, 11.8, -136.5);
    this.addPlatform(0, 10.0, -140, 9, 8, this.matPlatformAlt);
    this.addFinishRing();
  }

  /** Level 15: king's road, everything, longest. */
  private buildCourse15(): void {
    this.finishPos.set(0, 13.0, -158);
    this.addPlatform(0, 0, 18, 9, 9);
    this.addIcePlatform(0, 0.4, 9, 5, 11);
    this.addConveyor(0, 0.9, -0.5, 5, 8, new THREE.Vector3(0, 0, -14.4));
    this.addPlatform(0, 1.4, -7.5, 7, 6);
    this.addCheckpoint(0, 1.4, -6.5, 0);
    this.addStar(0, 3.2, -4);
    this.addWallRunWall(-2.5, 1.4, -17.5, 14);
    this.addWallRunWall(2.5, 1.4, -17.5, 14);
    this.addPlatform(0, 2.8, -27.5, 7, 6);
    this.addCheckpoint(0, 2.8, -26.5, 0);
    this.addBridge(0, 2.8, -34.5, 3.4, 8);
    // Divergence: orange lift -> narrow pro line above bridge/updraft/blinks.
    this.addLiftLine('l15-lift',
      [[5.2, 3.7, -26], [6.0, 4.9, -29.5]],
      [[6.2, 6.1, -33.5], [5.8, 6.9, -39], [5.2, 7.7, -44.5],
       [4.4, 8.5, -50], [3.4, 9.3, -55.5], [2.2, 9.9, -61], [0.8, 10.3, -66.5]], 2.6);
    this.addPlatform(0, 3.2, -41.5, 6, 5, this.matPlatformAlt);
    this.addUpdraft(0, 1, -47, 14);
    this.addPlatform(0, 9.0, -55, 7, 6);
    this.addStar(0, 11.5, -51);
    this.addBlinkPlatform(3.5, 9.4, -61.5, 0, 4.4);
    this.addBlinkPlatform(0, 9.8, -66, 0.35, 4.4);
    this.addPlatform(-3, 10.2, -72.5, 6.5, 5.5, this.matPlatformAlt);
    this.addCheckpoint(-4, 10.2, -71.5, 0);
    this.addMovingPlatform(0, 12.0, -79, 'y', 2.4, 1.15);
    this.addPlatform(0, 14.8, -86, 7, 6);
    this.addPortal(0, 14.8, -87.5, new THREE.Vector3(4, 9.2, -100), 0);
    this.addPlatform(4, 9.0, -101, 7, 6, this.matPlatformAlt);
    this.addCheckpoint(3, 9.0, -100, 0);
    this.addStar(4, 10.8, -101);
    this.addLowGravZone(0, 13, -114, 24, 16, 24);
    this.addPlatform(-3, 9.8, -108, 3.6, 3.6);
    this.addPlatform(3, 11.4, -114, 3.6, 3.6, this.matPlatformAlt);
    this.addPlatform(-2, 12.8, -120, 3.6, 3.6);
    this.addPlatform(0, 13.2, -126, 7, 6);
    this.addCheckpoint(0, 13.2, -125, 0);
    this.addBridge(0, 13.2, -133, 3.4, 8);
    this.addPlatform(0, 13.6, -140, 6, 5, this.matPlatformAlt);
    this.addGrappleAnchor(0, 19, -147);
    // Shortcut: purple target bridges past the final grapple.
    this.addShortcut('l15-shortcut', [0, 13.4, -149, 3.2, 12], [0, 13.6, -142]);
    this.addStar(0, 16.5, -147);
    this.addPlatform(0, 13.0, -158, 10, 9, this.matPlatformAlt);
    this.addFinishRing();
  }

  private buildCourse(): void {
    this.addPlatform(0, 0, 18, 9, 9);
    this.addPlatform(-1, 0.4, 10.5, 4, 4, this.matPlatformAlt);
    this.addPlatform(1.8, 0.9, 6, 3.6, 3.6);
    this.addStar(1.8, 2.6, 6);
    this.addPlatform(-1.6, 1.4, 2.2, 3.4, 3.4, this.matPlatformAlt);

    this.addPlatform(0, 1.8, -3.5, 8, 7);
    this.addCheckpoint(0, 1.8, -2.5, 0);
    // Pro-route checkpoint (index 1, before the island checkpoint) tags
    // the run as 高手路线 for dual-route records.
    this.addCheckpoint(5.8, 5.0, -13, 0, 'pro');
    this.addStar(-3, 3.2, -5.5);
    // --- Vertical slice: dual route + event targets (step 2) ---
    // Divergence sign on the checkpoint island.
    this.addSign(-3.4, 4.4, -6.8, ['🟠 橙靶 → 高手路线', '白靶开桥 → 稳妥路线', '🔵 青环 → 狙击门']);
    // Lift steps (ghost until the orange diamond target is shot):
    // island edge x=4/topY1.8 up to the elevated pro line.
    this.addEventPlatform(5.2, 2.7, -6, 2.6, 2.6, 'l1-lift', 0);
    this.addEventPlatform(6.1, 3.9, -9.6, 2.6, 2.6, 'l1-lift', 0.18);
    // Elevated pro line: narrow sprint jumps above the safe route,
    // dropping back onto the second checkpoint island. Falling lands
    // on the safe route below.
    this.addPlatform(5.8, 5.0, -13, 3.4, 3.4, this.matPlatformAlt);
    this.addPlatform(4.6, 5.3, -19.5, 3, 3);
    this.addStar(4.6, 6.9, -19.5);
    this.addPlatform(2.6, 5.6, -26, 3, 3, this.matPlatformAlt);
    this.addPlatform(0.2, 5.8, -32.5, 3, 3);
    this.addStar(0.2, 7.4, -32.5);
    this.addPlatform(-2.2, 5.5, -39, 3, 3, this.matPlatformAlt);
    this.addPlatform(-3, 5.2, -45, 3, 3);
    // Shortcut: purple hexagon target over the bounce section opens a
    // straight glass-door bridge from the island to the speed-pad
    // platform, skipping the bounce/high-platform detour.
    this.addEventPlatform(-3.4, 5.0, -59.5, 3.2, 14, 'l1-shortcut', 0);
    this.addShortcutDoor(-3.4, 4.4, -52.6);
    // Sniper door (tutorial): cyan anchor above the finish platform,
    // shot from the second checkpoint island; bridge runs beside the
    // purple shortcut bridge straight to the finish island.
    this.addSniperDoor('l1-sniper', [0.5, 5.2, -66, 3.2, 26], [-0.8, 4.4, -52.8]);
    this.addBridge(0, 1.8, -10.5, 3.4, 7);
    this.addPlatform(0, 2.0, -16.5, 6, 5, this.matPlatformAlt);

    this.addMovingPlatform(0, 2.2, -22, 'x', 3.2, 0.85);
    this.addStar(0, 4.0, -22);
    this.addPlatform(-3.6, 2.6, -26.5, 3.6, 3.6);
    this.addMovingPlatform(0.5, 3.0, -30.5, 'x', 3.6, 1.05, 2.1);

    this.addPlatform(4.2, 3.2, -35, 1.3, 7, this.matBeam);
    this.addPlatform(0.5, 3.6, -39.2, 8, 1.3, this.matBeam);
    this.addStar(0.5, 5.2, -39.2);
    this.addPlatform(-3.8, 4.0, -43.5, 1.3, 7, this.matBeam);

    this.addPlatform(-3.8, 4.4, -49.5, 7, 6);
    this.addCheckpoint(-4.5, 4.4, -48.5, 0);
    this.addPad(-1.2, 4.4, -50.5, 'bounce');
    this.addPlatform(2, 7.4, -55, 5, 5, this.matPlatformAlt);
    this.addStar(0.2, 8.6, -53);
    this.addPlatform(5, 6.6, -59.5, 3.4, 3.4);
    this.addPlatform(1, 6.0, -63.5, 3.4, 3.4, this.matPlatformAlt);
    this.addPad(1, 6.0, -63.5, 'speed');
    this.addPlatform(-3, 5.6, -69.5, 4.6, 4.6);
    this.addStar(-1, 7.6, -66.5);

    this.addBridge(-3, 5.6, -75.5, 3.4, 7.5);
    this.addPlatform(-3, 5.6, -82, 9, 8, this.matPlatformAlt);
    this.addStar(-3, 7.4, -78);
    const finishRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.0, 0.13, 12, 44),
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 0.85, roughness: 0.3,
      }));
    finishRing.position.set(this.finishPos.x, this.finishPos.y + 2.0, this.finishPos.z);
    finishRing.name = 'finish-ring';
    const glow = makeGlowSprite(0xfacc15, 5.4, 0.42);
    glow.position.copy(finishRing.position);
    this.scene.add(glow);
    this.pulsingGlows.push({ sprite: glow, base: 5.4, phase: 0 });
    this.scene.add(finishRing);
  }

  public reset(): void {
    this.time = 0;
    for (const bp of this.blinking) {
      bp.solid = true;
      (bp.mesh.material as THREE.MeshStandardMaterial).opacity = 1;
      if (!this.colliders.includes(bp.collider)) this.colliders.push(bp.collider);
    }
    for (const star of this.stars) {
      star.taken = false;
      star.mesh.visible = true;
    }
    for (const cp of this.checkpoints) {
      cp.activated = false;
      const mat = cp.ring.material as THREE.MeshStandardMaterial;
      mat.color.set(0x64748b);
      mat.emissive.set(0x334155);
      mat.emissiveIntensity = 0.4;
    }
    for (const bridge of this.bridges) {
      if (bridge.active) {
        bridge.active = false;
        bridge.mesh.visible = false;
        const i = this.colliders.indexOf(bridge.collider);
        if (i >= 0) this.colliders.splice(i, 1);
      }
    }
    for (const ep of this.eventPlatforms) {
      ep.active = false;
      ep.riseT = 0;
      ep.mesh.position.y = ep.topY - 0.3;
      const mat = ep.mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = 0.22;
      mat.depthWrite = false;
      const rim = ep.mesh.children[0] as THREE.Mesh;
      (rim.material as THREE.MeshStandardMaterial).opacity = 0.55;
      const i = this.colliders.indexOf(ep.collider);
      if (i >= 0) this.colliders.splice(i, 1);
    }
    for (const door of this.shortcutDoors.values()) {
      door.open = 0;
      door.group.position.y = door.group.userData.baseY as number;
      door.group.traverse((o) => { o.visible = true; });
    }
  }

  public update(dt: number, playerPos: THREE.Vector3, playerGrounded: boolean): THREE.Vector3 {
    this.time += dt;
    if (this.gfxSlice && GFX_SLICE.shadowFollow && this.dirLight) {
      // Snap to a 0.1m grid so the shadow map does not swim while running.
      const tx = Math.round(playerPos.x * 10) / 10;
      const tz = Math.round((playerPos.z - 12) * 10) / 10;
      this.dirLight.target.position.set(tx, 0, tz);
      this.dirLight.position.set(tx + 25, 40, tz + 40);
      this.dirLight.target.updateMatrixWorld();
    }
    // Event platforms rise from 2.2m below their ghost outline.
    for (const ep of this.eventPlatforms) {
      if (!ep.active) {
        ep.mesh.position.y = ep.topY - 0.3 + Math.sin(this.time * 2 + ep.topY) * 0.05;
        continue;
      }
      if (ep.riseT < 1) {
        ep.riseT = Math.min(1, ep.riseT + dt / (0.7 + ep.delay));
        const t = Math.max(0, (ep.riseT * (0.7 + ep.delay) - ep.delay) / 0.7);
        const ease = 1 - Math.pow(1 - Math.min(1, t), 3);
        ep.mesh.position.y = ep.topY - 0.3 - (1 - ease) * 2.2;
      }
    }
    for (const door of this.shortcutDoors.values()) {
      if (door.open <= 0 || door.open >= 1) continue;
      door.open = Math.min(1, door.open + dt / 0.8);
      const open = door.open;
      door.group.traverse((o) => {
        if (o.name === 'door-glass') o.position.y = 1.7 + open * 3.2;
        if (o.name === 'door-lock') o.visible = open < 0.4;
      });
    }
    const carry = new THREE.Vector3();
    for (const mp of this.moving) {
      mp.prevPos.copy(mp.mesh.position);
      const offset = Math.sin(this.time * mp.speed + mp.phase) * mp.amplitude;
      mp.mesh.position.copy(mp.base);
      mp.mesh.position[mp.axis] += offset;
      mp.collider.setFromObject(mp.mesh);
      if (playerGrounded) {
        const top = mp.mesh.position.y + 0.35;
        const dx = Math.abs(playerPos.x - mp.mesh.position.x);
        const dz = Math.abs(playerPos.z - mp.mesh.position.z);
        if (Math.abs(playerPos.y - top) < 0.12 && dx < 2.0 && dz < 2.0) {
          carry.subVectors(mp.mesh.position, mp.prevPos);
        }
      }
    }
    for (const bp of this.blinking) {
      const cycle = (this.time + bp.offset) % 4.8;
      const solid = cycle < 3.8;
      const mat = bp.mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = solid ? 1 : 0.22;
      mat.emissiveIntensity = cycle > 3.3 && cycle < 3.8
        ? (Math.sin(this.time * 24) > 0 ? 1.6 : 0.3) : 0.7;
      if (solid !== bp.solid) {
        bp.solid = solid;
        if (solid) this.colliders.push(bp.collider);
        else {
          const i = this.colliders.indexOf(bp.collider);
          if (i >= 0) this.colliders.splice(i, 1);
        }
      }
    }
    for (const portal of this.portals) portal.ring.rotation.z += dt * 0.8;
    for (const anchor of this.anchorMeshes) {
      anchor.rotation.y += dt * 2.4;
      const base = (anchor.userData.baseScale as number) || 1.35;
      anchor.scale.setScalar(base * (1 + Math.sin(this.time * 3.4) * 0.13));
    }
    // Animated ground flow + emissive breathing.
    if (this.groundTex) {
      this.groundTex.offset.x = (this.time * 0.006) % 1;
      this.groundTex.offset.y = (this.time * 0.009) % 1;
    }
    if (this.groundMat) {
      this.groundMat.emissiveIntensity += Math.sin(this.time * 1.7) * dt * 0.06;
      this.groundMat.emissiveIntensity = Math.max(0.08, Math.min(0.3, this.groundMat.emissiveIntensity));
    }
    for (const g of this.pulsingGlows) {
      g.sprite.scale.setScalar(g.base * (1 + Math.sin(this.time * 2.6 + g.phase) * 0.14));
    }
    if (this.ambientParticles && this.ambientBase) {
      const attr = this.ambientParticles.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = this.ambientBase[i] + Math.sin(this.time * 0.5 + i) * 1.4;
        arr[i + 1] = this.ambientBase[i + 1] + Math.sin(this.time * 0.8 + i * 0.7) * 0.9;
      }
      attr.needsUpdate = true;
    }
    this.scene.traverse((obj) => {
      if (obj.name === 'wind-streak') {
        obj.position.x += dt * 6;
        if (obj.position.x > 14) obj.position.x = -14;
      } else if (obj.name === 'far-isle') {
        obj.position.y = obj.userData.baseY + Math.sin(this.time * 0.45 + obj.userData.phase) * 0.8;
      } else if (obj.name === 'theme-orb') {
        obj.rotation.y += dt * 1.8;
      } else if (obj.name === 'cloud') {
        obj.position.x = obj.userData.baseX + Math.sin(this.time * 0.05 + obj.userData.phase) * 6;
      }
    });
    for (const star of this.stars) {
      if (star.taken) continue;
      star.mesh.rotation.y += dt * 2.6;
    }
    for (const cp of this.checkpoints) {
      cp.ring.rotation.y += dt * (cp.activated ? 1.6 : 0.5);
    }
    const ring = this.scene.getObjectByName('finish-ring');
    if (ring) ring.rotation.y += dt * 1.2;
    return carry;
  }
}
