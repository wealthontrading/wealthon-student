import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Maximize2,
  Minimize2,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import type { StudentDashboardSummary, StudentLesson } from '../shared/types';
import { apiRequest, formatDuration, sendProgressKeepalive } from '../lib/api';

interface YTPlayerInstance {
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setPlaybackRate?: (suggestedRate: number) => void;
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
        reject(new Error('Could not load YouTube player script.'));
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

function requestPlayerFullscreen(el: HTMLElement | null) {
  if (!el) return;
  const target = el as FullscreenEl;
  const req = target.requestFullscreen?.bind(target) ?? target.webkitRequestFullscreen?.bind(target);
  if (req) {
    Promise.resolve(req())
      .then(() => {
        const ori = (screen as Screen & { orientation?: { lock?: (m: string) => Promise<void> } })
          .orientation;
        ori?.lock?.('landscape').catch(() => {});
      })
      .catch(() => {});
  }
}

function exitPlayerFullscreen() {
  const doc = document as FullscreenDoc;
  if (doc.exitFullscreen) {
    void doc.exitFullscreen().catch(() => {});
  } else if (doc.webkitExitFullscreen) {
    void doc.webkitExitFullscreen();
  }
}

// Memoized Drive iframe prevents parent progress ticks from re-rendering the video stream (eliminates lag)
const DrivePreviewFrame = React.memo(function DrivePreviewFrame({
  fileId,
  title,
  frameRef,
  isFullscreen,
}: {
  fileId: string;
  title: string;
  frameRef: React.RefObject<HTMLDivElement | null>;
  isFullscreen: boolean;
}) {
  return (
    <div
      ref={frameRef}
      className={`relative w-full bg-[#111114] overflow-hidden select-none transform-gpu ${
        isFullscreen
          ? 'h-screen w-screen'
          : 'h-[62vw] min-h-[250px] max-h-[55svh] sm:h-auto sm:min-h-0 sm:max-h-none sm:aspect-video sm:rounded-xl'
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
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full border-0 block"
      />
      {/* Compact top-right shield blocks pop-out button without covering bottom/side controls */}
      <div
        className="absolute top-0 right-0 w-10 h-9 sm:w-14 sm:h-12 z-10 bg-[#111114]/95 pointer-events-auto"
        aria-hidden="true"
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
});

interface YouTubeLessonPlayerProps {
  lesson: StudentLesson;
  onDashboardUpdated: (dashboard: StudentDashboardSummary) => void;
}

export function YouTubeLessonPlayer({ lesson, onDashboardUpdated }: YouTubeLessonPlayerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const frameWrapperRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const lastSampleTimeRef = useRef<number>(lesson.progress.lastPositionSeconds || 0);
  const lastSyncedTimeRef = useRef<number>(lesson.progress.lastPositionSeconds || 0);
  const knownDurationRef = useRef<number>(lesson.progress.videoDurationSeconds || lesson.durationSeconds || 0);
  const isPlayingRef = useRef<boolean>(false);
  const syncingRef = useRef<boolean>(false);
  const lessonIdRef = useRef<number>(lesson.id);
  const onDashboardUpdatedRef = useRef(onDashboardUpdated);

  const [playerError, setPlayerError] = useState<string | null>(null);
  const [resumedFrom, setResumedFrom] = useState<number | null>(null);
  const [liveTime, setLiveTime] = useState<number>(lesson.progress.lastPositionSeconds || 0);
  const [playerReady, setPlayerReady] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);

  useEffect(() => {
    const onFsChange = () => {
      const doc = document as FullscreenDoc;
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  lessonIdRef.current = lesson.id;
  onDashboardUpdatedRef.current = onDashboardUpdated;

  const isGoogleDrive = lesson.youtubeVideoId.startsWith('gdrive:');
  const googleDriveId = isGoogleDrive ? lesson.youtubeVideoId.slice(7) : '';

  // Silent background sync for Drive lessons — every 15s (zero UI re-render lag on iframe)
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
      lastSyncedTimeRef.current = next;
      lastSampleTimeRef.current = next;
      if (keepalive) {
        sendProgressKeepalive(lessonIdRef.current, {
          currentTimeSeconds: next,
          previousTimeSeconds: prev,
          durationSeconds: dur,
          event,
        });
        return;
      }
      void apiRequest<{ dashboard: StudentDashboardSummary }>(
        `/api/student/lessons/${lessonIdRef.current}/progress`,
        {
          method: 'POST',
          json: {
            currentTimeSeconds: next,
            previousTimeSeconds: prev,
            durationSeconds: dur,
            event,
          },
        }
      )
        .then((res) => {
          if (res.dashboard) onDashboardUpdatedRef.current(res.dashboard);
        })
        .catch(() => {
          // Silent background sync
        });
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

  const syncYouTubeProgress = async (event: 'tick' | 'pause' | 'ended', keepalive = false) => {
    const player = playerRef.current;
    if (!player) return;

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
      // Ignore if player already destroyed
    }

    const prev = lastSyncedTimeRef.current;
    lastSampleTimeRef.current = current;
    lastSyncedTimeRef.current = current;

    if (keepalive) {
      sendProgressKeepalive(lessonIdRef.current, {
        currentTimeSeconds: current,
        previousTimeSeconds: prev,
        durationSeconds: duration,
        event,
      });
      return;
    }

    if (syncingRef.current) return;
    syncingRef.current = true;
    try {
      const res = await apiRequest<{ dashboard: StudentDashboardSummary }>(
        `/api/student/lessons/${lessonIdRef.current}/progress`,
        {
          method: 'POST',
          json: {
            currentTimeSeconds: current,
            previousTimeSeconds: prev,
            durationSeconds: duration,
            event,
          },
        }
      );
      if (res.dashboard) {
        onDashboardUpdatedRef.current(res.dashboard);
      }
    } catch {
      // Silent background sync
    } finally {
      syncingRef.current = false;
    }
  };

  useEffect(() => {
    if (isGoogleDrive) return;
    let cancelled = false;
    let sampleInterval: number | null = null;
    let syncInterval: number | null = null;

    setPlayerError(null);
    setPlayerReady(false);

    const startPos = lesson.progress.lastPositionSeconds || 0;
    const dur = lesson.progress.videoDurationSeconds || lesson.durationSeconds || 0;
    lastSampleTimeRef.current = startPos;
    lastSyncedTimeRef.current = startPos;
    knownDurationRef.current = dur;
    setLiveTime(startPos);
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
            rel: 0,
            modestbranding: 1,
            iv_load_policy: 3,
            playsinline: 1,
            controls: 1,
            fs: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              setPlayerReady(true);
              try {
                const realDuration = ev.target.getDuration();
                if (Number.isFinite(realDuration) && realDuration >= 10) {
                  knownDurationRef.current = realDuration;
                }
                if (startPos >= 5 && knownDurationRef.current > 0 && startPos < knownDurationRef.current - 5) {
                  ev.target.seekTo(startPos, true);
                }
              } catch {
                // ignore seek error
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              if (ev.data === YT.PlayerState.PLAYING) {
                isPlayingRef.current = true;
                try {
                  const t = ev.target.getCurrentTime();
                  if (Number.isFinite(t)) {
                    lastSampleTimeRef.current = t;
                    lastSyncedTimeRef.current = t;
                  }
                } catch {
                  // ignore
                }
              } else if (ev.data === YT.PlayerState.PAUSED) {
                isPlayingRef.current = false;
                void syncYouTubeProgress('pause');
              } else if (ev.data === YT.PlayerState.ENDED) {
                isPlayingRef.current = false;
                void syncYouTubeProgress('ended');
              } else {
                isPlayingRef.current = false;
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              if (ev.data === 101 || ev.data === 150) {
                setPlayerError(
                  'This video cannot be embedded right now. Please contact the academy administrator.'
                );
              } else if (ev.data === 100) {
                setPlayerError('This lesson video is currently unavailable.');
              } else {
                setPlayerError('Unable to load this lesson video. Please try again later.');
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
          setLiveTime(t);
        }
        if (Number.isFinite(d) && d >= 10) {
          knownDurationRef.current = d;
        }
      } catch {
        // ignore
      }
    }, 1000);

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
      if (sampleInterval !== null) window.clearInterval(sampleInterval);
      if (syncInterval !== null) window.clearInterval(syncInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);

      if (playerRef.current) {
        sendProgressKeepalive(lessonIdRef.current, {
          currentTimeSeconds: lastSampleTimeRef.current,
          previousTimeSeconds: lastSyncedTimeRef.current,
          durationSeconds: knownDurationRef.current,
          event: 'pause',
        });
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

  function handleRestart() {
    const player = playerRef.current;
    if (!player) return;
    try {
      player.seekTo(0, true);
      lastSampleTimeRef.current = 0;
      lastSyncedTimeRef.current = 0;
      setLiveTime(0);
      setResumedFrom(null);
    } catch {
      // ignore
    }
  }

  function handleSeekDelta(deltaSeconds: number) {
    const player = playerRef.current;
    if (!player) return;
    try {
      const current = player.getCurrentTime();
      const dur = knownDurationRef.current || player.getDuration() || 0;
      const target = Math.max(0, dur > 0 ? Math.min(dur - 1, current + deltaSeconds) : current + deltaSeconds);
      player.seekTo(target, true);
      lastSampleTimeRef.current = target;
      setLiveTime(target);
    } catch {
      // ignore
    }
  }

  function handleSpeedChange(rate: number) {
    setPlaybackRate(rate);
    try {
      playerRef.current?.setPlaybackRate?.(rate);
    } catch {
      // ignore
    }
  }

  function toggleFullscreen() {
    if (isFullscreen) {
      exitPlayerFullscreen();
    } else {
      requestPlayerFullscreen(frameWrapperRef.current);
    }
  }

  if (isGoogleDrive) {
    return (
      <div className="w-full">
        <DrivePreviewFrame
          fileId={googleDriveId}
          title={lesson.title}
          frameRef={frameWrapperRef}
          isFullscreen={isFullscreen}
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
            onClick={toggleFullscreen}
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
    <div className="w-full">
      <div
        ref={frameWrapperRef}
        className={`relative w-full bg-[#111114] overflow-hidden transform-gpu ${
          isFullscreen
            ? 'h-screen w-screen'
            : 'h-[62vw] min-h-[250px] max-h-[55svh] sm:h-auto sm:min-h-0 sm:max-h-none sm:aspect-video sm:rounded-xl'
        }`}
      >
        <div ref={hostRef} className="absolute inset-0 w-full h-full" />
        {playerError && (
          <div className="absolute inset-0 bg-[#19122B]/95 text-white flex flex-col items-center justify-center p-6 text-center">
            <AlertTriangle className="w-10 h-10 text-[#FCD34D] mb-3" />
            <h3 className="text-base font-semibold">Video Playback Unavailable</h3>
            <p className="text-sm text-[#E5E0F2] mt-2 max-w-md leading-relaxed">{playerError}</p>
          </div>
        )}
      </div>

      {/* Compact single-row controls toolbar (Back 10s, Forward 10s, Speed, Full Screen) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-1 py-2 bg-[#FAF9FE] sm:bg-transparent border-t border-[#EFEBF7] sm:border-t-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleSeekDelta(-10)}
            disabled={!playerReady}
            aria-label="Back 10 seconds"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#19122B] bg-white hover:bg-[#F5F2FF] disabled:opacity-40 border border-[#DCD5EC] rounded-lg whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>10s</span>
          </button>
          <button
            type="button"
            onClick={() => handleSeekDelta(10)}
            disabled={!playerReady}
            aria-label="Forward 10 seconds"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#19122B] bg-white hover:bg-[#F5F2FF] disabled:opacity-40 border border-[#DCD5EC] rounded-lg whitespace-nowrap shrink-0"
          >
            <span>10s</span>
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <select
            aria-label="Playback speed"
            value={playbackRate}
            disabled={!playerReady}
            onChange={(e) => handleSpeedChange(Number(e.target.value))}
            className="px-2 py-1.5 text-xs font-mono font-semibold text-[#4C1D95] bg-white border border-[#DCD5EC] rounded-lg disabled:opacity-40 cursor-pointer"
          >
            <option value={0.75}>0.75×</option>
            <option value={1}>1×</option>
            <option value={1.25}>1.25×</option>
            <option value={1.5}>1.5×</option>
            <option value={2}>2×</option>
          </select>
        </div>

        <button
          type="button"
          onClick={toggleFullscreen}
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

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B5273] px-3 sm:px-1 pb-2 sm:pb-0">
        {knownDurationRef.current > 0 && (
          <span className="font-mono tabular-nums text-[#19122B] font-medium">
            {formatDuration(liveTime)} / {formatDuration(knownDurationRef.current)}
          </span>
        )}
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums text-[#4C1D95] font-semibold">
          {lesson.progress.watchedPercentage.toFixed(
            Number.isInteger(lesson.progress.watchedPercentage) ? 0 : 1
          )}
          % watched
        </span>
        {lesson.progress.isCompleted && (
          <>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Completed
            </span>
          </>
        )}
        {resumedFrom !== null && playerReady && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-[#5B21B6]">Resumed from {formatDuration(resumedFrom)}</span>
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex items-center gap-1 text-[#4C1D95] hover:underline font-medium ml-1"
            >
              <RotateCcw className="w-3 h-3" />
              Restart
            </button>
          </>
        )}
      </div>
    </div>
  );
}
