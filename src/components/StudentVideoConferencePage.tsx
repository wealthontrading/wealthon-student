import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  MessageCircle,
  MonitorUp,
  RefreshCw,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import type { MentorPublicProfile, VideoSlotItem } from '../shared/types';
import {
  bookVideoConferenceSlot,
  formatSlotDateReadable,
  formatTime12Hour,
  loadStudentVideoConferenceOverview,
} from '../lib/videoConferenceApi';
import { VideoConferenceRoom } from './VideoConferenceRoom';
import { PushNotificationButton } from './PushNotificationButton';

const DEFAULT_WHATSAPP_PHONE = '8547742160';
const UPGRADE_PRICE_INR = '₹1,000';

interface StudentVideoConferencePageProps {
  planTier?: 'basic' | 'premium';
  supportPhone?: string;
  onOpenUpgrade?: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

function formatReadablePhone(raw: string): { display: string; waUrl: string } {
  const digits = String(raw || DEFAULT_WHATSAPP_PHONE).replace(/\D/g, '');
  if (digits.length === 10) {
    return {
      display: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
      waUrl: `https://wa.me/91${digits}`,
    };
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    const local = digits.slice(2);
    return {
      display: `+91 ${local.slice(0, 5)} ${local.slice(5)}`,
      waUrl: `https://wa.me/${digits}`,
    };
  }
  return {
    display: raw || '+91 85477 42160',
    waUrl: `https://wa.me/91${DEFAULT_WHATSAPP_PHONE}`,
  };
}

export function StudentVideoConferencePage({
  planTier = 'premium',
  supportPhone = DEFAULT_WHATSAPP_PHONE,
  onOpenUpgrade,
  onNotify,
}: StudentVideoConferencePageProps) {
  const [resolvedTier, setResolvedTier] = useState<'basic' | 'premium'>(planTier);
  const [mentors, setMentors] = useState<MentorPublicProfile[]>([]);
  const [availableSlots, setAvailableSlots] = useState<VideoSlotItem[]>([]);
  const [myBookings, setMyBookings] = useState<VideoSlotItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedMentorId, setSelectedMentorId] = useState<string>('all');

  // Booking modal state (Premium only)
  const [bookingSlot, setBookingSlot] = useState<VideoSlotItem | null>(null);
  const [topic, setTopic] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmationText, setConfirmationText] = useState<string | null>(null);

  // Active video call room
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);

  const isPremium = resolvedTier === 'premium';
  const waInfo = useMemo(() => formatReadablePhone(supportPhone), [supportPhone]);
  const upgradeWaHref = `${waInfo.waUrl}?text=${encodeURIComponent(
    `Hello WealthOn Trading Academy, I would like to upgrade my account to the Premium Plan (${UPGRADE_PRICE_INR}) for 1-on-1 Video Conference support.`
  )}`;

  useEffect(() => {
    setResolvedTier(planTier);
  }, [planTier]);

  const loadData = useCallback(
    async (quiet = false) => {
      if (quiet) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await loadStudentVideoConferenceOverview(
          selectedMentorId !== 'all' ? selectedMentorId : undefined
        );
        if (res.planTier === 'basic' || res.planTier === 'premium') {
          setResolvedTier(res.planTier);
        }
        setMentors(res.mentors || []);
        setAvailableSlots(res.availableSlots || []);
        setMyBookings(res.myBookings || []);
      } catch (err) {
        if (!quiet) {
          onNotify(
            'error',
            err instanceof Error ? err.message : 'Unable to load Video Conference slots.'
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onNotify, selectedMentorId]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // Keep available slots synced across windows so booked slots disappear promptly
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadData(true);
      }
    }, 15_000);
    const onFocus = () => void loadData(true);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadData]);

  const upcomingBookings = useMemo(
    () => myBookings.filter((b) => b.status === 'booked' || b.status === 'confirmed'),
    [myBookings]
  );
  const pastBookings = useMemo(
    () => myBookings.filter((b) => b.status === 'completed' || b.status === 'cancelled'),
    [myBookings]
  );

  // Group available slots by date for crisp scanning
  const slotsByDate = useMemo(() => {
    const map = new Map<string, VideoSlotItem[]>();
    for (const slot of availableSlots) {
      const list = map.get(slot.slotDate) || [];
      list.push(slot);
      map.set(slot.slotDate, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [availableSlots]);

  async function handleConfirmBooking(e: React.FormEvent) {
    e.preventDefault();
    if (!bookingSlot || !isPremium) return;
    setSubmitting(true);
    try {
      const res = await bookVideoConferenceSlot({
        slotId: bookingSlot.id,
        topic: topic.trim() || 'One-on-One Doubt Clearing',
        notes: notes.trim(),
      });
      const booked = res.booking;
      setConfirmationText(
        `Slot requested with ${booked.mentorName} on ${formatSlotDateReadable(
          booked.slotDate
        )} (${formatTime12Hour(booked.startTime)} – ${formatTime12Hour(
          booked.endTime
        )}). Once the mentor confirms, your Join Video Call button will unlock. Reminders will be sent every 30 minutes.`
      );
      setBookingSlot(null);
      setTopic('');
      setNotes('');
      onNotify('success', 'Slot booked! Waiting for mentor confirmation.');
      await loadData(true);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'This slot is no longer available. Refreshing list.'
      );
      setBookingSlot(null);
      await loadData(true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#5B21B6]">1-on-1 Live Mentor Sessions</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#19122B] tracking-tight mt-0.5">
            Video Conference
          </h1>
          <p className="text-sm text-[#5B5273] mt-1 max-w-2xl">
            {isPremium
              ? 'Pick an available mentor time slot for a live 1-on-1 video and audio session with two-way screen sharing. Once booked, it is reserved exclusively for you.'
              : 'Live 1-on-1 video and audio mentoring sessions with two-way screen sharing are included with the Premium Plan.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isPremium && (
            <PushNotificationButton role="student" variant="compact" onNotify={onNotify} />
          )}
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#E5E0F2] bg-white hover:bg-[#F5F2FF] text-xs font-semibold text-[#19122B] whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Upgrade to Premium Banner for Basic Plan Students */}
      {!isPremium && (
        <section className="rounded-2xl bg-gradient-to-br from-[#250B52] via-[#3B0764] to-[#4C1D95] text-white p-5 sm:p-7 space-y-5 shadow-sm">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#FDE68A]">
                <Crown className="w-4 h-4" />
                <span>Upgrade to Premium</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
                Unlock 1-on-1 Video Conference for {UPGRADE_PRICE_INR}
              </h2>
              <p className="text-sm text-[#EDE9FE] leading-relaxed">
                Get live mentor video calls, screen sharing with audio, direct WhatsApp mentor
                support, and 2 months FREE Trading Journal access while keeping all your progress.
              </p>
            </div>

            <div className="bg-white/12 border border-white/20 rounded-2xl px-5 py-4 shrink-0 text-left lg:text-right">
              <p className="text-[11px] uppercase tracking-wider text-[#DDD6FE]">Upgrade Price</p>
              <p className="text-3xl font-bold font-mono tabular-nums text-white mt-0.5">
                {UPGRADE_PRICE_INR}
              </p>
              <p className="text-xs text-[#FDE68A] font-medium mt-0.5">One-time upgrade</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
            {onOpenUpgrade && (
              <button
                type="button"
                onClick={onOpenUpgrade}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white hover:bg-[#F5F2FF] text-[#250B52] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <Crown className="w-4 h-4 text-[#4C1D95]" />
                <span>Upgrade to Premium ({UPGRADE_PRICE_INR})</span>
              </button>
            )}
            <a
              href={upgradeWaHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp: {waInfo.display}</span>
            </a>
          </div>
        </section>
      )}

      {/* Capabilities Strip */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#5B5273] border-y border-[#E5E0F2] py-3">
        <span className="inline-flex items-center gap-1.5">
          <Video className="w-3.5 h-3.5 text-[#5B21B6]" />
          Works on Web, Safari, Mobile &amp; iPhone
        </span>
        <span className="inline-flex items-center gap-1.5">
          <MonitorUp className="w-3.5 h-3.5 text-[#5B21B6]" />
          Both mentor &amp; student can share screen with audio
        </span>
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#15803D]" />
          Live only — never recorded or saved
        </span>
      </div>

      {confirmationText && (
        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 flex items-start justify-between gap-3 text-sm text-[#166534]">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-[#15803D]" />
            <p className="leading-relaxed">{confirmationText}</p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmationText(null)}
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-[#BBF7D0] bg-white text-[#166534] shrink-0"
            aria-label="Dismiss confirmation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2 text-[#5B5273]">
          <Loader2 className="w-6 h-6 animate-spin text-[#4C1D95]" />
          <p className="text-sm">Loading available mentor slots…</p>
        </div>
      ) : isPremium ? (
        /* ============ PREMIUM STUDENT FULL VIEW ============ */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Available Free Slots */}
          <section className="lg:col-span-7 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[#19122B]">Available Free Slots</h2>
                <p className="text-xs text-[#5B5273]">
                  Select any open time slot to reserve your session.
                </p>
              </div>
              {mentors.length > 1 && (
                <select
                  value={selectedMentorId}
                  onChange={(e) => setSelectedMentorId(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#DCD5EC] bg-white text-xs font-medium text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25"
                >
                  <option value="all">All Mentors</option>
                  {mentors.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.specialty})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {slotsByDate.length === 0 ? (
              <div className="rounded-2xl border border-[#E5E0F2] bg-white p-8 text-center space-y-2">
                <Calendar className="w-8 h-8 mx-auto text-[#A78BFA]" />
                <h3 className="text-base font-semibold text-[#19122B]">No open slots right now</h3>
                <p className="text-sm text-[#5B5273] max-w-sm mx-auto">
                  Mentors add free slots regularly. Enable notifications above to get alerted as
                  soon as a new slot is announced.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {slotsByDate.map(([dateKey, daySlots]) => (
                  <div
                    key={dateKey}
                    className="rounded-2xl border border-[#E5E0F2] bg-white overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-[#EFEBF7] bg-[#FAF9FE] flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#19122B]">
                        {formatSlotDateReadable(dateKey)}
                      </span>
                      <span className="text-xs text-[#5B5273] tabular-nums">
                        {daySlots.length} {daySlots.length === 1 ? 'slot' : 'slots'} open
                      </span>
                    </div>
                    <div className="divide-y divide-[#F2EFFA]">
                      {daySlots.map((slot) => (
                        <div
                          key={slot.id}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FCFBFD] transition-colors"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-bold text-[#19122B] tabular-nums">
                              <Clock className="w-4 h-4 text-[#5B21B6] shrink-0" />
                              <span>
                                {formatTime12Hour(slot.startTime)} – {formatTime12Hour(slot.endTime)}
                              </span>
                              <span className="text-xs font-normal text-[#7C7394]">
                                {slot.timezone === 'Asia/Kolkata' ? 'IST' : slot.timezone}
                              </span>
                            </div>
                            <p className="text-xs text-[#5B5273]">
                              Mentor: <strong className="text-[#19122B]">{slot.mentorName}</strong>
                              {slot.mentorSpecialty ? ` · ${slot.mentorSpecialty}` : ''}
                              {slot.label ? ` · ${slot.label}` : ''}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setBookingSlot(slot);
                              setTopic('');
                              setNotes('');
                            }}
                            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                          >
                            Book Slot
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Right: My Booked & Confirmed Sessions */}
          <section className="lg:col-span-5 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-[#19122B]">My Video Sessions</h2>
              <p className="text-xs text-[#5B5273]">
                Confirmed calls unlock camera, audio, and two-way screen sharing.
              </p>
            </div>

            {upcomingBookings.length === 0 ? (
              <div className="rounded-2xl border border-[#E5E0F2] bg-white p-6 text-center space-y-1.5">
                <p className="text-sm font-semibold text-[#19122B]">No upcoming bookings yet</p>
                <p className="text-xs text-[#5B5273]">
                  Book an open mentor slot on the left to schedule your call.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {upcomingBookings.map((b) => {
                  const isConfirmed = b.status === 'confirmed';
                  return (
                    <div
                      key={b.bookingId || b.id}
                      className="rounded-2xl border border-[#E5E0F2] bg-white p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs text-[#5B5273] tabular-nums">
                            {formatSlotDateReadable(b.slotDate)} · {formatTime12Hour(b.startTime)} –{' '}
                            {formatTime12Hour(b.endTime)}
                          </p>
                          <h3 className="text-sm font-bold text-[#19122B] mt-0.5 truncate">
                            {b.topic || 'One-on-One Doubt Clearing'}
                          </h3>
                          <p className="text-xs text-[#5B5273] mt-0.5">
                            Mentor: {b.mentorName}
                          </p>
                        </div>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${
                            isConfirmed ? 'text-[#15803D]' : 'text-[#B45309]'
                          }`}
                        >
                          {isConfirmed ? 'Confirmed' : 'Pending'}
                        </span>
                      </div>

                      {b.mentorNote && (
                        <p className="text-xs text-[#3B3355] bg-[#FAF9FE] border border-[#EFEBF7] rounded-xl px-3 py-2">
                          Mentor note: {b.mentorNote}
                        </p>
                      )}

                      {isConfirmed && b.roomCode ? (
                        <button
                          type="button"
                          onClick={() => setActiveRoomCode(b.roomCode!)}
                          className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
                        >
                          <Video className="w-4 h-4" />
                          <span>Join Video Call</span>
                        </button>
                      ) : (
                        <p className="text-xs text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-xl px-3 py-2">
                          Awaiting mentor confirmation. Reminders are sent every 30 minutes until
                          your call.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {pastBookings.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <h3 className="text-xs font-semibold text-[#5B5273]">Previous Sessions</h3>
                <div className="rounded-2xl border border-[#E5E0F2] bg-white divide-y divide-[#F2EFFA]">
                  {pastBookings.slice(0, 6).map((b) => (
                    <div
                      key={b.bookingId || b.id}
                      className="p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#19122B] truncate">
                          {b.topic || 'Video Conference'}
                        </p>
                        <p className="text-[11px] text-[#7C7394] tabular-nums">
                          {formatSlotDateReadable(b.slotDate)} · {formatTime12Hour(b.startTime)} ·{' '}
                          {b.mentorName}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-medium capitalize shrink-0 ${
                          b.status === 'completed' ? 'text-[#15803D]' : 'text-[#991B1B]'
                        }`}
                      >
                        {b.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        /* ============ BASIC PLAN: NON-CLICKABLE SLOTS LIST (NO "ONLY SEE" TEXT) ============ */
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[#19122B]">Available Free Slots</h2>
            {mentors.length > 1 && (
              <select
                value={selectedMentorId}
                onChange={(e) => setSelectedMentorId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#DCD5EC] bg-white text-xs font-medium text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25"
              >
                <option value="all">All Mentors</option>
                {mentors.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.specialty})
                  </option>
                ))}
              </select>
            )}
          </div>

          {slotsByDate.length === 0 ? (
            <div className="rounded-2xl border border-[#E5E0F2] bg-white p-8 text-center space-y-2">
              <Calendar className="w-8 h-8 mx-auto text-[#A78BFA]" />
              <h3 className="text-base font-semibold text-[#19122B]">No open slots right now</h3>
              <p className="text-sm text-[#5B5273] max-w-sm mx-auto">
                Mentors add new session slots regularly.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {slotsByDate.map(([dateKey, daySlots]) => (
                <div
                  key={dateKey}
                  className="rounded-2xl border border-[#E5E0F2] bg-white overflow-hidden select-none"
                >
                  <div className="px-4 py-3 border-b border-[#EFEBF7] bg-[#FAF9FE] flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#19122B]">
                      {formatSlotDateReadable(dateKey)}
                    </span>
                    <span className="text-xs text-[#5B5273] tabular-nums">
                      {daySlots.length} {daySlots.length === 1 ? 'slot' : 'slots'} open
                    </span>
                  </div>
                  <div className="divide-y divide-[#F2EFFA]">
                    {daySlots.map((slot) => (
                      <div
                        key={slot.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 opacity-90 cursor-default"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-bold text-[#19122B] tabular-nums">
                            <Clock className="w-4 h-4 text-[#5B21B6] shrink-0" />
                            <span>
                              {formatTime12Hour(slot.startTime)} – {formatTime12Hour(slot.endTime)}
                            </span>
                            <span className="text-xs font-normal text-[#7C7394]">
                              {slot.timezone === 'Asia/Kolkata' ? 'IST' : slot.timezone}
                            </span>
                          </div>
                          <p className="text-xs text-[#5B5273]">
                            Mentor: <strong className="text-[#19122B]">{slot.mentorName}</strong>
                            {slot.mentorSpecialty ? ` · ${slot.mentorSpecialty}` : ''}
                            {slot.label ? ` · ${slot.label}` : ''}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Booking Confirmation Modal (Premium only) */}
      {isPremium && bookingSlot && (
        <div
          className="fixed inset-0 z-[80] flex items-start sm:items-center justify-center p-3 sm:p-4 bg-[#19122B]/60 sm:backdrop-blur-[2px] overflow-y-auto"
          onClick={() => !submitting && setBookingSlot(null)}
        >
          <form
            onSubmit={handleConfirmBooking}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-2xl border border-[#E5E0F2] bg-white shadow-2xl overflow-hidden my-auto animate-fade-in"
          >
            <div className="px-5 py-4 border-b border-[#E5E0F2] bg-[#FAF9FE] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#19122B]">Confirm Slot Booking</h2>
                <p className="text-xs text-[#5B5273] mt-0.5 tabular-nums truncate">
                  {formatSlotDateReadable(bookingSlot.slotDate)} ·{' '}
                  {formatTime12Hour(bookingSlot.startTime)} – {formatTime12Hour(bookingSlot.endTime)}
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setBookingSlot(null)}
                className="w-9 h-9 flex items-center justify-center text-[#5B5273] hover:text-[#19122B] bg-white border border-[#E5E0F2] hover:bg-[#F5F2FF] rounded-lg shrink-0"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              <p className="text-xs text-[#5B5273]">
                Mentor: <strong className="text-[#19122B]">{bookingSlot.mentorName}</strong>. Once
                booked, this slot is reserved exclusively for you and removed from the public list.
              </p>

              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1.5">
                  Topic / Doubt Title
                </label>
                <input
                  type="text"
                  required
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g., Algo strategy entry rules or option chain doubt"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1.5">
                  Details (Optional)
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Share what you want to review on screen during the call…"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6] resize-none"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#E5E0F2] bg-[#FAF9FE] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setBookingSlot(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DCD5EC] bg-white text-xs font-semibold text-[#5B5273]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Reserve This Slot</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Fullscreen Live Video Call Room */}
      {isPremium && activeRoomCode && (
        <VideoConferenceRoom
          roomCode={activeRoomCode}
          role="student"
          onClose={() => {
            setActiveRoomCode(null);
            void loadData(true);
          }}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
