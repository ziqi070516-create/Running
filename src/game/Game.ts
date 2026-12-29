import * as THREE from 'three';
import { World } from './World';
import { Player } from './Player';
import { Weapon, WEAPONS } from './Weapon';
import { TargetManager } from './TargetManager';
import { UI } from './UI';
import { TouchControls } from './TouchControls';
import { Net } from './Net';
import { buildNameSprite } from './Nailong';
import { buildCharacter, setHeldWeapon, setHeldFlash, setKnifeTrail, setCosmetic,
  setCharacterDetail, setDefaultCharacterDetail,
  makeGhost, COSMETICS, type CharacterId, type CosmeticId } from './Characters';
import { Effects } from './Effects';
import { Sound } from './Sound';
import { dailyChallenge, dailyBestKey, mulberry32, todayKey,
  type DailyChallenge, type DailyModId } from './Daily';
import { ITEM_DEFS, ITEM_GRANT_COOLDOWN, ITEM_CHARGE_HITS, ITEM_BOX_RESPAWN,
  rollItem, buildItemBox, buildBanana, buildShieldBubble, emojiSprite,
  type ItemId } from './Items';
import type { ItemSnapshot } from './Net';

const LEVEL_NAMES = ['', '熔岩浮岛', '闪烁平台 + 传送门', '狂风 + 低重力',
  '墙壁跑 + 抓钩（E）', '熔岩长征（长路线）', '狂风峡谷（长路线）',
  '传送迷宫（长路线）', '终极试炼（超长路线）', '冰封滑道', '传送带工厂',
  '升降电梯塔', '风扇升空', '霓虹夜市', '熔火之心', '王者之路'];
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { PostFX } from './PostFX';

type QualitySetting = 'auto' | 'high' | 'medium' | 'low';
type QualityTier = 'high' | 'medium' | 'low';

type GameState = 'menu' | 'playing' | 'paused' | 'gameover';

export class Game {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private world: World;
  private readonly player: Player;
  private readonly weapon: Weapon;
  private targets: TargetManager;
  private readonly ui: UI;
  private readonly touchControls: TouchControls;

  private state: GameState = 'menu';
  private elapsed = 0;
  private checkpointIndex = -1; // -1 = start island
  private starsCollected = 0;
  private falls = 0;
  private finished = false;
  private level = 1;
  private readonly net = new Net();
  private remoteAvatar: THREE.Group | null = null;
  private remoteTarget = new THREE.Vector3(0, 0, 18);
  private remoteYaw = 0;
  private remotePrevPos = new THREE.Vector3(0, 0, 18);
  private remoteLandTimer = 0;
  private remoteWasAirborne = false;
  private countdown = 0;
  private lastCountdownShown = -1;
  private peerFinishTime: number | null = null;
  private stateSendTimer = 0;
  private lastPointerType = 'mouse';
  private lastTouchAt = 0;
  private genuineMouseAt = 0;
  private suppressUnlockPause = false;
  private avatarAnimTime = 0;
  private portalCooldown = 0;
  private pushCooldown = 0;
  private shotgunBoostCd = 0;
  private shotgunBoostAirCount = 0;
  private sniperGateToastAt = 0;
  private remotePushTilt = 0;
  private remoteWeapon = 'rifle';
  private remoteAiming = false;
  private remoteFiring = false;
  private remoteFlashTimer = 0;
  private remoteReload = -1; // 0..1 progress, -1 = not reloading
  private remoteSwingSeen = 0;
  private remoteSwingTimer = 0;
  // Ghost replay (step 4): best single-player run per level.
  private ghostAvatar: THREE.Group | null = null;
  private ghostData: { time: number; samples: number[][] } | null = null;
  private ghostEnabled = true;
  private ghostAnimTime = 0;
  private ghostPrevPos = new THREE.Vector3();
  private recordSamples: number[][] = [];
  private recordTimer = 0;
  private lastRaceId = 0;
  private startResendTimer: ReturnType<typeof setInterval> | null = null;
  private touchMode = false;
  private finishCountdown = 0; // >0: 10s end-of-race countdown running
  private lastFinishShown = -1;
  private raceEnded = false;
  private lastTime = performance.now();
  private isFiring = false;
  // Last mouse position for hover-look (pointer-lock fallback, e.g.
  // iPad Safari which has no Pointer Lock API at all).
  private mouseLastPos: { x: number; y: number } | null = null;
  private readonly effects: Effects;
  private readonly sound = new Sound();
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly postfx: PostFX; // graphics layer 2 (see PostFX.ts)
  private qualitySetting: QualitySetting = 'auto';
  private qualityTier: QualityTier = 'high';
  private touchOverride: 'auto' | 'on' | 'off' = 'auto';
  private points = 0;
  private combo = 0;
  private comboTimer = 0;
  private aiming = false;
  // DOF focus follows the crosshair ray (throttled raycast); a fixed
  // 15/26m focus blurred every target not at exactly that distance
  // (real-device report: right-click aim = whole screen blurry).
  private readonly dofRaycaster = new THREE.Raycaster();
  private dofFocusDist = 20;
  private dofRayTimer = 0;
  private currentFov = 75;
  private grappleLine: THREE.Line | null = null;
  private respawning = false;
  private pendingLevel = 0;
  private pendingLevelTimer = 0;
  private restartArmed = false;
  private wasGrounded = true;
  private prevVelY = 0;
  private fpsFrames = 0;
  private fpsTime = 0;
  private autoTierIndex = -1; // 0 high, 1 medium, 2 low (auto mode)
  private onlineOverlay = false; // online pause overlay: timers keep running
  // Step 2 vertical slice: target-event system + dual-route records.
  private readonly triggeredEvents = new Set<string>();
  private readonly pendingEvents = new Set<string>(); // guest: awaiting host confirm
  private routePro = false;
  private eventBeam: THREE.Line | null = null;
  // Step 5: daily seed challenge. Non-null while a daily run is loaded;
  // cleared by picking a normal level. Online: host sends the date,
  // guest recomputes the identical variant from the seed.
  private daily: DailyChallenge | null = null;
  private eventBeamT = 0;
  // Item battle （道具战）: dual-channel gain (course boxes + 3-hit
  // charge), one shared held slot + grant cooldown, host-authoritative
  // online protocol with idempotent ids and state-snapshot reconcile.
  private itemsEnabled = true; // user setting
  private raceItems = true; // effective this race (host setting online)
  private heldItem: ItemId | null = null;
  private itemCharge = 0;
  private itemGrantCd = 0;
  private peerGrantCd = 0; // host-side mirror of the guest's cooldown
  private itemSeq = 0;
  private readonly seenItemMsgs = new Set<string>();
  private peerHeldItem: ItemId | null = null;
  private peerFx = { shield: 0, magnet: 0, clone: 0, smoke: 0, grapple: false };
  private shieldTimer = 0;
  private magnetTimer = 0;
  private cloneTimer = 0;
  private smokeTimer = 0;
  private grappleOverload = false;
  private itemBoxes: Array<{ id: string; mesh: THREE.Group;
    pos: THREE.Vector3; taken: boolean; respawn: number }> = [];
  private bananas: Array<{ id: string; mesh: THREE.Group;
    pos: THREE.Vector3; owner: 'me' | 'peer'; age: number }> = [];
  private pendingBoxId: string | null = null;
  private pendingGrant = false;
  private pendingGrantTimer = 0;
  private lastUseId = '';
  private cloneAvatar: THREE.Group | null = null;
  private peerCloneAvatar: THREE.Group | null = null;
  private cloneTrail: Array<{ t: number; x: number; y: number; z: number; yaw: number }> = [];
  private itemAnimTime = 0;
  // Item-use animation (first-person paw + remote cat pose).
  private itemUseCount = 0;
  private lastUsedItem: ItemId | null = null;
  private pawGroup: THREE.Group | null = null;
  private pawItemSprite: THREE.Sprite | null = null;
  private pawAnimTimer = 0;
  private pawThrow = false;
  private remoteItemUseSeen = 0;
  private remoteItemUseTimer = 0;
  private remoteItemUseKind: ItemId | null = null;
  private remoteItemIcon: THREE.Sprite | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.88 // eye-friendly: overall brightness lowered after user feedback;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      75,
      window.innerWidth / window.innerHeight,
      0.08,
      560
    );
    this.scene.add(this.camera);

    this.world = new World(this.scene, 1, this.renderer);
    this.player = new Player(this.camera, this.world.halfSize);
    this.player.onJump = () => this.sound.jump();
    this.effects = new Effects(this.scene);
    this.weapon = new Weapon(this.camera, this.scene);
    this.weapon.setEffects(this.effects);
    // Post-processing: bloom for neon glow (quality-gated).
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    // Layer-2 bloom refinement: tighter radius, slightly lower
    // threshold so emissive signal pieces glow crisply without the
    // old wide halo washing the bright platforms.
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2), 0.28, 0.45, 0.85);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.postfx = new PostFX(this.scene, this.camera, this.composer, this.bloomPass);
    this.targets = new TargetManager(this.scene);
    this.ui = new UI();
    this.touchControls = new TouchControls({
      onLook: (dx, dy) => {
        if (this.state === 'playing') {
          this.player.applyLookDelta(dx, dy, 2.4);
        }
      },
      onFireStart: () => {
        if (this.state !== 'playing') return;
        this.isFiring = true;
        this.tryShoot();
      },
      onFireEnd: () => {
        this.isFiring = false;
      },
      onJump: () => {
        if (this.state === 'playing') {
          this.player.triggerJump();
        }
      },
      onReload: () => {
        if (this.state === 'playing') this.startReloadWithSound();
      },
      onPause: () => {
        if (this.state === 'playing') {
          this.pauseGame();
        }
      },
      onSwitch: () => {
        if (this.state === 'playing') this.switchWeapon(this.weapon.currentIndex + 1);
      },
      onGrapple: () => {
        if (this.state === 'playing') this.tryGrapple();
      },
      onPush: () => {
        if (this.state === 'playing') this.tryPush();
      },
      onItem: () => {
        if (this.state === 'playing') this.useItem();
      },
      onAimToggle: () => {
        if (this.state === 'playing' && !this.onlineOverlay) this.toggleAim();
        return this.aiming;
      },
    });

    this.loadSettings();
    this.loadGhost(this.level);
    this.migrateSave();
    this.buildItemBoxes();
    this.resetGame();
    this.syncUI();
    this.ui.showMenu('start');
    this.updateLevelButtons();

    this.bindEvents();
    this.setupSettingsUI();
    this.setupOnline();
    this.setupDaily();
    this.loop();
  }


  private loadSettings(): void {
    try {
      const sens = Number(localStorage.getItem('parkour-sensitivity') || 1);
      if (sens >= 0.3 && sens <= 2.5) this.player.sensitivityMultiplier = sens;
      const q = localStorage.getItem('parkour-quality');
      if (q === 'high' || q === 'medium' || q === 'low' || q === 'auto') this.qualitySetting = q;
      const t = localStorage.getItem('parkour-touch');
      if (t === 'on' || t === 'off' || t === 'auto') this.touchOverride = t;
      const cosmetic = localStorage.getItem('parkour-cosmetic');
      if (cosmetic && COSMETICS.some((c) => c.id === cosmetic)) {
        this.net.myCosmetic = cosmetic;
      }
      this.ghostEnabled = localStorage.getItem('parkour-ghost') !== 'off';
      this.itemsEnabled = localStorage.getItem('parkour-items') !== 'off';
      this.raceItems = this.itemsEnabled;
    } catch { /* storage unavailable */ }
    this.applyQuality();
  }

  private detectQualityTier(): QualityTier {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const cores = navigator.hardwareConcurrency || 8;
    if (coarse && Math.min(window.innerWidth, window.innerHeight) < 500) return 'medium';
    if (cores <= 4) return 'medium';
    return 'high';
  }

  private applyQuality(): void {
    if (this.qualitySetting === 'auto') {
      if (this.autoTierIndex < 0) {
        this.autoTierIndex = ['high', 'medium', 'low'].indexOf(this.detectQualityTier());
      }
      this.qualityTier = (['high', 'medium', 'low'] as QualityTier[])[this.autoTierIndex];
    } else {
      this.qualityTier = this.qualitySetting;
    }
    const dpr = window.devicePixelRatio || 1;
    // 2026-12-29 real-device: a stretch of the run dropped fps hard
    // on iPad (dense item/target section). The full composer chain
    // (render+bloom+grade+SMAA) at DPR 2 is the main cost there, so
    // touch-primary high caps at 1.5 (still crisp with SMAA) and
    // medium at 1.25; desktop keeps 2 / 1.5.
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const ratio = this.qualityTier === 'high'
      ? Math.min(dpr, coarse ? 1.5 : 2)
      : this.qualityTier === 'medium' ? Math.min(dpr, coarse ? 1.25 : 1.5) : 1;
    this.renderer.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.bloomPass.enabled = this.qualityTier !== 'low';
    // Bloom is low-frequency glow: run it at half res (composer
    // setSize above resets it to full, so halve after). Big fill
    // saving on iPad, no visible change at radius 0.45.
    this.bloomPass.setSize(Math.max(1, window.innerWidth * ratio / 2),
      Math.max(1, window.innerHeight * ratio / 2));
    this.bloomPass.strength = this.qualityTier === 'high' ? 0.28 : 0.2; // 2026-12-29: 0.36 washed the scene foggy on iPad // light scenes: gentle glow, no blowout
    this.postfx.applyTier(this.qualityTier, window.innerWidth,
      window.innerHeight, ratio);
    this.renderer.shadowMap.enabled = this.qualityTier !== 'low';
    this.world.setShadowQuality(
      this.qualityTier === 'high' && !coarse ? 2048 : 1024,
      this.qualityTier !== 'low');
    this.effects.particleScale = this.qualityTier === 'high'
      ? (coarse ? 0.7 : 1)
      : this.qualityTier === 'medium' ? 0.5 : 0.3;
    // Cat fine detail (whiskers/stripes/toe beans) off on low tier.
    const detailHigh = this.qualityTier !== 'low';
    setDefaultCharacterDetail(detailHigh);
    for (const avatar of [this.remoteAvatar, this.ghostAvatar,
        this.cloneAvatar, this.peerCloneAvatar]) {
      if (avatar) setCharacterDetail(avatar, detailHigh);
    }
  }

  private setupSettingsUI(): void {
    const sens = document.getElementById('setting-sensitivity') as HTMLInputElement | null;
    const sensValue = document.getElementById('sens-value');
    if (sens) {
      sens.value = String(this.player.sensitivityMultiplier);
      if (sensValue) sensValue.textContent = this.player.sensitivityMultiplier.toFixed(1);
      sens.addEventListener('input', () => {
        this.player.sensitivityMultiplier = Number(sens.value);
        if (sensValue) sensValue.textContent = Number(sens.value).toFixed(1);
        try { localStorage.setItem('parkour-sensitivity', sens.value); } catch { /* ignore */ }
      });
    }
    const quality = document.getElementById('setting-quality') as HTMLSelectElement | null;
    if (quality) {
      quality.value = this.qualitySetting;
      quality.addEventListener('change', () => {
        this.qualitySetting = quality.value as QualitySetting;
        this.autoTierIndex = -1;
        try { localStorage.setItem('parkour-quality', quality.value); } catch { /* ignore */ }
        this.applyQuality();
        this.ui.showToast(`画质：${quality.selectedOptions[0]?.textContent ?? quality.value}`);
      });
    }
    const touch = document.getElementById('setting-touch') as HTMLSelectElement | null;
    if (touch) {
      touch.value = this.touchOverride;
      touch.addEventListener('change', () => {
        this.touchOverride = touch.value as 'auto' | 'on' | 'off';
        try { localStorage.setItem('parkour-touch', touch.value); } catch { /* ignore */ }
      });
    }
    const ghostSel = document.getElementById('setting-ghost') as HTMLSelectElement | null;
    if (ghostSel) {
      ghostSel.value = this.ghostEnabled ? 'on' : 'off';
      ghostSel.addEventListener('change', () => {
        this.ghostEnabled = ghostSel.value === 'on';
        try { localStorage.setItem('parkour-ghost', ghostSel.value); } catch { /* ignore */ }
        if (!this.ghostEnabled && this.ghostAvatar) this.ghostAvatar.visible = false;
      });
    }
    const soundSel = document.getElementById('setting-sound') as HTMLSelectElement | null;
    if (soundSel) {
      soundSel.value = this.sound.enabled ? 'on' : 'off';
      soundSel.addEventListener('change', () => this.sound.setEnabled(soundSel.value === 'on'));
    }
    const itemsSel = document.getElementById('setting-items') as HTMLSelectElement | null;
    if (itemsSel) {
      itemsSel.value = this.itemsEnabled ? 'on' : 'off';
      itemsSel.addEventListener('change', () => {
        this.itemsEnabled = itemsSel.value === 'on';
        try { localStorage.setItem('parkour-items', itemsSel.value); } catch { /* ignore */ }
        if (!this.net.connected || this.net.isHost) this.raceItems = this.itemsEnabled;
        this.updateItemHUD();
        this.ui.showToast(this.itemsEnabled ? '🎁 道具战开' : '🏁 纯竞速（道具关）');
      });
    }
  }

  private get comboMultiplier(): number {
    return Math.min(3, 1 + Math.max(0, this.combo - 1) * 0.5);
  }

  private addScore(base: number, label: string, weak = false): void {
    const gained = Math.round(base * this.comboMultiplier);
    this.points += gained;
    this.ui.scorePopup(`${label} +${gained}`, weak);
    this.syncUI();
  }

  /** Save v2: dual-route bests. Old overall bests migrate into the
   *  safe route so no record is lost; old keys keep being written. */
  private migrateSave(): void {
    try {
      if (localStorage.getItem('parkour-save-version') === '2') return;
      for (let level = 1; level <= 15; level++) {
        const time = Number(localStorage.getItem(`parkour-best-time-${level}`) || 0);
        const score = Number(localStorage.getItem(`parkour-best-score-${level}`) || 0);
        if (time > 0 && !localStorage.getItem(`parkour-route-best-${level}-safe`)) {
          localStorage.setItem(`parkour-route-best-${level}-safe`, String(time));
        }
        if (score > 0 && !localStorage.getItem(`parkour-route-score-${level}-safe`)) {
          localStorage.setItem(`parkour-route-score-${level}-safe`, String(score));
        }
      }
      localStorage.setItem('parkour-save-version', '2');
    } catch { /* storage unavailable */ }
  }

  private get syncEvents(): boolean {
    return this.net.connected; // event sync on every level (step 2 rollout)
  }

  /**
   * Unified target-event application. Idempotent by eventId.
   * Online: host is authoritative. A guest's local hit breaks the
   * target immediately (pre-feedback) but the platform/door only
   * activates on the host's broadcast or state snapshot, so there is
   * no rollback. The guest resends its pending set in every state
   * packet until the host snapshot confirms it.
   */
  private applyEvent(eventId: string, source: 'local' | 'remote',
                     fromPos?: THREE.Vector3): void {
    if (this.triggeredEvents.has(eventId)) return;
    const guestLocal = source === 'local' && this.syncEvents && !this.net.isHost;
    if (guestLocal) {
      this.pendingEvents.add(eventId);
      this.net.send({ type: 'event', raceId: this.lastRaceId, eventId });
      this.ui.showToast('⏳ 已命中，等待房主确认…');
      return;
    }
    this.triggeredEvents.add(eventId);
    this.pendingEvents.delete(eventId);
    this.targets.hideEventTargets(eventId);
    if (eventId.startsWith('gate-')) {
      this.world.activateBridge(Number(eventId.slice(5)));
      this.targets.hideGateTargets(Number(eventId.slice(5)));
      this.sound.bridge();
      this.ui.showToast('🌉 能量桥已升起，冲过去！');
    } else {
      this.world.activateEventPlatforms(eventId);
      if (eventId.endsWith('-lift')) {
        this.sound.eventLift();
        this.ui.showToast('🟠 台阶升起！上高手路线！');
      } else if (eventId.endsWith('-shortcut')) {
        this.sound.eventShortcut();
        this.ui.showToast('🟣 捷径门已打开，冲过去！');
      } else if (eventId.endsWith('-sniper')) {
        this.sound.eventShortcut();
        this.ui.showToast('🟣 狙击门已打开，冲过去！');
      }
    }
    if (fromPos) this.fireEventBeam(fromPos, eventId);
    if (this.syncEvents && (source === 'local' || this.net.isHost)) {
      this.net.send({ type: 'event', raceId: this.lastRaceId, eventId });
    }
  }

  /** Hit feedback beam from the broken target toward its platform/door. */
  private fireEventBeam(from: THREE.Vector3, eventId: string): void {
    const dest = this.world.eventAnchor(eventId);
    if (!dest) return;
    if (this.eventBeam) {
      this.scene.remove(this.eventBeam);
      this.eventBeam.geometry.dispose();
    }
    const geo = new THREE.BufferGeometry().setFromPoints([from, dest]);
    this.eventBeam = new THREE.Line(geo, new THREE.LineBasicMaterial({
      color: eventId.endsWith('-lift') ? 0xff6b2c : eventId.endsWith('-sniper') ? 0x22d3ee : 0xa78bfa,
      transparent: true, opacity: 0.95,
    }));
    this.scene.add(this.eventBeam);
    this.eventBeamT = 0.7;
  }

  private startReloadWithSound(): void {
    if (this.weapon.startReload()) {
      this.sound.reloadStart();
      this.ui.showToast('♻️ 换弹中…');
      this.syncUI();
    }
  }

  private updateLevelButtons(): void {
    const chip = document.getElementById('chapter-chip');
    if (chip) {
      const names = ['', '第 1 章 · 晨光城市', '第 2 章 · 蜜桃黄昏', '第 3 章 · 薄荷森林'];
      chip.textContent = names[this.level <= 5 ? 1 : this.level <= 10 ? 2 : 3];
    }
    document.querySelectorAll('.level-btn').forEach((btn) => {
      const el = btn as HTMLButtonElement;
      const level = Number(el.dataset.level) || 1;
      const name = el.dataset.name || '';
      let best = '';
      try {
        const fmt = (t: number) => t > 0
          ? `${Math.floor(t / 60)}:${(t - Math.floor(t / 60) * 60).toFixed(1).padStart(4, '0')}` : '--';
        const time = Number(localStorage.getItem(`parkour-best-time-${level}`) || 0);
        const rating = Number(localStorage.getItem(`parkour-rating-${level}`) || 0);
        if (time > 0) {
          best = `<span class="best">${'★'.repeat(rating)}${'☆'.repeat(Math.max(0, 3 - rating))} ${fmt(time)}</span>`;
        }
        {
          const safe = Number(localStorage.getItem(`parkour-route-best-${level}-safe`) || 0);
          const pro = Number(localStorage.getItem(`parkour-route-best-${level}-pro`) || 0);
          if (safe > 0 || pro > 0) {
            best += `<span class="best route-best">稳妥 ${fmt(safe)} · 高手 ${fmt(pro)}</span>`;
          }
        }
      } catch { /* storage unavailable */ }
      el.innerHTML = `第 ${level} 关<br><small>${name}</small>${best}`;
    });
  }

  private bindEvents(): void {
    // Audio unlock on ANY gesture (tap/click/key), not just the start
    // button: iPad Safari can leave the context suspended otherwise,
    // which meant zero SFX on device. unlock() no-ops once running.
    const unlockAudio = () => this.sound.unlock();
    window.addEventListener('pointerdown', unlockAudio, true);
    window.addEventListener('touchend', unlockAudio, true);
    window.addEventListener('keydown', unlockAudio, true);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.sound.unlock();
    });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.composer.setSize(window.innerWidth, window.innerHeight);
      this.postfx.resize(window.innerWidth, window.innerHeight,
        this.renderer.getPixelRatio());
    });

    // Input mode follows the input actually used, not whether the device
    // merely supports touch. A touch-capable laptop / iPad with a mouse
    // and keyboard must still get pointer lock, mouse look and mouse fire;
    // a finger tap gets the touch controls.
    this.ui.onStartClick((e) => {
      this.sound.unlock();
      if (this.onlineOverlay) {
        this.closeOnlineOverlay();
        const pt = (e as PointerEvent).pointerType;
        if (pt === 'touch' || this.shouldShowTouch()) {
          this.enterPlayingState(this.shouldShowTouch());
        } else {
          this.requestPointerLockOrTouch();
        }
        return;
      }
      this.notePointerType((e as PointerEvent).pointerType);
      if (this.net.connected && !this.net.isHost && this.state !== 'paused') {
        this.ui.showToast('🐉 等房主点击开始竞速…');
        return;
      }
      if (this.state === 'gameover') {
        this.resetGame();
      }
      if (this.net.connected && this.net.isHost && this.state !== 'paused') {
        const raceId = Date.now();
        this.lastRaceId = raceId;
        const sentAt = performance.now();
        this.raceItems = this.itemsEnabled;
        const sendStart = () => this.net.send({
          type: 'start' as const, level: this.level, raceId,
          daily: this.daily?.date, items: this.itemsEnabled,
          msUntilStart: Math.max(0, 3000 - (performance.now() - sentAt)),
        });
        sendStart();
        // MQTT QoS 0 can drop packets, and a phone guest may be mid-
        // reconnect when the race starts: keep resending until the guest
        // proves it entered the race (its state messages carry raceId),
        // up to ~45s. The guest dedups by raceId, and msUntilStart keeps
        // a late-arriving copy from restarting the countdown late.
        if (this.startResendTimer) clearInterval(this.startResendTimer);
        let resends = 0;
        this.startResendTimer = setInterval(() => {
          resends += 1;
          if (resends > 30 || this.lastRaceId !== raceId) {
            if (this.startResendTimer) clearInterval(this.startResendTimer);
            this.startResendTimer = null;
            return;
          }
          sendStart();
        }, 1500);
        this.beginCountdown();
      } else if (!this.net.connected && this.state !== 'paused') {
        // Single player also gets a proper 3-2-1 start.
        this.beginCountdown();
      }

      const pointerType = (e as PointerEvent).pointerType;
      if (pointerType === 'touch' || this.shouldShowTouch()) {
        this.enterPlayingState(this.shouldShowTouch());
      } else {
        this.requestPointerLockOrTouch();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (locked) {
        this.player.lookGraceUntil = performance.now() + 600;
        if (this.shouldShowTouch()) {
          // Pointer lock engaged on a touch device (synthetic mouse events
          // from a tap can request it): touch controls win, drop the lock.
          this.suppressUnlockPause = true;
          document.exitPointerLock();
          this.enterPlayingState(true);
        } else {
          this.enterPlayingState(false);
        }
      } else if (this.suppressUnlockPause) {
        this.suppressUnlockPause = false;
      } else if (this.state === 'playing' && !this.onlineOverlay) {
        this.pauseGame();
      }
    });

    document.addEventListener('pointerlockerror', () => {
      if (this.state === 'menu' || this.state === 'paused' || this.state === 'gameover') {
        this.enterPlayingState(this.shouldShowTouch());
      }
    });

    window.addEventListener('mousedown', (e) => {
      if (this.mouseInputBlocked()) return; // synthetic mouse events from taps
      if (e.button !== 0 || this.state !== 'playing' || this.onlineOverlay) return;
      // Clicks on UI buttons (pause / fire / jump / reload, menu) are not shots.
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, #menu-overlay, #joystick-zone')) return;

      this.isFiring = true;
      this.tryShoot();

      if (document.pointerLockElement !== this.canvas) {
        // No lock yet: hover-look applies, and try to lock for full mouse look.
        this.mouseLastPos = { x: e.clientX, y: e.clientY };
        this.requestPointerLockOrTouch();
      }
    });

    window.addEventListener('mousemove', (e) => {
      // Hover-look fallback when pointer lock is unavailable (iPad Safari
      // has no Pointer Lock API): moving the mouse turns the view, no
      // button hold needed. Edge-turn in the game loop covers the screen
      // boundary, where the cursor can travel no further.
      if (this.state !== 'playing') return;
      if (this.touchMode && performance.now() - this.genuineMouseAt >= 1500) return;
      if (document.pointerLockElement === this.canvas) return;
      const last = this.mouseLastPos;
      this.mouseLastPos = { x: e.clientX, y: e.clientY };
      if (!last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      if (Math.abs(dx) > 240 || Math.abs(dy) > 240) return;
      this.player.applyLookDelta(dx, dy, 1.6);
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.isFiring = false;
      }
    });

    window.addEventListener('blur', () => {
      this.isFiring = false;
      this.setAiming(false);
      this.mouseLastPos = null;
    });
    window.addEventListener('contextmenu', (e) => {
      if (this.state === 'playing') e.preventDefault();
    });
    // Toggle aim (ADS / sniper scope): right-click once to aim, again to
    // cancel. Hold-to-aim broke firing on iPad Safari, where holding the
    // right button swallows the left-button mousedown.
    window.addEventListener('mousedown', (e) => {
      if (e.button === 2 && this.state === 'playing' && !this.onlineOverlay && !this.mouseInputBlocked()) {
        this.toggleAim();
      }
    });

    // Fullscreen toggle: menu button (also reachable from pause) or F key.
    const btnFullscreen = document.getElementById(
      'btn-fullscreen'
    ) as HTMLButtonElement | null;
    if (btnFullscreen) {
      if (!document.fullscreenEnabled) {
        // e.g. iPhone Safari has no element fullscreen; don't show a dead button.
        btnFullscreen.style.display = 'none';
      } else {
        btnFullscreen.addEventListener('click', () => {
          btnFullscreen.blur();
          this.toggleFullscreen();
        });
        document.addEventListener('fullscreenchange', () => {
          this.syncFullscreenLabel();
        });
      }
    }
    document.querySelectorAll('.level-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        (btn as HTMLButtonElement).blur();
        this.sound.unlock();
        if (this.onlineOverlay) { this.ui.showToast('🏁 联机对局中，不能切关'); return; }
        const level = Number((btn as HTMLElement).dataset.level) || 1;
        // Mid-run level switch resets progress: require a second tap.
        if (this.state === 'paused' && level !== this.level && this.pendingLevel !== level) {
          this.pendingLevel = level;
          this.pendingLevelTimer = 3;
          document.querySelectorAll('.level-btn').forEach((b) =>
            b.classList.toggle('armed', b === btn));
          this.ui.showToast(`⚠️ 再点一次确认切换到第 ${level} 关（本关进度将重置）`);
          return;
        }
        this.pendingLevel = 0;
        document.querySelectorAll('.level-btn').forEach((b) => b.classList.remove('armed'));
        this.loadLevel(level);
      });
    });
    const restartBtn = document.getElementById('btn-restart') as HTMLButtonElement | null;
    restartBtn?.addEventListener('click', () => {
      restartBtn.blur();
      if (this.onlineOverlay) { this.ui.showToast('🏁 联机对局中，不能重开'); return; }
      if (!this.restartArmed) {
        this.restartArmed = true;
        restartBtn.textContent = '⚠️ 再点一次确认重新开始（进度重置）';
        restartBtn.classList.add('confirm');
        window.setTimeout(() => {
          this.restartArmed = false;
          restartBtn.textContent = '↻ 重新开始本关';
          restartBtn.classList.remove('confirm');
        }, 3000);
        return;
      }
      this.restartArmed = false;
      restartBtn.textContent = '↻ 重新开始本关';
      restartBtn.classList.remove('confirm');
      this.loadLevel(this.level, this.daily?.date ?? null);
    });
    document.querySelectorAll('.weapon-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        (btn as HTMLButtonElement).blur();
        this.switchWeapon(Number((btn as HTMLElement).dataset.weapon) || 0);
      });
    });
    const nextBtn = document.getElementById('btn-next-level');
    nextBtn?.addEventListener('click', () => {
      (nextBtn as HTMLButtonElement).blur();
      if (this.level < 15) {
        this.loadLevel(this.level + 1);
        // Jump straight into the next level, no extra start click.
        if (!this.net.connected || this.net.isHost) {
          (document.getElementById('start-btn') as HTMLButtonElement | null)?.click();
        }
      }
    });
    let lastWheelSwitch = 0;
    window.addEventListener('wheel', (e) => {
      if (this.state !== 'playing') return;
      const now = performance.now();
      if (now - lastWheelSwitch < 160 || Math.abs(e.deltaY) < 4) return;
      lastWheelSwitch = now;
      this.switchWeapon(this.weapon.currentIndex + (e.deltaY > 0 ? 1 : -1));
    }, { passive: true });
    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (this.state === 'playing' && !this.onlineOverlay && !e.repeat) {
        const digit = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(e.code);
        if (digit >= 0) this.switchWeapon(digit);
        if (e.code === 'KeyQ') this.switchWeapon(this.weapon.currentIndex + 1);
        if (e.code === 'KeyE') this.tryGrapple();
        if (e.code === 'KeyV') this.tryPush();
        if (e.code === 'KeyG') this.useItem();
      }
      if (e.code === 'KeyF' && !e.repeat) {
        this.toggleFullscreen();
      }
      if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat &&
          this.state === 'playing' && this.onlineOverlay) {
        (document.getElementById('start-btn') as HTMLButtonElement | null)?.click();
        return;
      }
      if (e.code === 'KeyP' && !e.repeat && this.state === 'playing') {
        if (document.pointerLockElement) document.exitPointerLock();
        this.pauseGame();
      }
      if (e.code === 'Escape' && !e.repeat &&
          this.state === 'playing' && document.pointerLockElement !== this.canvas) {
        this.pauseGame();
      }
    });

    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (this.state !== 'playing' || this.onlineOverlay) return;
      if (e.code === 'Space') {
        // Fire the jump on keydown itself so a quick tap between frames
        // is not lost, and never let Space re-click a menu button.
        e.preventDefault();
        if (!e.repeat) {
          this.player.triggerJump();
        }
      }
      if (e.code === 'KeyT' && !e.repeat) {
        this.respawnAtCheckpoint(false);
      }
      if (e.code === 'KeyR') this.startReloadWithSound();
    });
  }

  private syncFullscreenLabel(): void {
    const btn = document.getElementById('btn-fullscreen');
    if (btn) {
      btn.textContent = document.fullscreenElement
        ? '⛶ 退出全屏'
        : '⛶ 全屏游玩';
    }
  }

  private toggleFullscreen(): void {
    if (document.fullscreenElement) {
      document
        .exitFullscreen()
        .then(() => this.syncFullscreenLabel())
        .catch(() => undefined);
      return;
    }
    const root = document.documentElement;
    if (typeof root.requestFullscreen !== 'function') return;
    root
      .requestFullscreen()
      .then(() => {
        this.syncFullscreenLabel();
        // On phones, fullscreen + landscape is the intended play posture.
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (o: string) => Promise<void>;
        };
        orientation.lock?.('landscape').catch(() => undefined);
      })
      .catch(() => undefined);
  }

  private requestPointerLockOrTouch(): void {
    if (this.shouldShowTouch()) {
      if (this.state === 'menu' || this.state === 'paused' || this.state === 'gameover') {
        this.enterPlayingState(true);
      }
      return;
    }
    if (typeof this.canvas.requestPointerLock !== 'function') {
      if (this.state === 'menu' || this.state === 'paused' || this.state === 'gameover') {
        this.enterPlayingState(this.shouldShowTouch());
      }
      return;
    }
    try {
      const maybePromise = this.canvas.requestPointerLock() as unknown as
        | Promise<void>
        | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          if (this.state === 'menu' || this.state === 'paused' || this.state === 'gameover') {
            this.enterPlayingState(this.shouldShowTouch());
          }
        });
      }
      // Some browsers neither resolve nor error visibly; do not leave the
      // player stuck on the menu if the lock never engages.
      window.setTimeout(() => {
        if (
          (this.state === 'menu' || this.state === 'paused') &&
          document.pointerLockElement !== this.canvas
        ) {
          this.enterPlayingState(this.shouldShowTouch());
        }
      }, 350);
    } catch {
      if (this.state === 'menu' || this.state === 'paused' || this.state === 'gameover') {
        this.enterPlayingState(this.shouldShowTouch());
      }
    }
  }

  // Track the input actually used. A real touch latches touch mode;
  // mouse events synthesized from a tap (or a click whose pointerType
  // is empty) must never overwrite it. A genuine mouse can still take
  // over later, once it is clearly not a tap echo.
  private notePointerType(pt: string | undefined): void {
    if (pt === 'touch') {
      this.lastTouchAt = performance.now();
      this.lastPointerType = 'touch';
    } else if (pt === 'mouse' || pt === 'pen') {
      if (performance.now() - this.lastTouchAt < 1500) return;
      this.lastPointerType = 'mouse';
    }
    // Empty/unknown pointerType: keep whatever we knew.
  }

  // A genuine mouse (pointerdown/pointermove with pointerType mouse/pen;
  // tap-synthesized compat events never produce those) takes over input
  // mode. Without this, an iPad with keyboard+mouse is classified touch
  // (coarse primary pointer) and its real mouse fire/aim/hover all get
  // swallowed by the synthetic-event guard.
  private noteGenuineMouse(): void {
    this.genuineMouseAt = performance.now();
    this.lastPointerType = 'mouse';
    if (this.state === 'playing' && this.touchMode && this.touchOverride !== 'on') {
      this.touchMode = false;
      this.touchControls.hide();
    }
  }

  // Block only tap echoes: in touch mode, a mousedown shortly after a
  // real touch with no genuine mouse activity around it. A real mouse
  // click (genuine pointerdown just before, or no recent touch at all)
  // always fires/aims.
  private mouseInputBlocked(): boolean {
    if (!this.touchMode) return false;
    const now = performance.now();
    return now - this.lastTouchAt < 1500 && now - this.genuineMouseAt >= 1500;
  }

  private shouldShowTouch(): boolean {
    if (this.touchOverride === 'on') return true;
    if (this.touchOverride === 'off') return false;
    if (this.lastPointerType === 'touch') return true;
    if (this.lastPointerType === 'mouse' && this.genuineMouseAt > 0) return false;
    // Phone/tablet without any fine pointer (mouse): always show buttons,
    // even if we never saw a touch pointerdown (e.g. guest joined and
    // the host started before they tapped anything else). any-pointer,
    // not pointer: an iPad's primary pointer stays coarse even with a
    // mouse attached.
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const anyFine = window.matchMedia('(any-pointer: fine)').matches;
    return coarse && !anyFine;
  }

  private enterPlayingState(showTouch: boolean): void {
    this.state = 'playing';
    this.player.clearInputs();
    // Fresh start: always face down the course, whatever synthetic mouse
    // movement pointer-lock produced while clicking the start button.
    if (this.countdown > 0 && this.elapsed === 0) {
      this.player.teleport(this.world.startPos, this.world.startYaw);
    }
    this.touchMode = showTouch;
    this.mouseLastPos = null;
    // Hide the OS cursor while playing even when pointer lock could not
    // engage (drag-look fallback); the crosshair is the aim point.
    document.body.classList.add('playing');
    this.setCursorHidden(true);
    this.ui.hideMenu();
    if (showTouch) {
      this.touchControls.show();
    } else {
      this.touchControls.hide();
    }
  }

  private setCursorHidden(hidden: boolean): void {
    const cursor = hidden ? 'none' : '';
    document.documentElement.style.cursor = cursor;
    document.body.style.cursor = cursor;
    this.canvas.style.cursor = cursor;
  }

  private pauseGame(): void {
    this.isFiring = false;
    this.setAiming(false);
    document.body.classList.remove('scoped');
    this.mouseLastPos = null;
    this.player.clearInputs();
    this.touchControls.hide();
    if (this.state !== 'playing') return;
    if (this.net.connected && !this.raceEnded) {
      // Online: never freeze the race. Show the menu as an overlay while
      // state stays 'playing', so elapsed/finish countdown keep ticking.
      this.onlineOverlay = true;
      document.body.classList.remove('playing');
      this.setCursorHidden(false);
      if (document.pointerLockElement) document.exitPointerLock();
      this.ui.showMenu('paused');
      this.ui.setMenuText('联机中，计时继续',
        '对方还在跑，计时不会暂停。点下方按钮回到比赛；对局中不能重开或切关。',
        '回到比赛');
      this.setRaceButtonsEnabled(false);
      return;
    }
    this.state = 'paused';
    document.body.classList.remove('playing');
    this.setCursorHidden(false);
    this.ui.showMenu('paused');
  }

  private setAiming(value: boolean): void {
    // Knife has no ADS; aiming never sticks on it.
    this.aiming = value && !this.weapon.isKnife;
    this.touchControls.setAimActive(this.aiming);
    // Sync scope overlay + gun visibility now, not next frame: the loop
    // stops updating aim while paused/in menus.
    const scoped = this.aiming && this.weapon.spec.id === 'sniper';
    this.weapon.aiming = this.aiming;
    this.weapon.scoped = scoped;
    this.weapon.refreshModelVisibility();
    document.body.classList.toggle('scoped', scoped);
  }

  private toggleAim(): void {
    this.setAiming(!this.aiming);
  }

  private closeOnlineOverlay(): void {
    this.onlineOverlay = false;
    this.setRaceButtonsEnabled(true);
  }

  private setRaceButtonsEnabled(enabled: boolean): void {
    document.querySelectorAll<HTMLButtonElement>('.level-btn, #btn-restart')
      .forEach((b) => { b.disabled = !enabled; b.classList.toggle('race-locked', !enabled); });
  }

  /** Guest entering a race (start packet, or self-heal from state/push). */
  private enterRace(level: number, raceId: number, countdownSeconds: number,
                    dailyDate: string | null = null,
                    items?: boolean): void {
    try {
      this.closeOnlineOverlay();
      if (level !== this.level || (this.daily?.date ?? null) !== dailyDate) {
        this.loadLevel(level, dailyDate);
      }
      // Host's item-battle setting governs the race.
      if (items !== undefined) this.raceItems = items;
      this.resetGame();
      this.beginCountdown(countdownSeconds);
      this.enterPlayingState(this.shouldShowTouch());
      if (raceId) this.lastRaceId = raceId;
    } catch (err) {
      // Leave lastRaceId unmarked so the host's next resend retries.
      console.error('enterRace failed, will retry on resend', err);
    }
  }

  private beginCountdown(seconds = 3): void {
    this.countdown = Math.min(3, Math.max(0, seconds));
    this.lastCountdownShown = -1;
    this.peerFinishTime = null;
    this.finishCountdown = 0;
    this.lastFinishShown = -1;
    this.raceEnded = false;
  }

  private startFinishCountdown(seconds = 10): void {
    if (this.finishCountdown > 0 || this.raceEnded) return;
    this.finishCountdown = Math.min(10, Math.max(0.1, seconds));
    this.lastFinishShown = -1;
  }

  private setupOnline(): void {
    const statusEl = document.getElementById('online-status')!;
    const nameInput = document.getElementById('player-name') as HTMLInputElement;
    const codeInput = document.getElementById('room-code-input') as HTMLInputElement;
    const myName = () => (nameInput.value.trim() || '奶龙').slice(0, 8);

    this.net.onStatus = (status, detail) => {
      if (status === 'waiting') {
        statusEl.innerHTML =
          `把房间码发给朋友：<span class="room-code">${this.net.roomCode}</span><br>等待加入…`;
      } else {
        statusEl.textContent = detail;
      }
    };
    this.net.onConnected = () => {
      if (!this.remoteAvatar) {
        this.remoteAvatar = buildCharacter((this.net.peerCharacter as CharacterId) || 'zaizai');
        this.remoteAvatar.add(buildShieldBubble());
        this.remoteAvatar.userData.character = this.net.peerCharacter;
        setHeldWeapon(this.remoteAvatar, this.remoteWeapon);
        setCosmetic(this.remoteAvatar, this.net.peerCosmetic);
        this.remoteAvatar.position.copy(this.remoteTarget);
        this.scene.add(this.remoteAvatar);
      }
      this.ui.showToast('🐉 对方已加入！房主选关后点开始竞速');
      statusEl.textContent = this.net.isHost
        ? '朋友已加入！选好关卡，点「开始跑酷」开赛'
        : '已加入房间，等房主开始…';
    };
    this.net.onMessage = (msg) => {
      if (msg.type === 'hello') {
        statusEl.textContent = `🐉 ${msg.name} 已加入！` +
          (this.net.isHost ? '选关后点开始竞速' : '等房主开始…');
        if (this.remoteAvatar && this.remoteAvatar.userData.character !== this.net.peerCharacter) {
          const pos = this.remoteAvatar.position.clone();
          this.scene.remove(this.remoteAvatar);
          this.remoteAvatar = buildCharacter(this.net.peerCharacter as CharacterId);
          this.remoteAvatar.add(buildShieldBubble());
          this.remoteAvatar.userData.character = this.net.peerCharacter;
          this.remoteAvatar.position.copy(pos);
          this.scene.add(this.remoteAvatar);
        }
        if (this.remoteAvatar) {
          setHeldWeapon(this.remoteAvatar, this.remoteWeapon);
          setCosmetic(this.remoteAvatar, msg.cosmetic ?? this.net.peerCosmetic);
        }
        if (this.remoteAvatar &&
            this.remoteAvatar.userData.nameLabelText !== msg.name) {
          const old = this.remoteAvatar.getObjectByName('name-label');
          if (old) this.remoteAvatar.remove(old);
          const label = buildNameSprite(msg.name, this.net.isHost ? '#c4b5fd' : '#ffb37a');
          label.name = 'name-label';
          this.remoteAvatar.userData.nameLabelText = msg.name;
          this.remoteAvatar.add(label);
        }
      } else if (msg.type === 'state') {
        this.remoteTarget.set(msg.x, msg.y, msg.z);
        this.remoteYaw = msg.yaw;
        // Held weapon + aim/fire pose. Older builds send none of these:
        // keep the rifle default instead of crashing or hiding the gun.
        const weapon = msg.weapon ?? 'rifle';
        if (weapon !== this.remoteWeapon) {
          this.remoteWeapon = weapon;
          if (this.remoteAvatar) {
            this.remoteWeapon = setHeldWeapon(this.remoteAvatar, weapon);
          }
        }
        this.remoteAiming = !!msg.aim;
        this.remoteFiring = !!msg.fire;
        // Reload progress + knife swings. Older builds send neither:
        // absent reload = not reloading, absent swing = no slash anim.
        this.remoteReload = typeof msg.reload === 'number' ? msg.reload : -1;
        if (typeof msg.swing === 'number') {
          if (msg.swing > this.remoteSwingSeen) {
            // Align to the sender's swing phase so latency doesn't
            // restart the slash from zero on this screen.
            const phase = typeof msg.swingT === 'number' && msg.swingT >= 0
              ? Math.min(1, msg.swingT) : 0;
            this.remoteSwingTimer = 0.32 * (1 - phase);
          }
          this.remoteSwingSeen = msg.swing;
        }
        // Item-use pose: align to sender phase (throw vs activate).
        if (typeof msg.itemUse === 'number') {
          if (msg.itemUse > this.remoteItemUseSeen) {
            const phase = typeof msg.itemUseT === 'number' && msg.itemUseT >= 0
              ? Math.min(1, msg.itemUseT) : 0;
            this.remoteItemUseTimer = 0.55 * (1 - phase);
            this.remoteItemUseKind = (msg.itemUseKind as ItemId) ?? null;
            this.showRemoteItemIcon(this.remoteItemUseKind);
          }
          this.remoteItemUseSeen = msg.itemUse;
        }
        // Host: guest state carrying our raceId proves it entered the
        // race, so stop resending start.
        if (this.net.isHost && msg.raceId && msg.raceId === this.lastRaceId &&
            this.startResendTimer) {
          clearInterval(this.startResendTimer);
          this.startResendTimer = null;
        }
        // Guest self-heal: host state messages only flow while the host
        // is racing. If ours still shows the menu, the start packet was
        // lost (or its handling failed) — enter the race from here
        // instead of staying stuck on the menu UI forever.
        if (!this.net.isHost && msg.raceId &&
            (this.state === 'menu' || this.state === 'paused') &&
            !this.raceEnded && !this.finished) {
          this.enterRace(msg.level, msg.raceId,
            Math.max(0, msg.countdown ?? 0), msg.daily ?? null,
            msg.item ? true : undefined);
        }
        // Event snapshot reconcile (host authoritative set for the
        // guest; guest pending set as requests for the host). Runs
        // after any self-heal reset so late joiners/reconnects land
        // on the same platform/door state.
        if (msg.events && msg.level === this.level &&
            msg.raceId === this.lastRaceId && this.state !== 'menu') {
          for (const eventId of msg.events) this.applyEvent(eventId, 'remote');
        }
        // Item snapshot reconcile (held/fx display; host boxes/bananas
        // authoritative — reconnects land on the same item state).
        if (msg.item && msg.level === this.level &&
            msg.raceId === this.lastRaceId && this.state !== 'menu') {
          this.reconcileItemSnapshot(msg.item);
        }
      } else if (msg.type === 'item') {
        if (msg.raceId === this.lastRaceId && this.state !== 'menu') {
          this.handleItemMessage(msg);
        }
      } else if (msg.type === 'event') {
        if (msg.raceId === this.lastRaceId && this.state !== 'menu') {
          this.applyEvent(msg.eventId, 'remote');
        }
      } else if (msg.type === 'level') {
        // Ignore level changes mid-race, including under the pause overlay.
        if (!this.net.isHost &&
            (msg.level !== this.level ||
             (this.daily?.date ?? null) !== (msg.daily ?? null)) &&
            this.state !== 'playing' && this.state !== 'paused') {
          this.loadLevel(msg.level, msg.daily ?? null);
          if (msg.items !== undefined) {
            this.raceItems = msg.items;
            this.resetGame();
          }
        }
      } else if (msg.type === 'start') {
        // Dedup only a race we actually entered: marking lastRaceId
        // before processing meant one failed attempt (level load error
        // on a phone) made every resend get ignored, menu forever.
        if (msg.raceId && msg.raceId === this.lastRaceId &&
            (this.state === 'playing' || this.state === 'gameover' ||
             this.finished)) return;
        this.enterRace(msg.level, msg.raceId ?? 0,
          msg.msUntilStart !== undefined ? msg.msUntilStart / 1000 : 3,
          msg.daily ?? null, msg.items);
      } else if (msg.type === 'push') {
        // A push means the race is on; if we are somehow still in the
        // menu (lost start), enter first so the shove lands.
        if ((this.state === 'menu' || this.state === 'paused') &&
            !this.net.isHost && !this.raceEnded && !this.finished) {
          this.enterRace(this.level, this.lastRaceId, 0, this.daily?.date ?? null);
        }
        if (this.state === 'playing' && this.countdown <= 0) {
          if (this.raceItems && this.shieldTimer > 0) {
            this.shieldTimer = 0;
            this.sound.shieldBreak();
            this.ui.showToast('🛡️ 护盾挡住了推挤！');
            this.net.send({ type: 'item', raceId: this.lastRaceId,
              id: this.itemMsgId(), action: 'blocked', item: 'shield',
              from: this.net.isHost ? 'host' : 'guest' });
          } else {
            this.player.applyPush(msg.dx, msg.dz, msg.power);
            this.ui.showToast('🫸 被对方推了！');
          }
        }
      } else if (msg.type === 'finish') {
        if (this.peerFinishTime !== null) return; // repeated packet
        this.peerFinishTime = msg.time;
        if (this.finished) {
          this.endRace(); // both finished
        } else if (this.state === 'playing') {
          this.startFinishCountdown(
            msg.msUntilEnd !== undefined ? msg.msUntilEnd / 1000 : 10);
          this.ui.showToast(`🐉 对方已冲线（${msg.time.toFixed(1)}秒）！10 秒内冲线！`);
        }
      }
    };

    document.querySelectorAll('.character-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        (btn as HTMLButtonElement).blur();
        this.net.myCharacter = (btn as HTMLElement).dataset.character || 'zaizai';
        // Default nickname follows the cat, so a kiki model never
        // shows up under a 崽崽 nameplate (custom names are kept).
        if (['崽崽', 'kiki'].includes(nameInput.value.trim())) {
          nameInput.value = this.net.myCharacter === 'kiki' ? 'kiki' : '崽崽';
        }
        this.rebuildGhostAvatar();
        document.querySelectorAll('.character-btn').forEach((b) =>
          b.classList.toggle('active', b === btn));
        if (this.net.connected) {
          this.net.send({ type: 'hello', name: myName(),
            character: this.net.myCharacter, cosmetic: this.net.myCosmetic });
        }
      });
    });
    this.setupCosmeticButtons(myName);
    document.getElementById('btn-create-room')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.net.createRoom(myName());
    });
    document.getElementById('btn-join-room')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      const code = codeInput.value.trim();
      if (code.length < 4) {
        statusEl.textContent = '请输入朋友给你的房间码';
        return;
      }
      this.net.joinRoom(code, myName());
    });
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        this.noteGenuineMouse();
      } else {
        this.notePointerType(e.pointerType);
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        this.noteGenuineMouse();
      }
    });
    window.addEventListener('touchstart', () => {
      this.notePointerType('touch');
    }, { passive: true, capture: true });
  }

  private updateRemoteAvatar(dt: number): void {
    document.body.classList.toggle('online', this.net.connected);
    if (!this.remoteAvatar) return;
    this.remoteAvatar.visible = this.net.connected;
    if (!this.net.connected) return;
    const pos = this.remoteAvatar.position;
    const dist = pos.distanceTo(this.remoteTarget);
    if (dist > 8) pos.copy(this.remoteTarget);
    else pos.lerp(this.remoteTarget, Math.min(1, dt * 10));
    let yawDiff = this.remoteYaw - this.remoteAvatar.rotation.y;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.remoteAvatar.rotation.y += yawDiff * Math.min(1, dt * 10);

    // Cat pose state machine (kiki spec, core states): idle / run /
    // sprint+trail / jump / fall / land / shove-stagger, derived from
    // synced position (no extra protocol fields).
    const vel = pos.clone().sub(this.remotePrevPos).divideScalar(Math.max(dt, 0.001));
    this.remotePrevPos.copy(pos);
    const hSpeed = Math.hypot(vel.x, vel.z);
    const airborne = Math.abs(vel.y) > 1.2;
    if (this.remoteWasAirborne && !airborne && hSpeed < 12) this.remoteLandTimer = 0.26;
    this.remoteWasAirborne = airborne;
    if (this.remoteLandTimer > 0) this.remoteLandTimer -= dt;
    const sprinting = hSpeed > 7 && !airborne;
    const cycle = Math.min(0.55, Math.max(0.3, 0.42 * 5.5 / Math.max(hSpeed, 0.1)));
    this.avatarAnimTime += dt * (hSpeed > 0.4 ? (Math.PI * 2) / cycle : 2.5);
    const t = this.avatarAnimTime;
    const body = this.remoteAvatar.children[0];
    if (this.remotePushTilt > 0) this.remotePushTilt = Math.max(0, this.remotePushTilt - dt * 2.2);
    const landK = this.remoteLandTimer > 0
      ? Math.sin((this.remoteLandTimer / 0.26) * Math.PI) : 0;
    if (body) {
      const bob = airborne ? 0 : Math.abs(Math.sin(t)) * (sprinting ? 0.05 : 0.04);
      body.position.y = bob - landK * 0.04;
      body.scale.y = 1 - landK * 0.09;
      // Forward lean: run 8deg, sprint 14deg, fall up to 16deg.
      const lean = airborne ? (vel.y > 0 ? 0.12 : 0.28)
        : sprinting ? 0.24 : hSpeed > 0.4 ? 0.14 : 0;
      body.rotation.x = -lean - this.remotePushTilt * 0.55;
      body.rotation.z = this.remotePushTilt * 0.35;
      // Static AI model has no limbs to swing: whole-body waddle
      // roll + extra hop sells the run instead.
      if (this.remoteAvatar.userData.aiModel && !airborne && hSpeed > 0.4) {
        body.rotation.z += Math.sin(t) * (sprinting ? 0.09 : 0.07);
        body.position.y += Math.abs(Math.cos(t)) * 0.03;
      }
    }
    for (const [name, phase] of [['arm-l', 0], ['arm-r', Math.PI]] as const) {
      const arm = this.remoteAvatar.getObjectByName(name);
      if (!arm) continue;
      arm.rotation.z = 0;
      arm.rotation.x = airborne
        ? (vel.y > 0 ? -2.4 : -0.9 + Math.sin(t * 2 + phase) * 0.5)
        : Math.sin(t + phase) * (sprinting ? 0.95 : 0.7);
    }
    // Legs swing opposite the same-side arm; knees flex on the
    // swing-through, tuck in the air, crouch on landing.
    for (const [legName, kneeName, phase] of
        [['leg-l', 'knee-l', 0], ['leg-r', 'knee-r', Math.PI]] as const) {
      const leg = this.remoteAvatar.getObjectByName(legName);
      const knee = this.remoteAvatar.getObjectByName(kneeName);
      if (!leg) continue;
      if (airborne) {
        leg.rotation.x = vel.y > 0 ? 0.55 : -0.35 + Math.sin(t * 2 + phase) * 0.25;
        if (knee) knee.rotation.x = vel.y > 0 ? -0.85 : -0.45;
      } else {
        const swing = Math.sin(t + phase);
        leg.rotation.x = -swing * (sprinting ? 0.85 : 0.62) + landK * 0.3;
        if (knee) knee.rotation.x =
          -Math.max(0, -Math.cos(t + phase)) * 0.75 - landK * 0.55;
      }
    }
    const tail = this.remoteAvatar.getObjectByName('tail');
    if (tail) {
      const wag = sprinting ? 0.2 : airborne ? 0.5 : 0.36;
      tail.rotation.y = Math.sin(t * 0.9) * wag;
      tail.rotation.x = airborne ? -0.2 : -0.55;
      // Wave travels down the segmented tail.
      for (let i = 2; i <= 4; i++) {
        const seg = this.remoteAvatar.getObjectByName(`tail-${i}`);
        if (seg) seg.rotation.y = Math.sin(t * 0.9 - i * 0.55) * wag * 0.55;
      }
    }
    for (const name of ['ear-l', 'ear-r']) {
      const ear = this.remoteAvatar.getObjectByName(name);
      if (ear) ear.rotation.x = Math.min(0.73, hSpeed * 0.045) +
        (airborne && vel.y <= 0 ? 0.3 : 0);
    }
    const trail = this.remoteAvatar.getObjectByName('sprint-trail');
    if (trail) trail.visible = sprinting;
    // Item-use pose by kind: throw (banana/smoke) = right paw winds
    // back then flings forward; activate (buffs) = both paws raised;
    // shield = paws crossed in front. Icon pops above the head.
    if (this.remoteItemUseTimer > 0) {
      this.remoteItemUseTimer = Math.max(0, this.remoteItemUseTimer - dt);
      const phase = 1 - this.remoteItemUseTimer / 0.55;
      const arc = Math.sin(phase * Math.PI);
      const kind = this.remoteItemUseKind;
      const armR = this.remoteAvatar.getObjectByName('arm-r');
      const armL = this.remoteAvatar.getObjectByName('arm-l');
      if (kind === 'banana' || kind === 'smoke') {
        if (armR) armR.rotation.x = phase < 0.4
          ? -0.4 - (phase / 0.4) * 1.9 // wind back overhead
          : -2.3 + ((phase - 0.4) / 0.6) * 2.6; // fling forward
        if (armL) armL.rotation.x = arc * 0.6;
      } else if (kind === 'shield') {
        if (armR) { armR.rotation.x = -1.2 * arc; armR.rotation.z = -0.7 * arc; }
        if (armL) { armL.rotation.x = -1.2 * arc; armL.rotation.z = 0.7 * arc; }
      } else {
        if (armR) armR.rotation.x = -2.6 * arc;
        if (armL) armL.rotation.x = -2.6 * arc;
      }
      if (body) body.position.y += arc * 0.07;
      if (this.remoteItemIcon) {
        this.remoteItemIcon.visible = true;
        const s = 0.55 + arc * 0.35;
        this.remoteItemIcon.scale.set(s, s, 1);
        this.remoteItemIcon.position.y = 2.05 + arc * 0.3;
        (this.remoteItemIcon.material as THREE.SpriteMaterial).opacity =
          Math.min(1, arc * 2.2);
      }
    } else if (this.remoteItemIcon) {
      this.remoteItemIcon.visible = false;
    }
    // Held weapon: bob with the body, raise to eye level when aiming,
    // muzzle flash flickers while the peer holds the trigger.
    // Reload: gun dips + cants (sin over the synced progress, so the
    // duration matches the weapon) and the left paw reaches to the mag.
    // Knife swing: 0.32s slash arc across the body with a trail.
    const mount = this.remoteAvatar.getObjectByName('held-weapon');
    const reloadK = this.remoteReload >= 0
      ? Math.sin(Math.min(1, this.remoteReload) * Math.PI) : 0;
    let swingArc = 0;
    if (this.remoteSwingTimer > 0) {
      this.remoteSwingTimer = Math.max(0, this.remoteSwingTimer - dt);
      swingArc = Math.sin((1 - this.remoteSwingTimer / 0.32) * Math.PI);
    }
    if (mount) {
      // AI cat is wider with paws lower: hip mount sits by its paw.
      const ai = !!this.remoteAvatar.userData.aiModel;
      const target = this.remoteAiming
        ? new THREE.Vector3(ai ? 0.22 : 0.24, ai ? 1.18 : 1.24, ai ? -0.42 : -0.38)
        : new THREE.Vector3(ai ? 0.36 : 0.38,
            (ai ? 0.7 : 0.72) + (body ? body.position.y : 0), ai ? -0.48 : -0.44);
      target.y -= reloadK * 0.2;
      target.x -= reloadK * 0.08 + swingArc * 0.38;
      target.y += swingArc * 0.12;
      target.z -= swingArc * 0.18;
      // Swing snaps (no lerp lag), everything else eases.
      if (swingArc > 0) mount.position.copy(target);
      else mount.position.lerp(target, Math.min(1, dt * 12));
      mount.rotation.set(
        (this.remoteAiming ? 0.04 : -0.05) - reloadK * 0.55 - swingArc * 0.3,
        -0.12 + swingArc * 0.8,
        reloadK * 0.4 - swingArc * 1.6);
    }
    setKnifeTrail(this.remoteAvatar, this.remoteWeapon === 'knife' ? swingArc : 0);
    if (this.remoteAiming || swingArc > 0) {
      const arm = this.remoteAvatar.getObjectByName('arm-r');
      if (arm) arm.rotation.x = swingArc > 0 ? -1.1 - swingArc * 0.7 : -1.3;
    }
    if (reloadK > 0.05) {
      const armL = this.remoteAvatar.getObjectByName('arm-l');
      if (armL) armL.rotation.x = -0.95 * reloadK;
    }
    this.remoteFlashTimer -= dt;
    if (this.remoteFiring && this.remoteFlashTimer <= 0) {
      this.remoteFlashTimer = 0.09;
      setHeldFlash(this.remoteAvatar, true);
    } else if (this.remoteFlashTimer <= 0.045) {
      setHeldFlash(this.remoteAvatar, false);
    }
  }

  /** Cumulative level-rating stars (cosmetic unlock currency, max 45). */
  private totalStars(): number {
    let total = 0;
    try {
      for (let level = 1; level <= 15; level++) {
        total += Number(localStorage.getItem(`parkour-rating-${level}`) || 0);
      }
    } catch { /* storage unavailable */ }
    return total;
  }

  private setupCosmeticButtons(myName: () => string): void {
    document.querySelectorAll('.cosmetic-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        (btn as HTMLButtonElement).blur();
        const id = (btn as HTMLElement).dataset.cosmetic as CosmeticId;
        const spec = COSMETICS.find((c) => c.id === id);
        if (!spec) return;
        if (this.totalStars() < spec.stars) {
          this.ui.showToast(`🔒 ${spec.label} 需要累计 ⭐${spec.stars}（当前 ⭐${this.totalStars()}）`);
          return;
        }
        this.net.myCosmetic = id;
        try { localStorage.setItem('parkour-cosmetic', id); } catch { /* ignore */ }
        this.updateCosmeticButtons();
        this.rebuildGhostAvatar();
        if (this.net.connected) {
          this.net.send({ type: 'hello', name: myName(),
            character: this.net.myCharacter, cosmetic: id });
        }
      });
    });
    this.updateCosmeticButtons();
  }

  private updateCosmeticButtons(): void {
    const stars = this.totalStars();
    const label = document.getElementById('cosmetic-stars');
    if (label) label.textContent = `⭐${stars}`;
    document.querySelectorAll('.cosmetic-btn').forEach((btn) => {
      const el = btn as HTMLElement;
      const spec = COSMETICS.find((c) => c.id === el.dataset.cosmetic);
      if (!spec) return;
      const locked = stars < spec.stars;
      el.classList.toggle('locked', locked);
      el.classList.toggle('active', this.net.myCosmetic === spec.id);
      el.textContent = locked ? `🔒 ${spec.label} ⭐${spec.stars}` : spec.label;
    });
  }

  // ---- Ghost replay: record my best single-player run per level ----
  private loadGhost(level: number): void {
    this.ghostData = null;
    try {
      const raw = localStorage.getItem(`parkour-ghost-${level}`);
      if (raw) {
        const data = JSON.parse(raw) as { time: number; samples: number[][] };
        if (data && data.samples?.length > 1 && data.time > 0) this.ghostData = data;
      }
    } catch { /* corrupt ghost: ignore */ }
    this.rebuildGhostAvatar();
  }

  private rebuildGhostAvatar(): void {
    if (this.ghostAvatar) this.scene.remove(this.ghostAvatar);
    this.ghostAvatar = buildCharacter(this.net.myCharacter as CharacterId);
    setCosmetic(this.ghostAvatar, this.net.myCosmetic);
    makeGhost(this.ghostAvatar);
    this.ghostAvatar.visible = false;
    this.scene.add(this.ghostAvatar);
  }

  private updateGhost(dt: number): void {
    if (!this.ghostAvatar) return;
    const show = this.ghostEnabled && !this.net.connected &&
      this.state === 'playing' && !this.finished && this.ghostData !== null &&
      this.elapsed <= this.ghostData.time + 0.3;
    this.ghostAvatar.visible = show;
    if (!show || !this.ghostData) return;
    const samples = this.ghostData.samples;
    const t = Math.max(0, this.elapsed);
    // Binary search the bracketing samples, then interpolate.
    let lo = 0, hi = samples.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (samples[mid][0] < t) lo = mid + 1; else hi = mid;
    }
    const b = samples[lo];
    const a = samples[Math.max(0, lo - 1)];
    const span = Math.max(0.001, b[0] - a[0]);
    const k = Math.min(1, Math.max(0, (t - a[0]) / span));
    const pos = this.ghostAvatar.position;
    pos.set(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k,
      a[3] + (b[3] - a[3]) * k);
    let yawDiff = b[4] - a[4];
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.ghostAvatar.rotation.y = a[4] + yawDiff * k;
    setHeldWeapon(this.ghostAvatar, WEAPONS[b[5]]?.id ?? 'rifle');
    // Simple run pose from ghost speed.
    const speed = dt > 0 ? pos.distanceTo(this.ghostPrevPos) / dt : 0;
    this.ghostPrevPos.copy(pos);
    this.ghostAnimTime += dt * (speed > 0.4 ? 11 : 2.5);
    const body = this.ghostAvatar.children[0];
    if (body) {
      body.position.y = Math.abs(Math.sin(this.ghostAnimTime)) * 0.04;
      // Static AI model: waddle roll instead of limb swing.
      body.rotation.z = this.ghostAvatar.userData.aiModel && speed > 0.4
        ? Math.sin(this.ghostAnimTime) * 0.07 : 0;
    }
    for (const [name, phase] of [['arm-l', 0], ['arm-r', Math.PI]] as const) {
      const arm = this.ghostAvatar.getObjectByName(name);
      if (arm) arm.rotation.x = Math.sin(this.ghostAnimTime + phase) * 0.7;
    }
    for (const [legName, kneeName, phase] of
        [['leg-l', 'knee-l', 0], ['leg-r', 'knee-r', Math.PI]] as const) {
      const leg = this.ghostAvatar.getObjectByName(legName);
      const knee = this.ghostAvatar.getObjectByName(kneeName);
      if (leg) leg.rotation.x = -Math.sin(this.ghostAnimTime + phase) * 0.62;
      if (knee) knee.rotation.x =
        -Math.max(0, -Math.cos(this.ghostAnimTime + phase)) * 0.75;
    }
    const tail = this.ghostAvatar.getObjectByName('tail');
    if (tail) tail.rotation.y = Math.sin(this.ghostAnimTime * 0.9) * 0.36;
  }

  private saveGhostIfBest(): void {
    if (!this.finished || this.net.connected || this.recordSamples.length < 10) return;
    if (this.ghostData && this.elapsed >= this.ghostData.time) return;
    try {
      localStorage.setItem(`parkour-ghost-${this.level}`, JSON.stringify({
        time: Math.round(this.elapsed * 100) / 100,
        samples: this.recordSamples,
      }));
      this.ghostData = { time: this.elapsed, samples: this.recordSamples };
      this.ui.showToast('👻 新纪录！幽灵已更新，下局和自己竞速');
    } catch { /* storage full/unavailable */ }
  }

  /** Online shove: knock the other racer sideways/back if close enough. */
  // ---------- item battle ----------

  private itemMsgId(): string {
    const role = !this.net.connected ? 's' : this.net.isHost ? 'h' : 'g';
    return `${role}-${++this.itemSeq}-${Date.now() % 100000}`;
  }

  /** Boxes on both routes: start island + every checkpoint island
   *  (safe and pro checkpoints alike), alternating sides. */
  private buildItemBoxes(): void {
    this.itemBoxes = [];
    const add = (id: string, pos: THREE.Vector3) => {
      const mesh = buildItemBox();
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.itemBoxes.push({ id, mesh, pos: pos.clone(), taken: false, respawn: 0 });
    };
    add('box-start', this.world.startPos.clone().add(new THREE.Vector3(2.8, 1.15, -2.5)));
    this.world.checkpoints.forEach((cp, i) => {
      const side = i % 2 === 0 ? 2.7 : -2.7;
      add(`box-cp${i}`, cp.position.clone().add(new THREE.Vector3(side, 1.15, -1.2)));
    });
  }

  private resetItems(): void {
    this.heldItem = null;
    this.itemCharge = 0;
    this.itemGrantCd = 0;
    this.peerGrantCd = 0;
    this.peerHeldItem = null;
    this.peerFx = { shield: 0, magnet: 0, clone: 0, smoke: 0, grapple: false };
    this.shieldTimer = 0;
    this.magnetTimer = 0;
    this.cloneTimer = 0;
    this.smokeTimer = 0;
    this.grappleOverload = false;
    this.pendingBoxId = null;
    this.pendingGrant = false;
    this.player.slipTimer = 0;
    for (const b of this.bananas) this.scene.remove(b.mesh);
    this.bananas = [];
    for (const box of this.itemBoxes) {
      box.taken = false;
      box.respawn = 0;
      box.mesh.visible = this.raceItems;
    }
    if (this.cloneAvatar) this.cloneAvatar.visible = false;
    if (this.peerCloneAvatar) this.peerCloneAvatar.visible = false;
    this.cloneTrail = [];
    this.updateItemHUD();
  }

  private get canGainItem(): boolean {
    return this.raceItems && !this.heldItem && !this.pendingGrant &&
      this.itemGrantCd <= 0 && this.state === 'playing' && this.countdown <= 0;
  }

  /** Trailing the opponent? Course runs toward -z, so larger z = behind. */
  private iAmBehind(): boolean {
    return this.net.connected &&
      this.player.position.z > this.remoteTarget.z + 6;
  }
  private guestIsBehind(): boolean {
    return this.remoteTarget.z > this.player.position.z + 6;
  }

  private gainItem(item: ItemId, via: 'box' | 'charge'): void {
    this.heldItem = item;
    this.itemCharge = 0;
    this.itemGrantCd = ITEM_GRANT_COOLDOWN;
    this.pendingGrant = false;
    this.pendingBoxId = null;
    const def = ITEM_DEFS[item];
    this.sound.itemGain();
    this.ui.showToast(`${def.icon} 获得${def.name}！${def.desc}（G 释放）`);
    this.effects.burst(this.player.position.clone().add(new THREE.Vector3(0, 1.6, 0)),
      0xff8a3d, 18, 3.2, false, 2.5);
    void via;
    this.updateItemHUD();
  }

  /** Dual-channel gain. Guest asks the host (authoritative roll);
   *  host / single-player rolls locally and broadcasts the grant. */
  private requestGrant(via: 'box' | 'charge', boxId?: string): boolean {
    if (!this.canGainItem) return false;
    if (this.net.connected && !this.net.isHost) {
      this.pendingGrant = true;
      this.pendingGrantTimer = 3;
      if (boxId) this.pendingBoxId = boxId;
      this.net.send({ type: 'item', raceId: this.lastRaceId,
        id: this.itemMsgId(), action: 'req', via, boxId, from: 'guest' });
      return true;
    }
    const item = rollItem(this.net.connected, this.iAmBehind());
    if (this.net.connected) {
      this.net.send({ type: 'item', raceId: this.lastRaceId,
        id: this.itemMsgId(), action: 'grant', item, via, boxId,
        to: 'host', from: 'host' });
    }
    this.gainItem(item, via);
    return true;
  }

  /** kiki channel: every 3 target hits charges one item. Charge only
   *  builds while the slot is empty (shared hold cap = 1). */
  private onItemChargeHit(): void {
    if (!this.raceItems || this.heldItem || this.state !== 'playing') return;
    this.itemCharge = Math.min(ITEM_CHARGE_HITS, this.itemCharge + 1);
    if (this.itemCharge >= ITEM_CHARGE_HITS && this.itemGrantCd <= 0) {
      this.requestGrant('charge');
    }
    this.updateItemHUD();
  }

  private useItem(): void {
    if (this.state !== 'playing' || this.countdown > 0 || !this.raceItems) return;
    if (!this.heldItem) {
      this.ui.showToast('🎁 还没有道具：捡道具盒或打靶充能（3 靶）');
      return;
    }
    const item = this.heldItem;
    this.heldItem = null;
    this.lastUsedItem = item;
    this.itemUseCount += 1;
    const throwing = item === 'banana' || item === 'smoke';
    // First-person use animation: gun dips aside, paw raises/throws.
    this.weapon.playItemUseAnim(throwing);
    this.playPawAnim(item, throwing);
    this.sound.itemUse();
    const pos = this.player.position;
    const behind = new THREE.Vector3(
      pos.x + Math.sin(this.player.yaw) * 1.3, pos.y,
      pos.z + Math.cos(this.player.yaw) * 1.3);
    this.lastUseId = this.itemMsgId();
    this.applyItemEffect(item, 'me', behind, `banana-${this.lastUseId}`);
    if (this.net.connected) {
      this.net.send({ type: 'item', raceId: this.lastRaceId,
        id: this.lastUseId, action: 'use', item,
        from: this.net.isHost ? 'host' : 'guest',
        x: behind.x, y: behind.y, z: behind.z });
    }
    this.updateItemHUD();
  }

  private applyItemEffect(item: ItemId, who: 'me' | 'peer',
                          pos?: THREE.Vector3, bananaId?: string): void {
    const def = ITEM_DEFS[item];
    if (who === 'peer') {
      // Mirror timers drive the remote cat visuals (bubble/clone).
      if (item === 'shield') this.peerFx.shield = 15;
      if (item === 'magnet') this.peerFx.magnet = 6;
      if (item === 'clone') this.peerFx.clone = 3;
      if (item === 'grapple') this.peerFx.grapple = true;
      if (item === 'smoke') {
        this.smokeTimer = 2;
        this.sound.smoke();
        this.ui.showToast('💨 被烟雾弹糊脸了！');
        return;
      }
      if (item === 'banana' && pos) {
        this.placeBanana(bananaId ?? `banana-${this.itemMsgId()}`, pos, 'peer');
        this.ui.showToast('🍌 对方放了香蕉皮，小心脚下！');
        return;
      }
      this.ui.showToast(`${def.icon} 对方使用${def.name}`);
      return;
    }
    switch (item) {
      case 'boost':
        this.player.boost(3);
        this.sound.comboBoost();
        this.ui.showToast('⚡ 加速鞋！冲！');
        break;
      case 'banana':
        if (pos) this.placeBanana(bananaId ?? `banana-${this.itemMsgId()}`, pos, 'me');
        this.ui.showToast('🍌 香蕉皮已放下');
        break;
      case 'shield':
        this.shieldTimer = 15;
        this.ui.showToast('🛡️ 护盾开启（挡一次推挤/香蕉）');
        break;
      case 'smoke':
        this.ui.showToast('💨 烟雾弹！糊对方屏幕');
        break;
      case 'magnet':
        this.magnetTimer = 6;
        this.ui.showToast('🧲 磁铁！自动吸星星');
        break;
      case 'grapple':
        this.grappleOverload = true;
        this.ui.showToast('🪝 钩索超载！下次抓钩距离+50%');
        break;
      case 'clone':
        this.cloneTimer = 3;
        this.spawnClone();
        this.ui.showToast('🐾 猫影分身！星星双倍');
        break;
    }
    this.effects.burst(this.player.position.clone().add(new THREE.Vector3(0, 1.5, 0)),
      0xf43f7f, 20, 3.6, false, 3);
  }

  private placeBanana(id: string, pos: THREE.Vector3, owner: 'me' | 'peer'): void {
    if (this.bananas.some((b) => b.id === id)) return;
    const mesh = buildBanana();
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.bananas.push({ id, mesh, pos: pos.clone(), owner, age: 0 });
  }

  private removeBanana(id: string): void {
    const i = this.bananas.findIndex((b) => b.id === id);
    if (i < 0) return;
    this.scene.remove(this.bananas[i].mesh);
    this.bananas.splice(i, 1);
  }

  private spawnClone(): void {
    if (!this.cloneAvatar) {
      this.cloneAvatar = buildCharacter(this.net.myCharacter as CharacterId);
      makeGhost(this.cloneAvatar);
      this.scene.add(this.cloneAvatar);
    }
    this.cloneAvatar.visible = true;
    this.cloneTrail = [];
  }

  private collectStar(star: { mesh: THREE.Object3D; taken: boolean }): void {
    star.taken = true;
    star.mesh.visible = false;
    const doubled = this.cloneTimer > 0;
    this.starsCollected += doubled ? 2 : 1;
    this.sound.star();
    this.effects.burst(star.mesh.position.clone(), 0xfacc15, 20, 3.4, false, 2.5);
    this.addScore(doubled ? 100 : 50, doubled ? '🐾 分身双倍星星' : '⭐ 星星');
    this.ui.showToast(`⭐ 星星 ${this.starsCollected}/${this.world.stars.length}`);
  }

  private itemSnapshot(): ItemSnapshot {
    const snap: ItemSnapshot = {
      held: this.heldItem,
      charge: this.itemCharge,
      fx: {
        shield: Math.max(0, this.shieldTimer),
        magnet: Math.max(0, this.magnetTimer),
        clone: Math.max(0, this.cloneTimer),
        smoke: Math.max(0, this.smokeTimer),
        grapple: this.grappleOverload,
      },
    };
    if (this.net.isHost) {
      snap.boxes = this.itemBoxes.filter((b) => b.taken).map((b) => b.id);
      snap.bananas = this.bananas.map((b) => ({
        id: b.id, x: b.pos.x, y: b.pos.y, z: b.pos.z,
        owner: b.owner === 'me' ? 'host' as const : 'guest' as const,
      }));
    }
    return snap;
  }

  private reconcileItemSnapshot(snap: ItemSnapshot): void {
    this.peerHeldItem = (snap.held as ItemId) ?? null;
    this.peerFx = { ...snap.fx };
    if (this.net.isHost) return; // boxes/bananas are mine to decide
    if (snap.boxes) {
      for (const box of this.itemBoxes) {
        if (box.id === this.pendingBoxId) continue;
        box.taken = snap.boxes.includes(box.id);
        box.mesh.visible = this.raceItems && !box.taken;
      }
    }
    if (snap.bananas) {
      const ids = new Set(snap.bananas.map((b) => b.id));
      for (const b of snap.bananas) {
        if (!this.bananas.some((x) => x.id === b.id)) {
          this.placeBanana(b.id, new THREE.Vector3(b.x, b.y, b.z),
            b.owner === 'host' ? 'peer' : 'me');
        }
      }
      // Drop peels the host no longer lists (stepped/expired), with a
      // grace period for my just-placed peel the host hasn't seen yet.
      for (const b of [...this.bananas]) {
        if (!ids.has(b.id) && b.age > 2.5) this.removeBanana(b.id);
      }
    }
  }

  private handleItemMessage(msg: Extract<import('./Net').NetMessage, { type: 'item' }>): void {
    if (this.seenItemMsgs.has(msg.id)) return; // dual transport dedup
    this.seenItemMsgs.add(msg.id);
    if (this.seenItemMsgs.size > 400) this.seenItemMsgs.clear();
    const item = msg.item as ItemId | undefined;
    switch (msg.action) {
      case 'req': {
        // Host authoritative grant for the guest.
        if (!this.net.isHost) return;
        const deny = () => this.net.send({ type: 'item',
          raceId: this.lastRaceId, id: this.itemMsgId(), action: 'deny',
          via: msg.via, boxId: msg.boxId, from: 'host' });
        if (!this.raceItems || this.peerHeldItem || this.peerGrantCd > 0) {
          deny(); return;
        }
        if (msg.via === 'box') {
          const box = this.itemBoxes.find((b) => b.id === msg.boxId);
          if (!box || box.taken) { deny(); return; }
          box.taken = true;
          box.respawn = ITEM_BOX_RESPAWN;
          box.mesh.visible = false;
        }
        const rolled = rollItem(true, this.guestIsBehind());
        this.peerHeldItem = rolled;
        this.peerGrantCd = ITEM_GRANT_COOLDOWN;
        this.net.send({ type: 'item', raceId: this.lastRaceId,
          id: this.itemMsgId(), action: 'grant', item: rolled,
          via: msg.via, boxId: msg.boxId, to: 'guest', from: 'host' });
        this.ui.showToast(`🎁 对方获得${ITEM_DEFS[rolled].icon}${ITEM_DEFS[rolled].name}`);
        break;
      }
      case 'grant': {
        if (!item || !(item in ITEM_DEFS)) return;
        if (msg.boxId) {
          const box = this.itemBoxes.find((b) => b.id === msg.boxId);
          if (box) { box.taken = true; box.mesh.visible = false; }
        }
        if (msg.to === 'guest' && !this.net.isHost) {
          this.gainItem(item, msg.via ?? 'box');
        } else if (msg.to === 'host' && !this.net.isHost) {
          this.peerHeldItem = item;
          this.ui.showToast(`🎁 对方获得${ITEM_DEFS[item].icon}${ITEM_DEFS[item].name}`);
        }
        break;
      }
      case 'deny': {
        if (this.net.isHost) return;
        this.pendingGrant = false;
        if (msg.boxId && msg.boxId === this.pendingBoxId) {
          const box = this.itemBoxes.find((b) => b.id === msg.boxId);
          if (box) { box.taken = false; box.mesh.visible = this.raceItems; }
          this.pendingBoxId = null;
          this.ui.showToast('🎁 道具盒被抢先了');
        }
        break;
      }
      case 'use': {
        if (!item || !(item in ITEM_DEFS)) return;
        if (msg.from === 'guest' && this.net.isHost) {
          // Validate against tracked held item; reject forged uses.
          if (this.peerHeldItem !== item) return;
          this.peerHeldItem = null;
          this.applyItemEffect(item, 'peer',
            new THREE.Vector3(msg.x ?? 0, msg.y ?? 0, msg.z ?? 0),
            `banana-${msg.id}`);
          // Confirm back to the guest (same id: guest dedups by
          // lastUseId, effect already applied locally there).
          this.net.send({ type: 'item', raceId: this.lastRaceId,
            id: msg.id, action: 'use', item, from: 'host',
            x: msg.x, y: msg.y, z: msg.z });
        } else if (msg.from === 'host' && !this.net.isHost) {
          if (msg.id === this.lastUseId) return; // my confirmed use
          this.peerHeldItem = null;
          this.applyItemEffect(item, 'peer',
            new THREE.Vector3(msg.x ?? 0, msg.y ?? 0, msg.z ?? 0),
            `banana-${msg.id}`);
        }
        break;
      }
      case 'hit': {
        // Peer's banana outcome: remove my peel, report result.
        const mine = this.bananas.find((b) => b.owner === 'me');
        if (mine) this.removeBanana(mine.id);
        if (msg.result === 'shield') {
          this.ui.showToast('🛡️ 对方护盾挡住了香蕉皮');
        } else {
          this.ui.showToast('🍌 对方踩中香蕉皮打滑了！');
        }
        break;
      }
      case 'blocked':
        this.ui.showToast('🛡️ 对方护盾挡住了推挤');
        break;
      case 'box': {
        if (this.net.isHost || !msg.boxId) return;
        const box = this.itemBoxes.find((b) => b.id === msg.boxId);
        if (box) { box.taken = false; box.mesh.visible = this.raceItems; }
        break;
      }
    }
  }

  /** First-person cat paw holding the item icon: raises to activate,
   *  winds back and flings to throw (banana/smoke). */
  private playPawAnim(item: ItemId, throwing: boolean): void {
    if (!this.pawGroup) {
      this.pawGroup = new THREE.Group();
      const fur = new THREE.MeshStandardMaterial({
        color: this.net.myCharacter === 'kiki' ? 0xf5f0e8 : 0xf2a65a,
        roughness: 0.8,
      });
      const paw = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 12), fur);
      paw.scale.set(1, 0.82, 1.25);
      this.pawGroup.add(paw);
      for (let i = -1; i <= 1; i++) {
        const toe = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8),
          new THREE.MeshStandardMaterial({ color: 0xf9a8c9, roughness: 0.6 }));
        toe.position.set(i * 0.045, 0.045, -0.075);
        this.pawGroup.add(toe);
      }
      this.camera.add(this.pawGroup);
    }
    if (this.pawItemSprite) this.pawGroup.remove(this.pawItemSprite);
    this.pawItemSprite = emojiSprite(ITEM_DEFS[item].icon, 0.17);
    this.pawItemSprite.position.set(0, 0.13, -0.05);
    this.pawGroup.add(this.pawItemSprite);
    this.pawGroup.visible = true;
    this.pawAnimTimer = 0.55;
    this.pawThrow = throwing;
  }

  private showRemoteItemIcon(kind: ItemId | null): void {
    if (!kind || !this.remoteAvatar) return;
    if (this.remoteItemIcon) this.remoteAvatar.remove(this.remoteItemIcon);
    this.remoteItemIcon = emojiSprite(ITEM_DEFS[kind].icon, 0.7);
    this.remoteItemIcon.position.y = 2.1;
    this.remoteAvatar.add(this.remoteItemIcon);
  }

  private updateItems(dt: number): void {
    this.itemAnimTime += dt;
    // Boxes spin/bob even in the menu so the course looks alive.
    for (const box of this.itemBoxes) {
      box.mesh.visible = this.raceItems && !box.taken;
      if (!box.mesh.visible) continue;
      box.mesh.rotation.y += dt * 1.7;
      box.mesh.position.y = box.pos.y +
        Math.sin(this.itemAnimTime * 2.4 + box.pos.x) * 0.14;
    }
    if (this.state !== 'playing' || this.countdown > 0) {
      this.updateItemHUD();
      return;
    }
    if (this.itemGrantCd > 0) this.itemGrantCd -= dt;
    if (this.peerGrantCd > 0) this.peerGrantCd -= dt;
    // Guest grant request timeout (old-version host never answers):
    // free the slot and restore the optimistic box instead of wedging.
    if (this.pendingGrant) {
      this.pendingGrantTimer -= dt;
      if (this.pendingGrantTimer <= 0) {
        this.pendingGrant = false;
        if (this.pendingBoxId) {
          const box = this.itemBoxes.find((b) => b.id === this.pendingBoxId);
          if (box) { box.taken = false; box.mesh.visible = this.raceItems; }
          this.pendingBoxId = null;
        }
      }
    }
    if (this.shieldTimer > 0) this.shieldTimer -= dt;
    if (this.magnetTimer > 0) this.magnetTimer -= dt;
    if (this.smokeTimer > 0) this.smokeTimer -= dt;
    for (const k of ['shield', 'magnet', 'clone', 'smoke'] as const) {
      if (this.peerFx[k] > 0) this.peerFx[k] -= dt;
    }
    // Full charge waiting out the grant cooldown.
    if (this.itemCharge >= ITEM_CHARGE_HITS && this.canGainItem) {
      this.requestGrant('charge');
    }
    // Box pickup (崽崽 channel) + host-side respawn.
    const pos = this.player.position;
    for (const box of this.itemBoxes) {
      if (box.taken) {
        if ((!this.net.connected || this.net.isHost) && box.respawn > 0) {
          box.respawn -= dt;
          if (box.respawn <= 0) {
            box.taken = false;
            box.mesh.visible = this.raceItems;
            if (this.net.connected) {
              this.net.send({ type: 'item', raceId: this.lastRaceId,
                id: this.itemMsgId(), action: 'box', boxId: box.id,
                from: 'host' });
            }
          }
        }
        continue;
      }
      if (this.canGainItem &&
          Math.hypot(pos.x - box.pos.x, pos.z - box.pos.z) < 1.45 &&
          Math.abs(pos.y + 1 - box.pos.y) < 2.1) {
        if (this.net.connected && !this.net.isHost) {
          // Optimistic hide; host grant/deny settles it.
          box.taken = true;
          box.mesh.visible = false;
          this.requestGrant('box', box.id);
        } else {
          box.taken = true;
          box.respawn = ITEM_BOX_RESPAWN;
          box.mesh.visible = false;
          this.requestGrant('box', box.id);
        }
      }
    }
    // Magnet: pull in nearby stars.
    if (this.magnetTimer > 0) {
      for (const star of this.world.stars) {
        if (star.taken) continue;
        const m = star.mesh.position;
        if (Math.hypot(pos.x - m.x, pos.z - m.z) < 6.5 &&
            Math.abs(pos.y + 1 - m.y) < 3.2) {
          this.collectStar(star);
        }
      }
    }
    // Clone trail-follow (0.35s behind, offset to the side).
    if (this.cloneTimer > 0) {
      this.cloneTimer -= dt;
      this.cloneTrail.push({ t: this.itemAnimTime, x: pos.x, y: pos.y,
        z: pos.z, yaw: this.player.yaw });
      while (this.cloneTrail.length > 2 &&
             this.cloneTrail[0].t < this.itemAnimTime - 0.35) {
        this.cloneTrail.shift();
      }
      const s = this.cloneTrail[0];
      if (this.cloneAvatar && s) {
        this.cloneAvatar.visible = true;
        const rx = Math.cos(s.yaw) * 1.35;
        const rz = -Math.sin(s.yaw) * 1.35;
        this.cloneAvatar.position.set(s.x + rx,
          s.y + Math.abs(Math.sin(this.itemAnimTime * 9)) * 0.08, s.z + rz);
        this.cloneAvatar.rotation.y = s.yaw;
      }
      if (this.cloneTimer <= 0 && this.cloneAvatar) {
        this.cloneAvatar.visible = false;
      }
    }
    // Peer clone beside the remote cat.
    if (this.peerFx.clone > 0 && this.remoteAvatar) {
      if (!this.peerCloneAvatar) {
        this.peerCloneAvatar = buildCharacter(this.net.peerCharacter as CharacterId);
        makeGhost(this.peerCloneAvatar);
        this.scene.add(this.peerCloneAvatar);
      }
      this.peerCloneAvatar.visible = this.net.connected;
      const rp = this.remoteAvatar.position;
      this.peerCloneAvatar.position.set(
        rp.x + Math.cos(this.remoteYaw) * 1.8, rp.y,
        rp.z - Math.sin(this.remoteYaw) * 1.8);
      this.peerCloneAvatar.rotation.y = this.remoteYaw;
    } else if (this.peerCloneAvatar) {
      this.peerCloneAvatar.visible = false;
    }
    // Shield bubble on the remote cat.
    const bubble = this.remoteAvatar?.getObjectByName('shield-bubble');
    if (bubble) bubble.visible = this.peerFx.shield > 0 && this.net.connected;
    // Banana peels: age/expire + step detection (victim-authoritative
    // for own slip, reported to the owner with an idempotent hit).
    for (const b of [...this.bananas]) {
      b.age += dt;
      b.mesh.rotation.y += dt * 0.8;
      if (b.age > 25) { this.removeBanana(b.id); continue; }
      if (b.owner === 'peer' && b.age > 0.4 &&
          Math.hypot(pos.x - b.pos.x, pos.z - b.pos.z) < 0.95 &&
          Math.abs(pos.y - b.pos.y) < 1.7) {
        this.removeBanana(b.id);
        let result: 'slip' | 'shield' = 'slip';
        if (this.shieldTimer > 0) {
          this.shieldTimer = 0;
          result = 'shield';
          this.sound.shieldBreak();
          this.ui.showToast('🛡️ 护盾挡住了香蕉皮！');
        } else {
          this.player.slipTimer = 1.0;
          this.player.addShake(0.3);
          this.sound.slip();
          this.ui.showToast('🍌 踩中香蕉皮，打滑了！');
        }
        if (this.net.connected) {
          this.net.send({ type: 'item', raceId: this.lastRaceId,
            id: `${b.id}-hit`, action: 'hit', item: 'banana', result,
            from: this.net.isHost ? 'host' : 'guest' });
        }
      }
    }
    // Slip spin.
    if (this.player.slipTimer > 0) {
      this.player.yaw += dt * 6.5 * Math.min(1, this.player.slipTimer * 2);
    }
    // Smoke / shield screen overlays.
    const smokeEl = document.getElementById('smoke-overlay');
    if (smokeEl) {
      smokeEl.style.opacity = this.smokeTimer > 0
        ? String(Math.min(0.92, (this.smokeTimer / 2) * 1.5)) : '0';
    }
    const shieldEl = document.getElementById('shield-vignette');
    if (shieldEl) {
      shieldEl.style.opacity = this.shieldTimer > 0
        ? String(this.shieldTimer < 3
          ? 0.4 + 0.4 * Math.abs(Math.sin(this.itemAnimTime * 6)) : 0.85)
        : '0';
    }
    // First-person paw animation.
    if (this.pawGroup && this.pawAnimTimer > 0) {
      this.pawAnimTimer = Math.max(0, this.pawAnimTimer - dt);
      const phase = 1 - this.pawAnimTimer / 0.55;
      const arc = Math.sin(phase * Math.PI);
      if (this.pawThrow) {
        // Wind back low, fling up-forward, icon flies off.
        const wind = phase < 0.4 ? phase / 0.4 : 1 - (phase - 0.4) / 0.6;
        this.pawGroup.position.set(0.3 - arc * 0.12,
          -0.34 + arc * 0.3 - wind * 0.05, -0.55 - arc * 0.22);
        this.pawGroup.rotation.x = -arc * 1.1;
        if (this.pawItemSprite) {
          const fly = Math.max(0, (phase - 0.45) / 0.55);
          this.pawItemSprite.position.set(0, 0.13 + fly * 0.5, -0.05 - fly * 1.4);
          (this.pawItemSprite.material as THREE.SpriteMaterial).opacity = 1 - fly;
        }
      } else {
        // Raise the item up like activating it, gentle glow bob.
        this.pawGroup.position.set(0.28 - arc * 0.16,
          -0.36 + arc * 0.34, -0.55 - arc * 0.08);
        this.pawGroup.rotation.x = -arc * 0.45;
        if (this.pawItemSprite) {
          const s = 0.17 + arc * 0.09;
          this.pawItemSprite.scale.set(s, s, 1);
          this.pawItemSprite.position.set(0, 0.13 + arc * 0.06, -0.05);
          (this.pawItemSprite.material as THREE.SpriteMaterial).opacity = 1;
        }
      }
      if (this.pawAnimTimer <= 0) this.pawGroup.visible = false;
    }
    this.updateItemHUD();
  }

  private updateItemHUD(): void {
    const hud = document.getElementById('item-hud');
    if (!hud) return;
    hud.classList.toggle('hidden', !this.raceItems);
    const icon = document.getElementById('item-icon');
    const name = document.getElementById('item-name');
    const sub = document.getElementById('item-sub');
    const ring = document.getElementById('item-ring');
    const def = this.heldItem ? ITEM_DEFS[this.heldItem] : null;
    if (icon) icon.textContent = def ? def.icon : '🎁';
    if (name) name.textContent = def ? def.name : '道具';
    if (sub) {
      sub.textContent = def ? `${def.desc} · G 释放`
        : this.itemGrantCd > 0 && this.itemCharge >= ITEM_CHARGE_HITS
          ? `充能完成 · 冷却 ${Math.ceil(this.itemGrantCd)}s`
          : '打靶充能 · 捡道具盒';
    }
    if (ring) {
      const pct = def ? 100 : (this.itemCharge / ITEM_CHARGE_HITS) * 100;
      ring.style.setProperty('--charge', `${pct}%`);
    }
    hud.classList.toggle('ready', !!def);
    const pips = document.querySelectorAll('#item-pips i');
    pips.forEach((pip, i) => {
      pip.classList.toggle('on', def ? true : i < this.itemCharge);
    });
    const btnIcon = document.getElementById('btn-item-icon');
    if (btnIcon) btnIcon.textContent = def ? def.icon : '🎁';
    document.getElementById('btn-item')?.classList.toggle('ready', !!def);
  }

  private tryPush(): void {
    if (!this.net.connected || this.countdown > 0) return;
    if (this.pushCooldown > 0) return;
    const me = this.player.position;
    const dx = this.remoteTarget.x - me.x;
    const dz = this.remoteTarget.z - me.z;
    const dy = Math.abs(this.remoteTarget.y - me.y);
    const dist = Math.hypot(dx, dz);
    if (dist > 3.4 || dy > 2.6) {
      this.ui.showToast('🫸 太远了，靠近对方再推');
      return;
    }
    // Must roughly face the opponent (or be point-blank).
    const fx = -Math.sin(this.player.yaw);
    const fz = -Math.cos(this.player.yaw);
    const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
    if (dot < 0.15 && dist > 1.5) {
      this.ui.showToast('🫸 面对对方才能推');
      return;
    }
    this.pushCooldown = 1.1;
    // Push direction: mostly away from me, blended with facing.
    let px = (dist > 0.01 ? dx / dist : fx) * 0.75 + fx * 0.45;
    let pz = (dist > 0.01 ? dz / dist : fz) * 0.75 + fz * 0.45;
    const len = Math.hypot(px, pz) || 1;
    px /= len; pz /= len;
    const power = 10.5;
    this.sound.push();
    this.net.send({ type: 'push', dx: px, dz: pz, power });
    this.remotePushTilt = 1;
    this.ui.showToast('🫸 推！');
  }

  private dailyHas(id: DailyModId): boolean {
    return !!this.daily?.mods.some((m) => m.id === id);
  }

  private setupDaily(): void {
    this.refreshDailyCard();
    const btn = document.getElementById('btn-daily') as HTMLButtonElement | null;
    btn?.addEventListener('click', () => {
      btn.blur();
      this.sound.unlock();
      if (this.onlineOverlay) { this.ui.showToast('🏁 联机对局中，不能切关'); return; }
      if (this.net.connected && !this.net.isHost) {
        this.ui.showToast('🐉 等房主开今日挑战…');
        return;
      }
      const challenge = dailyChallenge(todayKey());
      this.loadLevel(challenge.level, challenge.date);
      // Straight into the run (host: start packet carries the date so
      // the guest recomputes the same seeded variant).
      (document.getElementById('start-btn') as HTMLButtonElement | null)?.click();
    });
  }

  private refreshDailyCard(): void {
    const challenge = dailyChallenge(todayKey());
    const info = document.getElementById('daily-info');
    const bestEl = document.getElementById('daily-best');
    const btn = document.getElementById('btn-daily');
    if (info) {
      const mods = challenge.mods.map((m) => `${m.icon}${m.name}`).join(' · ');
      const par = challenge.parSeconds ? ` · 目标 ${challenge.parSeconds} 秒` : '';
      info.textContent =
        `第 ${challenge.level} 关 ${LEVEL_NAMES[challenge.level] ?? ''} · ${mods}${par}`;
    }
    if (bestEl) {
      let best = 0;
      try { best = Number(localStorage.getItem(dailyBestKey(challenge.date)) || 0); }
      catch { /* storage unavailable */ }
      bestEl.textContent = best > 0
        ? `今日最佳 ${Math.floor(best / 60)}:${(best % 60).toFixed(1).padStart(4, '0')}`
        : '今天还没打过，来一局';
    }
    btn?.classList.toggle('active', this.daily?.date === challenge.date);
  }

  private loadLevel(level: number, dailyDate: string | null = null): void {
    this.daily = dailyDate ? dailyChallenge(dailyDate) : null;
    this.level = level;
    const oldScene = this.scene;
    oldScene.remove(this.camera);
    if (this.remoteAvatar) oldScene.remove(this.remoteAvatar);
    if (this.ghostAvatar) oldScene.remove(this.ghostAvatar);
    this.grappleLine = null;
    this.scene = new THREE.Scene();
    this.scene.add(this.camera);
    this.world = new World(this.scene, level, this.renderer);
    if (this.daily) {
      // Seeded extra stars near start/checkpoints/finish islands —
      // same layout for everyone today, reachable by construction.
      const rng = mulberry32(this.daily.layoutSeed);
      const anchors = [this.world.startPos,
        ...this.world.checkpoints.map((cp) => cp.position),
        this.world.finishPos];
      const spots: Array<[number, number, number]> = [];
      for (let i = 0; i < this.daily.extraStars; i++) {
        const a = anchors[Math.floor(rng() * anchors.length)];
        spots.push([a.x + (rng() * 4.4 - 2.2), a.y + 1.6, a.z + (rng() * 4 - 2)]);
      }
      this.world.addDailyStars(spots);
    }
    this.targets = new TargetManager(this.scene, level);
    // Item meshes lived in the old scene (disposed below).
    this.cloneAvatar = null;
    this.peerCloneAvatar = null;
    this.bananas = [];
    if (!this.net.connected || this.net.isHost) this.raceItems = this.itemsEnabled;
    this.buildItemBoxes();
    this.weapon.setScene(this.scene);
    this.effects.setScene(this.scene);
    this.renderPass.scene = this.scene;
    this.applyQuality();
    World.disposeScene(oldScene);
    if (this.remoteAvatar) this.scene.add(this.remoteAvatar);
    // No normal-best ghost in a daily run: modifiers change the pace.
    if (this.daily) this.ghostData = null;
    else this.loadGhost(level);
    if (this.net.connected && this.net.isHost) {
      this.net.send({ type: 'level', level, daily: this.daily?.date,
        items: this.itemsEnabled });
    }
    document.querySelectorAll('.level-btn').forEach((btn) => {
      btn.classList.toggle('active', Number((btn as HTMLElement).dataset.level) === level);
    });
    const nextBtn = document.getElementById('btn-next-level');
    if (nextBtn) nextBtn.classList.add('hidden');
    this.resetGame();
    if (this.state !== 'playing') this.ui.showMenu('start');
    if (this.daily) {
      const mods = this.daily.mods.map((m) => `${m.icon}${m.name}`).join(' · ');
      this.ui.showToast(`📅 今日挑战 第 ${level} 关：${mods}`);
    } else {
      this.ui.showToast(`第 ${level} 关：${LEVEL_NAMES[level] ?? ''}`);
    }
    this.updateLevelButtons();
    this.refreshDailyCard();
  }

  private findGrappleAnchor(): THREE.Vector3 | null {
    const pos = this.player.position;
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    let best: THREE.Vector3 | null = null;
    let bestScore = -1;
    const maxDist = this.grappleOverload ? 48 : 32; // 钩索超载 +50%
    for (const anchor of this.world.grappleAnchors) {
      const to = new THREE.Vector3().subVectors(anchor, pos);
      const dist = to.length();
      if (dist > maxDist || dist < 2) continue;
      const score = to.normalize().dot(forward);
      if (score > 0.7 && score > bestScore) {
        bestScore = score;
        best = anchor;
      }
    }
    return best;
  }

  private tryGrapple(): void {
    const best = this.findGrappleAnchor();
    if (best) {
      const overloaded = this.grappleOverload;
      this.grappleOverload = false;
      this.player.startGrapple(best, overloaded ? 25 : 17);
      this.sound.grapple();
      this.effects.burst(best, 0xfacc15, 12, 2.6, false, 2);
      this.ui.showToast(overloaded ? '🪝 钩索超载！' : '🪝 抓钩！');
      // Visible rope while grappling.
      this.clearGrappleLine();
      const geo = new THREE.BufferGeometry().setFromPoints([
        this.player.position.clone().add(new THREE.Vector3(0, 1.4, 0)), best.clone(),
      ]);
      this.grappleLine = new THREE.Line(geo, new THREE.LineBasicMaterial({
        color: 0xfde68a, transparent: true, opacity: 0.95,
      }));
      this.scene.add(this.grappleLine);
    } else {
      this.sound.grappleFail();
      this.ui.showToast(this.world.grappleAnchors.length > 0
        ? '🪝 没有瞄准金色锚点' : '🪝 本关没有抓钩锚点');
    }
  }

  private clearGrappleLine(): void {
    if (!this.grappleLine) return;
    this.scene.remove(this.grappleLine);
    this.grappleLine.geometry.dispose();
    (this.grappleLine.material as THREE.Material).dispose();
    this.grappleLine = null;
  }

  private switchWeapon(index: number): void {
    if (this.dailyHas('pistol') &&
        ((index % WEAPONS.length) + WEAPONS.length) % WEAPONS.length !== 1) {
      this.ui.showToast('🔫 今日挑战：只能用手枪');
      return;
    }
    if (this.weapon.switchTo(index)) {
      this.setAiming(false);
      this.player.speedMultiplier = this.weapon.spec.speedMultiplier;
      this.player.sprintMultiplier = this.weapon.spec.sprintMultiplier;
      document.querySelectorAll('.weapon-btn').forEach((btn) => {
        btn.classList.toggle('active',
          Number((btn as HTMLElement).dataset.weapon) === this.weapon.currentIndex);
      });
      this.ui.showToast(this.weapon.spec.name);
      this.sound.switchWeapon();
      this.syncUI();
    }
  }

  private resetGame(): void {
    this.state = 'menu';
    this.elapsed = 0;
    this.checkpointIndex = -1;
    this.starsCollected = 0;
    this.falls = 0;
    this.points = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.respawning = false;
    this.clearGrappleLine();
    this.finished = false;
    this.finishCountdown = 0;
    this.lastFinishShown = -1;
    this.raceEnded = false;
    this.triggeredEvents.clear();
    this.pendingEvents.clear();
    this.recordSamples = [];
    this.recordTimer = 0;
    this.routePro = false;
    this.resetItems();
    this.setAiming(false);
    this.world.reset();
    this.targets.reset();
    this.weapon.reset();
    this.player.reset();
    // Daily modifiers that apply from the first frame.
    this.player.dailySpeedFactor = this.dailyHas('swift') ? 1.12 : 1;
    if (this.dailyHas('pistol') && this.weapon.currentIndex !== 1) {
      this.weapon.switchTo(1);
      this.player.speedMultiplier = this.weapon.spec.speedMultiplier;
      this.player.sprintMultiplier = this.weapon.spec.sprintMultiplier;
      document.querySelectorAll('.weapon-btn').forEach((btn) => {
        btn.classList.toggle('active',
          Number((btn as HTMLElement).dataset.weapon) === 1);
      });
    }
    this.player.teleport(this.world.startPos, this.world.startYaw);
    this.syncUI();
  }

  private respawnAtCheckpoint(penalty: boolean): void {
    if (this.respawning) return;
    this.respawning = true;
    this.setAiming(false);
    this.isFiring = false;
    if (penalty) {
      this.elapsed += 3;
      this.falls += 1;
      this.combo = 0;
      this.sound.fall();
      this.ui.flashDamage();
      this.ui.showToast('💀 掉下去了！回到检查点，罚时 +3 秒');
    }
    this.ui.fadeThrough(() => {
      if (this.checkpointIndex >= 0) {
        const cp = this.world.checkpoints[this.checkpointIndex];
        this.player.teleport(cp.position, cp.yaw);
      } else {
        this.player.teleport(this.world.startPos, this.world.startYaw);
      }
      this.clearGrappleLine();
      this.respawning = false;
      this.syncUI();
    });
  }

  private finishRun(): void {
    this.finished = true;
    if (this.net.connected && !this.raceEnded) {
      // Online: stay in the world, freeze my clock, start the 10s
      // end-of-race countdown. Level ends when it expires or when
      // both racers have finished.
      const sentAt = performance.now();
      const sendFinish = () => this.net.send({
        type: 'finish' as const, time: this.elapsed,
        msUntilEnd: Math.max(0, 10000 - (performance.now() - sentAt)),
      });
      sendFinish();
      window.setTimeout(sendFinish, 600);
      window.setTimeout(sendFinish, 1400);
      if (this.peerFinishTime !== null) {
        this.endRace();
      } else {
        this.startFinishCountdown();
        this.ui.showToast('🏁 你先冲线！对方 10 秒内未冲线则你获胜');
      }
      return;
    }
    this.showGameOver();
  }

  private endRace(): void {
    if (this.raceEnded) return;
    this.closeOnlineOverlay();
    this.raceEnded = true;
    this.finishCountdown = 0;
    this.showGameOver();
    if (this.finished && this.peerFinishTime !== null) {
      this.ui.showToast(this.elapsed < this.peerFinishTime
        ? '🏆 你赢了！' : '🐉 对方先冲线，再接再厉！');
    } else if (this.finished) {
      this.ui.showToast('🏆 你赢了！对方未在 10 秒内冲线');
    } else {
      this.ui.showToast('⏰ 10 秒到，你未冲线，对方获胜');
    }
  }

  private showGameOver(): void {
    this.state = 'gameover';
    document.body.classList.remove('playing');
    this.setCursorHidden(false);
    this.isFiring = false;
    this.touchControls.hide();
    if (document.pointerLockElement) document.exitPointerLock();
    this.sound.finish();
    this.effects.burst(this.player.position.clone().add(new THREE.Vector3(0, 2.2, 0)),
      0xfacc15, 42, 6, true, 5);
    this.effects.burst(this.player.position.clone().add(new THREE.Vector3(0, 2.6, 0)),
      0x38bdf8, 30, 5, false, 4);
    // Rating: stars collected + clean run.
    const totalStars = Math.max(1, this.world.stars.length);
    const starRatio = this.starsCollected / totalStars;
    let rating = 1;
    if (this.finished && starRatio >= 0.8 && this.falls <= 1) rating = 3;
    else if (this.finished && starRatio >= 0.5) rating = 2;
    else if (!this.finished) rating = 0;
    let best = 0;
    let bestPoints = 0;
    let dailyNewBest = false;
    try {
      if (this.daily) {
        // Daily scores live apart from normal bests: modifiers (swift,
        // tailwind…) would otherwise pollute the level records.
        best = Number(localStorage.getItem(dailyBestKey(this.daily.date)) || 0);
        if (this.finished && (!best || this.elapsed < best)) {
          best = this.elapsed;
          dailyNewBest = true;
          localStorage.setItem(dailyBestKey(this.daily.date), String(best));
        }
      } else {
      best = Number(localStorage.getItem(`parkour-best-time-${this.level}`) || 0);
      if (this.finished && (!best || this.elapsed < best)) {
        best = this.elapsed;
        localStorage.setItem(`parkour-best-time-${this.level}`, String(best));
      }
      bestPoints = Number(localStorage.getItem(`parkour-best-score-${this.level}`) || 0);
      if (this.points > bestPoints) {
        bestPoints = this.points;
        localStorage.setItem(`parkour-best-score-${this.level}`, String(bestPoints));
      }
      const prevRating = Number(localStorage.getItem(`parkour-rating-${this.level}`) || 0);
      if (rating > prevRating) {
        localStorage.setItem(`parkour-rating-${this.level}`, String(rating));
      }
      // Dual-route best (every level, single player only; online races
      // record finish time only, per consensus).
      if (this.finished && !this.net.connected) {
        const route = this.routePro ? 'pro' : 'safe';
        const routeBest = Number(localStorage.getItem(
          `parkour-route-best-${this.level}-${route}`) || 0);
        if (!routeBest || this.elapsed < routeBest) {
          localStorage.setItem(`parkour-route-best-${this.level}-${route}`,
            String(this.elapsed));
        }
        const routeScore = Number(localStorage.getItem(
          `parkour-route-score-${this.level}-${route}`) || 0);
        if (this.points > routeScore) {
          localStorage.setItem(`parkour-route-score-${this.level}-${route}`,
            String(this.points));
        }
      }
      }
    } catch { /* storage unavailable */ }
    if (!this.daily) this.saveGhostIfBest();
    this.updateCosmeticButtons();
    this.updateLevelButtons();
    this.refreshDailyCard();
    let ratingText = (rating > 0 ? '★'.repeat(rating) + '☆'.repeat(3 - rating) : '未冲线') +
      (this.finished ? ` · ${this.routePro ? '高手路线' : '稳妥路线'}` : '');
    if (this.daily && this.finished) {
      ratingText += dailyNewBest ? ' · 📅 今日新纪录！' : ' · 📅 今日挑战';
      if (this.daily.parSeconds) {
        ratingText += this.elapsed <= this.daily.parSeconds
          ? ` · ⏱️ 达成目标 ${this.daily.parSeconds} 秒`
          : ` · ⏱️ 目标 ${this.daily.parSeconds} 秒`;
      }
    }
    this.ui.showMenu('gameover', this.elapsed, this.starsCollected, best,
      this.points, ratingText, bestPoints);
    const nextBtn = document.getElementById('btn-next-level');
    if (nextBtn) {
      nextBtn.classList.toggle('hidden', this.level >= 15);
      nextBtn.textContent = `▶ 下一关（第 ${this.level + 1} 关）`;
    }
  }

  private tryShoot(): void {
    if (this.countdown > 0) return;
    const result = this.weapon.fire(
      this.camera,
      this.targets.getMeshes(),
      this.world.obstacles
    );

    if (!result.fired) {
      if (result.dryFire) {
        this.sound.dryFire();
        this.startReloadWithSound();
      }
      this.syncUI();
      return;
    }
    this.sound.shoot(this.weapon.spec.id);
    // Light camera kick scaled by weapon recoil.
    this.player.addShake(this.weapon.spec.recoil * 0.55);
    // Shotgun personality: recoil boost. Only on a real target hit
    // (>=2 pellets, close range), only mid-air, once per airborne
    // stretch, 1.6s cooldown, vy hard-capped in Player.recoilBoost —
    // a capped double jump, not a checkpoint skip. The cap lives in
    // shared code, so online peers get the same ceiling; the sniper
    // door itself syncs through the host-authoritative event protocol.
    // Pistol personality: firing never breaks sprint; other guns do.
    if (this.weapon.spec.id !== 'pistol' && this.weapon.spec.id !== 'knife') {
      this.player.sprintSlowTimer = 0.3;
    }
    if (this.weapon.spec.id === 'shotgun' && !this.player.isGrounded &&
        this.shotgunBoostAirCount < 2 && this.shotgunBoostCd <= 0 &&
        result.targetPelletHits >= 1) {
      this.player.recoilBoost();
      this.shotgunBoostAirCount += 1;
      this.shotgunBoostCd = 1.2;
      this.player.addShake(0.14);
      this.sound.comboBoost();
      this.ui.showToast('💥 后座助跳！');
    }

    if (result.hitDetails.length > 0) {
      this.ui.flashCrosshair();
      for (const detail of result.hitDetails) {
        // Sniper anchors only break to a sniper round; other weapons
        // spark off so the gate reads clearly.
        if (this.targets.kindOf(detail.mesh) === 'sniper' &&
            this.weapon.spec.id !== 'sniper') {
          if (performance.now() - this.sniperGateToastAt > 2500) {
            this.sniperGateToastAt = performance.now();
            this.ui.showToast('🟣 紫色锚点需要狙击枪！按 4 切狙击');
          }
          continue;
        }
        const outcome = this.targets.handleHit(detail.mesh);
        if (!outcome.destroyed) continue;
        this.combo += 1;
        this.onItemChargeHit();
        this.comboTimer = 4;
        this.sound.hit(detail.weak);
        this.sound.targetBreak();
        if (outcome.position) {
          this.effects.burst(outcome.position, detail.weak ? 0xffffff : 0xf43f5e, 26, 5.2, true, 8);
          this.effects.burst(outcome.position, 0xfacc15, 14, 3.6, false, 5);
        }
        this.addScore(detail.weak ? 250 : outcome.kind === 'gate' ? 100 : 150,
          detail.weak ? '🎯 弱点暴击'
            : outcome.kind === 'lift' ? '🟠 升平台靶'
            : outcome.kind === 'shortcut' ? '🟣 捷径靶'
            : outcome.kind === 'sniper' ? '🟣 狙击锚点' : '靶子击爆', detail.weak);
        // 连中三靶短暂加速 (every 3rd consecutive hit).
        if (this.combo % 3 === 0) {
          this.player.boost(this.dailyHas('combo') ? 3.6 : 2.2);
          this.sound.comboBoost();
          this.ui.showToast(`🔥 连中 x${this.combo}，加速！`);
        }
        if (outcome.kind !== 'gate') {
          this.applyEvent(outcome.eventId, 'local', outcome.position ?? undefined);
        } else if (outcome.remainingInGate > 0) {
          this.ui.showToast(`靶子击爆！还剩 ${outcome.remainingInGate} 个升起能量桥`);
        } else {
          this.applyEvent(`gate-${outcome.gateId}`, 'local', outcome.position ?? undefined);
        }
      }
    }

    this.syncUI();
  }

  // Without pointer lock the cursor stops at the screen edge and hover-look
  // runs out of travel. While the cursor rests near an edge, keep turning
  // in that direction so a full 360 is always reachable.
  private applyEdgeTurn(dt: number): void {
    if (document.pointerLockElement === this.canvas || !this.mouseLastPos) return;
    const margin = 28;
    const speed = 620; // equivalent mouse px per second at full strength
    const { x, y } = this.mouseLastPos;
    const w = window.innerWidth;
    const h = window.innerHeight;
    let dx = 0;
    let dy = 0;
    if (x <= margin) dx = -speed * (0.35 + 0.65 * (1 - x / margin));
    else if (x >= w - margin) dx = speed * (0.35 + 0.65 * (1 - (w - x) / margin));
    if (y <= margin) dy = -speed * 0.7 * (0.35 + 0.65 * (1 - y / margin));
    else if (y >= h - margin) dy = speed * 0.7 * (0.35 + 0.65 * (1 - (h - y) / margin));
    if (dx !== 0 || dy !== 0) {
      this.player.applyLookDelta(dx * dt, dy * dt, 1.6);
    }
  }

  private syncUI(): void {
    this.ui.updateStats(this.elapsed, this.checkpointIndex + 1,
      this.world.checkpoints.length, this.starsCollected, this.world.stars.length);
    this.ui.updateAmmo(this.weapon.ammo, this.weapon.maxAmmo, this.weapon.isReloading,
      this.weapon.reloadProgress);
    this.ui.updateScore(this.points, this.combo, this.comboMultiplier);
    const weaponName = document.getElementById('weapon-name');
    if (weaponName) weaponName.textContent = this.weapon.spec.name;
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);

    const now = performance.now();
    // Real elapsed time (capped) so timers/countdown stay correct even
    // on low-fps devices; physics below substeps to avoid tunnelling.
    const dt = Math.min(0.25, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.eventBeam && this.eventBeamT > 0) {
      this.eventBeamT -= dt;
      (this.eventBeam.material as THREE.LineBasicMaterial).opacity =
        Math.max(0, this.eventBeamT / 0.7) * 0.95;
      if (this.eventBeamT <= 0) {
        this.scene.remove(this.eventBeam);
        this.eventBeam.geometry.dispose();
        this.eventBeam = null;
      }
    }
    // World animates even in the menu so the course looks alive behind it.
    const carry = this.world.update(dt, this.player.position, this.player.isGrounded);
    this.targets.update(dt);
    this.effects.update(dt);
    if (this.pendingLevelTimer > 0) {
      this.pendingLevelTimer -= dt;
      if (this.pendingLevelTimer <= 0) {
        this.pendingLevel = 0;
        document.querySelectorAll('.level-btn').forEach((b) => b.classList.remove('armed'));
      }
    }
    // Auto quality: step down if the frame rate stays low.
    if (this.qualitySetting === 'auto' && this.state === 'playing') {
      this.fpsFrames += 1;
      this.fpsTime += dt;
      // 1.5s window + 45fps bar (was 4s / 38): a bad stretch now
      // sheds a tier within ~1.5s instead of dragging for 4s+.
      if (this.fpsTime >= 1.5) {
        const fps = this.fpsFrames / this.fpsTime;
        this.fpsFrames = 0;
        this.fpsTime = 0;
        if (fps < 45 && this.autoTierIndex < 2) {
          this.autoTierIndex += 1;
          this.applyQuality();
        }
      }
    }

    this.updateRemoteAvatar(dt);
    this.updateGhost(dt);
    this.updateItems(dt);
    // Ghost recording: 10Hz samples of the run clock + pose + weapon.
    // Single player only; fall penalties jump the clock and the ghost
    // timeline jumps with it, staying in sync with the recorded run.
    if (this.state === 'playing' && this.countdown <= 0 && !this.finished &&
        !this.net.connected) {
      this.recordTimer -= dt;
      if (this.recordTimer <= 0) {
        this.recordTimer = 0.1;
        const r2 = (v: number) => Math.round(v * 100) / 100;
        this.recordSamples.push([r2(this.elapsed), r2(this.player.position.x),
          r2(this.player.position.y), r2(this.player.position.z),
          r2(this.player.yaw), this.weapon.currentIndex]);
        if (this.recordSamples.length > 9000) this.recordSamples.shift();
      }
    }

    if (this.state === 'playing') {
      // Self-heal: a late network message or stray UI toggle must never
      // leave the start menu or missing touch buttons over a live race.
      if (!this.onlineOverlay && this.ui.isMenuVisible()) this.ui.hideMenu();
      if (!this.onlineOverlay && !this.touchControls.isVisible() &&
          (this.touchMode || this.shouldShowTouch())) {
        this.touchMode = true;
        this.touchControls.show();
      }
    }

    if (this.state === 'playing' && this.countdown > 0) {
      this.countdown -= dt;
      const shown = Math.ceil(this.countdown);
      if (shown !== this.lastCountdownShown && shown > 0) {
        this.lastCountdownShown = shown;
        this.ui.showCountdown(String(shown));
        this.sound.countdown(false);
      }
      if (this.countdown <= 0) {
        this.ui.showCountdown('出发！');
        this.sound.countdown(true);
        window.setTimeout(() => this.ui.showCountdown(null), 650);
        this.ui.showToast('🏁 出发！');
      }
    } else if (this.state === 'playing') {
      if (!this.finished) this.elapsed += dt;
      if (this.finishCountdown > 0 && !this.raceEnded) {
        this.finishCountdown -= dt;
        const shown = Math.ceil(this.finishCountdown);
        if (shown !== this.lastFinishShown && shown > 0 && shown <= 10) {
          this.lastFinishShown = shown;
          this.ui.showToast(this.finished
            ? `⏱️ 对方剩余 ${shown} 秒…`
            : `⏱️ 剩余 ${shown} 秒，快冲线！`);
        }
        if (this.finishCountdown <= 0) this.endRace();
      }
      this.player.setTouchMove(
        this.touchControls.moveX,
        this.touchControls.moveY,
        this.touchControls.isSprinting
      );

      this.applyEdgeTurn(dt);
      if (carry.lengthSq() > 0) this.player.position.add(carry);
      if (this.pushCooldown > 0) this.pushCooldown = Math.max(0, this.pushCooldown - dt);
      // Gentle body separation so racers cannot stand inside each other.
      if (this.net.connected) {
        const me = this.player.position;
        const dx = me.x - this.remoteTarget.x;
        const dz = me.z - this.remoteTarget.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.01 && dist < 0.95 && Math.abs(me.y - this.remoteTarget.y) < 1.8) {
          const pushOut = (0.95 - dist) * 0.6;
          me.x += (dx / dist) * pushOut;
          me.z += (dz / dist) * pushOut;
        }
      }
      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) this.combo = 0;
      }
      this.prevVelY = this.player.velocity.y;
      this.wasGrounded = this.player.isGrounded;
      const steps = Math.min(6, Math.max(1, Math.ceil(dt / (1 / 60))));
      for (let i = 0; i < steps; i++) {
        this.player.update(dt / steps, this.world.colliders);
        this.updateParkour();
        if (this.respawning) break;
      }
      if (!this.wasGrounded && this.player.isGrounded && this.prevVelY < -4) {
        this.sound.land();
        this.player.addShake(0.08);
      }
      this.updateAimAndCamera(dt);
      this.updateIndicatorAndPrompt();

      if (this.isFiring) this.tryShoot();

      const isMoving =
        Math.abs(this.player.velocity.x) > 0.2 || Math.abs(this.player.velocity.z) > 0.2;
      if (this.shotgunBoostCd > 0) this.shotgunBoostCd -= dt;
      if (this.player.isGrounded) this.shotgunBoostAirCount = 0;
      const reloadScale = this.weapon.spec.id === 'pistol' &&
        !this.player.isGrounded ? 2 : 1;
      if (this.weapon.update(dt, isMoving && this.player.isGrounded, reloadScale)) {
        this.sound.reloadDone();
      }
      this.ui.updateBoost(this.player.boostRemaining /
        (this.dailyHas('combo') ? 3.6 : 2.2));
      this.ui.setCrosshairSpread(
        this.weapon.visualSpread + (isMoving && !this.player.isGrounded ? 0.25 : 0),
        this.findGrappleAnchor() !== null);
      this.syncUI();
    }

    if (this.net.connected && this.state === 'playing') {
      this.stateSendTimer -= dt;
      if (this.stateSendTimer <= 0) {
        this.stateSendTimer = 1 / 15;
        this.net.send({
          type: 'state',
          x: this.player.position.x, y: this.player.position.y,
          z: this.player.position.z, yaw: this.player.yaw,
          level: this.level, elapsed: this.elapsed,
          raceId: this.lastRaceId, countdown: Math.max(0, this.countdown),
          events: [...this.triggeredEvents, ...this.pendingEvents],
          weapon: this.weapon.spec.id, aim: this.aiming,
          fire: this.isFiring && this.weapon.spec.id !== 'knife',
          reload: this.weapon.isReloading ? this.weapon.reloadProgress : -1,
          swing: this.weapon.swingCount, swingT: this.weapon.swingProgress,
          daily: this.daily?.date,
          item: this.raceItems ? this.itemSnapshot() : undefined,
          itemUse: this.itemUseCount,
          itemUseT: this.weapon.itemUseProgress,
          itemUseKind: this.lastUsedItem ?? undefined,
        });
      }
    }

    // Graphics layer 2 state drive: radial blur from sprint speed,
    // depth of field while aiming or on menu/pause/finish screens.
    const hSpeed = Math.hypot(this.player.velocity.x, this.player.velocity.z);
    const speed01 = this.state === 'playing' && !this.aiming
      ? Math.min(1, Math.max(0, (hSpeed - 7) / 3.5)) : 0;
    // Aim DOF: focus = crosshair ray distance (targets/obstacles,
    // throttled to ~8Hz), strength near-off so the scoped view stays
    // sharp for shooting; only a whisper of edge softening remains.
    // Menu/pause/finish keeps full-strength DOF at a fixed focus.
    if (this.aiming) {
      this.dofRayTimer -= dt;
      if (this.dofRayTimer <= 0) {
        this.dofRayTimer = 0.12;
        this.dofRaycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
        this.dofRaycaster.far = 120;
        const hits = this.dofRaycaster.intersectObjects(
          [...this.targets.getMeshes(), ...this.world.obstacles], true);
        if (hits.length > 0) {
          this.dofFocusDist = THREE.MathUtils.clamp(hits[0].distance, 4, 80);
        }
      }
    }
    const dofFocus = this.aiming ? this.dofFocusDist
      : this.state !== 'playing' ? 11 : 0;
    const dofStrength = this.aiming ? 0.15 : 1;
    this.postfx.update(dt, speed01, dofFocus, dofStrength);
    if (this.bloomPass.enabled) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  };


  private updateAimAndCamera(dt: number): void {
    const scoped = this.aiming && this.weapon.spec.id === 'sniper';
    this.weapon.aiming = this.aiming;
    this.weapon.scoped = scoped;
    this.player.aimSensitivityScale = scoped ? 0.32 : this.aiming ? 0.62 : 1;
    document.body.classList.toggle('scoped', scoped);
    const sprinting = this.player.isSprinting &&
      Math.hypot(this.player.velocity.x, this.player.velocity.z) > 7;
    const targetFov = scoped ? 34 : this.aiming ? 62 : sprinting ? 83 : 75;
    this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 10);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
    const lines = document.getElementById('speed-lines');
    if (lines) lines.style.opacity = sprinting && !this.aiming ? '1' : '0';
    // Grapple rope follows the player.
    if (this.grappleLine) {
      if (!this.player.grappleTarget) this.clearGrappleLine();
      else {
        const attr = this.grappleLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        attr.setXYZ(0, this.player.position.x, this.player.position.y + 1.4, this.player.position.z);
        attr.setXYZ(1, this.player.grappleTarget.x, this.player.grappleTarget.y, this.player.grappleTarget.z);
        attr.needsUpdate = true;
      }
    }
  }

  private updateIndicatorAndPrompt(): void {
    // Next-target (or finish) direction indicator.
    const nearest = this.targets.nearestAlive(this.player.position);
    const goal = nearest?.pos ?? this.world.finishPos.clone().add(new THREE.Vector3(0, 2, 0));
    const dist = nearest?.dist ?? this.player.position.distanceTo(goal);
    const projected = goal.clone().project(this.camera);
    const behind = projected.z > 1;
    let nx = projected.x;
    let ny = projected.y;
    if (behind) { nx = -nx; ny = -1; }
    const onScreen = !behind && Math.abs(nx) < 0.82 && Math.abs(ny) < 0.78;
    const cx = (Math.max(-0.92, Math.min(0.92, nx)) * 0.5 + 0.5) * window.innerWidth;
    const cy = (-Math.max(-0.86, Math.min(0.86, ny)) * 0.5 + 0.5) * window.innerHeight;
    const angle = Math.atan2(cx - window.innerWidth / 2, -(cy - window.innerHeight / 2)) * 180 / Math.PI;
    if (dist > 4) {
      const color = nearest?.kind === 'lift' ? '#ff6b2c'
        : nearest?.kind === 'shortcut' ? '#a78bfa'
        : nearest?.kind === 'sniper' ? '#8b5cf6' : '';
      this.ui.showIndicator(cx, cy, onScreen ? 0 : angle, dist, onScreen ? '◆' : '▲', color);
    } else {
      this.ui.hideIndicator();
    }
    // Grapple context prompt.
    const anchor = this.findGrappleAnchor();
    this.ui.showPrompt(anchor && !this.player.grappleTarget ? '🪝 按 E 抓钩' : null);
  }

  private updateParkour(): void {
    if (this.respawning) return;
    const pos = this.player.position;
    const dt = 1 / 60;

    // Portals.
    if (this.portalCooldown > 0) this.portalCooldown -= dt;
    if (this.portalCooldown <= 0) {
      for (const portal of this.world.portals) {
        if (Math.hypot(pos.x - portal.position.x, pos.z - portal.position.z) < 2.3 &&
            Math.abs(pos.y - portal.position.y) < 3.4) {
          this.effects.burst(pos.clone().add(new THREE.Vector3(0, 1.5, 0)), 0x22d3ee, 22, 3.6, false, 1);
          this.player.teleport(portal.exit, portal.exitYaw);
          this.portalCooldown = 1.2;
          this.sound.portal();
          this.ui.showToast('🌀 传送！');
          return;
        }
      }
    }

    // Wall-running: airborne next to a red wall while moving forward.
    let wallSide = 0;
    if (!this.player.isGrounded && !this.player.grappleTarget && this.player.wallRunCooldown <= 0) {
      for (const wall of this.world.wallRunWalls) {
        const expanded = wall.clone().expandByScalar(1.05);
        if (expanded.containsPoint(pos) &&
            pos.y > wall.min.y - 0.5 && pos.y < wall.max.y - 2.2) {
          wallSide = pos.x < (wall.min.x + wall.max.x) / 2 ? 1 : -1;
          break;
        }
      }
    }
    const wasWallRunning = this.player.wallRunning;
    this.player.wallRunning = wallSide !== 0;
    this.player.wallSide = wallSide;
    if (this.player.wallRunning && !wasWallRunning) {
      this.ui.showToast('🧗 墙壁跑！空格可蹬墙跳');
    }

    // Wind gusts and low gravity zones.
    let inLowGrav = false;
    for (const zone of this.world.lowGravZones) {
      if (zone.containsPoint(pos)) inLowGrav = true;
    }
    const wasLowGrav = this.player.gravityScale < 1;
    this.player.gravityScale = inLowGrav ? 0.32
      : this.dailyHas('lowgrav') ? 0.55 : 1;
    if (inLowGrav && !wasLowGrav) this.ui.showToast('🌙 低重力区域，跳得更远！');
    for (const zone of this.world.windZones) {
      if (zone.box.containsPoint(pos)) this.player.applyWind(zone.force, dt);
    }
    // Daily wind: course runs toward -z, so headwind pushes +z.
    if (this.dailyHas('headwind')) {
      this.player.applyWind(new THREE.Vector3(0, 0, 3), dt);
    } else if (this.dailyHas('tailwind')) {
      this.player.applyWind(new THREE.Vector3(0, 0, -3), dt);
    }

    // Ice, conveyors and updraft fans.
    const wasIce = this.player.onIce;
    this.player.onIce = this.world.iceZones.some((z) => z.containsPoint(pos));
    if (this.player.onIce && !wasIce && this.player.isGrounded) {
      this.ui.showToast('🧊 冰面很滑，小心刹车！');
    }
    if (this.player.isGrounded) {
      for (const zone of this.world.conveyorZones) {
        if (zone.box.containsPoint(pos)) this.player.applyWind(zone.force, dt * 3.2);
      }
    }
    for (const zone of this.world.updraftZones) {
      if (zone.containsPoint(pos)) {
        this.player.velocity.y = Math.max(this.player.velocity.y, 7.5);
        this.player.isGrounded = false;
      }
    }

    // Bounce / speed pads.
    if (this.player.isGrounded) {
      for (const pad of this.world.bouncePads) {
        if (Math.hypot(pos.x - pad.x, pos.z - pad.z) < pad.radius &&
            Math.abs(pos.y - pad.topY) < 0.6) {
          this.player.bounce(13.5);
          this.sound.bounce();
          this.effects.burst(pos.clone(), 0xec4899, 14, 3, false, 3);
          this.ui.showToast('🌀 弹跳！');
        }
      }
      for (const pad of this.world.speedPads) {
        if (Math.hypot(pos.x - pad.x, pos.z - pad.z) < pad.radius &&
            Math.abs(pos.y - pad.topY) < 0.6) {
          this.player.boost(1.4);
        }
      }
    }

    // Stars.
    for (const star of this.world.stars) {
      if (star.taken) continue;
      const m = star.mesh.position;
      if (Math.hypot(pos.x - m.x, pos.z - m.z) < 1.25 &&
          Math.abs(pos.y + 1.0 - m.y) < 1.7) {
        this.collectStar(star);
      }
    }

    // Checkpoints.
    this.world.checkpoints.forEach((cp, i) => {
      if (i <= this.checkpointIndex) return;
      if (Math.hypot(pos.x - cp.position.x, pos.z - cp.position.z) < 2.2 &&
          Math.abs(pos.y - cp.position.y) < 2.5) {
        this.checkpointIndex = i;
        this.world.markCheckpoint(i);
        this.sound.checkpoint();
        this.effects.burst(cp.position.clone().add(new THREE.Vector3(0, 1.6, 0)), 0x4ade80, 20, 3.4, false, 2);
        this.addScore(25, '✅ 检查点');
        if (cp.route === 'pro') {
          this.routePro = true;
          this.ui.showToast('🔥 高手路线！冲刺跳过高线平台');
        } else if (i === 0) {
          this.ui.showToast('🟠 打橙色菱形靶走高手路线，🟣 紫靶开捷径门');
        } else {
          this.ui.showToast(`✅ 检查点 ${i + 1} 已激活`);
        }
      }
    });

    // Fell into the lava.
    if (pos.y < -3) {
      this.respawnAtCheckpoint(true);
      return;
    }

    // Finish ring.
    const f = this.world.finishPos;
    if (!this.finished &&
        Math.hypot(pos.x - f.x, pos.z - f.z) < 2.4 &&
        Math.abs(pos.y - f.y) < 3) {
      this.finishRun();
    }
  }
}
