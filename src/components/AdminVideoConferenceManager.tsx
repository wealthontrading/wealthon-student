import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  Check,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  Trash2,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import type { MentorAccountRecord, VideoSlotItem } from '../shared/types';
import type { StudentEmailContext } from '../lib/adminEmail';
import {
  addAdminMentorSlot,
  createAdminMentorAccount,
  deleteAdminMentorSlot,
  formatSlotDateReadable,
  formatTime12Hour,
  loadAdminVideoConferenceOverview,
  updateAdminBookingAction,
  updateAdminMentorAccount,
} from '../lib/videoConferenceApi';
import { VideoConferenceRoom } from './VideoConferenceRoom';

interface AdminVideoConferenceManagerProps {
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
  onOpenSendEmail?: (ctx: StudentEmailContext) => void;
}

function getTodayDateStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export function AdminVideoConferenceManager({
  onNotify,
  onOpenSendEmail,
}: AdminVideoConferenceManagerProps) {
  const [subTab, setSubTab] = useState<'bookings' | 'mentors'>('bookings');
  const [mentors, setMentors] = useState<MentorAccountRecord[]>([]);
  const [slots, setSlots] = useState<VideoSlotItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Create mentor form
  const [mId, setMId] = useState('');
  const [mName, setMName] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mSpecialty, setMSpecialty] = useState('Algo & Price Action Mentor');
  const [mPassword, setMPassword] = useState('');
  const [creatingMentor, setCreatingMentor] = useState(false);

  // Reset password modal for mentor
  const [resetMentorTarget, setResetMentorTarget] = useState<MentorAccountRecord | null>(null);
  const [resetMentorPwd, setResetMentorPwd] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  // Add slot on behalf of mentor
  const [slotMentorDbId, setSlotMentorDbId] = useState('');
  const [slotDate, setSlotDate] = useState(getTodayDateStr());
  const [startTime, setStartTime] = useState('18:00');
  const [endTime, setEndTime] = useState('19:00');
  const [slotLabel, setSlotLabel] = useState('');
  const [addingSlot, setAddingSlot] = useState(false);

  // Filters & active call
  const [statusFilter, setStatusFilter] = useState<'all' | 'available' | 'booked' | 'confirmed' | 'completed'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);

  const loadData = useCallback(
    async (quiet = false) => {
      if (quiet) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await loadAdminVideoConferenceOverview();
        const mList = res.mentors || [];
        setMentors(mList);
        setSlots(res.slots || []);
        setSlotMentorDbId((prev) => prev || (mList.find((m) => m.isActive)?.id ?? ''));
      } catch (err) {
        if (!quiet) {
          onNotify('error', err instanceof Error ? err.message : 'Unable to load Video Conference data.');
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
  }, [loadData]);

  const filteredSlots = useMemo(() => {
    if (statusFilter === 'all') return slots;
    return slots.filter((s) => s.status === statusFilter);
  }, [slots, statusFilter]);

  async function handleCreateMentor(e: React.FormEvent) {
    e.preventDefault();
    setCreatingMentor(true);
    try {
      await createAdminMentorAccount({
        mentorId: mId.trim(),
        name: mName.trim(),
        email: mEmail.trim(),
        specialty: mSpecialty.trim(),
        password: mPassword,
      });
      setMId('');
      setMName('');
      setMEmail('');
      setMPassword('');
      onNotify('success', 'Mentor account created! They can now sign in under Admin Login → Mentor.');
      await loadData(true);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not create mentor account.');
    } finally {
      setCreatingMentor(false);
    }
  }

  async function handleToggleMentorActive(mentor: MentorAccountRecord) {
    setBusyId(mentor.id);
    try {
      await updateAdminMentorAccount(mentor.id, { isActive: !mentor.isActive });
      onNotify('info', `${mentor.name} marked ${!mentor.isActive ? 'active' : 'inactive'}.`);
      await loadData(true);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update mentor.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveMentorPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetMentorTarget) return;
    setSavingPwd(true);
    try {
      await updateAdminMentorAccount(resetMentorTarget.id, { newPassword: resetMentorPwd });
      onNotify('success', `Password updated for mentor ${resetMentorTarget.mentorId}.`);
      setResetMentorTarget(null);
      setResetMentorPwd('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setSavingPwd(false);
    }
  }

  async function handleAddSlot(e: React.FormEvent) {
    e.preventDefault();
    if (!slotMentorDbId) {
      onNotify('error', 'Create or select an active mentor first.');
      return;
    }
    setAddingSlot(true);
    try {
      await addAdminMentorSlot({
        mentorDbId: slotMentorDbId,
        slotDate,
        startTime,
        endTime,
        timezone: 'Asia/Kolkata',
        label: slotLabel.trim(),
      });
      setSlotLabel('');
      onNotify('success', 'Free slot added.');
      await loadData(true);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not add slot.');
    } finally {
      setAddingSlot(false);
    }
  }

  async function handleDeleteSlot(slotId: string) {
    setBusyId(slotId);
    try {
      await deleteAdminMentorSlot(slotId);
      onNotify('info', 'Slot removed.');
      await loadData(true);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not delete slot.');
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
      await updateAdminBookingAction(bookingId, { action, reopenSlot });
      onNotify(
        'success',
        action === 'confirm'
          ? 'Booking confirmed!'
          : action === 'complete'
            ? 'Session marked completed.'
            : reopenSlot
              ? 'Booking cancelled and slot reopened.'
              : 'Booking cancelled.'
      );
      await loadData(true);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update booking.');
    } finally {
      setBusyId(null);
    }
  }

  const pendingCount = slots.filter((s) => s.status === 'booked').length;
  const confirmedCount = slots.filter((s) => s.status === 'confirmed').length;
  const openCount = slots.filter((s) => s.status === 'available').length;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#19122B]">Video Conference &amp; Mentors</h1>
          <p className="text-sm text-[#5B5273] mt-0.5">
            Create Mentor IDs (Admin only), manage free slots, confirm bookings, and join live
            video calls with screen sharing.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#E5E0F2] bg-white hover:bg-[#F5F2FF] text-xs font-semibold text-[#19122B] shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#E5E0F2] bg-white p-4">
          <p className="text-xs text-[#5B5273]">Active Mentors</p>
          <p className="text-2xl font-bold text-[#19122B] tabular-nums mt-1">
            {mentors.filter((m) => m.isActive).length}
          </p>
        </div>
        <div className="rounded-xl border border-[#E5E0F2] bg-white p-4">
          <p className="text-xs text-[#5B5273]">Open Free Slots</p>
          <p className="text-2xl font-bold text-[#4C1D95] tabular-nums mt-1">{openCount}</p>
        </div>
        <div className="rounded-xl border border-[#E5E0F2] bg-white p-4">
          <p className="text-xs text-[#5B5273]">Pending Confirmation</p>
          <p className="text-2xl font-bold text-[#B45309] tabular-nums mt-1">{pendingCount}</p>
        </div>
        <div className="rounded-xl border border-[#E5E0F2] bg-white p-4">
          <p className="text-xs text-[#5B5273]">Confirmed Calls</p>
          <p className="text-2xl font-bold text-[#15803D] tabular-nums mt-1">{confirmedCount}</p>
        </div>
      </div>

      {/* Segmented Sub-tabs */}
      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F2EFFA]">
        <button
          type="button"
          onClick={() => setSubTab('bookings')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
            subTab === 'bookings' ? 'bg-white text-[#4C1D95] shadow-sm' : 'text-[#5B5273]'
          }`}
        >
          Slots &amp; Bookings
        </button>
        <button
          type="button"
          onClick={() => setSubTab('mentors')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
            subTab === 'mentors' ? 'bg-white text-[#4C1D95] shadow-sm' : 'text-[#5B5273]'
          }`}
        >
          Mentor IDs ({mentors.length})
        </button>
      </div>

      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#4C1D95]" />
        </div>
      ) : subTab === 'mentors' ? (
        <div className="space-y-6">
          {/* Create Mentor Form */}
          <form
            onSubmit={handleCreateMentor}
            className="rounded-2xl border border-[#E5E0F2] bg-white p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-[#4C1D95]" />
              <h2 className="text-base font-bold text-[#19122B]">Create New Mentor ID</h2>
            </div>
            <p className="text-xs text-[#5B5273]">
              Only Admin can create Mentor IDs. Share the Mentor ID and password with the mentor so
              they can sign in under <strong>Admin Login → Mentor</strong>.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Mentor ID *
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={mId}
                  onChange={(e) => setMId(e.target.value)}
                  placeholder="e.g., mentor_arun"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={mName}
                  onChange={(e) => setMName(e.target.value)}
                  placeholder="e.g., Arun Nair"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Login Password *
                </label>
                <input
                  type="text"
                  required
                  minLength={6}
                  value={mPassword}
                  onChange={(e) => setMPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Specialty
                </label>
                <input
                  type="text"
                  value={mSpecialty}
                  onChange={(e) => setMSpecialty(e.target.value)}
                  placeholder="e.g., Algo & Options Mentor"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Email (Optional)
                </label>
                <input
                  type="email"
                  value={mEmail}
                  onChange={(e) => setMEmail(e.target.value)}
                  placeholder="mentor@example.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] text-sm"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={creatingMentor}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  {creatingMentor && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Create Mentor ID</span>
                </button>
              </div>
            </div>
          </form>

          {/* Existing Mentors Table */}
          <div className="rounded-2xl border border-[#E5E0F2] bg-white overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#EFEBF7] bg-[#FAF9FE]">
              <h3 className="text-sm font-bold text-[#19122B]">Registered Mentors</h3>
            </div>
            {mentors.length === 0 ? (
              <p className="p-6 text-sm text-[#5B5273]">
                No mentor accounts created yet. Use the form above to add your first mentor.
              </p>
            ) : (
              <div className="divide-y divide-[#F2EFFA]">
                {mentors.map((m) => (
                  <div
                    key={m.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <p className="text-sm font-bold text-[#19122B]">{m.name}</p>
                        <span className="text-xs font-mono text-[#5B21B6]">@{m.mentorId}</span>
                        <span
                          className={`text-xs font-semibold ${
                            m.isActive ? 'text-[#15803D]' : 'text-[#991B1B]'
                          }`}
                        >
                          · {m.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      <p className="text-xs text-[#5B5273] mt-0.5 tabular-nums">
                        {m.specialty} · {m.availableSlots || 0} open · {m.pendingBookings || 0}{' '}
                        pending · {m.confirmedBookings || 0} confirmed
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          setResetMentorTarget(m);
                          setResetMentorPwd('');
                        }}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#DCD5EC] bg-white hover:bg-[#F5F2FF] text-xs font-semibold text-[#19122B] inline-flex items-center gap-1"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Password</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === m.id}
                        onClick={() => void handleToggleMentorActive(m)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#DCD5EC] bg-white hover:bg-[#F5F2FF] text-xs font-semibold text-[#5B5273]"
                      >
                        {m.isActive ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Quick Add Slot Form (Admin helper) */}
          <form
            onSubmit={handleAddSlot}
            className="rounded-2xl border border-[#E5E0F2] bg-white p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end"
          >
            <div className="lg:col-span-3">
              <label className="block text-xs font-semibold text-[#19122B] mb-1">Mentor</label>
              <select
                value={slotMentorDbId}
                onChange={(e) => setSlotMentorDbId(e.target.value)}
                required
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#DCD5EC] text-xs sm:text-sm bg-white"
              >
                <option value="">Select mentor…</option>
                {mentors
                  .filter((m) => m.isActive)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (@{m.mentorId})
                    </option>
                  ))}
              </select>
            </div>
            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-[#19122B] mb-1">Date</label>
              <input
                type="date"
                required
                min={getTodayDateStr()}
                value={slotDate}
                onChange={(e) => setSlotDate(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#DCD5EC] text-xs sm:text-sm"
              />
            </div>
            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-[#19122B] mb-1">Start (IST)</label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#DCD5EC] text-xs sm:text-sm"
              />
            </div>
            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-[#19122B] mb-1">End (IST)</label>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#DCD5EC] text-xs sm:text-sm"
              />
            </div>
            <div className="lg:col-span-3">
              <button
                type="submit"
                disabled={addingSlot || mentors.filter((m) => m.isActive).length === 0}
                className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-55 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5"
              >
                {addingSlot ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarPlus className="w-4 h-4" />}
                <span>Add Free Slot</span>
              </button>
            </div>
          </form>

          {/* Status Filter Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'booked', 'confirmed', 'available', 'completed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition ${
                  statusFilter === st
                    ? 'bg-[#4C1D95] text-white'
                    : 'bg-white border border-[#E5E0F2] text-[#5B5273] hover:text-[#19122B]'
                }`}
              >
                {st === 'booked' ? 'Pending' : st}
              </button>
            ))}
          </div>

          {filteredSlots.length === 0 ? (
            <div className="rounded-2xl border border-[#E5E0F2] bg-white p-8 text-center text-sm text-[#5B5273]">
              No slots found in this view.
            </div>
          ) : (
            <div className="rounded-2xl border border-[#E5E0F2] bg-white divide-y divide-[#F2EFFA]">
              {filteredSlots.map((s) => (
                <div
                  key={s.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-bold text-[#19122B] tabular-nums">
                        {formatSlotDateReadable(s.slotDate)} · {formatTime12Hour(s.startTime)} –{' '}
                        {formatTime12Hour(s.endTime)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#5B5273]">Mentor: {s.mentorName}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold capitalize ${
                          s.status === 'confirmed' || s.status === 'completed'
                            ? 'text-[#15803D]'
                            : s.status === 'booked'
                              ? 'text-[#B45309]'
                              : s.status === 'cancelled'
                                ? 'text-[#991B1B]'
                                : 'text-[#4C1D95]'
                        }`}
                      >
                        {s.status === 'booked' ? 'Pending Confirm' : s.status}
                      </span>
                    </div>

                    {s.studentName ? (
                      <p className="text-xs text-[#3B3355]">
                        <strong>{s.studentName}</strong> ({s.studentEmail}) · {s.topic}
                      </p>
                    ) : (
                      <p className="text-xs text-[#7C7394]">
                        Open slot visible to Premium students{s.label ? ` · ${s.label}` : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {s.status === 'available' && (
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => void handleDeleteSlot(s.id)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    )}

                    {s.status === 'booked' && s.bookingId && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === s.bookingId}
                          onClick={() => void handleBookingAction(s.bookingId!, 'confirm')}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Confirm</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === s.bookingId}
                          onClick={() => void handleBookingAction(s.bookingId!, 'cancel', true)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#FECACA] text-[#991B1B] text-xs font-semibold"
                        >
                          Cancel &amp; Reopen
                        </button>
                      </>
                    )}

                    {s.status === 'confirmed' && s.bookingId && (
                      <>
                        {s.roomCode && (
                          <button
                            type="button"
                            onClick={() => setActiveRoomCode(s.roomCode!)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#4C1D95] text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Video className="w-3.5 h-3.5" />
                            <span>Join Call</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === s.bookingId}
                          onClick={() => void handleBookingAction(s.bookingId!, 'complete')}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#DCD5EC] text-[#19122B] text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D]" />
                          <span>Done</span>
                        </button>
                      </>
                    )}

                    {s.studentEmail && onOpenSendEmail && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenSendEmail({
                            studentName: s.studentName || 'Student',
                            studentEmail: s.studentEmail || '',
                            studentMobile: s.studentMobile,
                            planTier: 'premium',
                            initialTemplate: 'general',
                            contextLabel: 'Video Conference Update',
                          })
                        }
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#DCD5EC] bg-white hover:bg-[#F5F2FF] text-[#4C1D95] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Send Mail</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mentor Password Reset Modal */}
      {resetMentorTarget && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-[#19122B]/60"
          onClick={() => !savingPwd && setResetMentorTarget(null)}
        >
          <form
            onSubmit={handleSaveMentorPassword}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[#E5E0F2] bg-white shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E5E0F2] bg-[#FAF9FE] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#19122B]">
                Reset Password · {resetMentorTarget.mentorId}
              </h3>
              <button
                type="button"
                onClick={() => setResetMentorTarget(null)}
                className="p-1 text-[#5B5273]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <label className="block text-xs font-semibold text-[#19122B]">
                New Password (min 6 chars)
              </label>
              <input
                type="text"
                required
                minLength={6}
                value={resetMentorPwd}
                onChange={(e) => setResetMentorPwd(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] text-sm"
              />
            </div>
            <div className="px-5 py-3 border-t border-[#E5E0F2] bg-[#FAF9FE] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetMentorTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPwd}
                className="px-4 py-2 rounded-lg bg-[#4C1D95] text-white text-xs font-semibold"
              >
                Save Password
              </button>
            </div>
          </form>
        </div>
      )}

      {activeRoomCode && (
        <VideoConferenceRoom
          roomCode={activeRoomCode}
          role="admin"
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
