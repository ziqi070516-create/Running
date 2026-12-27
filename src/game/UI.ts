export type MenuMode = 'start' | 'paused' | 'gameover';

export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export class UI {
  private readonly progressFill = document.getElementById('hp-bar-fill') as HTMLDivElement;
  private readonly timeValue = document.getElementById('hp-value') as HTMLSpanElement;
  private readonly checkpointValue = document.getElementById('kills-value') as HTMLSpanElement;
  private readonly starValue = document.getElementById('score-value') as HTMLSpanElement;

  private readonly ammoPanel = document.getElementById('ammo-panel') as HTMLDivElement;
  private readonly ammoCurrent = document.getElementById('ammo-current') as HTMLSpanElement;
  private readonly ammoMax = document.getElementById('ammo-max') as HTMLSpanElement;

  private readonly crosshair = document.getElementById('crosshair') as HTMLDivElement;
  private readonly damageVignette = document.getElementById('damage-vignette') as HTMLDivElement;
  private readonly toast = document.getElementById('toast') as HTMLDivElement;

  private readonly menuOverlay = document.getElementById('menu-overlay') as HTMLDivElement;
  private readonly menuTitle = document.getElementById('menu-title') as HTMLHeadingElement;
  private readonly menuSubtitle = document.getElementById('menu-subtitle') as HTMLParagraphElement;
  private readonly menuStats = document.getElementById('menu-stats') as HTMLDivElement;
  private readonly finalTime = document.getElementById('final-kills') as HTMLElement;
  private readonly finalStars = document.getElementById('final-score') as HTMLElement;
  private readonly startBtn = document.getElementById('start-btn') as HTMLButtonElement;

  private hitTimer: number | null = null;
  private damageTimer: number | null = null;
  private toastTimer: number | null = null;

  public onStartClick(handler: (e: MouseEvent) => void): void {
    this.startBtn.addEventListener('click', handler);
  }

  public updateStats(time: number, checkpoint: number, checkpoints: number,
                     stars: number, totalStars: number): void {
    this.timeValue.textContent = formatTime(time);
    this.checkpointValue.textContent = `${checkpoint}/${checkpoints}`;
    this.starValue.textContent = `${stars}/${totalStars}`;
    const progress = checkpoints === 0 ? 0 : (checkpoint / (checkpoints + 1)) * 100;
    this.progressFill.style.width = `${Math.min(100, progress)}%`;
    this.progressFill.style.backgroundColor = '#38bdf8';
  }

  public updateAmmo(current: number, max: number, isReloading: boolean): void {
    this.ammoCurrent.textContent = current < 0 ? '∞' : String(current);
    this.ammoMax.textContent = max < 0 ? '∞' : String(max);
    this.ammoCurrent.classList.toggle('low', current <= 8);
    this.ammoPanel.classList.toggle('reloading', isReloading);
  }

  public showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.add('show');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toast.classList.remove('show');
      this.toastTimer = null;
    }, 2400);
  }

  public flashCrosshair(): void {
    this.crosshair.classList.add('hit');
    if (this.hitTimer !== null) window.clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => {
      this.crosshair.classList.remove('hit');
      this.hitTimer = null;
    }, 110);
  }

  public flashDamage(): void {
    this.damageVignette.classList.add('active');
    if (this.damageTimer !== null) window.clearTimeout(this.damageTimer);
    this.damageTimer = window.setTimeout(() => {
      this.damageVignette.classList.remove('active');
      this.damageTimer = null;
    }, 180);
  }

  public showMenu(mode: MenuMode, time = 0, stars = 0, best = 0): void {
    this.menuOverlay.classList.remove('hidden');
    if (mode === 'start') {
      this.menuTitle.textContent = '霓虹跑酷：靶场冲刺';
      this.menuSubtitle.textContent =
        '在熔岩上方的浮岛间跑酷冲刺！跳平台、走独木桥、踩弹跳与加速垫，射爆红色靶子升起能量桥，收集星星，冲向终点光环。掉下去会回到检查点并罚时 3 秒。';
      this.startBtn.textContent = '点击开始跑酷';
      this.menuStats.classList.add('hidden');
    } else if (mode === 'paused') {
      this.menuTitle.textContent = '游戏已暂停';
      this.menuSubtitle.textContent = '计时已暂停。点击下方按钮继续冲刺，终点光环就在前方！';
      this.startBtn.textContent = '继续游戏';
      this.menuStats.classList.add('hidden');
    } else {
      this.menuTitle.textContent = '🏁 冲线成功！';
      this.menuSubtitle.textContent = best > 0 && time <= best
        ? '新纪录！你刷新了自己的最佳成绩，再来一局挑战更快的路线和全部星星吧。'
        : '跑完全程！再来一局，试试收集全部星星并刷新最佳用时。';
      this.startBtn.textContent = '再来一局';
      this.finalTime.textContent = `${formatTime(time)}（最佳 ${best > 0 ? formatTime(best) : '--'}）`;
      this.finalStars.textContent = `${stars} ⭐`;
      this.menuStats.classList.remove('hidden');
    }
  }

  public isMenuVisible(): boolean {
    return !this.menuOverlay.classList.contains('hidden');
  }

  public hideMenu(): void {
    this.menuOverlay.classList.add('hidden');
    this.startBtn.blur();
  }
}
