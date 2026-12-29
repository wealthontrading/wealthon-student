import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Pause, Play } from 'lucide-react';
import { getAuthToken } from '../lib/api';
import { formatVoiceDuration } from '../lib/chatAudio';

interface ChatVoiceBubbleProps {
  messageId: string;
  role: 'student' | 'admin';
  durationSeconds: number;
  isMine: boolean;
}

const WAVEFORM_BARS = [
  28, 45, 70, 52, 85, 60, 38, 92, 65, 48, 78, 56, 34, 88, 62, 42, 74, 50, 36, 68, 46, 80, 54, 30,
];

export const ChatVoiceBubble: React.FC<ChatVoiceBubbleProps> = ({
  messageId,
  role,
  durationSeconds,
  isMine,
}) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSeconds || 0);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5>(1);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [objectUrl]);

  const endpoint =
    role === 'admin'
      ? `/api/admin/chat/audio/${Number(messageId)}`
      : `/api/student/chat/audio/${Number(messageId)}`;

  const ensureLoaded = async (): Promise<string | null> => {
    if (objectUrl) return objectUrl;
    setLoading(true);
    setError(null);
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {
        'X-Requested-With': 'WealthOnPortal',
      };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(endpoint, {
        credentials: 'include',
        cache: 'no-store',
        headers,
      });
      if (!res.ok) {
        throw new Error('Could not load voice message.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (!mountedRef.current) {
        URL.revokeObjectURL(url);
        return null;
      }
      setObjectUrl(url);
      return url;
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Unable to play voice note.');
      }
      return null;
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  };

  const togglePlay = async () => {
    if (isPlaying && audioRef.current) {
      audioRef.current.pause();
      return;
    }
    const url = await ensureLoaded();
    if (!url || !audioRef.current) return;
    if (audioRef.current.src !== url) {
      audioRef.current.src = url;
    }
    audioRef.current.playbackRate = playbackRate;
    try {
      await audioRef.current.play();
    } catch {
      setError('Tap play again to listen.');
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    const dur = totalDuration || durationSeconds;
    if (!audio || !dur || !objectUrl) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    audio.currentTime = ratio * dur;
    setCurrentTime(ratio * dur);
  };

  const toggleSpeed = () => {
    const next: 1 | 1.5 = playbackRate === 1 ? 1.5 : 1;
    setPlaybackRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  const effectiveDuration = totalDuration > 0 ? totalDuration : durationSeconds;
  const progressRatio =
    effectiveDuration > 0 ? Math.max(0, Math.min(1, currentTime / effectiveDuration)) : 0;

  return (
    <div className="min-w-[220px] max-w-[270px] sm:min-w-[250px] sm:max-w-[300px]">
      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setTotalDuration(d);
          }
        }}
      />

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={togglePlay}
          disabled={loading}
          aria-label={isPlaying ? 'Pause voice message' : 'Play voice message'}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
            isMine
              ? 'bg-white/20 text-white hover:bg-white/30'
              : 'bg-[#4C1D95] text-white hover:bg-[#3B0764]'
          }`}
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isPlaying ? (
            <Pause className="h-4 w-4 fill-current" />
          ) : (
            <Play className="h-4 w-4 translate-x-[1px] fill-current" />
          )}
        </button>

        <div className="flex flex-1 flex-col gap-1.5">
          <div
            role="slider"
            aria-label="Voice message progress"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={handleSeek}
            className="flex h-6 cursor-pointer items-center gap-[2px]"
          >
            {WAVEFORM_BARS.map((heightPct, idx) => {
              const barRatio = idx / WAVEFORM_BARS.length;
              const filled = barRatio <= progressRatio;
              return (
                <span
                  key={idx}
                  className={`w-[3px] rounded-full transition-colors ${
                    filled
                      ? isMine
                        ? 'bg-white'
                        : 'bg-[#5B21B6]'
                      : isMine
                        ? 'bg-white/35'
                        : 'bg-[#D8D0EC]'
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              );
            })}
          </div>

          <div className="flex items-center justify-between text-[10px] font-semibold">
            <span className={`inline-flex items-center gap-1 ${isMine ? 'text-white/85' : 'text-[#5A5070]'}`}>
              <Mic className="h-2.5 w-2.5" />
              {formatVoiceDuration(isPlaying || currentTime > 0 ? currentTime : effectiveDuration)}
            </span>
            <button
              type="button"
              onClick={toggleSpeed}
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold transition ${
                isMine
                  ? 'bg-white/20 text-white hover:bg-white/30'
                  : 'bg-[#EDE9FE] text-[#4C1D95] hover:bg-[#DDD6FE]'
              }`}
            >
              {playbackRate}x
            </button>
          </div>
        </div>
      </div>

      {error && (
        <p className={`mt-1 text-[10px] font-semibold ${isMine ? 'text-rose-100' : 'text-rose-600'}`}>
          {error}
        </p>
      )}
    </div>
  );
};
