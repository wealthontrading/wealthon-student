import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCheck,
  Crown,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  MessageSquare,
  Search,
  Send,
  Trash2,
  TrendingUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AdminChatThread, ChatMessageItem } from '../shared/types';
import {
  isChatSoundEnabled,
  playChatNotificationSound,
  setChatSoundEnabled,
  unlockChatAudio,
} from '../lib/chatAudio';
import { syncPushSubscriptionIfGranted } from '../lib/pushNotifications';
import {
  deleteAdminChatMessage,
  loadAdminChatMessages,
  loadAdminChatThreads,
  sendAdminChatImage,
  sendAdminChatText,
} from '../lib/serverStore';
import { BullLoader, ConfirmModal } from './BrandUI';
import { ChatPhotoBubble } from './ChatPhotoBubble';
import { ChatVoiceBubble } from './ChatVoiceBubble';
import { PushNotificationButton } from './PushNotificationButton';

interface AdminChatManagerProps {
  threads: AdminChatThread[];
  onThreadsChange: (threads: AdminChatThread[], totalUnread: number) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '—';
  }
}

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

function formatListTime(iso: string | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    const today = new Date();
    const isToday =
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate();
    if (isToday) {
      return new Intl.DateTimeFormat('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(d);
    }
    return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' }).format(d);
  } catch {
    return '';
  }
}

export function AdminChatManager({
  threads,
  onThreadsChange,
  onNotify,
}: AdminChatManagerProps) {
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isChatSoundEnabled());
  const [deleteTarget, setDeleteTarget] = useState<ChatMessageItem | null>(null);

  // Photo attachment state (photos only — no PDF)
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [selectedPhotoPreview, setSelectedPhotoPreview] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef<number>(0);
  const activeStudentRef = useRef<string | null>(null);
  activeStudentRef.current = selectedStudentId;
  const onThreadsChangeRef = useRef(onThreadsChange);
  onThreadsChangeRef.current = onThreadsChange;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const loadSeqRef = useRef(0);

  const scrollToBottom = useCallback((smooth = true) => {
    window.setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
    }, 50);
  }, []);

  // Silently keep admin push subscription synced if permission already granted
  useEffect(() => {
    void syncPushSubscriptionIfGranted('admin');
  }, []);

  const clearSelectedPhoto = useCallback(() => {
    setSelectedPhotoPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setSelectedPhoto(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  // Clear pending photo when switching students
  useEffect(() => {
    clearSelectedPhoto();
    setPhotoError(null);
  }, [selectedStudentId, clearSelectedPhoto]);

  const sortedFilteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? threads.filter(
          (t) =>
            t.studentName.toLowerCase().includes(q) ||
            t.studentEmail.toLowerCase().includes(q) ||
            t.studentMobile.toLowerCase().includes(q)
        )
      : threads.slice();

    list.sort((a, b) => {
      if (a.planTier !== b.planTier) {
        return a.planTier === 'premium' ? -1 : 1;
      }
      if ((a.unreadByAdminCount > 0) !== (b.unreadByAdminCount > 0)) {
        return a.unreadByAdminCount > 0 ? -1 : 1;
      }
      const aTime = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
      const bTime = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
      if (aTime !== bTime) return bTime - aTime;
      return a.studentName.localeCompare(b.studentName);
    });
    return list;
  }, [threads, searchQuery]);

  const premiumThreads = useMemo(
    () => sortedFilteredThreads.filter((t) => t.planTier === 'premium'),
    [sortedFilteredThreads]
  );
  const basicThreads = useMemo(
    () => sortedFilteredThreads.filter((t) => t.planTier !== 'premium'),
    [sortedFilteredThreads]
  );

  const activeThread = useMemo(
    () => threads.find((t) => t.studentId === selectedStudentId) || null,
    [threads, selectedStudentId]
  );

  const loadSelectedThread = useCallback(
    async (studentId: string, silent = false) => {
      const seq = ++loadSeqRef.current;
      if (!silent) {
        setLoadingMessages(true);
        setMessagesError(null);
      }
      try {
        const res = await loadAdminChatMessages(studentId, true);
        if (activeStudentRef.current !== studentId) return;
        if (!silent && seq !== loadSeqRef.current) return;
        setMessages(res.messages);
        setMessagesError(null);
        const isNewIncoming = silent && res.messages.length > prevMsgCountRef.current;
        if (!silent) {
          prevMsgCountRef.current = res.messages.length;
          scrollToBottom(false);
        } else if (isNewIncoming) {
          prevMsgCountRef.current = res.messages.length;
          scrollToBottom(true);
        }
        if (!silent || isNewIncoming) {
          const threadsRes = await loadAdminChatThreads();
          if (activeStudentRef.current === studentId) {
            onThreadsChangeRef.current(threadsRes.threads, threadsRes.totalUnread);
          }
        }
      } catch (err) {
        if (!silent && activeStudentRef.current === studentId) {
          const msg = err instanceof Error ? err.message : 'Unable to load conversation.';
          setMessagesError(msg);
          onNotifyRef.current('error', msg);
        }
      } finally {
        if (!silent && activeStudentRef.current === studentId && seq === loadSeqRef.current) {
          setLoadingMessages(false);
        }
      }
    },
    [scrollToBottom]
  );

  useEffect(() => {
    if (!selectedStudentId) {
      setMessages([]);
      setMessagesError(null);
      setLoadingMessages(false);
      prevMsgCountRef.current = 0;
      return;
    }
    void loadSelectedThread(selectedStudentId, false);
  }, [selectedStudentId, loadSelectedThread]);

  // Fast 4-second live polling for the open conversation
  useEffect(() => {
    if (!selectedStudentId) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && activeStudentRef.current) {
        void loadSelectedThread(activeStudentRef.current, true);
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [selectedStudentId, loadSelectedThread]);

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setChatSoundEnabled(next);
    unlockChatAudio();
    if (next) {
      playChatNotificationSound(true);
      onNotify('info', 'Admin chat notification sound turned ON.');
    } else {
      onNotify('info', 'Admin chat notification sound muted.');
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

    setSelectedPhotoPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    setSelectedPhoto(file);
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedStudentId || sending) return;
    unlockChatAudio();

    if (selectedPhoto) {
      const fileToSend = selectedPhoto;
      const captionToSend = draft.trim();
      setSending(true);
      setPhotoError(null);
      try {
        const res = await sendAdminChatImage(selectedStudentId, fileToSend, captionToSend);
        setMessages(res.messages);
        prevMsgCountRef.current = res.messages.length;
        onThreadsChange(res.threads, res.totalUnread);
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
      const res = await sendAdminChatText(selectedStudentId, trimmed);
      setMessages(res.messages);
      prevMsgCountRef.current = res.messages.length;
      onThreadsChange(res.threads, res.totalUnread);
      scrollToBottom(true);
    } catch (err) {
      setDraft(trimmed);
      onNotify('error', err instanceof Error ? err.message : 'Failed to send reply.');
    } finally {
      setSending(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const msgId = deleteTarget.id;
    setDeleteTarget(null);
    try {
      const res = await deleteAdminChatMessage(msgId);
      setMessages(res.messages);
      prevMsgCountRef.current = res.messages.length;
      onThreadsChange(res.threads, res.totalUnread);
      onNotify('success', 'Message deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete message.');
    }
  };

  const renderThreadRow = (thread: AdminChatThread) => {
    const isSelected = thread.studentId === selectedStudentId;
    const isPremium = thread.planTier === 'premium';
    const hasUnread = thread.unreadByAdminCount > 0;

    return (
      <button
        key={thread.studentId}
        type="button"
        onClick={() => setSelectedStudentId(thread.studentId)}
        className={`w-full text-left px-3.5 py-3 flex items-center gap-3 border-b border-[#EFEBF7] transition-colors cursor-pointer ${
          isSelected
            ? 'bg-[#EDE9FE]'
            : hasUnread
              ? 'bg-[#FFF1F2]/70 hover:bg-[#FFE4E6]/70'
              : 'bg-white hover:bg-[#F8F6FC]'
        }`}
      >
        <div className="relative shrink-0">
          <div
            className={`w-11 h-11 rounded-full flex items-center justify-center font-bold text-sm ${
              isPremium
                ? 'bg-gradient-to-br from-[#FCD34D] to-[#D97706] text-[#3B0764]'
                : 'bg-[#F3EFFE] text-[#4C1D95]'
            }`}
          >
            {thread.studentName.slice(0, 1).toUpperCase()}
          </div>
          {thread.isOnlineNow && (
            <span
              className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-[#22C55E] ring-2 ring-white"
              title="Online now"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-bold text-[#19122B] truncate">
                {thread.studentName}
              </span>
              {isPremium && (
                <Crown className="h-3.5 w-3.5 text-[#D97706] shrink-0" aria-label="Premium Plan" />
              )}
            </div>
            <span
              className={`text-[10px] font-medium shrink-0 ${
                hasUnread ? 'text-[#E11D48] font-bold' : 'text-[#7C7394]'
              }`}
            >
              {formatListTime(thread.lastMessageAt)}
            </span>
          </div>

          <div className="mt-0.5 flex items-center justify-between gap-2">
            <p className="text-xs text-[#5B5273] truncate flex items-center gap-1">
              {thread.lastMessageType === 'image' ? (
                <>
                  <ImageIcon className="h-3 w-3 text-[#5B21B6] shrink-0" />
                  <span>{thread.lastMessagePreview || 'Photo'}</span>
                </>
              ) : thread.lastMessagePreview ? (
                <span className="truncate">
                  {thread.lastMessageSenderRole === 'admin' ? 'You: ' : ''}
                  {thread.lastMessagePreview}
                </span>
              ) : (
                <span className="text-[#9A90B3]">
                  {isPremium ? 'Premium Plan' : 'Basic Plan'} · {Math.round(thread.overallProgressPercentage)}%
                </span>
              )}
            </p>

            {hasUnread && (
              <span className="notice-blink inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#E11D48] text-white text-[10px] font-bold shrink-0">
                {thread.unreadByAdminCount}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  };

  return (
    <div className="flex flex-col h-[calc(100dvh-130px)] sm:h-[calc(100dvh-120px)] bg-white rounded-2xl border border-[#E5E0F2] overflow-hidden shadow-sm animate-fade-in">
      <div className="flex flex-1 min-h-0">
        {/* Left Thread List (Hidden on mobile when a chat thread is open) */}
        <aside
          className={`w-full md:w-[320px] lg:w-[360px] shrink-0 border-r border-[#E5E0F2] flex flex-col bg-white ${
            selectedStudentId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-3.5 border-b border-[#E5E0F2] space-y-3 bg-[#FAF9FE]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h1 className="text-base font-bold text-[#19122B]">Student Chats</h1>
                <p className="text-[11px] text-[#5B5273]">
                  Replies appear as <span className="font-semibold text-[#4C1D95]">Chat Support</span>
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <PushNotificationButton role="admin" variant="compact" onNotify={onNotify} />
                <button
                  type="button"
                  onClick={toggleSound}
                  className={`p-2 rounded-lg border transition cursor-pointer ${
                    soundEnabled
                      ? 'bg-[#F3EFFE] border-[#DDD6FE] text-[#4C1D95]'
                      : 'bg-white border-[#E5E0F2] text-[#7C7394]'
                  }`}
                  title={soundEnabled ? 'Mute notification sound' : 'Turn on notification sound'}
                >
                  {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#7C7394] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search students..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#DCD5EC] bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {sortedFilteredThreads.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#7C7394]">
                No students found matching your search.
              </div>
            ) : (
              <>
                {premiumThreads.length > 0 && (
                  <div>
                    <div className="sticky top-0 z-10 px-3.5 py-1.5 bg-[#FEF3C7] border-b border-[#FDE68A] flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#92400E]">
                      <Crown className="h-3 w-3 text-[#D97706]" />
                      <span>Premium Plan ({premiumThreads.length})</span>
                    </div>
                    {premiumThreads.map(renderThreadRow)}
                  </div>
                )}

                {basicThreads.length > 0 && (
                  <div>
                    <div className="sticky top-0 z-10 px-3.5 py-1.5 bg-[#F2EFFA] border-b border-[#E5E0F2] text-[10px] font-bold uppercase tracking-wider text-[#5B5273]">
                      Basic Plan ({basicThreads.length})
                    </div>
                    {basicThreads.map(renderThreadRow)}
                  </div>
                )}
              </>
            )}
          </div>
        </aside>

        {/* Right Conversation Panel */}
        <section
          className={`flex-1 flex flex-col min-w-0 bg-[#F4F1FA] ${
            selectedStudentId ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!activeThread ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-16 h-16 rounded-2xl bg-[#EDE9FE] text-[#4C1D95] flex items-center justify-center">
                <MessageSquare className="w-8 h-8" />
              </div>
              <div className="space-y-1 max-w-sm">
                <h2 className="text-base font-bold text-[#19122B]">Select a student conversation</h2>
                <p className="text-xs sm:text-sm text-[#5B5273]">
                  Each student has their own private 1-to-1 chat. Premium Plan students are always
                  pinned at the top for priority support.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Mandatory Top Info Header: Student Name, Plan Name, Join Date, Total % */}
              <header className="px-3.5 sm:px-5 py-3 bg-gradient-to-r from-[#250B52] via-[#3B0764] to-[#4C1D95] text-white shrink-0 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedStudentId(null)}
                      className="md:hidden p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white shrink-0 cursor-pointer"
                      aria-label="Back to student list"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </button>

                    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 border border-white/25 text-sm font-bold">
                      {activeThread.studentName.slice(0, 1).toUpperCase()}
                      {activeThread.isOnlineNow && (
                        <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-[#22C55E] ring-2 ring-[#3B0764]" />
                      )}
                    </div>

                    <div className="min-w-0">
                      <h2 className="text-sm sm:text-base font-bold truncate">
                        {activeThread.studentName}
                      </h2>
                      <p className="text-[11px] text-[#EDE9FE] truncate">
                        {activeThread.studentEmail}
                      </p>
                    </div>
                  </div>

                  {/* Plan badge always visible at top */}
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                      activeThread.planTier === 'premium'
                        ? 'bg-[#FCD34D] text-[#3B0764]'
                        : 'bg-white/20 text-white border border-white/25'
                    }`}
                  >
                    {activeThread.planTier === 'premium' && <Crown className="h-3 w-3" />}
                    <span>{activeThread.planTier === 'premium' ? 'Premium Plan' : 'Basic Plan'}</span>
                  </span>
                </div>

                {/* Join Date + Total Progress % Bar always shown at top of page */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#EDE9FE] bg-white/10 rounded-lg px-3 py-1.5">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-[#FCD34D]" />
                    <span>Joined: <strong className="text-white">{formatShortDate(activeThread.joinedAt)}</strong></span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <TrendingUp className="h-3.5 w-3.5 text-[#86EFAC]" />
                    <span>Progress: <strong className="text-white font-mono">{Math.round(activeThread.overallProgressPercentage)}%</strong></span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        activeThread.isOnlineNow ? 'bg-[#22C55E]' : 'bg-white/40'
                      }`}
                    />
                    <span>{activeThread.isOnlineNow ? 'Online Now' : 'Offline'}</span>
                  </span>
                </div>
              </header>

              {/* Message Thread */}
              <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-2.5">
                {loadingMessages ? (
                  <div className="h-full flex items-center justify-center">
                    <BullLoader size="md" label="Loading messages…" />
                  </div>
                ) : messagesError ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 space-y-3">
                    <p className="text-sm font-bold text-[#991B1B]">Could not load messages</p>
                    <p className="text-xs text-[#5B5273] max-w-sm">{messagesError}</p>
                    <button
                      type="button"
                      onClick={() => void loadSelectedThread(activeThread.studentId, false)}
                      className="px-4 py-2 rounded-lg bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs font-semibold cursor-pointer"
                    >
                      Try Again
                    </button>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 space-y-2">
                    <p className="text-sm font-bold text-[#19122B]">
                      No messages yet with {activeThread.studentName}
                    </p>
                    <p className="text-xs text-[#5B5273]">
                      Send a message or photo below. It will appear to the student under the name{' '}
                      <strong>Chat Support</strong>.
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderRole === 'admin';
                    return (
                      <div
                        key={msg.id}
                        className={`flex items-end gap-1.5 group ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        {isMine && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(msg)}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-md text-[#9A90B3] hover:text-rose-600 hover:bg-white transition shrink-0 cursor-pointer"
                            title="Delete message"
                            aria-label="Delete message"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}

                        <div
                          className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 shadow-sm ${
                            isMine
                              ? 'bg-[#4C1D95] text-white rounded-br-sm'
                              : 'bg-white text-[#19122B] border border-[#E5E0F2] rounded-bl-sm'
                          }`}
                        >
                          <p
                            className={`text-[10px] font-bold mb-1 ${
                              isMine ? 'text-[#FCD34D]' : 'text-[#5B21B6]'
                            }`}
                          >
                            {isMine ? 'Chat Support (You)' : activeThread.studentName}
                          </p>

                          {msg.messageType === 'image' ? (
                            <ChatPhotoBubble
                              messageId={msg.id}
                              role="admin"
                              caption={msg.body}
                              isMine={isMine}
                            />
                          ) : msg.messageType === 'voice' ? (
                            <ChatVoiceBubble
                              messageId={msg.id}
                              role="admin"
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
                              (msg.isReadByStudent ? (
                                <CheckCheck className="h-3.5 w-3.5 text-[#86EFAC]" />
                              ) : (
                                <Check className="h-3.5 w-3.5 opacity-80" />
                              ))}
                          </div>
                        </div>

                        {!isMine && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(msg)}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-md text-[#9A90B3] hover:text-rose-600 hover:bg-white transition shrink-0 cursor-pointer"
                            title="Delete message"
                            aria-label="Delete message"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              {photoError && (
                <div className="px-4 py-2 bg-rose-50 border-t border-rose-200 text-xs font-medium text-rose-700 flex items-center justify-between gap-2 shrink-0">
                  <span>{photoError}</span>
                  <button
                    type="button"
                    onClick={() => setPhotoError(null)}
                    className="font-bold underline shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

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
                      Ready to send photo · add an optional caption below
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

              {/* Admin Reply Composer (Text + Photo Only — No Voice, No PDF) */}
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
                      selectedPhoto
                        ? 'Add a caption for your photo…'
                        : `Reply to ${activeThread.studentName} as Chat Support…`
                    }
                    className="flex-1 px-4 py-2.5 rounded-xl border border-[#DCD5EC] bg-[#F8F7FC] text-sm text-[#19122B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                  />
                  <button
                    type="submit"
                    disabled={sending || (!draft.trim() && !selectedPhoto)}
                    aria-label="Send reply"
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
            </>
          )}
        </section>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Chat Message?"
        message="This message will be permanently removed from this private conversation."
        confirmLabel="Delete Message"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
