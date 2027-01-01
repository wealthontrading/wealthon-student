import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Check,
  CheckCheck,
  Headphones,
  ImagePlus,
  Loader2,
  Send,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ChatMessageItem, StudentProfile } from '../shared/types';
import {
  isChatSoundEnabled,
  playChatNotificationSound,
  setChatSoundEnabled,
  unlockChatAudio,
} from '../lib/chatAudio';
import {
  getNotificationPermission,
  isInstalledMobileApp,
  isIOSDevice,
  isPushSupported,
  isStandalonePWA,
  subscribeDeviceToPush,
  syncPushSubscriptionIfGranted,
} from '../lib/pushNotifications';
import {
  loadStudentChat,
  sendStudentChatImage,
  sendStudentChatText,
} from '../lib/serverStore';
import { BullLoader } from './BrandUI';
import { ChatPhotoBubble } from './ChatPhotoBubble';
import { ChatVoiceBubble } from './ChatVoiceBubble';
import { PushNotificationButton } from './PushNotificationButton';

interface StudentChatPageProps {
  student: StudentProfile;
  onUnreadChange?: (count: number) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

function formatChatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function formatDateDivider(iso: string): string {
  try {
    const d = new Date(iso);
    const today = new Date();
    const sameDay =
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate();
    if (sameDay) return 'Today';
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const isYesterday =
      d.getFullYear() === yesterday.getFullYear() &&
      d.getMonth() === yesterday.getMonth() &&
      d.getDate() === yesterday.getDate();
    if (isYesterday) return 'Yesterday';
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return '';
  }
}

export function StudentChatPage({ student, onUnreadChange, onNotify }: StudentChatPageProps) {
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isChatSoundEnabled());

  // Photo attachment state (photos only — no PDF)
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [selectedPhotoPreview, setSelectedPhotoPreview] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Automatic phone notification permission prompt when opening Chat Support
  const [showNotifPrompt, setShowNotifPrompt] = useState(false);
  const [enablingNotifs, setEnablingNotifs] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>('default');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const lastAdminMsgIdRef = useRef<number>(0);
  const initialLoadedRef = useRef<boolean>(false);
  const prevMsgCountRef = useRef<number>(0);
  const onUnreadChangeRef = useRef(onUnreadChange);
  onUnreadChangeRef.current = onUnreadChange;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const [loadError, setLoadError] = useState<string | null>(null);

  const scrollToBottom = useCallback((smooth = true) => {
    window.setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
    }, 50);
  }, []);

  // Check & prompt phone notification permission only inside the installed phone app
  useEffect(() => {
    if (!isInstalledMobileApp()) {
      setShowNotifPrompt(false);
      return;
    }
    const perm = getNotificationPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      void syncPushSubscriptionIfGranted('student');
      return;
    }
    if (isPushSupported() && perm === 'default') {
      setShowNotifPrompt(true);
    }
  }, []);

  const handleAllowNotifications = async () => {
    if (enablingNotifs) return;
    setEnablingNotifs(true);
    try {
      await subscribeDeviceToPush('student');
      setNotifPermission('granted');
      setShowNotifPrompt(false);
      playChatNotificationSound(true);
      onNotify(
        'success',
        'Phone notifications enabled! You will receive alerts for replies, notices, new classes, and e-books.'
      );
    } catch (err) {
      setNotifPermission(getNotificationPermission());
      setShowNotifPrompt(false);
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Unable to enable phone notifications.'
      );
    } finally {
      setEnablingNotifs(false);
    }
  };

  const fetchChat = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const res = await loadStudentChat(true);
        setMessages(res.messages);
        setLoadError(null);
        onUnreadChangeRef.current?.(0);

        if (initialLoadedRef.current && res.latestAdminMessageId > lastAdminMsgIdRef.current) {
          playChatNotificationSound();
        }
        lastAdminMsgIdRef.current = Math.max(lastAdminMsgIdRef.current, res.latestAdminMessageId);

        if (!initialLoadedRef.current) {
          initialLoadedRef.current = true;
          prevMsgCountRef.current = res.messages.length;
          scrollToBottom(false);
        } else if (res.messages.length > prevMsgCountRef.current) {
          prevMsgCountRef.current = res.messages.length;
          scrollToBottom(true);
        }
      } catch (err) {
        if (!silent) {
          const msg = err instanceof Error ? err.message : 'Unable to load chat messages.';
          setLoadError(msg);
          onNotifyRef.current('error', msg);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [scrollToBottom]
  );

  useEffect(() => {
    void fetchChat(false);
  }, [fetchChat]);

  // Fast 4-second live polling while chat page is open
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchChat(true);
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [fetchChat]);

  // Cleanup preview object URL
  useEffect(() => {
    return () => {
      if (selectedPhotoPreview) {
        URL.revokeObjectURL(selectedPhotoPreview);
      }
    };
  }, [selectedPhotoPreview]);

  const clearSelectedPhoto = () => {
    if (selectedPhotoPreview) {
      URL.revokeObjectURL(selectedPhotoPreview);
    }
    setSelectedPhoto(null);
    setSelectedPhotoPreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    if (
      file.type === 'application/pdf' ||
      lowerName.endsWith('.pdf') ||
      file.type === 'image/svg+xml' ||
      lowerName.endsWith('.svg') ||
      !ALLOWED_IMAGE_TYPES.includes(file.type)
    ) {
      setPhotoError('Only photos (JPG, PNG, WebP, GIF) are allowed. PDF files cannot be uploaded.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setPhotoError('Photo size must be less than 10 MB.');
      e.target.value = '';
      return;
    }

    if (selectedPhotoPreview) {
      URL.revokeObjectURL(selectedPhotoPreview);
    }
    setSelectedPhoto(file);
    setSelectedPhotoPreview(URL.createObjectURL(file));
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setChatSoundEnabled(next);
    unlockChatAudio();
    if (next) {
      playChatNotificationSound(true);
      onNotify('info', 'Chat notification sound turned ON.');
    } else {
      onNotify('info', 'Chat notification sound muted.');
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (sending) return;

    unlockChatAudio();

    if (selectedPhoto) {
      const fileToSend = selectedPhoto;
      const captionToSend = draft.trim();
      setSending(true);
      setPhotoError(null);
      try {
        const res = await sendStudentChatImage(fileToSend, captionToSend);
        setMessages(res.messages);
        prevMsgCountRef.current = res.messages.length;
        lastAdminMsgIdRef.current = Math.max(lastAdminMsgIdRef.current, res.latestAdminMessageId);
        clearSelectedPhoto();
        setDraft('');
        scrollToBottom(true);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to send photo.');
      } finally {
        setSending(false);
      }
      return;
    }

    const trimmed = draft.trim();
    if (!trimmed) return;
    setSending(true);
    setDraft('');
    try {
      const res = await sendStudentChatText(trimmed);
      setMessages(res.messages);
      prevMsgCountRef.current = res.messages.length;
      lastAdminMsgIdRef.current = Math.max(lastAdminMsgIdRef.current, res.latestAdminMessageId);
      scrollToBottom(true);
    } catch (err) {
      setDraft(trimmed);
      onNotify('error', err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const needsIOSInstall = !isPushSupported() && isIOSDevice() && !isStandalonePWA();

  // Group messages with date dividers
  let lastDateKey = '';

  return (
    <div className="relative flex flex-col h-[calc(100dvh-130px)] sm:h-[calc(100dvh-120px)] max-w-4xl mx-auto bg-white rounded-2xl border border-[#E5E0F2] overflow-hidden shadow-sm animate-fade-in">
      {/* Chat Header — Always shows "Chat Support" */}
      <header className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-[#250B52] via-[#3B0764] to-[#4C1D95] text-white flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 border border-white/25">
            <Headphones className="h-5 w-5 text-[#FCD34D]" />
            <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-[#22C55E] ring-2 ring-[#3B0764]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm sm:text-base font-bold truncate">Chat Support</h1>
              <ShieldCheck className="h-4 w-4 text-[#86EFAC] shrink-0" />
            </div>
            <p className="text-[11px] text-[#EDE9FE] truncate">
              Private 1-to-1 chat · {student.planTier === 'premium' ? 'Premium Plan' : 'Basic Plan'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <PushNotificationButton role="student" variant="headerDark" onNotify={onNotify} />
          <button
            type="button"
            onClick={toggleSound}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition shrink-0 cursor-pointer ${
              soundEnabled
                ? 'bg-white/15 text-white hover:bg-white/25'
                : 'bg-white/10 text-white/70 hover:bg-white/20'
            }`}
            title={soundEnabled ? 'Mute notification sound' : 'Turn on notification sound'}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            <span className="hidden sm:inline">{soundEnabled ? 'Sound On' : 'Muted'}</span>
          </button>
        </div>
      </header>

      {/* Auto-show helpful banner if iOS Safari or permission blocked */}
      {needsIOSInstall && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] sm:text-xs text-amber-900 flex items-center gap-2 shrink-0">
          <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            To get phone bar notifications on iPhone, tap <strong>Share → Add to Home Screen</strong>, then open WealthOn from your home screen and allow alerts.
          </span>
        </div>
      )}
      {notifPermission === 'denied' && (
        <div className="px-4 py-2 bg-rose-50 border-b border-rose-200 text-[11px] sm:text-xs text-rose-800 flex items-center gap-2 shrink-0">
          <BellRing className="w-4 h-4 text-rose-600 shrink-0" />
          <span>
            Phone notifications are currently blocked in your browser settings. Please allow notifications for this site to receive background alerts.
          </span>
        </div>
      )}

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-2.5 bg-[#F4F1FA]">
        {loading ? (
          <div className="h-full flex items-center justify-center">
            <BullLoader size="md" label="Loading your private chat…" />
          </div>
        ) : loadError ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 space-y-3">
            <p className="text-sm font-bold text-[#991B1B]">Could not load messages</p>
            <p className="text-xs text-[#5B5273] max-w-sm">{loadError}</p>
            <button
              type="button"
              onClick={() => void fetchChat(false)}
              className="px-4 py-2 rounded-lg bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs font-semibold cursor-pointer"
            >
              Try Again
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-[#EDE9FE] text-[#4C1D95] flex items-center justify-center">
              <Headphones className="w-7 h-7" />
            </div>
            <div className="space-y-1 max-w-sm">
              <p className="text-sm sm:text-base font-bold text-[#19122B]">
                Welcome to Chat Support
              </p>
              <p className="text-xs sm:text-sm text-[#5B5273] leading-relaxed">
                Send a message or tap the photo icon to attach an image (JPG/PNG only). Only you and
                the Academy Admin can see this conversation.
              </p>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const dateKey = formatDateDivider(msg.createdAt);
            const showDate = dateKey && dateKey !== lastDateKey;
            if (showDate) lastDateKey = dateKey;
            const isMine = msg.senderRole === 'student';

            return (
              <React.Fragment key={msg.id}>
                {showDate && (
                  <div className="flex justify-center py-2">
                    <span className="px-3 py-1 rounded-full bg-white/85 border border-[#E5E0F2] text-[10px] font-bold uppercase tracking-wider text-[#5B5273]">
                      {dateKey}
                    </span>
                  </div>
                )}

                <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] sm:max-w-[72%] rounded-2xl px-3.5 py-2.5 shadow-sm ${
                      isMine
                        ? 'bg-[#4C1D95] text-white rounded-br-sm'
                        : 'bg-white text-[#19122B] border border-[#E5E0F2] rounded-bl-sm'
                    }`}
                  >
                    {!isMine && (
                      <p className="text-[11px] font-bold text-[#5B21B6] mb-1">
                        Chat Support
                      </p>
                    )}

                    {msg.messageType === 'image' ? (
                      <ChatPhotoBubble
                        messageId={msg.id}
                        role="student"
                        caption={msg.body}
                        isMine={isMine}
                      />
                    ) : msg.messageType === 'voice' ? (
                      <ChatVoiceBubble
                        messageId={msg.id}
                        role="student"
                        durationSeconds={msg.audioDurationSeconds}
                        isMine={isMine}
                      />
                    ) : (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                        {msg.body}
                      </p>
                    )}

                    <div
                      className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                        isMine ? 'text-white/75' : 'text-[#7C7394]'
                      }`}
                    >
                      <span>{formatChatTime(msg.createdAt)}</span>
                      {isMine &&
                        (msg.isReadByAdmin ? (
                          <CheckCheck className="h-3.5 w-3.5 text-[#86EFAC]" />
                        ) : (
                          <Check className="h-3.5 w-3.5 opacity-80" />
                        ))}
                    </div>
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Photo Error Banner */}
      {photoError && (
        <div className="px-4 py-2 bg-rose-50 border-t border-rose-200 text-xs font-medium text-rose-700 flex items-center justify-between gap-2 shrink-0">
          <span>{photoError}</span>
          <button
            type="button"
            onClick={() => setPhotoError(null)}
            className="text-rose-700 font-bold underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Selected Photo Preview */}
      {selectedPhoto && selectedPhotoPreview && (
        <div className="px-3 sm:px-4 py-2.5 bg-[#F8F7FC] border-t border-[#E5E0F2] flex items-center gap-3 shrink-0">
          <div className="relative h-14 w-14 rounded-xl overflow-hidden border border-[#DDD6FE] shrink-0 bg-white">
            <img
              src={selectedPhotoPreview}
              alt="Selected photo preview"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#19122B] truncate">{selectedPhoto.name}</p>
            <p className="text-[11px] text-[#5B5273]">
              Ready to send photo · add an optional message below
            </p>
          </div>
          <button
            type="button"
            onClick={clearSelectedPhoto}
            className="p-1.5 rounded-lg text-[#7C7394] hover:text-rose-600 hover:bg-rose-50 shrink-0 cursor-pointer"
            aria-label="Remove selected photo"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Composer (Text + Photo Only — No Voice, No PDF) */}
      <footer className="px-3 sm:px-4 py-3 bg-white border-t border-[#E5E0F2] shrink-0">
        <form onSubmit={(e) => void handleSend(e)} className="flex items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={handlePhotoChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={sending}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach photo"
            title="Attach photo (JPG, PNG, WebP, GIF only — no PDF)"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DCD5EC] bg-[#F8F7FC] text-[#4C1D95] hover:bg-[#EDE9FE] disabled:opacity-55 transition-colors cursor-pointer"
          >
            <ImagePlus className="w-5 h-5" />
          </button>

          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={selectedPhoto ? 600 : 2000}
            disabled={sending}
            placeholder={
              selectedPhoto ? 'Add a caption for your photo…' : 'Type a message to Chat Support…'
            }
            className="flex-1 px-4 py-2.5 rounded-xl border border-[#DCD5EC] bg-[#F8F7FC] text-sm text-[#19122B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
          />

          <button
            type="submit"
            disabled={sending || (!draft.trim() && !selectedPhoto)}
            aria-label="Send message"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#4C1D95] text-white hover:bg-[#3B0764] disabled:opacity-45 transition-colors cursor-pointer"
          >
            {sending ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Send className="w-5 h-5" />
            )}
          </button>
        </form>
      </footer>

      {/* Phone Notification Permission Prompt Modal (auto-opens on Chat Support when not allowed yet) */}
      {showNotifPrompt && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chat-notif-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E5E0F2] bg-white p-6 shadow-2xl space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F3EFFE] text-[#4C1D95]">
              <BellRing className="h-7 w-7" />
            </div>
            <div className="text-center space-y-1.5">
              <h2 id="chat-notif-title" className="text-lg font-bold text-[#19122B]">
                Allow Phone Notifications?
              </h2>
              <p className="text-xs sm:text-sm text-[#5B5273] leading-relaxed">
                Get instant alerts in your phone notification bar for <strong>Chat Support</strong> replies, new notices, courses, classes, e-books, and study reminders — even when the website is closed.
              </p>
            </div>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={enablingNotifs}
                onClick={() => setShowNotifPrompt(false)}
                className="flex-1 rounded-xl border border-[#DCD5EC] bg-white px-4 py-2.5 text-sm font-semibold text-[#5B5273] hover:bg-[#F8F7FC] cursor-pointer disabled:opacity-60"
              >
                Not Now
              </button>
              <button
                type="button"
                disabled={enablingNotifs}
                onClick={() => void handleAllowNotifications()}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#4C1D95] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#3B0764] cursor-pointer disabled:opacity-60"
              >
                {enablingNotifs && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Allow</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
