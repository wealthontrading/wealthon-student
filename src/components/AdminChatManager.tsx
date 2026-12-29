import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCheck,
  Crown,
  Loader2,
  MessageSquare,
  Mic,
  Search,
  Send,
  Trash2,
  TrendingUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AdminChatThread, ChatMessageItem } from '../shared/types';
import {
  formatVoiceDuration,
  getSupportedRecorderMimeType,
  isChatSoundEnabled,
  playChatNotificationSound,
  setChatSoundEnabled,
  unlockChatAudio,
} from '../lib/chatAudio';
import {
  deleteAdminChatMessage,
  loadAdminChatMessages,
  loadAdminChatThreads,
  sendAdminChatText,
  sendAdminChatVoice,
} from '../lib/serverStore';
import { BullLoader, ConfirmModal } from './BrandUI';
import { ChatVoiceBubble } from './ChatVoiceBubble';
import { PushNotificationButton } from './PushNotificationButton';

interface AdminChatManagerProps {
  threads: AdminChatThread[];
  onThreadsChange: (threads: AdminChatThread[], totalUnread: number) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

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

function formatThreadTime(iso: string | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    const today = new Date();
    const sameDay =
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate();
    if (sameDay) {
      return new Intl.DateTimeFormat('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(d);
    }
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
    }).format(d);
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

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const cancelRecordRef = useRef<boolean>(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef<number>(0);
  const activeRequestSeqRef = useRef<number>(0);
  const selectedStudentIdRef = useRef<string | null>(selectedStudentId);
  selectedStudentIdRef.current = selectedStudentId;
  const onThreadsChangeRef = useRef(onThreadsChange);
  onThreadsChangeRef.current = onThreadsChange;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const scrollToBottom = useCallback((smooth = true) => {
    window.setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
    }, 50);
  }, []);

  // Ensure Premium Plan students stay pinned at the TOP in display order
  const sortedFilteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = threads.filter((t) => {
      if (!q) return true;
      return (
        t.studentName.toLowerCase().includes(q) ||
        t.studentEmail.toLowerCase().includes(q) ||
        t.studentMobile.toLowerCase().includes(q)
      );
    });
    return [...filtered].sort((a, b) => {
      if (a.planTier !== b.planTier) {
        return a.planTier === 'premium' ? -1 : 1;
      }
      if ((a.unreadByAdminCount > 0) !== (b.unreadByAdminCount > 0)) {
        return a.unreadByAdminCount > 0 ? -1 : 1;
      }
      if (a.lastMessageAt && b.lastMessageAt) {
        return b.lastMessageAt.localeCompare(a.lastMessageAt);
      }
      if (a.lastMessageAt) return -1;
      if (b.lastMessageAt) return 1;
      return a.studentName.localeCompare(b.studentName);
    });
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
    () => threads.find((t) => t.studentId === selectedStudentId) ?? null,
    [threads, selectedStudentId]
  );

  const loadSelectedThread = useCallback(
    async (studentId: string, silent = false) => {
      const seq = silent ? activeRequestSeqRef.current : ++activeRequestSeqRef.current;
      if (!silent) {
        setLoadingMessages(true);
        setMessagesError(null);
      }
      try {
        const res = await loadAdminChatMessages(studentId, true);
        if (selectedStudentIdRef.current !== studentId) return;
        if (!silent && seq !== activeRequestSeqRef.current) return;
        setMessages(res.messages);
        setMessagesError(null);
        if (!silent) {
          prevMsgCountRef.current = res.messages.length;
          scrollToBottom(false);
        } else if (res.messages.length > prevMsgCountRef.current) {
          prevMsgCountRef.current = res.messages.length;
          scrollToBottom(true);
        }
        // Refresh thread counts in background without blocking message rendering
        loadAdminChatThreads()
          .then((listRes) => {
            onThreadsChangeRef.current(listRes.threads, listRes.totalUnread);
          })
          .catch(() => {
            // Keep existing thread list on transient error
          });
      } catch (err) {
        if (selectedStudentIdRef.current !== studentId) return;
        if (!silent && seq !== activeRequestSeqRef.current) return;
        const msg = err instanceof Error ? err.message : 'Unable to load conversation.';
        if (!silent) {
          setMessagesError(msg);
          onNotifyRef.current('error', msg);
        }
      } finally {
        if (!silent && seq === activeRequestSeqRef.current && selectedStudentIdRef.current === studentId) {
          setLoadingMessages(false);
        }
      }
    },
    [scrollToBottom]
  );

  useEffect(() => {
    if (selectedStudentId) {
      setMessages([]);
      setMessagesError(null);
      prevMsgCountRef.current = 0;
      void loadSelectedThread(selectedStudentId, false);
    } else {
      activeRequestSeqRef.current += 1;
      setMessages([]);
      setMessagesError(null);
      setLoadingMessages(false);
    }
  }, [selectedStudentId, loadSelectedThread]);

  // Poll active conversation every 4s
  useEffect(() => {
    if (!selectedStudentId) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadSelectedThread(selectedStudentId, true);
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [selectedStudentId, loadSelectedThread]);

  // Clean up mic stream on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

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

  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedStudentId) return;
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    unlockChatAudio();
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
      onNotify('error', err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSending(false);
    }
  };

  const stopTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const startVoiceRecording = async () => {
    if (!selectedStudentId) return;
    setMicError(null);
    unlockChatAudio();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicError('Voice recording is not supported on this browser.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setMicError('Voice recorder is unavailable on this device.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = getSupportedRecorderMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      cancelRecordRef.current = false;
      recordStartRef.current = Date.now();
      setRecordingSeconds(0);
      setRecording(true);

      const targetId = selectedStudentId;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const elapsed = Math.max(0.5, (Date.now() - recordStartRef.current) / 1000);
        const wasCancelled = cancelRecordRef.current;
        const chosenMime = recorder.mimeType || mimeType || 'audio/webm';
        stopTracks();
        setRecording(false);
        setRecordingSeconds(0);

        if (wasCancelled || chunksRef.current.length === 0) {
          chunksRef.current = [];
          return;
        }
        const blob = new Blob(chunksRef.current, { type: chosenMime });
        chunksRef.current = [];
        if (blob.size < 200) {
          onNotify('info', 'Voice note was too short.');
          return;
        }

        setSending(true);
        try {
          const res = await sendAdminChatVoice(targetId, blob, elapsed);
          if (selectedStudentId === targetId) {
            setMessages(res.messages);
            prevMsgCountRef.current = res.messages.length;
            scrollToBottom(true);
          }
          onThreadsChange(res.threads, res.totalUnread);
        } catch (err) {
          onNotify('error', err instanceof Error ? err.message : 'Unable to send voice reply.');
        } finally {
          setSending(false);
        }
      };

      recorder.start(200);
      timerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - recordStartRef.current) / 1000);
        setRecordingSeconds(secs);
        if (secs >= 300) recorder.stop();
      }, 250);
    } catch {
      stopTracks();
      setRecording(false);
      setMicError('Microphone permission denied. Please allow microphone access.');
    }
  };

  const finishVoiceRecording = (cancel: boolean) => {
    cancelRecordRef.current = cancel;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      stopTracks();
      setRecording(false);
      setRecordingSeconds(0);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await deleteAdminChatMessage(deleteTarget.id);
      setMessages(res.messages);
      prevMsgCountRef.current = res.messages.length;
      onThreadsChange(res.threads, res.totalUnread);
      onNotify('success', 'Message deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete message.');
    } finally {
      setDeleteTarget(null);
    }
  };

  const renderThreadRow = (thread: AdminChatThread) => {
    const isActive = thread.studentId === selectedStudentId;
    const isPremium = thread.planTier === 'premium';
    const hasUnread = thread.unreadByAdminCount > 0;

    return (
      <button
        key={thread.studentId}
        type="button"
        onClick={() => setSelectedStudentId(thread.studentId)}
        className={`w-full text-left px-3.5 py-3 flex items-start gap-3 border-b border-[#EFEBF7] transition-colors ${
          isActive
            ? 'bg-[#EDE9FE]'
            : isPremium
              ? 'bg-[#FFFDF5] hover:bg-[#FEF9E7]'
              : 'bg-white hover:bg-[#F8F7FC]'
        }`}
      >
        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#4C1D95] text-white text-sm font-bold">
          {thread.studentName.slice(0, 1).toUpperCase()}
          {thread.isOnlineNow && (
            <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-[#22C55E] ring-2 ring-white" />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-bold text-[#19122B] truncate">
                {thread.studentName}
              </span>
              {isPremium && (
                <Crown className="h-3.5 w-3.5 text-[#D97706] shrink-0" />
              )}
            </div>
            <span className="text-[10px] text-[#7C7394] shrink-0">
              {formatThreadTime(thread.lastMessageAt)}
            </span>
          </div>

          <div className="mt-0.5 flex items-center justify-between gap-2">
            <p className="text-xs text-[#5B5273] truncate flex items-center gap-1">
              {thread.lastMessageType === 'voice' ? (
                <>
                  <Mic className="h-3 w-3 text-[#5B21B6] shrink-0" />
                  <span>Voice message</span>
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
                  Replies appear as <span className="font-semibold text-[#4C1D95]">Technical Support</span>
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <PushNotificationButton role="admin" variant="compact" onNotify={onNotify} />
                <button
                  type="button"
                  onClick={toggleSound}
                  className={`p-2 rounded-lg border transition ${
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
                      className="md:hidden p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white shrink-0"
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
                      className="px-4 py-2 rounded-lg bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs font-semibold"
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
                      Send a message or voice note below. It will appear to the student under the name{' '}
                      <strong>Technical Support</strong>.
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
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-md text-[#9A90B3] hover:text-rose-600 hover:bg-white transition shrink-0"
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
                            {isMine ? 'Technical Support (You)' : activeThread.studentName}
                          </p>

                          {msg.messageType === 'voice' ? (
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
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-md text-[#9A90B3] hover:text-rose-600 hover:bg-white transition shrink-0"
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

              {micError && (
                <div className="px-4 py-2 bg-rose-50 border-t border-rose-200 text-xs font-medium text-rose-700 flex items-center justify-between gap-2">
                  <span>{micError}</span>
                  <button
                    type="button"
                    onClick={() => setMicError(null)}
                    className="font-bold underline shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Admin Reply Composer */}
              <footer className="px-3 sm:px-4 py-3 bg-white border-t border-[#E5E0F2] shrink-0">
                {recording ? (
                  <div className="flex items-center justify-between gap-3 bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => finishVoiceRecording(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>

                    <div className="flex items-center gap-2 text-sm font-bold text-rose-700 font-mono">
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-600 animate-pulse" />
                      <span>Recording {formatVoiceDuration(recordingSeconds)}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => finishVoiceRecording(false)}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#4C1D95] text-white text-xs font-semibold hover:bg-[#3B0764]"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Send</span>
                    </button>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleSendText(e)} className="flex items-end gap-2">
                    <input
                      type="text"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      maxLength={2000}
                      disabled={sending}
                      placeholder={`Reply to ${activeThread.studentName} as Technical Support…`}
                      className="flex-1 px-4 py-2.5 rounded-xl border border-[#DCD5EC] bg-[#F8F7FC] text-sm text-[#19122B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                    />
                    {draft.trim() ? (
                      <button
                        type="submit"
                        disabled={sending}
                        aria-label="Send reply"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#4C1D95] text-white hover:bg-[#3B0764] disabled:opacity-55 transition-colors"
                      >
                        {sending ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <Send className="w-5 h-5" />
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => void startVoiceRecording()}
                        aria-label="Record voice reply"
                        title="Record voice reply"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#4C1D95] text-white hover:bg-[#3B0764] disabled:opacity-55 transition-colors"
                      >
                        {sending ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <Mic className="w-5 h-5" />
                        )}
                      </button>
                    )}
                  </form>
                )}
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
