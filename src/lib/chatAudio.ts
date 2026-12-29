const SOUND_PREF_KEY = 'wealthon_chat_sound_enabled';

export const NOTIFICATION_SOUND_URL =
  '/assets/aistudio/universfield-new-notification-065-494546_54630ad0.mp3';

let sharedAudioCtx: AudioContext | null = null;
let decodedBuffer: AudioBuffer | null = null;
let loadingBufferPromise: Promise<AudioBuffer | null> | null = null;
let fallbackAudioEl: HTMLAudioElement | null = null;
let listenersAttached = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

function getFallbackAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!fallbackAudioEl) {
    try {
      fallbackAudioEl = new Audio(NOTIFICATION_SOUND_URL);
      fallbackAudioEl.preload = 'auto';
      fallbackAudioEl.volume = 0.9;
    } catch {
      return null;
    }
  }
  return fallbackAudioEl;
}

async function preloadNotificationBuffer(): Promise<AudioBuffer | null> {
  if (decodedBuffer) return decodedBuffer;
  if (loadingBufferPromise) return loadingBufferPromise;
  const ctx = getAudioContext();
  if (!ctx || typeof fetch === 'undefined') return null;

  loadingBufferPromise = (async () => {
    try {
      const resp = await fetch(NOTIFICATION_SOUND_URL, { cache: 'force-cache' });
      if (!resp.ok) return null;
      const arr = await resp.arrayBuffer();
      const buffer = await ctx.decodeAudioData(arr);
      decodedBuffer = buffer;
      return buffer;
    } catch {
      return null;
    } finally {
      loadingBufferPromise = null;
    }
  })();

  return loadingBufferPromise;
}

function playFallbackTone(ctx: AudioContext): void {
  try {
    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: 0, dur: 0.14, gain: 0.16 },
      { freq: 1174.66, start: 0.12, dur: 0.24, gain: 0.18 },
    ];
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.dur + 0.02);
    }
  } catch {
    // Ignore fallback tone errors
  }
}

function vibratePhone(): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([140, 60, 140]);
    } catch {
      // Ignore vibration API errors
    }
  }
}

export function isChatSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = window.localStorage.getItem(SOUND_PREF_KEY);
    if (val === 'false' || val === '0') return false;
    return true;
  } catch {
    return true;
  }
}

export function setChatSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

export function unlockChatAudio(): void {
  const ctx = getAudioContext();
  if (ctx) {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Autoplay policies may still block until next gesture
      });
    }
    void preloadNotificationBuffer();
  }
  const el = getFallbackAudioElement();
  if (el) {
    el.load();
  }
}

export function installChatAudioUnlockListeners(): void {
  if (typeof window === 'undefined' || listenersAttached) return;
  listenersAttached = true;
  void preloadNotificationBuffer();
  const handler = () => {
    unlockChatAudio();
    window.removeEventListener('pointerdown', handler);
    window.removeEventListener('keydown', handler);
  };
  window.addEventListener('pointerdown', handler, { passive: true });
  window.addEventListener('keydown', handler, { passive: true });
}

/**
 * Plays the custom WealthOn MP3 notification sound (with Web Audio buffer caching
 * and HTMLAudioElement fallback) plus phone vibration when supported.
 */
export function playChatNotificationSound(force = false): void {
  if (!force && !isChatSoundEnabled()) return;
  vibratePhone();

  const ctx = getAudioContext();
  if (ctx) {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (decodedBuffer && ctx.state === 'running') {
      try {
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        source.buffer = decodedBuffer;
        gain.gain.value = 0.9;
        source.connect(gain);
        gain.connect(ctx.destination);
        source.start(0);
        return;
      } catch {
        // Fall through to HTMLAudioElement
      }
    }
  }

  const el = getFallbackAudioElement();
  if (el) {
    try {
      el.currentTime = 0;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          if (ctx) {
            void preloadNotificationBuffer().then((buf) => {
              if (buf && ctx.state === 'running') {
                try {
                  const source = ctx.createBufferSource();
                  source.buffer = buf;
                  source.connect(ctx.destination);
                  source.start(0);
                } catch {
                  playFallbackTone(ctx);
                }
              } else {
                playFallbackTone(ctx);
              }
            });
          }
        });
      }
      return;
    } catch {
      // Fall through to tone
    }
  }

  if (ctx) {
    playFallbackTone(ctx);
  }
}

export function getSupportedRecorderMimeType(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Try next
    }
  }
  return '';
}

export function formatVoiceDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
