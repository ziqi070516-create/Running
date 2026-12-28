export interface TouchCallbacks {
  onLook: (dx: number, dy: number) => void;
  onFireStart: () => void;
  onFireEnd: () => void;
  onJump: () => void;
  onReload: () => void;
  onPause: () => void;
  onSwitch: () => void;
  onGrapple: () => void;
  onPush: () => void;
  onItem: () => void;
  /** Toggle ADS/scope; returns the new aiming state for button styling. */
  onAimToggle: () => boolean;
}

export class TouchControls {
  public moveX = 0;
  public moveY = 0;
  public isSprinting = false;

  private readonly root = document.getElementById('touch-controls') as HTMLDivElement;
  private readonly joystickZone = document.getElementById('joystick-zone') as HTMLDivElement;
  private readonly joystickBase = document.getElementById('joystick-base') as HTMLDivElement;
  private readonly joystickKnob = document.getElementById('joystick-knob') as HTMLDivElement;
  private readonly lookZone = document.getElementById('look-zone') as HTMLDivElement;

  private readonly btnFire = document.getElementById('btn-fire') as HTMLButtonElement;
  private readonly btnJump = document.getElementById('btn-jump') as HTMLButtonElement;
  private readonly btnReload = document.getElementById('btn-reload') as HTMLButtonElement;
  private readonly btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
  private readonly btnSwitch = document.getElementById('btn-switch') as HTMLButtonElement;
  private readonly btnGrapple = document.getElementById('btn-grapple') as HTMLButtonElement;
  private readonly btnPush = document.getElementById('btn-push') as HTMLButtonElement;
  private readonly btnAim = document.getElementById('btn-aim') as HTMLButtonElement;
  private readonly btnItem = document.getElementById('btn-item') as HTMLButtonElement | null;

  private readonly callbacks: TouchCallbacks;
  private readonly maxRadius = 42;

  private joystickTouchId: number | null = null;
  private lookTouchId: number | null = null;
  private fireTouchId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;

  constructor(callbacks: TouchCallbacks) {
    this.callbacks = callbacks;
    this.bindEvents();
  }

  public show(): void {
    document.body.classList.add('touch-mode');
    this.root.classList.remove('hidden');
  }

  public isVisible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  public setAimActive(active: boolean): void {
    this.btnAim?.classList.toggle('active', active);
  }

  public hide(): void {
    document.body.classList.remove('touch-mode');
    this.root.classList.add('hidden');
    this.reset();
  }

  public reset(): void {
    this.joystickTouchId = null;
    this.lookTouchId = null;
    this.fireTouchId = null;
    this.moveX = 0;
    this.moveY = 0;
    this.isSprinting = false;
    this.joystickKnob.style.transform = 'translate(-50%, -50%)';
    this.btnFire.classList.remove('active');
    this.btnAim?.classList.remove('active');
    this.callbacks.onFireEnd();
    // Aim state is owned by Game (toggle); it resets aim itself on
    // pause/respawn/switch and syncs this button via setAimActive.
  }

  private bindEvents(): void {
    // Virtual Joystick
    this.joystickZone.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        if (this.joystickTouchId !== null) return;
        const touch = e.changedTouches[0];
        if (!touch) return;
        this.joystickTouchId = touch.identifier;
        this.updateJoystick(touch.clientX, touch.clientY);
      },
      { passive: false }
    );

    this.joystickZone.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        if (this.joystickTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const touch = e.changedTouches[i];
          if (touch.identifier === this.joystickTouchId) {
            this.updateJoystick(touch.clientX, touch.clientY);
            break;
          }
        }
      },
      { passive: false }
    );

    const endJoystick = (e: TouchEvent) => {
      if (this.joystickTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.joystickTouchId) {
          this.joystickTouchId = null;
          this.moveX = 0;
          this.moveY = 0;
          this.isSprinting = false;
          this.joystickKnob.style.transform = 'translate(-50%, -50%)';
          break;
        }
      }
    };
    this.joystickZone.addEventListener('touchend', endJoystick, { passive: false });
    this.joystickZone.addEventListener('touchcancel', endJoystick, { passive: false });

    // Right-side Touch Look
    this.lookZone.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        if (this.lookTouchId !== null) return;
        const touch = e.changedTouches[0];
        if (!touch) return;
        this.lookTouchId = touch.identifier;
        this.lookLastX = touch.clientX;
        this.lookLastY = touch.clientY;
      },
      { passive: false }
    );

    this.lookZone.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        if (this.lookTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const touch = e.changedTouches[i];
          if (touch.identifier === this.lookTouchId) {
            const dx = touch.clientX - this.lookLastX;
            const dy = touch.clientY - this.lookLastY;
            this.lookLastX = touch.clientX;
            this.lookLastY = touch.clientY;
            this.callbacks.onLook(dx, dy);
            break;
          }
        }
      },
      { passive: false }
    );

    const endLook = (e: TouchEvent) => {
      if (this.lookTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.lookTouchId) {
          this.lookTouchId = null;
          break;
        }
      }
    };
    this.lookZone.addEventListener('touchend', endLook, { passive: false });
    this.lookZone.addEventListener('touchcancel', endLook, { passive: false });

    // Fire Button (hold for continuous fire)
    this.btnFire.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        if (this.fireTouchId !== null) return;
        const touch = e.changedTouches[0];
        if (!touch) return;
        this.fireTouchId = touch.identifier;
        this.btnFire.classList.add('active');
        this.callbacks.onFireStart();
      },
      { passive: false }
    );

    const endFire = (e: TouchEvent) => {
      if (this.fireTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.fireTouchId) {
          this.fireTouchId = null;
          this.btnFire.classList.remove('active');
          this.callbacks.onFireEnd();
          break;
        }
      }
    };
    this.btnFire.addEventListener('touchend', endFire, { passive: false });
    this.btnFire.addEventListener('touchcancel', endFire, { passive: false });

    // Jump, Reload, Pause
    this.btnJump.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        this.callbacks.onJump();
      },
      { passive: false }
    );

    this.btnReload.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        this.callbacks.onReload();
      },
      { passive: false }
    );

    this.btnPause.addEventListener('click', (e) => {
      e.preventDefault();
      this.callbacks.onPause();
    });

    this.btnSwitch.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.callbacks.onSwitch();
    }, { passive: false });
    this.btnSwitch.addEventListener('click', (e) => {
      e.preventDefault();
      this.callbacks.onSwitch();
    });
    this.btnGrapple.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.callbacks.onGrapple();
    }, { passive: false });
    this.btnGrapple.addEventListener('click', (e) => {
      e.preventDefault();
      this.callbacks.onGrapple();
    });
    this.btnPush.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.callbacks.onPush();
    }, { passive: false });
    this.btnPush.addEventListener('click', (e) => {
      e.preventDefault();
      this.callbacks.onPush();
    });
    // Toggle aim (ADS / sniper scope), mirrors right-click toggle:
    // tap once to aim, tap again to cancel.
    this.btnAim.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.setAimActive(this.callbacks.onAimToggle());
    }, { passive: false });
    this.btnItem?.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.callbacks.onItem();
    }, { passive: false });
    this.btnItem?.addEventListener('click', (e) => {
      e.preventDefault();
      this.callbacks.onItem();
    });
  }

  private updateJoystick(clientX: number, clientY: number): void {
    const rect = this.joystickBase.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    let dx = clientX - centerX;
    let dy = clientY - centerY;
    const dist = Math.hypot(dx, dy);

    if (dist > this.maxRadius) {
      const scale = this.maxRadius / dist;
      dx *= scale;
      dy *= scale;
    }

    this.joystickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;

    const normDist = Math.min(1, dist / this.maxRadius);
    this.moveX = dx / this.maxRadius;
    this.moveY = -dy / this.maxRadius; // up on screen = forward (+1)
    this.isSprinting = normDist >= 0.85;
  }
}
