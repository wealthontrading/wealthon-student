import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { LessonProgressView, StudentLesson } from '../shared/types';
import { formatDuration } from '../lib/api';
import { saveLessonProgress } from '../lib/firestoreStore';
import { BullLoader } from './BrandUI';

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  mute?: () => void;
  unMute?: () => void;
  isMuted?: () => boolean;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setPlaybackRate?: (suggestedRate: number) => void;
  setPlaybackQuality?: (suggestedQuality: string) => void;
  getPlaybackQuality?: () => string;
  getAvailableQualityLevels?: () => string[];
  loadVideoById?: (opts: {
    videoId: string;
    startSeconds?: number;
    suggestedQuality?: string;
  }) => void;
  cueVideoById?: (opts: {
    videoId: string;
    startSeconds?: number;
    suggestedQuality?: string;
  }) => void;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    el: HTMLElement | string,
    options: {
      videoId: string;
      host?: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (ev: { target: YTPlayerInstance }) => void;
        onStateChange?: (ev: { data: number; target: YTPlayerInstance }) => void;
        onPlaybackQualityChange?: (ev: { data: string; target: YTPlayerInstance }) => void;
        onError?: (ev: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (previousReady) previousReady();
      if (window.YT && window.YT.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API failed to initialize.'));
      }
    };

    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Could not load video player script.'));
      };
      document.head.appendChild(script);
    }

    window.setTimeout(() => {
      if (window.YT && window.YT.Player) {
        resolve(window.YT);
      }
    }, 4000);
  });

  return ytApiPromise;
}

interface FullscreenEl extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface FullscreenDoc extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

function canNativeFullscreen(el: HTMLElement | null): boolean {
  if (!el) return false;
  const target = el as FullscreenEl;
  return Boolean(target.requestFullscreen || target.webkitRequestFullscreen);
}

function requestPlayerFullscreen(el: HTMLElement | null, onFallback: () => void) {
  if (!canNativeFullscreen(el)) {
    onFallback();
    return;
  }
  const target = el as FullscreenEl;
  const req = target.requestFullscreen?.bind(target) ?? target.webkitRequestFullscreen?.bind(target);
  if (!req) {
    onFallback();
    return;
  }
  Promise.resolve(req())
    .then(() => {
      const ori = (screen as Screen & { orientation?: { lock?: (m: string) => Promise<void> } })
        .orientation;
      ori?.lock?.('landscape').catch(() => {});
    })
    .catch(() => {
      onFallback();
    });
}

function exitPlayerFullscreen() {
  const doc = document as FullscreenDoc;
  if (doc.fullscreenElement && doc.exitFullscreen) {
    void doc.exitFullscreen().catch(() => {});
  } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
    void doc.webkitExitFullscreen();
  }
  const ori = (screen as Screen & { orientation?: { unlock?: () => void } }).orientation;
  try {
    ori?.unlock?.();
  } catch {
    // ignore
  }
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;
const CONTROLS_AUTO_HIDE_MS = 3000;
const QUALITY_STORAGE_KEY = 'wealthon_video_quality';

interface QualityOption {
  value: string;
  label: string;
  shortLabel: string;
}

const QUALITY_OPTIONS: readonly QualityOption[] = [
  { value: 'auto', label: 'Auto (Recommended)', shortLabel: 'Auto' },
  { value: 'hd1080', label: '1080p Full HD', shortLabel: '1080p' },
  { value: 'hd720', label: '720p HD', shortLabel: '720p' },
  { value: 'large', label: '480p Standard', shortLabel: '480p' },
  { value: 'medium', label: '360p Data Saver', shortLabel: '360p' },
  { value: 'small', label: '240p Low', shortLabel: '240p' },
];

function getQualityShortLabel(q: string): string {
  return QUALITY_OPTIONS.find((opt) => opt.value === q)?.shortLabel ?? 'Auto';
}

function readSavedQuality(): string {
  try {
    const saved = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    if (saved && QUALITY_OPTIONS.some((o) => o.value === saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return 'hd720';
}

// Memoized Drive iframe prevents parent progress ticks from re-rendering the video stream
const DrivePreviewFrame = React.memo(function DrivePreviewFrame({
  fileId,
  title,
  frameRef,
  isFullscreen,
  isPseudoFullscreen,
}: {
  fileId: string;
  title: string;
  frameRef: React.RefObject<HTMLDivElement | null>;
  isFullscreen: boolean;
  isPseudoFullscreen: boolean;
}) {
  const fsActive = isFullscreen || isPseudoFullscreen;
  return (
    <div
      ref={frameRef}
      className={`relative w-full bg-[#111114] overflow-hidden no-ios-callout ${
        isPseudoFullscreen
          ? 'fixed inset-0 z-50 w-screen h-[100dvh] overscroll-contain'
          : isFullscreen
            ? 'h-[100dvh] w-screen'
            : 'aspect-video sm:rounded-xl'
      }`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <iframe
        src={`https://drive.google.com/file/d/${fileId}/preview`}
        title={title}
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
        allowFullScreen
        loading="eager"
        sandbox="allow-scripts allow-same-origin allow-presentation"
        referrerPolicy="strict-origin-when-cross-origin"
        className="absolute inset-0 w-full h-full border-0 block"
      />
      {/* Top-right shield blocks pop-out / share button */}
      <div
        className="absolute top-0 right-0 w-12 h-10 sm:w-14 sm:h-12 z-10 bg-[#111114]/95 pointer-events-auto"
        aria-hidden="true"
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
      />
      {fsActive && <span className="sr-only">Fullscreen active</span>}
    </div>
  );
});

interface YouTubeLessonPlayerProps {
  studentUid: string;
  lesson: StudentLesson;
  onProgressSaved: (lessonId: string, progress: LessonProgressView) => void;
}

export function YouTubeLessonPlayer({
  studentUid,
  lesson,
  onProgressSaved,
}: YouTubeLessonPlayerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const frameWrapperRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const pendingPlayRef = useRef<boolean>(false);

  const lastSampleTimeRef = useRef<number>(lesson.progress.lastPositionSeconds || 0);
  const lastSyncedTimeRef = useRef<number>(lesson.progress.lastPositionSeconds || 0);
  const knownDurationRef = useRef<number>(lesson.progress.videoDurationSeconds || lesson.durationSeconds || 0);
  const isPlayingRef = useRef<boolean>(false);
  const syncingRef = useRef<boolean>(false);
  const lessonIdRef = useRef<string>(lesson.id);
  const courseIdRef = useRef<string>(lesson.courseId || 'course_1');
  const moduleIdRef = useRef<string>(lesson.moduleId);
  const studentUidRef = useRef<string>(studentUid);
  const onProgressSavedRef = useRef(onProgressSaved);

  const [playerError, setPlayerError] = useState<string | null>(null);
  const [resumedFrom, setResumedFrom] = useState<number | null>(null);
  const [liveTime, setLiveTime] = useState<number>(lesson.progress.lastPositionSeconds || 0);
  const [durationSec, setDurationSec] = useState<number>(
    lesson.progress.videoDurationSeconds || lesson.durationSeconds || 0
  );
  const [playerReady, setPlayerReady] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [initialSettling, setInitialSettling] = useState(false);
  const [isEnded, setIsEnded] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [selectedQuality, setSelectedQuality] = useState<string>(() => readSavedQuality());
  const [activeQuality, setActiveQuality] = useState<string>('');
  const [availableQualities, setAvailableQualities] = useState<string[]>([]);
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
  const [overlayQualityOpen, setOverlayQualityOpen] = useState(false);
  const [waitingForReady, setWaitingForReady] = useState(false);
  const preferredQualityRef = useRef<string>(readSavedQuality());
  const isSeekingRef = useRef<boolean>(false);
  const pendingSeekRef = useRef<number | null>(null);
  const lastLiveSecondRef = useRef<number>(Math.floor(lesson.progress.lastPositionSeconds || 0));
  const lastDurationSecondRef = useRef<number>(
    Math.floor(lesson.progress.videoDurationSeconds || lesson.durationSeconds || 0)
  );
  const settleTimerRef = useRef<number | null>(null);
  const bufferDelayTimerRef = useRef<number | null>(null);
  const bufferSafetyTimerRef = useRef<number | null>(null);
  const pendingPlayFallbackRef = useRef<number | null>(null);
  const qualityVerifyTimerRef = useRef<number | null>(null);
  const hasSettledRef = useRef<boolean>(false);

  const isFullscreen = isNativeFullscreen || isPseudoFullscreen;

  const clearSafetyTimers = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (bufferDelayTimerRef.current !== null) {
      window.clearTimeout(bufferDelayTimerRef.current);
      bufferDelayTimerRef.current = null;
    }
    if (bufferSafetyTimerRef.current !== null) {
      window.clearTimeout(bufferSafetyTimerRef.current);
      bufferSafetyTimerRef.current = null;
    }
    if (pendingPlayFallbackRef.current !== null) {
      window.clearTimeout(pendingPlayFallbackRef.current);
      pendingPlayFallbackRef.current = null;
    }
    if (qualityVerifyTimerRef.current !== null) {
      window.clearTimeout(qualityVerifyTimerRef.current);
      qualityVerifyTimerRef.current = null;
    }
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleControlsHide = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, CONTROLS_AUTO_HIDE_MS);
  }, [clearHideTimer]);

  const revealControlsTemporarily = useCallback(() => {
    setControlsVisible(true);
    scheduleControlsHide();
  }, [scheduleControlsHide]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      clearSafetyTimers();
    };
  }, [clearHideTimer, clearSafetyTimers]);

  useEffect(() => {
    const onFsChange = () => {
      const doc = document as FullscreenDoc;
      setIsNativeFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Lock body scroll in CSS fallback fullscreen mode on iOS
  useEffect(() => {
    if (!isPseudoFullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isPseudoFullscreen]);

  lessonIdRef.current = lesson.id;
  courseIdRef.current = lesson.courseId || 'course_1';
  moduleIdRef.current = lesson.moduleId;
  studentUidRef.current = studentUid;
  onProgressSavedRef.current = onProgressSaved;

  const isGoogleDrive = lesson.youtubeVideoId.startsWith('gdrive:');
  const googleDriveId = isGoogleDrive ? lesson.youtubeVideoId.slice(7) : '';

  // Silent background sync for Drive lessons — every 15s
  useEffect(() => {
    if (!isGoogleDrive) return;
    setPlayerError(null);
    setResumedFrom(null);

    let elapsed = lesson.progress.lastPositionSeconds || 0;
    const dur = lesson.progress.videoDurationSeconds || lesson.durationSeconds || 0;
    lastSampleTimeRef.current = elapsed;
    lastSyncedTimeRef.current = elapsed;
    knownDurationRef.current = dur;

    const flush = (event: 'tick' | 'pause', keepalive = false) => {
      if (document.visibilityState !== 'visible' && !keepalive) return;
      const prev = lastSyncedTimeRef.current;
      const next = dur > 0 ? Math.min(dur, elapsed) : elapsed;
      const delta = Math.max(0, Math.min(60, next - prev));
      lastSyncedTimeRef.current = next;
      lastSampleTimeRef.current = next;
      if (!studentUidRef.current) return;
      void saveLessonProgress(studentUidRef.current, {
        lessonId: lessonIdRef.current,
        courseId: courseIdRef.current,
        moduleId: moduleIdRef.current,
        currentPositionSeconds: next,
        durationSeconds: dur,
        watchedDeltaSeconds: delta,
        markCompleted: false,
      })
        .then((saved) => {
          onProgressSavedRef.current(lessonIdRef.current, saved);
        })
        .catch(() => {});
      void event;
    };

    const tickTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        elapsed = dur > 0 ? Math.min(dur, elapsed + 15) : elapsed + 15;
        flush('tick');
      }
    }, 15000);

    const onHide = () => flush('pause', true);
    window.addEventListener('pagehide', onHide);

    return () => {
      window.clearInterval(tickTimer);
      window.removeEventListener('pagehide', onHide);
      flush('pause', true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGoogleDrive, lesson.id, googleDriveId]);

  const syncYouTubeProgress = async (event: 'tick' | 'pause' | 'ended', _keepalive = false) => {
    const player = playerRef.current;
    if (!player || !studentUidRef.current) return;

    let current = lastSampleTimeRef.current;
    let duration = knownDurationRef.current;
    try {
      const t = player.getCurrentTime();
      const d = player.getDuration();
      if (Number.isFinite(t) && t >= 0) current = t;
      if (Number.isFinite(d) && d >= 10) {
        duration = d;
        knownDurationRef.current = d;
      }
    } catch {
      // Player already destroyed
    }

    const prev = lastSyncedTimeRef.current;
    const delta = Math.max(0, Math.min(60, current - prev));
    lastSampleTimeRef.current = current;
    lastSyncedTimeRef.current = current;

    if (syncingRef.current && event !== 'ended' && event !== 'pause') return;
    syncingRef.current = true;
    try {
      const saved = await saveLessonProgress(studentUidRef.current, {
        lessonId: lessonIdRef.current,
        courseId: courseIdRef.current,
        moduleId: moduleIdRef.current,
        currentPositionSeconds: current,
        durationSeconds: duration,
        watchedDeltaSeconds: delta,
        markCompleted: event === 'ended',
      });
      onProgressSavedRef.current(lessonIdRef.current, saved);
    } catch {
      // Silent background save
    } finally {
      syncingRef.current = false;
    }
  };

  useEffect(() => {
    if (isGoogleDrive) return;
    let cancelled = false;
    let sampleInterval: number | null = null;
    let syncInterval: number | null = null;

    clearHideTimer();
    clearSafetyTimers();
    hasSettledRef.current = false;
    pendingPlayRef.current = false;
    setPlayerError(null);
    setPlayerReady(false);
    setWaitingForReady(false);
    setHasStarted(false);
    setIsPlaying(false);
    setIsBuffering(false);
    setInitialSettling(false);
    setIsEnded(false);
    setIsMuted(false);
    setControlsVisible(false);
    setPlaybackRate(1);
    setQualityMenuOpen(false);
    setOverlayQualityOpen(false);
    setAvailableQualities([]);
    setActiveQuality('');

    const startPos = lesson.progress.lastPositionSeconds || 0;
    const dur = lesson.progress.videoDurationSeconds || lesson.durationSeconds || 0;
    lastSampleTimeRef.current = startPos;
    lastSyncedTimeRef.current = startPos;
    knownDurationRef.current = dur;
    lastLiveSecondRef.current = Math.floor(startPos);
    lastDurationSecondRef.current = Math.floor(dur);
    pendingSeekRef.current = null;
    setLiveTime(startPos);
    setDurationSec(dur);
    setResumedFrom(dur > 0 && startPos >= 5 && startPos < dur - 5 ? startPos : null);

    const mountContainer = hostRef.current;
    if (!mountContainer) return;

    mountContainer.innerHTML = '';
    const innerEl = document.createElement('div');
    innerEl.style.width = '100%';
    innerEl.style.height = '100%';
    mountContainer.appendChild(innerEl);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !innerEl.isConnected) return;
        const player = new YT.Player(innerEl, {
          videoId: lesson.youtubeVideoId,
          host: 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          playerVars: {
            controls: 0,
            disablekb: 1,
            fs: 0,
            rel: 0,
            html5: 1,
            modestbranding: 1,
            iv_load_policy: 3,
            cc_load_policy: 0,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              setPlayerReady(true);
              try {
                const iframe = mountContainer.querySelector('iframe');
                if (iframe) {
                  iframe.setAttribute('tabindex', '-1');
                  iframe.setAttribute('playsinline', '1');
                  iframe.setAttribute('webkit-playsinline', 'true');
                  iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                  iframe.style.pointerEvents = 'none';
                  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
                }
                const realDuration = ev.target.getDuration();
                if (Number.isFinite(realDuration) && realDuration >= 10) {
                  knownDurationRef.current = realDuration;
                  setDurationSec(realDuration);
                }
                if (startPos >= 5 && knownDurationRef.current > 0 && startPos < knownDurationRef.current - 5) {
                  ev.target.seekTo(startPos, true);
                }
                const prefQ = preferredQualityRef.current;
                if (prefQ && prefQ !== 'auto') {
                  ev.target.setPlaybackQuality?.(prefQ);
                }
                const levels = ev.target.getAvailableQualityLevels?.();
                if (Array.isArray(levels) && levels.length > 0) {
                  setAvailableQualities(levels);
                }
                const currentQ = ev.target.getPlaybackQuality?.();
                if (currentQ && currentQ !== 'unknown') {
                  setActiveQuality(currentQ);
                }
                if (pendingPlayRef.current) {
                  pendingPlayRef.current = false;
                  ev.target.playVideo();
                  // On iOS Safari, async playVideo() outside a user gesture may be blocked.
                  // Recover cleanly so the student can tap Play directly instead of seeing a stuck spinner.
                  if (pendingPlayFallbackRef.current !== null) {
                    window.clearTimeout(pendingPlayFallbackRef.current);
                  }
                  pendingPlayFallbackRef.current = window.setTimeout(() => {
                    pendingPlayFallbackRef.current = null;
                    if (!cancelled && !isPlayingRef.current) {
                      setWaitingForReady(false);
                      setIsBuffering(false);
                      setInitialSettling(false);
                      setHasStarted(false);
                    }
                  }, 2800);
                }
              } catch {
                setWaitingForReady(false);
                setIsBuffering(false);
              }
            },
            onPlaybackQualityChange: (ev) => {
              if (cancelled) return;
              if (ev.data && ev.data !== 'unknown') {
                setActiveQuality(ev.data);
              }
              try {
                const levels = ev.target.getAvailableQualityLevels?.();
                if (Array.isArray(levels) && levels.length > 0) {
                  setAvailableQualities(levels);
                }
              } catch {
                // ignore
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              if (ev.data === YT.PlayerState.PLAYING) {
                if (pendingPlayFallbackRef.current !== null) {
                  window.clearTimeout(pendingPlayFallbackRef.current);
                  pendingPlayFallbackRef.current = null;
                }
                if (bufferDelayTimerRef.current !== null) {
                  window.clearTimeout(bufferDelayTimerRef.current);
                  bufferDelayTimerRef.current = null;
                }
                if (bufferSafetyTimerRef.current !== null) {
                  window.clearTimeout(bufferSafetyTimerRef.current);
                  bufferSafetyTimerRef.current = null;
                }
                isPlayingRef.current = true;
                setWaitingForReady(false);
                setHasStarted(true);
                setIsPlaying(true);
                setIsBuffering(false);
                setIsEnded(false);
                try {
                  const prefQ = preferredQualityRef.current;
                  if (prefQ && prefQ !== 'auto') {
                    ev.target.setPlaybackQuality?.(prefQ);
                  }
                  const levels = ev.target.getAvailableQualityLevels?.();
                  if (Array.isArray(levels) && levels.length > 0) {
                    setAvailableQualities(levels);
                  }
                  const qNow = ev.target.getPlaybackQuality?.();
                  if (qNow && qNow !== 'unknown') {
                    setActiveQuality(qNow);
                  }
                } catch {
                  // ignore
                }
                if (!hasSettledRef.current) {
                  setInitialSettling(true);
                  if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
                  settleTimerRef.current = window.setTimeout(() => {
                    hasSettledRef.current = true;
                    setInitialSettling(false);
                  }, 500);
                }
                try {
                  const t = ev.target.getCurrentTime();
                  const d = ev.target.getDuration();
                  if (Number.isFinite(t)) {
                    lastSampleTimeRef.current = t;
                    lastSyncedTimeRef.current = t;
                    lastLiveSecondRef.current = Math.floor(t);
                    setLiveTime(t);
                  }
                  if (Number.isFinite(d) && d >= 10) {
                    knownDurationRef.current = d;
                    lastDurationSecondRef.current = Math.floor(d);
                    setDurationSec(d);
                  }
                } catch {
                  // ignore
                }
                scheduleControlsHide();
              } else if (ev.data === YT.PlayerState.BUFFERING) {
                // Debounce buffering shield by 850ms so brief micro-buffers never flash a black screen
                if (bufferDelayTimerRef.current === null) {
                  bufferDelayTimerRef.current = window.setTimeout(() => {
                    bufferDelayTimerRef.current = null;
                    if (!cancelled) {
                      setIsBuffering(true);
                    }
                  }, 850);
                }
                // Safety net: never trap users behind an infinite opaque buffering shield
                if (bufferSafetyTimerRef.current !== null) {
                  window.clearTimeout(bufferSafetyTimerRef.current);
                }
                bufferSafetyTimerRef.current = window.setTimeout(() => {
                  bufferSafetyTimerRef.current = null;
                  if (bufferDelayTimerRef.current !== null) {
                    window.clearTimeout(bufferDelayTimerRef.current);
                    bufferDelayTimerRef.current = null;
                  }
                  if (!cancelled) {
                    setIsBuffering(false);
                    setInitialSettling(false);
                    setWaitingForReady(false);
                    if (!isPlayingRef.current) {
                      setControlsVisible(true);
                    }
                  }
                }, 5000);
              } else if (ev.data === YT.PlayerState.PAUSED) {
                clearSafetyTimers();
                isPlayingRef.current = false;
                setWaitingForReady(false);
                setIsPlaying(false);
                setIsBuffering(false);
                setInitialSettling(false);
                setControlsVisible(true);
                scheduleControlsHide();
                void syncYouTubeProgress('pause');
              } else if (ev.data === YT.PlayerState.ENDED) {
                clearSafetyTimers();
                isPlayingRef.current = false;
                setWaitingForReady(false);
                setIsPlaying(false);
                setIsBuffering(false);
                setInitialSettling(false);
                setIsEnded(true);
                setControlsVisible(false);
                clearHideTimer();
                void syncYouTubeProgress('ended');
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              clearSafetyTimers();
              setWaitingForReady(false);
              setIsBuffering(false);
              setInitialSettling(false);
              setIsPlaying(false);
              if (ev.data === 101 || ev.data === 150) {
                setPlayerError(
                  'This video cannot be embedded right now. Please contact the academy administrator.'
                );
              } else if (ev.data === 100) {
                setPlayerError('This lesson video is currently unavailable.');
              } else {
                setPlayerError('Unable to load this lesson video. Please try again.');
              }
            },
          },
        });
        playerRef.current = player;
      })
      .catch(() => {
        if (!cancelled) {
          setPlayerError('Could not connect to the video player. Please check your internet connection.');
        }
      });

    sampleInterval = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || !isPlayingRef.current) return;
      try {
        const t = player.getCurrentTime();
        const d = player.getDuration();
        if (Number.isFinite(t) && t >= 0) {
          lastSampleTimeRef.current = t;
          const wholeSec = Math.floor(t);
          if (!isSeekingRef.current && wholeSec !== lastLiveSecondRef.current) {
            lastLiveSecondRef.current = wholeSec;
            setLiveTime(wholeSec);
          }
        }
        if (Number.isFinite(d) && d >= 10) {
          knownDurationRef.current = d;
          const wholeDur = Math.floor(d);
          if (wholeDur !== lastDurationSecondRef.current) {
            lastDurationSecondRef.current = wholeDur;
            setDurationSec(wholeDur);
          }
        }
      } catch {
        // ignore
      }
    }, 500);

    // Silent server sync every 10s during playback
    syncInterval = window.setInterval(() => {
      if (isPlayingRef.current) {
        void syncYouTubeProgress('tick');
      }
    }, 10000);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && isPlayingRef.current) {
        void syncYouTubeProgress('pause', true);
      }
    };
    const handlePageHide = () => {
      void syncYouTubeProgress('pause', true);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      cancelled = true;
      isPlayingRef.current = false;
      clearHideTimer();
      clearSafetyTimers();
      if (sampleInterval !== null) window.clearInterval(sampleInterval);
      if (syncInterval !== null) window.clearInterval(syncInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);

      if (playerRef.current) {
        const delta = Math.max(
          0,
          Math.min(60, lastSampleTimeRef.current - lastSyncedTimeRef.current)
        );
        if (studentUidRef.current) {
          void saveLessonProgress(studentUidRef.current, {
            lessonId: lessonIdRef.current,
            courseId: courseIdRef.current,
            moduleId: moduleIdRef.current,
            currentPositionSeconds: lastSampleTimeRef.current,
            durationSeconds: knownDurationRef.current,
            watchedDeltaSeconds: delta,
            markCompleted: false,
          }).catch(() => {});
        }
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGoogleDrive, lesson.id, lesson.youtubeVideoId]);

  function handleInitialPlay(e: React.MouseEvent) {
    e.stopPropagation();
    setIsEnded(false);
    if (playerReady && playerRef.current) {
      // Execute playVideo() synchronously inside the tap gesture (required by iOS Safari)
      setWaitingForReady(false);
      setHasStarted(true);
      setIsBuffering(true);
      if (bufferSafetyTimerRef.current !== null) {
        window.clearTimeout(bufferSafetyTimerRef.current);
      }
      bufferSafetyTimerRef.current = window.setTimeout(() => {
        bufferSafetyTimerRef.current = null;
        if (!isPlayingRef.current) {
          setIsBuffering(false);
          setInitialSettling(false);
          setControlsVisible(true);
        }
      }, 5000);
      try {
        playerRef.current.playVideo();
      } catch {
        setIsBuffering(false);
      }
      revealControlsTemporarily();
    } else {
      // Keep the poster visible with a spinner while iframe finishes booting
      setWaitingForReady(true);
      pendingPlayRef.current = true;
      if (pendingPlayFallbackRef.current !== null) {
        window.clearTimeout(pendingPlayFallbackRef.current);
      }
      pendingPlayFallbackRef.current = window.setTimeout(() => {
        pendingPlayFallbackRef.current = null;
        pendingPlayRef.current = false;
        setWaitingForReady(false);
      }, 8000);
    }
  }

  function handleTogglePlayPause(e: React.MouseEvent) {
    e.stopPropagation();
    const player = playerRef.current;
    if (!player) return;
    try {
      if (isPlaying) {
        setIsBuffering(false);
        player.pauseVideo();
      } else {
        if (isEnded) {
          player.seekTo(0, true);
          setLiveTime(0);
          setIsEnded(false);
        }
        player.playVideo();
      }
    } catch {
      // ignore
    }
    revealControlsTemporarily();
  }

  function handleSeekDelta(e: React.MouseEvent, deltaSeconds: number) {
    e.stopPropagation();
    const player = playerRef.current;
    if (!player) return;
    try {
      const current = player.getCurrentTime();
      const dur = knownDurationRef.current || player.getDuration() || 0;
      const target = Math.max(0, dur > 0 ? Math.min(dur - 0.5, current + deltaSeconds) : current + deltaSeconds);
      player.seekTo(target, true);
      lastSampleTimeRef.current = target;
      setLiveTime(target);
    } catch {
      // ignore
    }
    revealControlsTemporarily();
  }

  function commitSeek(targetVal: number) {
    lastSampleTimeRef.current = targetVal;
    lastLiveSecondRef.current = Math.floor(targetVal);
    setLiveTime(targetVal);
    try {
      playerRef.current?.seekTo(targetVal, true);
    } catch {
      // ignore
    }
    revealControlsTemporarily();
  }

  function handleSeekBarChange(e: React.ChangeEvent<HTMLInputElement>) {
    e.stopPropagation();
    const val = Number(e.target.value);
    pendingSeekRef.current = val;
    setLiveTime(val);
    lastLiveSecondRef.current = Math.floor(val);
    if (!isSeekingRef.current) {
      pendingSeekRef.current = null;
      commitSeek(val);
    } else {
      revealControlsTemporarily();
    }
  }

  function finishSeekDrag() {
    isSeekingRef.current = false;
    if (pendingSeekRef.current !== null) {
      const val = pendingSeekRef.current;
      pendingSeekRef.current = null;
      commitSeek(val);
    }
  }

  function handleCycleSpeed(e: React.MouseEvent) {
    e.stopPropagation();
    const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
    try {
      playerRef.current?.setPlaybackRate?.(next);
    } catch {
      // ignore
    }
    revealControlsTemporarily();
  }

  function handleSelectQuality(nextQuality: string) {
    preferredQualityRef.current = nextQuality;
    setSelectedQuality(nextQuality);
    setQualityMenuOpen(false);
    setOverlayQualityOpen(false);
    try {
      window.localStorage.setItem(QUALITY_STORAGE_KEY, nextQuality);
    } catch {
      // ignore
    }

    const player = playerRef.current;
    if (!player) return;

    try {
      if (nextQuality === 'auto') {
        player.setPlaybackQuality?.('default');
        setActiveQuality('');
        revealControlsTemporarily();
        return;
      }

      player.setPlaybackQuality?.(nextQuality);
      const resumeAt = Math.max(0, player.getCurrentTime() || lastSampleTimeRef.current || 0);
      const wasPlaying = isPlayingRef.current;

      if (qualityVerifyTimerRef.current !== null) {
        window.clearTimeout(qualityVerifyTimerRef.current);
      }

      // On mobile browsers where setPlaybackQuality alone is ignored, reload cleanly at the same timestamp
      qualityVerifyTimerRef.current = window.setTimeout(() => {
        qualityVerifyTimerRef.current = null;
        try {
          const current = player.getPlaybackQuality?.();
          if (current !== nextQuality && hasStarted && player.loadVideoById) {
            if (wasPlaying) {
              setIsBuffering(true);
              player.loadVideoById({
                videoId: lesson.youtubeVideoId,
                startSeconds: resumeAt,
                suggestedQuality: nextQuality,
              });
            } else if (player.cueVideoById) {
              player.cueVideoById({
                videoId: lesson.youtubeVideoId,
                startSeconds: resumeAt,
                suggestedQuality: nextQuality,
              });
            }
            if (bufferSafetyTimerRef.current !== null) {
              window.clearTimeout(bufferSafetyTimerRef.current);
            }
            bufferSafetyTimerRef.current = window.setTimeout(() => {
              bufferSafetyTimerRef.current = null;
              setIsBuffering(false);
              setInitialSettling(false);
            }, 4000);
          } else if (current && current !== 'unknown') {
            setActiveQuality(current);
          }
        } catch {
          setIsBuffering(false);
        }
      }, 450);
    } catch {
      // ignore
    }
    revealControlsTemporarily();
  }

  const qualityDisplayLabel =
    selectedQuality === 'auto'
      ? activeQuality
        ? `Auto (${getQualityShortLabel(activeQuality)})`
        : 'Auto'
      : getQualityShortLabel(selectedQuality);

  const qualityCompactLabel =
    selectedQuality === 'auto'
      ? activeQuality
        ? getQualityShortLabel(activeQuality)
        : 'Auto'
      : getQualityShortLabel(selectedQuality);

  const visibleQualityOptions =
    availableQualities.length > 0
      ? QUALITY_OPTIONS.filter(
          (opt) => opt.value === 'auto' || availableQualities.includes(opt.value)
        )
      : QUALITY_OPTIONS;

  function handleToggleMute(e: React.MouseEvent) {
    e.stopPropagation();
    const player = playerRef.current;
    if (!player) return;
    try {
      if (isMuted) {
        player.unMute?.();
        setIsMuted(false);
      } else {
        player.mute?.();
        setIsMuted(true);
      }
    } catch {
      // ignore
    }
    revealControlsTemporarily();
  }

  function handleRestart() {
    const player = playerRef.current;
    if (!player) return;
    try {
      player.seekTo(0, true);
      lastSampleTimeRef.current = 0;
      lastSyncedTimeRef.current = 0;
      setLiveTime(0);
      setResumedFrom(null);
      setIsEnded(false);
      player.playVideo();
    } catch {
      // ignore
    }
    revealControlsTemporarily();
  }

  function toggleFullscreen(e?: React.MouseEvent) {
    e?.stopPropagation();
    if (isPseudoFullscreen) {
      setIsPseudoFullscreen(false);
    } else if (isNativeFullscreen) {
      exitPlayerFullscreen();
    } else {
      requestPlayerFullscreen(frameWrapperRef.current, () => setIsPseudoFullscreen(true));
    }
    if (!isGoogleDrive && hasStarted) {
      revealControlsTemporarily();
    }
  }

  // Tapping the video area toggles controls; when shown they auto-hide after 3 seconds
  function handleScreenTap() {
    if (!hasStarted || isEnded || playerError) return;
    if (controlsVisible) {
      clearHideTimer();
      setOverlayQualityOpen(false);
      setControlsVisible(false);
    } else {
      revealControlsTemporarily();
    }
  }

  if (isGoogleDrive) {
    return (
      <div className="w-full" onContextMenu={(e) => e.preventDefault()}>
        <DrivePreviewFrame
          fileId={googleDriveId}
          title={lesson.title}
          frameRef={frameWrapperRef}
          isFullscreen={isNativeFullscreen}
          isPseudoFullscreen={isPseudoFullscreen}
        />
        <div className="flex items-center justify-between gap-2 px-3 sm:px-1 py-2 bg-[#FAF9FE] sm:bg-transparent border-t border-[#EFEBF7] sm:border-t-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5B5273] min-w-0">
            {lesson.durationSeconds > 0 && (
              <span className="font-mono tabular-nums text-[#19122B] font-medium">
                {formatDuration(lesson.durationSeconds)}
              </span>
            )}
            {lesson.durationSeconds > 0 && lesson.progress.watchedPercentage > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#4C1D95] font-semibold">
                  {lesson.progress.watchedPercentage.toFixed(
                    Number.isInteger(lesson.progress.watchedPercentage) ? 0 : 1
                  )}
                  %
                </span>
              </>
            )}
            {lesson.progress.isCompleted && (
              <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Completed
              </span>
            )}
            {!lesson.durationSeconds && !lesson.progress.isCompleted && (
              <span className="text-[11px] text-[#7C7394] truncate">
                Tap Full Screen for best view
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => toggleFullscreen(e)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#4C1D95] bg-[#F3EFFE] hover:bg-[#EDE9FE] border border-[#DDD6FE] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Full</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Full Screen</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="w-full select-none"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onClick={() => {
        if (qualityMenuOpen) setQualityMenuOpen(false);
        if (overlayQualityOpen) setOverlayQualityOpen(false);
      }}
    >
      {/* Outer wrapper: centered black safe-area canvas in fullscreen, exact 16:9 box inline */}
      <div
        ref={frameWrapperRef}
        onClick={handleScreenTap}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        className={`no-ios-callout touch-manipulation ${
          isFullscreen
            ? 'fixed inset-0 z-50 w-screen h-[100dvh] bg-black flex items-center justify-center pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] overflow-hidden overscroll-contain'
            : 'relative w-full aspect-video bg-[#0E0A1A] overflow-hidden sm:rounded-xl'
        }`}
      >
        {/* Strictly aligned 16:9 video stage so iframe, anti-share shields & controls never shift or stretch on mobile */}
        <div className={isFullscreen ? 'yt-fullscreen-stage' : 'relative w-full h-full overflow-hidden'}>
          {/* Hardened YouTube iframe — pointer events disabled so Share, Logo, Title & Redirects cannot be clicked */}
          <div
            ref={hostRef}
            className="yt-host-frame absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          />

          {/* Transparent security shield prevents long-press/right-click/copying YouTube URL */}
          <div
            className="absolute inset-0 z-10 bg-transparent no-ios-callout"
            onContextMenu={(e) => e.preventDefault()}
            onDragStart={(e) => e.preventDefault()}
            aria-hidden="true"
          />

          {/* Pre-play poster overlay — hides YouTube title bar & Share icon before playback starts */}
          {!hasStarted && !playerError && (
            <div className="absolute inset-0 z-20 bg-[#0E0A1A] flex items-center justify-center">
              {lesson.thumbnailUrl && (
                <img
                  src={lesson.thumbnailUrl}
                  alt={lesson.title}
                  draggable={false}
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-cover opacity-90"
                />
              )}
              <div className="absolute inset-0 bg-[#19122B]/30" />
              <button
                type="button"
                onClick={handleInitialPlay}
                aria-label={waitingForReady ? 'Loading video' : 'Play video'}
                className="relative z-10 w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#4C1D95]/95 hover:bg-[#3B0764] text-white shadow-2xl border-2 border-white/80 flex items-center justify-center transition-transform active:scale-95 touch-manipulation"
              >
                {waitingForReady ? (
                  <Loader2 className="w-7 h-7 sm:w-8 sm:h-8 text-white animate-spin" />
                ) : (
                  <Play className="w-7 h-7 sm:w-9 sm:h-9 fill-white ml-1" />
                )}
              </button>
            </div>
          )}

          {/* Opaque shield during buffering or initial playback settle — hides YouTube title/share flash on mobile */}
          {hasStarted && (isBuffering || initialSettling) && !playerError && !isEnded && (
            <div className="absolute inset-0 z-20 bg-[#0E0A1A] flex items-center justify-center pointer-events-none px-4">
              <BullLoader size="md" dark label="Loading video…" />
            </div>
          )}

          {/* Solid dark shield when paused — completely covers YouTube's "More videos / Watch on YouTube / Share" overlay */}
          {hasStarted && !isPlaying && !isBuffering && !initialSettling && !isEnded && !playerError && (
            <div className="absolute inset-0 z-[15] bg-[#0E0A1A]/92 pointer-events-none" />
          )}

          {/* Auto-hiding custom controls overlay (appears on tap, hides after 3 seconds) */}
          {hasStarted && !isEnded && !playerError && (
            <div
              className={`absolute inset-0 z-30 flex flex-col justify-between transition-opacity duration-200 ${
                controlsVisible || overlayQualityOpen
                  ? 'opacity-100 pointer-events-auto bg-gradient-to-t from-black/85 via-black/25 to-black/45'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              {/* Top spacer with protected title only (no YouTube links or share button) */}
              <div className="px-3 sm:px-4 pt-2.5 sm:pt-3 flex items-center justify-between gap-2">
                <p className="text-xs sm:text-sm font-semibold text-white/95 truncate drop-shadow">
                  {lesson.title}
                </p>
                {selectedQuality !== 'auto' && (
                  <span className="px-1.5 py-0.5 rounded bg-black/55 border border-white/20 text-[10px] font-mono font-bold text-white shrink-0">
                    {qualityCompactLabel}
                  </span>
                )}
              </div>

              {/* Center: Backward 10s, Play/Pause, Forward 10s */}
              <div className="flex items-center justify-center gap-6 sm:gap-10">
                <button
                  type="button"
                  onClick={(e) => handleSeekDelta(e, -10)}
                  aria-label="Back 10 seconds"
                  className="w-11 h-11 sm:w-13 sm:h-13 rounded-full bg-black/55 hover:bg-black/75 border border-white/25 text-white flex flex-col items-center justify-center active:scale-95 transition-transform"
                >
                  <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span className="text-[9px] font-bold leading-none mt-0.5">10s</span>
                </button>

                <button
                  type="button"
                  onClick={handleTogglePlayPause}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#4C1D95]/95 hover:bg-[#5B21B6] border-2 border-white/80 text-white shadow-xl flex items-center justify-center active:scale-95 transition-transform"
                >
                  {isPlaying ? (
                    <Pause className="w-6 h-6 sm:w-7 sm:h-7 fill-white" />
                  ) : (
                    <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-white ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={(e) => handleSeekDelta(e, 10)}
                  aria-label="Forward 10 seconds"
                  className="w-11 h-11 sm:w-13 sm:h-13 rounded-full bg-black/55 hover:bg-black/75 border border-white/25 text-white flex flex-col items-center justify-center active:scale-95 transition-transform"
                >
                  <RotateCw className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span className="text-[9px] font-bold leading-none mt-0.5">10s</span>
                </button>
              </div>

              {/* Bottom bar inside overlay: Seek bar + time + clarity + speed + mute + fullscreen */}
              <div
                className="px-3 sm:px-4 pb-2.5 sm:pb-3 space-y-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="py-2 -my-1 flex items-center">
                  <input
                    type="range"
                    aria-label="Seek video"
                    min={0}
                    max={durationSec > 0 ? durationSec : 100}
                    step={1}
                    value={Math.min(liveTime, durationSec > 0 ? durationSec : 100)}
                    onMouseDown={() => {
                      isSeekingRef.current = true;
                    }}
                    onMouseUp={finishSeekDrag}
                    onTouchStart={() => {
                      isSeekingRef.current = true;
                    }}
                    onTouchEnd={finishSeekDrag}
                    onTouchCancel={finishSeekDrag}
                    onKeyUp={finishSeekDrag}
                    onChange={handleSeekBarChange}
                    className="ios-seek-range w-full cursor-pointer touch-none"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-white">
                  <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-mono tabular-nums">
                    <span>{formatDuration(liveTime)}</span>
                    <span className="text-white/50">/</span>
                    <span className="text-white/80">
                      {durationSec > 0 ? formatDuration(durationSec) : '0:00'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <div className="relative">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOverlayQualityOpen((v) => !v);
                          clearHideTimer();
                        }}
                        aria-label="Video clarity"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/15 hover:bg-white/25 text-[11px] font-mono font-semibold text-white whitespace-nowrap"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        <span>{qualityCompactLabel}</span>
                      </button>
                      {overlayQualityOpen && (
                        <div
                          className="absolute bottom-full right-0 mb-2 w-40 max-h-44 overflow-y-auto overscroll-contain rounded-xl bg-[#19122B]/98 border border-white/15 shadow-2xl py-1 z-50"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#C4B5FD] border-b border-white/10">
                            Video Clarity
                          </p>
                          {visibleQualityOptions.map((opt) => {
                            const active = selectedQuality === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => handleSelectQuality(opt.value)}
                                className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                                  active
                                    ? 'bg-[#6D28D9] text-white font-semibold'
                                    : 'text-[#EDE9FE] hover:bg-white/10'
                                }`}
                              >
                                <span>{opt.label}</span>
                                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={handleCycleSpeed}
                      aria-label="Playback speed"
                      className="px-2 py-1 rounded-md bg-white/15 hover:bg-white/25 text-[11px] font-mono font-semibold text-white whitespace-nowrap"
                    >
                      {playbackRate}×
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleMute}
                      aria-label={isMuted ? 'Unmute' : 'Mute'}
                      className="p-1.5 rounded-md bg-white/15 hover:bg-white/25 text-white"
                    >
                      {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => toggleFullscreen(e)}
                      aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                      className="p-1.5 rounded-md bg-white/15 hover:bg-white/25 text-white"
                    >
                      {isFullscreen ? (
                        <Minimize2 className="w-4 h-4" />
                      ) : (
                        <Maximize2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* End-screen shield — completely blocks YouTube related videos & redirect links */}
          {isEnded && !playerError && (
            <div className="absolute inset-0 z-30 bg-[#19122B]/95 text-white flex flex-col items-center justify-center p-6 text-center gap-3">
              <CheckCircle2 className="w-10 h-10 text-[#4ADE80]" />
              <h3 className="text-base sm:text-lg font-bold">Lesson Finished</h3>
              <button
                type="button"
                onClick={handleRestart}
                className="mt-1 inline-flex items-center gap-2 px-5 py-2.5 bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-sm font-semibold rounded-lg"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Watch Again</span>
              </button>
            </div>
          )}

          {playerError && (
            <div className="absolute inset-0 z-40 bg-[#19122B]/95 text-white flex flex-col items-center justify-center p-6 text-center gap-3">
              <BullLoader size="sm" dark />
              <div className="inline-flex items-center gap-1.5 text-[#FCD34D] text-xs font-semibold">
                <AlertTriangle className="w-4 h-4" />
                <span>Video Playback Unavailable</span>
              </div>
              <p className="text-xs sm:text-sm text-[#E5E0F2] max-w-md leading-relaxed">
                {playerError}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Clean bottom bar below video: only status, Video Clarity selector, and Full Screen (playback controls appear when tapping the video) */}
      {!isFullscreen && (
        <div
          className="flex items-center justify-between gap-2 px-3 sm:px-1 py-2.5 bg-[#FAF9FE] md:bg-transparent border-t border-[#EFEBF7] md:border-t-0"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5B5273] min-w-0">
            {durationSec > 0 && (
              <span className="font-mono tabular-nums text-[#19122B] font-medium">
                {formatDuration(durationSec)}
              </span>
            )}
            {durationSec > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#4C1D95] font-semibold">
                  {lesson.progress.watchedPercentage.toFixed(
                    Number.isInteger(lesson.progress.watchedPercentage) ? 0 : 1
                  )}
                  %<span className="hidden sm:inline"> watched</span>
                </span>
              </>
            )}
            {lesson.progress.isCompleted && (
              <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Completed</span>
              </span>
            )}
            {resumedFrom !== null && !hasStarted && (
              <span className="hidden sm:inline text-[#5B21B6]">
                · Resume at {formatDuration(resumedFrom)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setQualityMenuOpen((v) => !v);
                }}
                aria-label="Change video clarity"
                className="h-8 px-2.5 rounded-lg bg-[#F3EFFE] hover:bg-[#EDE9FE] border border-[#DDD6FE] text-[#4C1D95] active:bg-[#EDE9FE] inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Clarity: {qualityCompactLabel}</span>
                <span className="hidden sm:inline">Clarity: {qualityDisplayLabel}</span>
              </button>
              {qualityMenuOpen && (
                <div
                  className="absolute bottom-full right-0 mb-2 w-48 rounded-xl bg-white border border-[#E5E0F2] shadow-xl overflow-hidden py-1 z-40"
                  onClick={(e) => e.stopPropagation()}
                >
                  <p className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#5B5273] bg-[#FAF9FE] border-b border-[#EFEBF7]">
                    Video Clarity
                  </p>
                  {visibleQualityOptions.map((opt) => {
                    const active = selectedQuality === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleSelectQuality(opt.value)}
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-[#F3EFFE] text-[#4C1D95] font-bold'
                            : 'text-[#19122B] hover:bg-[#FAF9FE]'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={(e) => toggleFullscreen(e)}
              aria-label="Full screen"
              className="h-8 px-2.5 sm:px-3 rounded-lg bg-white hover:bg-[#F5F2FF] border border-[#DDD6FE] text-[#4C1D95] active:bg-[#F3EFFE] inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Full</span>
              <span className="hidden sm:inline">Full Screen</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
