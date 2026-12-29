import React, { useEffect, useState } from 'react';
import { ImageOff, Loader2, X, ZoomIn } from 'lucide-react';
import { getAuthToken } from '../lib/api';

interface ChatPhotoBubbleProps {
  messageId: string;
  role: 'student' | 'admin';
  caption?: string;
  isMine: boolean;
}

export function ChatPhotoBubble({ messageId, role, caption, isMine }: ChatPhotoBubbleProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(false);

    const url =
      role === 'admin'
        ? `/api/admin/chat/image/${Number(messageId)}`
        : `/api/student/chat/image/${Number(messageId)}`;

    const token = getAuthToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    fetch(url, { credentials: 'include', headers })
      .then(async (res) => {
        if (!res.ok) throw new Error('Image unavailable');
        const blob = await res.blob();
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError(true);
        setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [messageId, role]);

  return (
    <div className="space-y-1.5">
      {loading ? (
        <div
          className={`flex h-40 w-52 max-w-full items-center justify-center rounded-xl ${
            isMine ? 'bg-white/15' : 'bg-[#F3EFFE]'
          }`}
        >
          <Loader2
            className={`h-5 w-5 animate-spin ${isMine ? 'text-white/80' : 'text-[#5B21B6]'}`}
          />
        </div>
      ) : error || !objectUrl ? (
        <div
          className={`flex h-24 w-48 max-w-full flex-col items-center justify-center gap-1 rounded-xl border text-xs ${
            isMine
              ? 'border-white/25 bg-white/10 text-white/80'
              : 'border-[#E5E0F2] bg-[#F8F7FC] text-[#7C7394]'
          }`}
        >
          <ImageOff className="h-5 w-5" />
          <span>Photo unavailable</span>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          className="group relative block overflow-hidden rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FCD34D] cursor-pointer"
          aria-label="Open full photo"
        >
          <img
            src={objectUrl}
            alt={caption || 'Chat attachment'}
            className="max-h-64 max-w-[260px] w-full rounded-xl object-cover bg-black/5"
          />
          <span className="absolute right-2 bottom-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white opacity-90 transition group-hover:bg-black/75">
            <ZoomIn className="h-3.5 w-3.5" />
          </span>
        </button>
      )}

      {caption && (
        <p className="text-sm leading-relaxed whitespace-pre-wrap break-words pt-0.5">{caption}</p>
      )}

      {lightboxOpen && objectUrl && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setLightboxOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Photo preview"
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
            aria-label="Close photo preview"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={objectUrl}
            alt={caption || 'Full photo'}
            className="max-h-[88dvh] max-w-[94vw] rounded-xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
