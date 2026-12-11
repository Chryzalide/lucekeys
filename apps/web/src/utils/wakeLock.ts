interface WakeLockSentinelLike {
  released?: boolean;
  release(): Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinelLike>;
  };
}

/**
 * Maintient l'écran de la tablette Android éveillé pendant l'utilisation du micro piano.
 */
export class ScreenWakeLockController {
  private sentinel: WakeLockSentinelLike | null = null;
  private wanted = false;
  private visibilityBound = false;

  private readonly onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible' && this.wanted) {
      void this.requestLock();
    }
  };

  public async acquire(): Promise<void> {
    this.wanted = true;
    if (typeof document !== 'undefined' && !this.visibilityBound) {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
      this.visibilityBound = true;
    }
    await this.requestLock();
  }

  public async release(): Promise<void> {
    this.wanted = false;
    if (typeof document !== 'undefined' && this.visibilityBound) {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
      this.visibilityBound = false;
    }
    if (this.sentinel) {
      const cur = this.sentinel;
      this.sentinel = null;
      try {
        await cur.release();
      } catch {
        // Ignorer si déjà libéré par le navigateur
      }
    }
  }

  private async requestLock(): Promise<void> {
    if (!this.wanted || typeof navigator === 'undefined') return;
    const nav = navigator as unknown as NavigatorWithWakeLock;
    if (!nav.wakeLock?.request) return;
    if (this.sentinel && !this.sentinel.released) return;
    try {
      const lock = await nav.wakeLock.request('screen');
      if (!this.wanted) {
        await lock.release().catch(() => undefined);
        return;
      }
      this.sentinel = lock;
      lock.addEventListener?.('release', () => {
        if (this.sentinel === lock) {
          this.sentinel = null;
        }
      });
    } catch {
      // Silencieux si non supporté ou économie batterie
    }
  }
}
