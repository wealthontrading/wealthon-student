import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  LogOut,
  RefreshCw,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type { MentorAccountRecord, VideoSlotItem } from '../shared/types';
import {
  addMentorFreeSlot,
  formatSlotDateReadable,
  formatTime12Hour,
  loadMentorOverview,
  removeMentorFreeSlot,
  updateMentorBookingAction,
} from '../lib/videoConferenceApi';
import { AcademyLogo } from './BrandUI';
import { VideoConferenceRoom } from './VideoConferenceRoom';

interface MentorPortalProps {
  initialMentor: MentorAccountRecord;
  onLogout: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function MentorPortal({ initialMentor, onLogout, onNotify }: MentorPortalProps) {
  const [mentor, setMentor] = useState<MentorAccountRecord>(initialMentor);
  const [slots, setSlots] = useState<VideoSlotItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Add Free Slot form
  const [slotDate, setSlotDate] = useState(getTodayDateStr());
  const [startTime, setStartTime] = useState('18:00');
  const [endTime, setEndTime] = useState('19:00');
  const [label, setLabel] = useState('');
  const [addingSlot, setAddingSlot] = useState(false);

  // Booking action state
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteInputMap, setNoteInputMap] = useState<Record<string, string>>({});

  // Video call room
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);

  const loadData = useCallback(
    async (quiet = false) => {
      if (quiet) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await loadMentorOverview();
        if (res.mentor) setMentor(res.mentor);
        setSlots(res.slots || []);
      } catch (err) {
        if (!quiet) {
          onNotify('error', err instanceof Error ? err.message : 'Unable to load mentor dashboard.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    void loadData(false);
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadData(true);
    }, 15_000);
    return () => window.clearInterval(id);
  }, [loadData]);

  const pendingBookings = useMemo(() => slots.filter((s) => s.status === 'booked'), [slots]);
  const confirmedBookings = useMemo(() => slots.filter((s) => s.status === 'confirmed'), [slots]);
  const availableSlots = useMemo(() => slots.filter((s) => s.status === 'available'), [slots]);
  const historySlots = useMemo(
    () => slots.filter((s) => s.status === 'completed' || s.status === 'cancelled'),
    [slots]
  );

  async function handleAddSlot(e: React.FormEvent) {
    e.preventDefault();
    setAddingSlot(true);
    try {
      await addMentorFreeSlot({
        slotDate,
        startTime,
        endTime,
        timezone: 'Asia/Kolkata',
        label: label.trim(),
      });
      setLabel('');
      onNotify('success', 'Free slot added and now visible to Premium students.');
      await loadData(true);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not add free slot.');
    } finally {
      setAddingSlot(false);
    }
  }

  async function handleDeleteSlot(slotId: string) {
    setBusyId(slotId);
    try {
      await removeMentorFreeSlot(slotId);
      onNotify('info', 'Free slot removed.');
      await loadData(true);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not remove slot.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleBookingAction(
    bookingId: string,
    action: 'confirm' | 'cancel' | 'complete',
    reopenSlot = false
  ) {
    setBusyId(bookingId);
    try {
      const mentorNote = noteInputMap[bookingId] || '';
      const res = await updateMentorBookingAction(bookingId, { action, mentorNote, reopenSlot });
      if (action === 'confirm') {
        onNotify('success', 'Booking confirmed! Both you and the student can now join the call.');
      } else if (action === 'complete') {
        onNotify('success', 'Session marked completed.');
      } else {
        onNotify(
          'info',
          res.reopenApplied
            ? 'Booking cancelled and the time slot is open again.'
            : 'Booking cancelled.'
        );
      }
      await loadData(true);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update booking.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[#F8F7FC] flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#250B52] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="bg-white rounded-lg px-2 py-1 shrink-0">
              <AcademyLogo heightClass="h-7 max-w-[125px]" />
            </div>
            <span className="hidden sm:inline text-white/35">|</span>
            <div className="min-w-0 hidden sm:block">
              <p className="text-xs font-semibold truncate">{mentor.name}</p>
              <p className="text-[11px] text-white/65 truncate">Mentor ID: {mentor.mentorId}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-[#5B21B6]">Mentor Portal</p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#19122B]">
              Welcome, {mentor.name}
            </h1>
            <p className="text-sm text-[#5B5273] mt-0.5">
              Add your free time slots, confirm student bookings, and join live video &amp;
              screen-sharing calls.
            </p>
          </div>
          <div className="text-xs text-[#5B5273] tabular-nums flex items-center gap-3">
            <span>{availableSlots.length} open slots</span>
            <span aria-hidden="true">·</span>
            <span>{pendingBookings.length} pending</span>
            <span aria-hidden="true">·</span>
            <span>{confirmedBookings.length} confirmed</span>
          </div>
        </div>

        {/* Add Free Slot Form */}
        <section className="rounded-2xl border border-[#E5E0F2] bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <CalendarPlus className="w-5 h-5 text-[#4C1D95]" />
            <h2 className="text-base font-bold text-[#19122B]">Add a Free Slot</h2>
          </div>

          <form
            onSubmit={handleAddSlot}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end"
          >
            <div className="lg:col-span-3">
              <label className="block text-xs font-semibold text-[#19122B] mb-1">Date</label>
              <input
                type="date"
                required
                min={getTodayDateStr()}
                value={slotDate}
                onChange={(e) => setSlotDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#DCD5EC] text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-[#19122B] mb-1">
                Start Time (IST)
              </label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#DCD5EC] text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-[#19122B] mb-1">
                End Time (IST)
              </label>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#DCD5EC] text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25"
              />
            </div>

            <div className="lg:col-span-3">
              <label className="block text-xs font-semibold text-[#19122B] mb-1">
                Session Note (Optional)
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g., Algo Setup Review"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#DCD5EC] text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25"
              />
            </div>

            <div className="lg:col-span-2">
              <button
                type="submit"
                disabled={addingSlot}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {addingSlot ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarPlus className="w-4 h-4" />}
                <span>Add Slot</span>
              </button>
            </div>
          </form>
        </section>

        {loading ? (
          <div className="py-16 flex flex-col items-center gap-2 text-[#5B5273]">
            <Loader2 className="w-6 h-6 animate-spin text-[#4C1D95]" />
            <p className="text-sm">Loading your schedule…</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Bookings to Confirm & Confirmed Calls */}
            <section className="lg:col-span-7 space-y-5">
              {/* Pending Confirmations */}
              <div className="space-y-3">
                <h2 className="text-base font-bold text-[#19122B]">
                  Pending Student Bookings ({pendingBookings.length})
                </h2>
                {pendingBookings.length === 0 ? (
                  <p className="rounded-2xl border border-[#E5E0F2] bg-white p-5 text-sm text-[#5B5273]">
                    No student bookings waiting for confirmation.
                  </p>
                ) : (
                  pendingBookings.map((b) => (
                    <div
                      key={b.bookingId || b.id}
                      className="rounded-2xl border border-[#FDE68A] bg-white p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-[#B45309] tabular-nums">
                            {formatSlotDateReadable(b.slotDate)} · {formatTime12Hour(b.startTime)} –{' '}
                            {formatTime12Hour(b.endTime)}
                          </p>
                          <h3 className="text-sm font-bold text-[#19122B] mt-0.5">
                            {b.studentName} · {b.topic}
                          </h3>
                          <p className="text-xs text-[#5B5273] mt-0.5">
                            {b.studentEmail} {b.studentMobile ? `· ${b.studentMobile}` : ''}
                          </p>
                          {b.notes && <p className="text-xs text-[#3B3355] mt-1.5">{b.notes}</p>}
                        </div>
                        <span className="text-xs font-semibold text-[#B45309]">Needs Confirm</span>
                      </div>

                      <input
                        type="text"
                        placeholder="Optional message to student (e.g., keep your chart open)"
                        value={b.bookingId ? noteInputMap[b.bookingId] || '' : ''}
                        onChange={(e) =>
                          b.bookingId &&
                          setNoteInputMap((prev) => ({ ...prev, [b.bookingId!]: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-[#DCD5EC] text-xs text-[#19122B]"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === b.bookingId}
                          onClick={() => b.bookingId && void handleBookingAction(b.bookingId, 'confirm')}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Confirm Slot</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === b.bookingId}
                          onClick={() =>
                            b.bookingId && void handleBookingAction(b.bookingId, 'cancel', true)
                          }
                          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Cancel &amp; Reopen Slot</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Confirmed Upcoming Video Calls */}
              <div className="space-y-3">
                <h2 className="text-base font-bold text-[#19122B]">
                  Confirmed Video Calls ({confirmedBookings.length})
                </h2>
                {confirmedBookings.length === 0 ? (
                  <p className="rounded-2xl border border-[#E5E0F2] bg-white p-5 text-sm text-[#5B5273]">
                    Confirmed calls will appear here with a Join Video Call button.
                  </p>
                ) : (
                  confirmedBookings.map((b) => (
                    <div
                      key={b.bookingId || b.id}
                      className="rounded-2xl border border-[#E5E0F2] bg-white p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-[#15803D] tabular-nums">
                            {formatSlotDateReadable(b.slotDate)} · {formatTime12Hour(b.startTime)} –{' '}
                            {formatTime12Hour(b.endTime)}
                          </p>
                          <h3 className="text-sm font-bold text-[#19122B] mt-0.5">
                            {b.studentName} · {b.topic}
                          </h3>
                          <p className="text-xs text-[#5B5273]">
                            {b.studentEmail} {b.studentMobile ? `· ${b.studentMobile}` : ''}
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-[#15803D]">Confirmed</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {b.roomCode && (
                          <button
                            type="button"
                            onClick={() => setActiveRoomCode(b.roomCode!)}
                            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <Video className="w-4 h-4" />
                            <span>Join Video Call</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === b.bookingId}
                          onClick={() => b.bookingId && void handleBookingAction(b.bookingId, 'complete')}
                          className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#DCD5EC] bg-white hover:bg-[#F5F2FF] text-[#19122B] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D]" />
                          <span>Mark Done</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === b.bookingId}
                          onClick={() =>
                            b.bookingId && void handleBookingAction(b.bookingId, 'cancel', true)
                          }
                          className="min-h-[42px] px-3 py-2 rounded-xl text-[#991B1B] hover:bg-[#FEF2F2] text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Right: My Open Free Slots & History */}
            <section className="lg:col-span-5 space-y-5">
              <div className="space-y-3">
                <h2 className="text-base font-bold text-[#19122B]">
                  My Open Free Slots ({availableSlots.length})
                </h2>
                {availableSlots.length === 0 ? (
                  <p className="rounded-2xl border border-[#E5E0F2] bg-white p-5 text-sm text-[#5B5273]">
                    No open slots right now. Add a free slot above so Premium students can book you.
                  </p>
                ) : (
                  <div className="rounded-2xl border border-[#E5E0F2] bg-white divide-y divide-[#F2EFFA]">
                    {availableSlots.map((slot) => (
                      <div key={slot.id} className="p-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#19122B] tabular-nums flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-[#5B21B6]" />
                            {formatSlotDateReadable(slot.slotDate)} ·{' '}
                            {formatTime12Hour(slot.startTime)} – {formatTime12Hour(slot.endTime)}
                          </p>
                          {slot.label && (
                            <p className="text-[11px] text-[#5B5273] truncate mt-0.5">{slot.label}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busyId === slot.id}
                          onClick={() => void handleDeleteSlot(slot.id)}
                          className="p-2 rounded-lg text-[#7C7394] hover:text-[#991B1B] hover:bg-[#FEF2F2]"
                          aria-label="Delete free slot"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {historySlots.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-[#5B5273]">Completed &amp; Cancelled</h3>
                  <div className="rounded-2xl border border-[#E5E0F2] bg-white divide-y divide-[#F2EFFA]">
                    {historySlots.slice(0, 8).map((s) => (
                      <div key={s.id} className="p-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#19122B] truncate">
                            {s.studentName || 'Student'} · {s.topic || 'Video Conference'}
                          </p>
                          <p className="text-[11px] text-[#7C7394] tabular-nums">
                            {formatSlotDateReadable(s.slotDate)} · {formatTime12Hour(s.startTime)}
                          </p>
                        </div>
                        <span
                          className={`text-[11px] font-medium capitalize shrink-0 ${
                            s.status === 'completed' ? 'text-[#15803D]' : 'text-[#991B1B]'
                          }`}
                        >
                          {s.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {activeRoomCode && (
        <VideoConferenceRoom
          roomCode={activeRoomCode}
          role="mentor"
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
