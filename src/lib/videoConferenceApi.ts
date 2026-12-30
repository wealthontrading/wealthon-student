import type {
  MentorAccountRecord,
  MentorPublicProfile,
  VideoCallRoomAccess,
  VideoSlotItem,
} from '../shared/types';
import { apiRequest } from './api';

export function formatTime12Hour(hhmm: string): string {
  const parts = String(hhmm || '').split(':');
  const hRaw = Number(parts[0] || 0);
  const mRaw = Number(parts[1] || 0);
  const period = hRaw >= 12 ? 'PM' : 'AM';
  const h = hRaw % 12 === 0 ? 12 : hRaw % 12;
  return `${h}:${String(mRaw).padStart(2, '0')} ${period}`;
}

export function formatSlotDateReadable(slotDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(slotDate)) return slotDate;
  const [y, m, d] = slotDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

// ---------- Mentor Auth ----------

export async function signInMentor(mentorId: string, password: string): Promise<{ mentor: MentorAccountRecord }> {
  return apiRequest<{ mentor: MentorAccountRecord }>('/api/mentor/login', {
    method: 'POST',
    json: { mentorId, password },
  });
}

export async function checkMentorSession(): Promise<{ authenticated: boolean; mentor?: MentorAccountRecord }> {
  try {
    return await apiRequest<{ authenticated: boolean; mentor?: MentorAccountRecord }>('/api/mentor/me');
  } catch {
    return { authenticated: false };
  }
}

export async function signOutMentor(): Promise<void> {
  try {
    await apiRequest<{ ok: boolean }>('/api/mentor/logout', { method: 'POST' });
  } catch {
    // ignore network failure during logout
  }
}

// ---------- Mentor Dashboard ----------

export async function loadMentorOverview(): Promise<{
  mentor: MentorAccountRecord;
  slots: VideoSlotItem[];
}> {
  return apiRequest('/api/mentor/video-conference/overview');
}

export async function addMentorFreeSlot(payload: {
  slotDate: string;
  startTime: string;
  endTime: string;
  timezone?: string;
  label?: string;
}): Promise<{ slot: VideoSlotItem }> {
  return apiRequest('/api/mentor/video-conference/slots', {
    method: 'POST',
    json: payload,
  });
}

export async function removeMentorFreeSlot(slotId: string): Promise<void> {
  await apiRequest(`/api/mentor/video-conference/slots/${encodeURIComponent(slotId)}`, {
    method: 'DELETE',
  });
}

export async function updateMentorBookingAction(
  bookingId: string,
  payload: { action: 'confirm' | 'cancel' | 'complete'; mentorNote?: string; reopenSlot?: boolean }
): Promise<{ item: VideoSlotItem; reopenApplied: boolean }> {
  return apiRequest(`/api/mentor/video-conference/bookings/${encodeURIComponent(bookingId)}/action`, {
    method: 'POST',
    json: payload,
  });
}

// ---------- Premium Student ----------

export async function loadStudentVideoConferenceOverview(mentorId?: string): Promise<{
  planTier?: 'basic' | 'premium';
  mentors: MentorPublicProfile[];
  availableSlots: VideoSlotItem[];
  myBookings: VideoSlotItem[];
}> {
  const qs = mentorId ? `?mentorId=${encodeURIComponent(mentorId)}` : '';
  return apiRequest(`/api/student/video-conference/overview${qs}`);
}

export async function bookVideoConferenceSlot(payload: {
  slotId: string;
  topic: string;
  notes?: string;
}): Promise<{ booking: VideoSlotItem }> {
  return apiRequest('/api/student/video-conference/book', {
    method: 'POST',
    json: payload,
  });
}

// ---------- Admin ----------

export async function loadAdminVideoConferenceOverview(): Promise<{
  mentors: MentorAccountRecord[];
  slots: VideoSlotItem[];
}> {
  return apiRequest('/api/admin/video-conference/overview');
}

export async function createAdminMentorAccount(payload: {
  mentorId: string;
  name: string;
  email?: string;
  specialty?: string;
  bio?: string;
  password: string;
}): Promise<{ mentor: MentorAccountRecord }> {
  return apiRequest('/api/admin/video-conference/mentors', {
    method: 'POST',
    json: payload,
  });
}

export async function updateAdminMentorAccount(
  mentorDbId: string,
  payload: {
    name?: string;
    email?: string;
    specialty?: string;
    bio?: string;
    isActive?: boolean;
    newPassword?: string;
  }
): Promise<{ mentor: MentorAccountRecord }> {
  return apiRequest(`/api/admin/video-conference/mentors/${encodeURIComponent(mentorDbId)}`, {
    method: 'PUT',
    json: payload,
  });
}

export async function addAdminMentorSlot(payload: {
  mentorDbId: string;
  slotDate: string;
  startTime: string;
  endTime: string;
  timezone?: string;
  label?: string;
}): Promise<{ slot: VideoSlotItem }> {
  return apiRequest('/api/admin/video-conference/slots', {
    method: 'POST',
    json: payload,
  });
}

export async function deleteAdminMentorSlot(slotId: string): Promise<void> {
  await apiRequest(`/api/admin/video-conference/slots/${encodeURIComponent(slotId)}`, {
    method: 'DELETE',
  });
}

export async function updateAdminBookingAction(
  bookingId: string,
  payload: { action: 'confirm' | 'cancel' | 'complete'; mentorNote?: string; reopenSlot?: boolean }
): Promise<{ item: VideoSlotItem; reopenApplied: boolean }> {
  return apiRequest(`/api/admin/video-conference/bookings/${encodeURIComponent(bookingId)}/action`, {
    method: 'POST',
    json: payload,
  });
}

// ---------- Video Room Config & Signaling ----------

export async function fetchVideoCallRoomConfig(
  roomCode: string,
  asRole: 'student' | 'mentor' | 'admin'
): Promise<{ room: VideoCallRoomAccess }> {
  return apiRequest(
    `/api/video-call/rooms/${encodeURIComponent(roomCode)}/config?asRole=${encodeURIComponent(asRole)}`
  );
}

export async function sendVideoCallSignal(
  roomCode: string,
  asRole: 'student' | 'mentor' | 'admin',
  payload: {
    fromPeerId: string;
    targetPeerId?: string;
    type: 'offer' | 'answer' | 'ice-candidate' | 'media-state' | 'ready' | 'ping';
    payload?: unknown;
  },
  signalingToken?: string
): Promise<{ ok: boolean; delivered: boolean; seq?: number }> {
  const headers: Record<string, string> = {};
  if (signalingToken) headers['X-VC-Sig'] = signalingToken;
  return apiRequest(
    `/api/video-call/rooms/${encodeURIComponent(roomCode)}/signal?asRole=${encodeURIComponent(asRole)}`,
    {
      method: 'POST',
      headers,
      json: payload,
    }
  );
}

export async function pollVideoCallEvents(
  roomCode: string,
  asRole: 'student' | 'mentor' | 'admin',
  peerId: string,
  afterSeq: number,
  signalingToken?: string
): Promise<{
  peers: Array<{ peerId: string; role: string; displayName: string }>;
  events: Array<{ seq: number; event: string; data: unknown }>;
  currentSeq: number;
}> {
  const headers: Record<string, string> = {};
  if (signalingToken) headers['X-VC-Sig'] = signalingToken;
  const qs = new URLSearchParams({
    asRole,
    peerId,
    afterSeq: String(afterSeq),
  });
  return apiRequest(
    `/api/video-call/rooms/${encodeURIComponent(roomCode)}/poll?${qs.toString()}`,
    { headers }
  );
}

export async function leaveVideoCallRoom(
  roomCode: string,
  asRole: 'student' | 'mentor' | 'admin',
  peerId: string,
  signalingToken?: string
): Promise<void> {
  try {
    const headers: Record<string, string> = {};
    if (signalingToken) headers['X-VC-Sig'] = signalingToken;
    await apiRequest(
      `/api/video-call/rooms/${encodeURIComponent(roomCode)}/leave?asRole=${encodeURIComponent(asRole)}`,
      {
        method: 'POST',
        headers,
        json: { peerId },
      }
    );
  } catch {
    // ignore cleanup failure
  }
}
