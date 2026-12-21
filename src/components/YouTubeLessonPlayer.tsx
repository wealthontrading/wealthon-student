import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, RotateCcw } from 'lucide-react';
import type { StudentDashboardSummary, StudentLesson } from '../shared/types';
import { apiRequest, formatDuration, sendProgressKeepalive } from '../lib/api';

interface YTPlayerInstance {
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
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

// Memoized Drive iframe prevents parent progress ticks from re-rendering the video stream (eliminates lag)
const DrivePreviewFrame = React.memo(function DrivePreviewFrame({
  fileId,
  title,
}: {
  fileId: string;
  title: string;
}) {
  return (
    <div
      className="relative w-full aspect-video bg-[#111114] sm:rounded-xl overflow-hidden select-none transform-gpu"
      onContextMenu={(e) => e.preventDefault()}
    >
      <iframe
        src={`https://drive.google.com/file/d/${fileId}/preview`}
        title={title}
        allow="autoplay; fullscreen; encrypted-media"
        allowFullScreen
        loading="eager"
        sandbox="allow-scripts allow-same-origin allow-presentation"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full border-0 block"
      />
      {/* Shield top-right pop-out corner cleanly across desktop and mobile */}
      <div
        className="absolute top-0 right-0 w-11 h-10 sm:w-16 sm:h-14 z-10 bg-[#111114]/95 pointer-events-auto"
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

  if (isGoogleDrive) {
    return (
      <div className="w-full">
        <DrivePreviewFrame fileId={googleDriveId} title={lesson.title} />
        {(lesson.durationSeconds > 0 || lesson.progress.isCompleted) && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B5273] px-3 sm:px-1 py-2.5 sm:pb-0">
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
                  % watched
                </span>
              </>
            )}
            {lesson.progress.isCompleted && (
              <>
                {lesson.durationSeconds > 0 && <span aria-hidden="true">·</span>}
                <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Completed
                </span>
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="w-full space-y-2.5">
      <div className="relative w-full aspect-video bg-[#111114] sm:rounded-xl overflow-hidden transform-gpu">
        <div ref={hostRef} className="absolute inset-0 w-full h-full" />
        {playerError && (
          <div className="absolute inset-0 bg-[#19122B]/95 text-white flex flex-col items-center justify-center p-6 text-center">
            <AlertTriangle className="w-10 h-10 text-[#FCD34D] mb-3" />
            <h3 className="text-base font-semibold">Video Playback Unavailable</h3>
            <p className="text-sm text-[#E5E0F2] mt-2 max-w-md leading-relaxed">{playerError}</p>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B5273] px-3 sm:px-1 pb-2.5 sm:pb-0">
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
