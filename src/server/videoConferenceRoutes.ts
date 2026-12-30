import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { db } from './db.js';
import { sendPushToAllAdmins, sendPushToAllPremiumStudents, sendPushToUser } from './push.js';
import {
  addSignalingPeer,
  authenticateMentor,
  bookFreeSlotAtomic,
  buildClearMentorSessionCookieHeader,
  buildMentorSessionCookieHeader,
  createMentorAdmin,
  createMentorFreeSlot,
  deleteFreeSlot,
  deleteMentorSession,
  formatSlotTime12,
  getAuthorizedRoomAccess,
  listActiveMentorsPublic,
  listAllSlotsAdmin,
  listAvailableSlotsForStudents,
  listBookingsForStudent,
  listMentorsAdmin,
  listSlotsForMentor,
  lookupMentorSession,
  performBookingAction,
  pollSignalingEvents,
  relaySignalingMessage,
  removeSignalingPeer,
  updateMentorAdmin,
  verifySignalingToken,
  type MentorRow,
} from './videoConference.js';

interface BaseSessionInfo {
  userType: 'student' | 'admin';
  userId: number;
  viaCookie: boolean;
}

interface RouterDeps {
  lookupSession: (req: Request) => BaseSessionInfo | null;
  isValidCookieCsrf: (req: Request) => boolean;
}

interface StudentAuthRow {
  id: number;
  name: string;
  email: string;
  approval_status: string;
  plan_tier: string;
  is_active: number;
}

interface AdminAuthRow {
  id: number;
  admin_id: string;
}

interface ResolvedCaller {
  role: 'student' | 'mentor' | 'admin';
  userId: number;
  displayName: string;
  viaCookie: boolean;
  planTier?: string;
}

const ALLOWED_SIGNAL_TYPES = new Set([
  'offer',
  'answer',
  'ice-candidate',
  'media-state',
  'ready',
  'ping',
  'hand-raise',
  'chat-note',
]);

export function createVideoConferenceRouter(deps: RouterDeps): Router {
  const router = Router();

  function requireApprovedStudent(req: Request, res: Response): StudentAuthRow | null {
    const sess = deps.lookupSession(req);
    if (!sess || sess.userType !== 'student') {
      res.status(401).json({ error: 'Please sign in as a student.' });
      return null;
    }
    if (sess.viaCookie && req.method !== 'GET' && !deps.isValidCookieCsrf(req)) {
      res.status(403).json({ error: 'Request origin check failed.' });
      return null;
    }
    const student = db
      .prepare('SELECT id, name, email, approval_status, plan_tier, is_active FROM students WHERE id = ?')
      .get(sess.userId) as unknown as StudentAuthRow | undefined;
    if (!student || student.approval_status !== 'approved' || !student.is_active) {
      res.status(403).json({ error: 'Your student account is not active.' });
      return null;
    }
    return student;
  }

  function requirePremiumStudent(req: Request, res: Response): StudentAuthRow | null {
    const student = requireApprovedStudent(req, res);
    if (!student) return null;
    if (student.plan_tier !== 'premium') {
      res.status(403).json({
        error: 'Video Conference is available exclusively for Premium Plan students.',
        code: 'PREMIUM_REQUIRED',
      });
      return null;
    }
    return student;
  }

  function requireAdmin(req: Request, res: Response): AdminAuthRow | null {
    const sess = deps.lookupSession(req);
    if (!sess || sess.userType !== 'admin') {
      res.status(401).json({ error: 'Admin sign-in required.' });
      return null;
    }
    if (sess.viaCookie && req.method !== 'GET' && !deps.isValidCookieCsrf(req)) {
      res.status(403).json({ error: 'Request origin check failed.' });
      return null;
    }
    const admin = db
      .prepare('SELECT id, admin_id FROM admin_accounts WHERE id = ?')
      .get(sess.userId) as unknown as AdminAuthRow | undefined;
    if (!admin) {
      res.status(401).json({ error: 'Admin account not found.' });
      return null;
    }
    return admin;
  }

  function requireMentor(req: Request, res: Response): MentorRow | null {
    const mSess = lookupMentorSession(req.headers.cookie);
    if (!mSess) {
      res.status(401).json({ error: 'Mentor sign-in required.' });
      return null;
    }
    if (req.method !== 'GET' && !deps.isValidCookieCsrf(req)) {
      res.status(403).json({ error: 'Request origin check failed.' });
      return null;
    }
    return mSess.mentor;
  }

  function resolveAnyCaller(req: Request): ResolvedCaller | null {
    // Allow explicit preferred role hint when testing both admin & mentor in same browser
    const hint = String(req.query.asRole || req.headers['x-vc-role'] || '').toLowerCase();

    const tryMentor = (): ResolvedCaller | null => {
      const mSess = lookupMentorSession(req.headers.cookie);
      if (!mSess) return null;
      return {
        role: 'mentor',
        userId: mSess.mentor.id,
        displayName: mSess.mentor.name,
        viaCookie: true,
      };
    };

    const tryBase = (): ResolvedCaller | null => {
      const sess = deps.lookupSession(req);
      if (!sess) return null;
      if (sess.userType === 'admin') {
        const admin = db
          .prepare('SELECT id, admin_id FROM admin_accounts WHERE id = ?')
          .get(sess.userId) as unknown as AdminAuthRow | undefined;
        if (!admin) return null;
        return {
          role: 'admin',
          userId: admin.id,
          displayName: admin.admin_id,
          viaCookie: sess.viaCookie,
        };
      }
      const student = db
        .prepare('SELECT id, name, approval_status, plan_tier, is_active FROM students WHERE id = ?')
        .get(sess.userId) as unknown as StudentAuthRow | undefined;
      if (!student || student.approval_status !== 'approved' || !student.is_active || student.plan_tier !== 'premium') {
        return null;
      }
      return {
        role: 'student',
        userId: student.id,
        displayName: student.name,
        viaCookie: sess.viaCookie,
        planTier: student.plan_tier,
      };
    };

    if (hint === 'mentor') return tryMentor() || tryBase();
    return tryBase() || tryMentor();
  }

  function handleError(res: Response, err: unknown, fallback = 'Request failed.'): void {
    const status = (err as { status?: number })?.status || 400;
    const code = (err as { code?: string })?.code;
    const message = err instanceof Error ? err.message : fallback;
    res.status(status).json(code ? { error: message, code } : { error: message });
  }

  // ==========================================
  // MENTOR AUTH ROUTES
  // ==========================================

  router.post('/api/mentor/login', (req: Request, res: Response) => {
    try {
      const mentorId = String(req.body?.mentorId || '').trim();
      const password = String(req.body?.password || '');
      const result = authenticateMentor(mentorId, password);
      if (!result) {
        res.status(401).json({ error: 'Invalid Mentor ID or password.' });
        return;
      }
      res.setHeader('Set-Cookie', buildMentorSessionCookieHeader(result.rawToken, result.maxAgeSeconds));
      res.json({ mentor: result.mentor });
    } catch (err) {
      handleError(res, err, 'Unable to sign in as mentor.');
    }
  });

  router.post('/api/mentor/logout', (req: Request, res: Response) => {
    deleteMentorSession(req.headers.cookie);
    res.setHeader('Set-Cookie', buildClearMentorSessionCookieHeader());
    res.json({ ok: true });
  });

  router.get('/api/mentor/me', (req: Request, res: Response) => {
    const mSess = lookupMentorSession(req.headers.cookie);
    if (!mSess) {
      res.json({ authenticated: false });
      return;
    }
    const mentor = listMentorsAdmin().find((m) => m.id === String(mSess.mentor.id));
    if (!mentor) {
      res.json({ authenticated: false });
      return;
    }
    res.json({ authenticated: true, mentor });
  });

  // ==========================================
  // MENTOR DASHBOARD ROUTES (SCOPED TO SELF)
  // ==========================================

  router.get('/api/mentor/video-conference/overview', (req: Request, res: Response) => {
    const mentor = requireMentor(req, res);
    if (!mentor) return;
    const profile = listMentorsAdmin().find((m) => m.id === String(mentor.id));
    res.json({
      mentor: profile,
      slots: listSlotsForMentor(mentor.id),
    });
  });

  router.post('/api/mentor/video-conference/slots', (req: Request, res: Response) => {
    const mentor = requireMentor(req, res);
    if (!mentor) return;
    try {
      const slot = createMentorFreeSlot({
        mentorDbId: mentor.id,
        slotDate: String(req.body?.slotDate || ''),
        startTime: String(req.body?.startTime || ''),
        endTime: String(req.body?.endTime || ''),
        timezone: req.body?.timezone ? String(req.body.timezone) : undefined,
        label: req.body?.label ? String(req.body.label) : undefined,
      });

      void sendPushToAllPremiumStudents({
        title: 'New Video Call Slot Available!',
        body: `${mentor.name} opened a slot on ${slot.slotDate} (${formatSlotTime12(slot.startTime)} – ${formatSlotTime12(slot.endTime)}). Tap to book now!`,
        url: '/?openTab=video-conference',
        tab: 'video-conference',
        tag: `vc-slot-${slot.id}`,
      });

      res.status(201).json({ slot });
    } catch (err) {
      handleError(res, err, 'Could not add free slot.');
    }
  });

  router.delete('/api/mentor/video-conference/slots/:id', (req: Request, res: Response) => {
    const mentor = requireMentor(req, res);
    if (!mentor) return;
    try {
      const slotId = Number(req.params.id);
      if (!Number.isInteger(slotId) || slotId <= 0) {
        res.status(400).json({ error: 'Invalid slot ID.' });
        return;
      }
      deleteFreeSlot(slotId, mentor.id);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err, 'Could not delete slot.');
    }
  });

  router.post('/api/mentor/video-conference/bookings/:id/action', async (req: Request, res: Response) => {
    const mentor = requireMentor(req, res);
    if (!mentor) return;
    try {
      const bookingId = Number(req.params.id);
      const action = String(req.body?.action || '') as 'confirm' | 'cancel' | 'complete';
      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        res.status(400).json({ error: 'Invalid booking ID.' });
        return;
      }
      if (!['confirm', 'cancel', 'complete'].includes(action)) {
        res.status(400).json({ error: 'Invalid booking action.' });
        return;
      }
      const result = performBookingAction({
        bookingId,
        action,
        mentorNote: req.body?.mentorNote ? String(req.body.mentorNote) : undefined,
        reopenSlot: Boolean(req.body?.reopenSlot),
        scopedMentorDbId: mentor.id,
      });

      const whenText = `${result.item.slotDate} at ${formatSlotTime12(result.item.startTime)}`;
      if (action === 'confirm') {
        void sendPushToUser('student', result.studentId, {
          title: 'Video Call Confirmed!',
          body: `${mentor.name} confirmed your session on ${whenText}. Tap to open Video Conference.`,
          url: '/?openTab=video-conference',
          tab: 'video-conference',
          tag: `vc-confirm-${bookingId}`,
        });
      } else if (action === 'cancel') {
        void sendPushToUser('student', result.studentId, {
          title: 'Video Call Cancelled',
          body: `Your session with ${mentor.name} (${whenText}) was cancelled. You can book another slot anytime.`,
          url: '/?openTab=video-conference',
          tab: 'video-conference',
          tag: `vc-cancel-${bookingId}`,
        });
      }

      res.json({ item: result.item, reopenApplied: result.reopenApplied });
    } catch (err) {
      handleError(res, err, 'Could not update booking.');
    }
  });

  // ==========================================
  // STUDENT ROUTES (BASIC PREVIEW / PREMIUM BOOKING)
  // ==========================================

  router.get('/api/student/video-conference/overview', (req: Request, res: Response) => {
    const student = requireApprovedStudent(req, res);
    if (!student) return;
    const mentorFilter = req.query.mentorId ? Number(req.query.mentorId) : undefined;
    const isPremium = student.plan_tier === 'premium';
    res.json({
      planTier: isPremium ? 'premium' : 'basic',
      mentors: listActiveMentorsPublic(),
      availableSlots: listAvailableSlotsForStudents(
        mentorFilter && Number.isInteger(mentorFilter) && mentorFilter > 0 ? mentorFilter : undefined
      ),
      myBookings: isPremium ? listBookingsForStudent(student.id) : [],
    });
  });

  router.post('/api/student/video-conference/book', async (req: Request, res: Response) => {
    const student = requirePremiumStudent(req, res);
    if (!student) return;
    try {
      const slotId = Number(req.body?.slotId);
      if (!Number.isInteger(slotId) || slotId <= 0) {
        res.status(400).json({ error: 'Please select a valid time slot.' });
        return;
      }
      const topic = String(req.body?.topic || '').trim();
      const notes = String(req.body?.notes || '').trim();
      const booking = bookFreeSlotAtomic({
        slotId,
        studentId: student.id,
        topic: topic || 'One-on-One Doubt Clearing',
        notes,
      });

      // Record initial reminder timestamp so the next automatic reminder fires in 30 minutes
      try {
        db.prepare('UPDATE video_bookings SET last_reminder_push_at = ? WHERE id = ?').run(
          new Date().toISOString(),
          Number(booking.bookingId)
        );
      } catch {
        // non-fatal
      }

      const whenText = `${booking.slotDate} (${formatSlotTime12(booking.startTime)} – ${formatSlotTime12(booking.endTime)})`;

      void sendPushToAllAdmins({
        title: 'New Video Call Booking',
        body: `${student.name} booked ${booking.mentorName} on ${whenText}.`,
        url: '/?openTab=video-conference',
        tab: 'video-conference',
        tag: `vc-book-${booking.bookingId}`,
      });

      void sendPushToUser('student', student.id, {
        title: 'Video Call Slot Booked!',
        body: `Your slot with ${booking.mentorName} on ${whenText} is pending mentor confirmation. We will remind you every 30 minutes.`,
        url: '/?openTab=video-conference',
        tab: 'video-conference',
        tag: `vc-book-s-${booking.bookingId}`,
      });

      res.status(201).json({ booking });
    } catch (err) {
      handleError(res, err, 'Could not book this time slot.');
    }
  });

  // ==========================================
  // ADMIN ROUTES
  // ==========================================

  router.get('/api/admin/video-conference/overview', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    res.json({
      mentors: listMentorsAdmin(),
      slots: listAllSlotsAdmin(),
    });
  });

  router.post('/api/admin/video-conference/mentors', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    try {
      const mentor = createMentorAdmin({
        mentorId: String(req.body?.mentorId || ''),
        name: String(req.body?.name || ''),
        email: req.body?.email ? String(req.body.email) : undefined,
        specialty: req.body?.specialty ? String(req.body.specialty) : undefined,
        bio: req.body?.bio ? String(req.body.bio) : undefined,
        password: String(req.body?.password || ''),
      });
      res.status(201).json({ mentor });
    } catch (err) {
      handleError(res, err, 'Could not create mentor account.');
    }
  });

  router.put('/api/admin/video-conference/mentors/:id', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    try {
      const mentorDbId = Number(req.params.id);
      if (!Number.isInteger(mentorDbId) || mentorDbId <= 0) {
        res.status(400).json({ error: 'Invalid mentor ID.' });
        return;
      }
      const mentor = updateMentorAdmin(mentorDbId, {
        name: req.body?.name !== undefined ? String(req.body.name) : undefined,
        email: req.body?.email !== undefined ? String(req.body.email) : undefined,
        specialty: req.body?.specialty !== undefined ? String(req.body.specialty) : undefined,
        bio: req.body?.bio !== undefined ? String(req.body.bio) : undefined,
        isActive: req.body?.isActive !== undefined ? Boolean(req.body.isActive) : undefined,
        newPassword: req.body?.newPassword ? String(req.body.newPassword) : undefined,
      });
      res.json({ mentor });
    } catch (err) {
      handleError(res, err, 'Could not update mentor account.');
    }
  });

  router.post('/api/admin/video-conference/slots', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    try {
      const mentorDbId = Number(req.body?.mentorDbId);
      if (!Number.isInteger(mentorDbId) || mentorDbId <= 0) {
        res.status(400).json({ error: 'Please select a mentor.' });
        return;
      }
      const slot = createMentorFreeSlot({
        mentorDbId,
        slotDate: String(req.body?.slotDate || ''),
        startTime: String(req.body?.startTime || ''),
        endTime: String(req.body?.endTime || ''),
        timezone: req.body?.timezone ? String(req.body.timezone) : undefined,
        label: req.body?.label ? String(req.body.label) : undefined,
      });

      void sendPushToAllPremiumStudents({
        title: 'New Video Call Slot Available!',
        body: `${slot.mentorName} opened a slot on ${slot.slotDate} (${formatSlotTime12(slot.startTime)} – ${formatSlotTime12(slot.endTime)}). Tap to book now!`,
        url: '/?openTab=video-conference',
        tab: 'video-conference',
        tag: `vc-slot-${slot.id}`,
      });

      res.status(201).json({ slot });
    } catch (err) {
      handleError(res, err, 'Could not add free slot.');
    }
  });

  router.delete('/api/admin/video-conference/slots/:id', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    try {
      const slotId = Number(req.params.id);
      if (!Number.isInteger(slotId) || slotId <= 0) {
        res.status(400).json({ error: 'Invalid slot ID.' });
        return;
      }
      deleteFreeSlot(slotId);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err, 'Could not delete slot.');
    }
  });

  router.post('/api/admin/video-conference/bookings/:id/action', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    try {
      const bookingId = Number(req.params.id);
      const action = String(req.body?.action || '') as 'confirm' | 'cancel' | 'complete';
      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        res.status(400).json({ error: 'Invalid booking ID.' });
        return;
      }
      if (!['confirm', 'cancel', 'complete'].includes(action)) {
        res.status(400).json({ error: 'Invalid booking action.' });
        return;
      }
      const result = performBookingAction({
        bookingId,
        action,
        mentorNote: req.body?.mentorNote ? String(req.body.mentorNote) : undefined,
        reopenSlot: Boolean(req.body?.reopenSlot),
      });

      const whenText = `${result.item.slotDate} at ${formatSlotTime12(result.item.startTime)}`;
      if (action === 'confirm') {
        void sendPushToUser('student', result.studentId, {
          title: 'Video Call Confirmed!',
          body: `Your session with ${result.item.mentorName} on ${whenText} is confirmed. Tap to join from Video Conference.`,
          url: '/?openTab=video-conference',
          tab: 'video-conference',
          tag: `vc-confirm-${bookingId}`,
        });
      } else if (action === 'cancel') {
        void sendPushToUser('student', result.studentId, {
          title: 'Video Call Cancelled',
          body: `Your session with ${result.item.mentorName} (${whenText}) was cancelled.`,
          url: '/?openTab=video-conference',
          tab: 'video-conference',
          tag: `vc-cancel-${bookingId}`,
        });
      }

      res.json({ item: result.item, reopenApplied: result.reopenApplied });
    } catch (err) {
      handleError(res, err, 'Could not update booking.');
    }
  });

  // ==========================================
  // AUTHORIZED WEBRTC ROOM CONFIG & EPHEMERAL SIGNALING (SSE + POST)
  // ==========================================

  router.get('/api/video-call/rooms/:roomCode/config', (req: Request, res: Response) => {
    const caller = resolveAnyCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to join this video conference.' });
      return;
    }
    try {
      const access = getAuthorizedRoomAccess({
        roomCode: String(req.params.roomCode || ''),
        role: caller.role,
        userId: caller.userId,
        displayName: caller.displayName,
      });
      if (!access) {
        res.status(403).json({ error: 'You do not have access to this video call room.' });
        return;
      }
      res.json({ room: access });
    } catch (err) {
      handleError(res, err, 'Unable to enter video call room.');
    }
  });

  function resolveRoomCaller(req: Request, roomCode: string): ResolvedCaller | null {
    // Allow short-lived room-scoped HMAC signaling token (fixes cookie-blocked iframes & Safari ITP!)
    const sigParam =
      typeof req.query.sig === 'string'
        ? req.query.sig
        : typeof req.headers['x-vc-sig'] === 'string'
          ? req.headers['x-vc-sig']
          : undefined;
    if (sigParam) {
      const verified = verifySignalingToken(sigParam, roomCode);
      if (verified) {
        return {
          role: verified.role,
          userId: verified.userId,
          displayName: verified.displayName,
          viaCookie: false,
        };
      }
    }
    return resolveAnyCaller(req);
  }

  router.get('/api/video-call/rooms/:roomCode/events', (req: Request, res: Response, _next: NextFunction) => {
    const roomCode = String(req.params.roomCode || '');
    const caller = resolveRoomCaller(req, roomCode);
    if (!caller) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const peerId = String(req.query.peerId || '').trim();
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(peerId)) {
      res.status(400).json({ error: 'Valid peerId required.' });
      return;
    }

    let access;
    try {
      access = getAuthorizedRoomAccess({
        roomCode,
        role: caller.role,
        userId: caller.userId,
        displayName: caller.displayName,
      });
    } catch (err) {
      handleError(res, err, 'Access denied.');
      return;
    }
    if (!access) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    // Write initial comment immediately to flush reverse proxy buffers
    try {
      res.write(': connected\n\n');
    } catch {
      return;
    }

    const connectionId = crypto.randomUUID();

    const sendEvent = (eventName: string, data: unknown, seq?: number) => {
      try {
        const envelope = seq ? { ...(data as Record<string, unknown>), _seq: seq } : data;
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(envelope)}\n\n`);
      } catch {
        // stream already closed
      }
    };

    const { peers: existingPeers, currentSeq } = addSignalingPeer(roomCode, {
      peerId,
      role: caller.role,
      displayName: caller.displayName,
      connectionId,
      sendEvent,
      close: () => {
        try {
          res.end();
        } catch {
          // ignore
        }
      },
    });

    sendEvent('connected', { peerId, peers: existingPeers, role: caller.role, currentSeq });

    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepalive);
      }
    }, 12_000);

    req.on('close', () => {
      clearInterval(keepalive);
      removeSignalingPeer(roomCode, peerId, connectionId);
    });
  });

  router.get('/api/video-call/rooms/:roomCode/poll', (req: Request, res: Response) => {
    const roomCode = String(req.params.roomCode || '');
    const caller = resolveRoomCaller(req, roomCode);
    if (!caller) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const peerId = String(req.query.peerId || '').trim();
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(peerId)) {
      res.status(400).json({ error: 'Valid peerId required.' });
      return;
    }
    const afterSeq = Math.max(0, Number(req.query.afterSeq || 0) || 0);

    let access;
    try {
      access = getAuthorizedRoomAccess({
        roomCode,
        role: caller.role,
        userId: caller.userId,
        displayName: caller.displayName,
      });
    } catch (err) {
      handleError(res, err, 'Access denied.');
      return;
    }
    if (!access) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const result = pollSignalingEvents(
      roomCode,
      {
        peerId,
        role: caller.role,
        displayName: caller.displayName,
      },
      afterSeq
    );
    res.json(result);
  });

  router.post('/api/video-call/rooms/:roomCode/signal', (req: Request, res: Response) => {
    const roomCode = String(req.params.roomCode || '');
    const caller = resolveRoomCaller(req, roomCode);
    if (!caller) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (caller.viaCookie && !deps.isValidCookieCsrf(req)) {
      res.status(403).json({ error: 'Request origin check failed.' });
      return;
    }
    let access;
    try {
      access = getAuthorizedRoomAccess({
        roomCode,
        role: caller.role,
        userId: caller.userId,
        displayName: caller.displayName,
      });
    } catch (err) {
      handleError(res, err, 'Access denied.');
      return;
    }
    if (!access) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const fromPeerId = String(req.body?.fromPeerId || '').trim();
    const targetPeerId = req.body?.targetPeerId ? String(req.body.targetPeerId).trim() : undefined;
    const type = String(req.body?.type || '').trim();
    if (!fromPeerId || !ALLOWED_SIGNAL_TYPES.has(type)) {
      res.status(400).json({ error: 'Invalid signal message.' });
      return;
    }

    const result = relaySignalingMessage(
      roomCode,
      {
        peerId: fromPeerId,
        role: caller.role,
        displayName: caller.displayName,
      },
      targetPeerId,
      type,
      req.body?.payload ?? null
    );
    res.json({ ok: true, delivered: result.delivered, seq: result.seq });
  });

  router.post('/api/video-call/rooms/:roomCode/leave', (req: Request, res: Response) => {
    const roomCode = String(req.params.roomCode || '');
    const caller = resolveRoomCaller(req, roomCode);
    if (!caller) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const peerId = String(req.body?.peerId || '').trim();
    if (peerId) {
      removeSignalingPeer(roomCode, peerId);
    }
    res.json({ ok: true });
  });

  return router;
}
