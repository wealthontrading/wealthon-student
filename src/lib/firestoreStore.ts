import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, getSecondaryAuth, handleFirestoreError, OperationType } from './firebase';
import { parseVideoSourceClient } from './api';
import type {
  AcademyInfo,
  AdminAccountRecord,
  AdminCourse,
  AdminLesson,
  AdminModule,
  AdminStats,
  AdminStudentDetail,
  AdminStudentRow,
  ApprovalStatus,
  LessonProgressView,
  NoticeItem,
  PlanTier,
  QuickLinkItem,
  StudentCourseSummary,
  StudentDashboardSummary,
  StudentLesson,
  StudentModule,
  StudentProfile,
} from '../shared/types';

export const BOOTSTRAP_ADMIN_EMAIL = 'ansonmathukutty@gmail.com';
export const ADMIN_ID_SHORTHAND = 'wealthonadmin';

export const DEFAULT_ACADEMY_INFO: AcademyInfo = {
  academyName: 'WealthOn Trading Academy',
  courseName: 'Ready Made Algo Full Guidance & Basics of Indian Stock Market',
  tagline: 'Structured market education built for disciplined traders.',
  supportEmail: 'help.wealthon@gmail.com',
  supportPhone: '8547742160',
  courseOverview:
    'A step-by-step recorded video program covering equity market foundations, price action and technical structure, option chain mechanics, Greeks, and risk-first execution strategies.',
  announcement:
    'Welcome to WealthOn Trading Academy. Follow each module sequentially to complete your algo trading setup.',
};

// ============================================================
// Seeded Initial Academy Data (migrated verbatim from SQLite)
// ============================================================

const SEED_COURSES: Array<{
  id: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  badge: string;
  sortOrder: number;
  isPublished: boolean;
}> = [
  {
    id: 'course_1',
    title: 'Ready Made Algo Full Guidance & Basics of Indian Stock Market',
    description:
      'Step-by-step recorded video training covering Indian stock market basics, intraday trading, candlesticks, chart reading, option chain fundamentals, and ready-made algo deployment guidance.',
    thumbnailUrl: '/src/assets/images/course_ready_algo_basics_1797956769587.jpg',
    badge: 'Flagship',
    sortOrder: 1,
    isPublished: true,
  },
  {
    id: 'course_2',
    title: 'Dhan Cloud for Algo Traders',
    description:
      'Introducing Dhan Cloud for Algo Traders: Deploy & Run Strategies Directly on DhanHQ.',
    thumbnailUrl: '/src/assets/images/course_dhan_cloud_algo_1797956770730.jpg',
    badge: 'Algo Cloud',
    sortOrder: 2,
    isPublished: true,
  },
  {
    id: 'course_3',
    title: 'Smart Money Concepts Guide (Full SMC Course)',
    description:
      'Complete Smart Money Concepts trading guide covering market structure, order blocks, liquidity sweeps, and institutional setups.',
    thumbnailUrl: '/src/assets/images/course_smc_full_guide_1797956771589.jpg',
    badge: 'Full Course',
    sortOrder: 3,
    isPublished: true,
  },
];

const SEED_MODULES: Array<{
  id: string;
  courseId: string;
  title: string;
  description: string;
  sortOrder: number;
  isPublished: boolean;
}> = [
  {
    id: 'mod_10',
    courseId: 'course_1',
    title: 'Module 01 - Basics of Stock Market (Beginner)',
    description: 'Foundation classes covering stock market essentials for beginners.',
    sortOrder: 1,
    isPublished: true,
  },
  {
    id: 'mod_11',
    courseId: 'course_1',
    title: 'Module 02 – Intraday Trading (Beginner)',
    description: 'Core intraday trading concepts and beginner execution fundamentals.',
    sortOrder: 2,
    isPublished: true,
  },
  {
    id: 'mod_12',
    courseId: 'course_1',
    title: 'Module 03 - Candlestick Basics (Beginner)',
    description: 'Learn candlestick anatomy, buyer/seller psychology, and key patterns.',
    sortOrder: 3,
    isPublished: true,
  },
  {
    id: 'mod_13',
    courseId: 'course_1',
    title: 'Module 4 – Understanding the Trading Chart Interface',
    description: 'Navigate trading charts, timeframes, tools, and workspace layouts confidently.',
    sortOrder: 4,
    isPublished: true,
  },
  {
    id: 'mod_14',
    courseId: 'course_1',
    title: 'Module 5 – Understanding the Option Chain (Beginner Level)',
    description: 'Read calls, puts, strikes, moneyness, and option chain structure.',
    sortOrder: 5,
    isPublished: true,
  },
  {
    id: 'mod_15',
    courseId: 'course_1',
    title: 'Module 6 – Ready-Made Algo Deployment Guidance (Important)',
    description: 'Step-by-step guidance for deploying the ready-made algorithmic setup safely.',
    sortOrder: 6,
    isPublished: true,
  },
  {
    id: 'mod_16',
    courseId: 'course_2',
    title: 'Module 01 - Dhan Cloud Deployment',
    description: 'Learn how to deploy and run your algorithmic trading strategies directly on DhanHQ Cloud.',
    sortOrder: 1,
    isPublished: true,
  },
  {
    id: 'mod_17',
    courseId: 'course_3',
    title: 'Module 01 - Full SMC Course',
    description: 'Complete Smart Money Concepts video training module.',
    sortOrder: 1,
    isPublished: true,
  },
];

const SEED_LESSONS: Array<{
  id: string;
  courseId: string;
  moduleId: string;
  title: string;
  description: string;
  youtubeVideoId: string;
  thumbnailUrl: string;
  durationSeconds: number;
  sortOrder: number;
  isPublished: boolean;
}> = [
  {
    id: 'les_21',
    courseId: 'course_1',
    moduleId: 'mod_10',
    title: 'Class 1',
    description: 'Basics of Stock Market — Recorded Class 1.',
    youtubeVideoId: '_sdfew3BfAU',
    thumbnailUrl: '/assets/aistudio/thumbnails/v2_m1_class1.jpg',
    durationSeconds: 0,
    sortOrder: 1,
    isPublished: true,
  },
  {
    id: 'les_22',
    courseId: 'course_1',
    moduleId: 'mod_10',
    title: 'Class 2',
    description: 'Basics of Stock Market — Recorded Class 2.',
    youtubeVideoId: 'Zi35tP9em5Y',
    thumbnailUrl: '/assets/aistudio/thumbnails/v2_m1_class2.jpg',
    durationSeconds: 0,
    sortOrder: 2,
    isPublished: true,
  },
  {
    id: 'les_23',
    courseId: 'course_1',
    moduleId: 'mod_10',
    title: 'Class 3',
    description: 'Basics of Stock Market — Recorded Class 3.',
    youtubeVideoId: 'RIk4UMBUN3c',
    thumbnailUrl: '/assets/aistudio/thumbnails/v2_m1_class3.jpg',
    durationSeconds: 0,
    sortOrder: 3,
    isPublished: true,
  },
  {
    id: 'les_30',
    courseId: 'course_1',
    moduleId: 'mod_10',
    title: 'Class 4',
    description: 'Basics of Stock Market — Recorded Class 4.',
    youtubeVideoId: 'fcnDmrtj6Sk',
    thumbnailUrl: '/assets/aistudio/thumbnails/v2_m1_class4.jpg',
    durationSeconds: 0,
    sortOrder: 4,
    isPublished: true,
  },
  {
    id: 'les_24',
    courseId: 'course_1',
    moduleId: 'mod_11',
    title: 'Class 1',
    description: 'Intraday Trading (Beginner) — Recorded Class 1.',
    youtubeVideoId: '-n9hxzrgllc',
    thumbnailUrl: '/assets/aistudio/thumbnails/v2_m2_class1.jpg',
    durationSeconds: 0,
    sortOrder: 1,
    isPublished: true,
  },
  {
    id: 'les_25',
    courseId: 'course_1',
    moduleId: 'mod_12',
    title: 'Class 1',
    description: 'Candlestick Basics (Beginner) — Recorded Class 1.',
    youtubeVideoId: 'lNqpzE8rvnA',
    thumbnailUrl: '/assets/aistudio/thumbnails/v2_m3_class1.jpg',
    durationSeconds: 0,
    sortOrder: 1,
    isPublished: true,
  },
  {
    id: 'les_26',
    courseId: 'course_1',
    moduleId: 'mod_13',
    title: 'Class 1',
    description: 'Understanding the Trading Chart Interface — Recorded Class 1.',
    youtubeVideoId: 'DOtiOkF_cMU',
    thumbnailUrl: '/assets/aistudio/thumbnails/v2_m4_class1.jpg',
    durationSeconds: 0,
    sortOrder: 1,
    isPublished: true,
  },
  {
    id: 'les_27',
    courseId: 'course_1',
    moduleId: 'mod_14',
    title: 'Class 1',
    description: 'Understanding the Option Chain (Beginner Level) — Recorded Class 1.',
    youtubeVideoId: '-VDP6RL82RY',
    thumbnailUrl: '/assets/aistudio/thumbnails/v2_m5_class1.jpg',
    durationSeconds: 0,
    sortOrder: 1,
    isPublished: true,
  },
  {
    id: 'les_28',
    courseId: 'course_1',
    moduleId: 'mod_15',
    title: 'Algo Deploy Guidance Video 1',
    description: 'Ready-Made Algo Deployment Guidance — Video 1.',
    youtubeVideoId: 'ob4_toCSULs',
    thumbnailUrl: '/assets/aistudio/thumbnails/v2_m6_video1.jpg',
    durationSeconds: 0,
    sortOrder: 1,
    isPublished: true,
  },
  {
    id: 'les_31',
    courseId: 'course_2',
    moduleId: 'mod_16',
    title: 'Introducing Dhan Cloud for Algo Traders',
    description:
      'Introducing Dhan Cloud for Algo Traders: Deploy & Run Strategies Directly on DhanHQ.',
    youtubeVideoId: 'tGx51-PzMEY',
    thumbnailUrl: '/src/assets/images/course_dhan_cloud_algo_1797956770730.jpg',
    durationSeconds: 0,
    sortOrder: 1,
    isPublished: true,
  },
  {
    id: 'les_32',
    courseId: 'course_3',
    moduleId: 'mod_17',
    title: 'Smart Money Concepts Guide (Full SMC Course)',
    description: 'Complete Smart Money Concepts training guide from foundation to execution.',
    youtubeVideoId: 'zrkfntcsorg',
    thumbnailUrl: '/src/assets/images/course_smc_full_guide_1797956771589.jpg',
    durationSeconds: 0,
    sortOrder: 1,
    isPublished: true,
  },
];

const SEED_QUICK_LINKS: Array<{
  id: string;
  title: string;
  description: string;
  url: string;
  imageUrl: string;
  badge: string;
  sortOrder: number;
  isPublished: boolean;
}> = [
  {
    id: 'ql_1',
    title: 'Dhan Broker & Trading Account',
    description:
      "Open your Dhan trading account with exclusive WealthOn benefits — don't miss it.",
    url: 'https://login.dhan.co/?location=DH_WEB&refer=ORQPJ74320',
    imageUrl: '/src/assets/images/ql_dhan_broker_hq_1797944378085.jpg',
    badge: 'Broker',
    sortOrder: 1,
    isPublished: true,
  },
  {
    id: 'ql_2',
    title: 'DhanHQ — APIs & Ready-Made Algo',
    description: 'Your one-stop solution for Algo trading, ready-made strategies, and APIs.',
    url: 'https://partner-login.dhan.co/?consentID=5ef54060-2ca7-40da-8c02-18aa955b1509',
    imageUrl: '/src/assets/images/ql_dhanhq_algo_hq_1797944380373.jpg',
    badge: 'Algo & API',
    sortOrder: 2,
    isPublished: true,
  },
  {
    id: 'ql_3',
    title: 'Create & Deploy in Dhan Cloud AI',
    description: 'Create and deploy your trading strategy seamlessly inside Dhan Cloud AI.',
    url: 'https://cloud.dhanhq.co/',
    imageUrl: '/src/assets/images/ql_dhan_cloud_hq_1797944379118.jpg',
    badge: 'Cloud AI',
    sortOrder: 3,
    isPublished: true,
  },
  {
    id: 'ql_4',
    title: 'WealthOn Trading Journal Login',
    description: 'Log your trades, analyze performance, and stay disciplined every session.',
    url: 'https://wealthonjournal.in/',
    imageUrl: '/src/assets/images/ql_trading_journal_1797942422255.jpg',
    badge: 'Journal',
    sortOrder: 4,
    isPublished: true,
  },
  {
    id: 'ql_5',
    title: 'WealthOn Risk Calculator',
    description: 'Calculate position sizing, stop-loss risk, and capital allocation before trading.',
    url: 'https://wealthonriskcalculator.netlify.app/',
    imageUrl: '/src/assets/images/ql_risk_calculator_1797942423833.jpg',
    badge: 'Tool',
    sortOrder: 5,
    isPublished: true,
  },
  {
    id: 'ql_6',
    title: 'WealthOn Community (WhatsApp)',
    description: 'Connect with fellow WealthOn traders, share insights, and stay updated together.',
    url: 'https://chat.whatsapp.com/G1K71fTDXwlHXvq1F2SP7b',
    imageUrl: '/src/assets/images/ql_whatsapp_community_1797942424254.jpg',
    badge: 'Community',
    sortOrder: 6,
    isPublished: true,
  },
  {
    id: 'ql_7',
    title: 'WealthOn WhatsApp Channel',
    description: 'Follow the official WealthOn channel for announcements, alerts, and updates.',
    url: 'https://whatsapp.com/channel/0029Vb9BfDgDDmFLRynKzt1u',
    imageUrl: '/src/assets/images/ql_whatsapp_channel_1797942425223.jpg',
    badge: 'Channel',
    sortOrder: 7,
    isPublished: true,
  },
];

const SEED_NOTICES: Array<{
  id: string;
  title: string;
  message: string;
  isImportant: boolean;
}> = [
  {
    id: 'notice_1',
    title: 'Welcome to WealthOn Trading Academy',
    message:
      'Welcome to your Algo Trading Setup student portal. Check this Notices page anytime for new class updates and academy announcements.',
    isImportant: true,
  },
];

const SEED_OWNER_PROGRESS: Array<{
  lessonId: string;
  courseId: string;
  moduleId: string;
  lastPositionSeconds: number;
  maxWatchedSeconds: number;
  watchedSecondsTotal: number;
  videoDurationSeconds: number;
  watchedPercentage: number;
  isCompleted: boolean;
}> = [
  {
    lessonId: 'les_21',
    courseId: 'course_1',
    moduleId: 'mod_10',
    lastPositionSeconds: 0,
    maxWatchedSeconds: 440,
    watchedSecondsTotal: 445,
    videoDurationSeconds: 0,
    watchedPercentage: 24.7,
    isCompleted: false,
  },
  {
    lessonId: 'les_25',
    courseId: 'course_1',
    moduleId: 'mod_12',
    lastPositionSeconds: 115,
    maxWatchedSeconds: 125,
    watchedSecondsTotal: 125,
    videoDurationSeconds: 0,
    watchedPercentage: 6.9,
    isCompleted: false,
  },
  {
    lessonId: 'les_24',
    courseId: 'course_1',
    moduleId: 'mod_11',
    lastPositionSeconds: 205,
    maxWatchedSeconds: 205,
    watchedSecondsTotal: 210,
    videoDurationSeconds: 0,
    watchedPercentage: 11.7,
    isCompleted: false,
  },
  {
    lessonId: 'les_22',
    courseId: 'course_1',
    moduleId: 'mod_10',
    lastPositionSeconds: 0,
    maxWatchedSeconds: 0,
    watchedSecondsTotal: 0,
    videoDurationSeconds: 0,
    watchedPercentage: 0,
    isCompleted: false,
  },
];

// ============================================================
// Utilities
// ============================================================

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (value instanceof Date) return value.toISOString();
  return null;
}

function roundOne(val: number): number {
  return Math.round(val * 10) / 10;
}

function youtubeThumbnail(videoId: string): string {
  if (!videoId || videoId.startsWith('gdrive:')) return '';
  return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
}

function canonicalVideoUrl(rawUrl: string, parsedId: string, kind: 'youtube' | 'gdrive'): string {
  const trimmed = rawUrl.trim();
  if (/^https?:\/\/\S+$/i.test(trimmed)) return trimmed;
  if (kind === 'gdrive') {
    const cleanId = parsedId.replace(/^gdrive:/, '');
    return `https://drive.google.com/file/d/${cleanId}/view`;
  }
  return `https://www.youtube.com/watch?v=${parsedId}`;
}

export function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

// ============================================================
// Authentication Helpers (Email/ID + Password ONLY)
// ============================================================

export function normalizeLoginEmail(input: string): string {
  const cleaned = input.trim().toLowerCase();
  if (cleaned === ADMIN_ID_SHORTHAND || cleaned === 'admin') {
    return BOOTSTRAP_ADMIN_EMAIL;
  }
  return cleaned;
}

export function formatAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email/ID or password. Please check and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in instead.';
    case 'auth/weak-password':
      return 'Please choose a stronger password (at least 6 characters).';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network connection error. Please check your internet and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in needs to be enabled once in Firebase Console under Authentication → Sign-in method.';
    case 'auth/requires-recent-login':
      return 'Please sign out and sign in again before changing your password.';
    default:
      if (err instanceof Error && err.message) {
        if (err.message.includes('Missing or insufficient permissions')) {
          return 'Account access denied. Please verify your email or contact the academy admin.';
        }
        return err.message;
      }
      return 'Authentication failed. Please try again.';
  }
}

export async function signInWithEmailOrId(emailOrId: string, password: string): Promise<User> {
  const email = normalizeLoginEmail(emailOrId);
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function registerStudentWithPassword(params: {
  name: string;
  email: string;
  mobile: string;
  password: string;
  termsAccepted: boolean;
}): Promise<StudentProfile> {
  if (!params.termsAccepted) {
    throw new Error('Please agree to the Terms & Conditions before submitting.');
  }
  const email = params.email.trim().toLowerCase();
  const name = params.name.trim();
  const mobile = params.mobile.trim();

  if (name.length < 2) throw new Error('Please enter your full name.');
  if (!/^[0-9+\-\s()]{7,20}$/.test(mobile)) {
    throw new Error('Please enter a valid mobile number.');
  }
  if (params.password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  const cred = await createUserWithEmailAndPassword(auth, email, params.password);
  try {
    await updateProfile(cred.user, { displayName: name });
  } catch {
    // Non-fatal display name update
  }

  const profile = await registerStudentProfile(cred.user, {
    name,
    mobile,
    termsAccepted: true,
  });
  return profile;
}

export async function setupBootstrapAdminAccount(password: string): Promise<User> {
  if (password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }
  const cred = await createUserWithEmailAndPassword(auth, BOOTSTRAP_ADMIN_EMAIL, password);
  try {
    await updateProfile(cred.user, { displayName: 'Anson Mathukutty' });
  } catch {
    // Non-fatal
  }
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // User can resend from verification screen
  }
  return cred.user;
}

export async function sendVerificationEmailToCurrentUser(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  await sendEmailVerification(user);
}

export async function requestPasswordResetEmail(emailOrId: string): Promise<void> {
  const email = normalizeLoginEmail(emailOrId);
  if (!email.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  await sendPasswordResetEmail(auth, email);
}

export async function changeCurrentUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('You must be signed in to change your password.');
  }
  if (newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters long.');
  }
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function checkIsAdmin(user: User): Promise<boolean> {
  if (
    user.emailVerified &&
    user.email &&
    user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL
  ) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

// ============================================================
// One-Time Initial Seed (idempotent via /settings/migrations)
// ============================================================

export async function ensureInitialSeed(user: User): Promise<void> {
  const admin = await checkIsAdmin(user);
  if (!admin) return;

  const sentinelRef = doc(db, 'settings', 'migrations');
  try {
    const sentinel = await getDoc(sentinelRef);
    if (sentinel.exists() && sentinel.data()?.seededV1 === true) {
      return;
    }
  } catch (err) {
    console.warn('Could not read migration sentinel:', err);
    return;
  }

  try {
    // Batch 1: Academy settings, courses, quick links, notices, and owner user profile (if bootstrap email)
    const batch1 = writeBatch(db);
    batch1.set(doc(db, 'settings', 'academy'), {
      ...DEFAULT_ACADEMY_INFO,
      updatedAt: serverTimestamp(),
    });

    for (const c of SEED_COURSES) {
      batch1.set(doc(db, 'courses', c.id), {
        title: c.title,
        description: c.description,
        thumbnailUrl: c.thumbnailUrl,
        badge: c.badge,
        sortOrder: c.sortOrder,
        isPublished: c.isPublished,
        totalModules: SEED_MODULES.filter((m) => m.courseId === c.id).length,
        totalLessons: SEED_LESSONS.filter((l) => l.courseId === c.id).length,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const q of SEED_QUICK_LINKS) {
      batch1.set(doc(db, 'quickLinks', q.id), {
        title: q.title,
        description: q.description,
        url: q.url,
        imageUrl: q.imageUrl,
        badge: q.badge,
        sortOrder: q.sortOrder,
        isPublished: q.isPublished,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const n of SEED_NOTICES) {
      batch1.set(doc(db, 'notices', n.id), {
        title: n.title,
        message: n.message,
        isImportant: n.isImportant,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const isOwnerAccount =
      user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
    if (isOwnerAccount) {
      const ownerDocRef = doc(db, 'users', user.uid);
      const existingOwner = await getDoc(ownerDocRef);
      if (!existingOwner.exists()) {
        batch1.set(ownerDocRef, {
          ownerId: user.uid,
          name: 'Anson Mathukutty',
          email: BOOTSTRAP_ADMIN_EMAIL,
          mobile: '9605462160',
          approvalStatus: 'approved',
          planTier: 'premium',
          isActive: true,
          termsAccepted: true,
          termsAcceptedAt: serverTimestamp(),
          assignedCourseIds: ['course_1'],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
        });
      }
    }
    await batch1.commit();

    // Batch 2: Modules (courses already committed so Firestore exists() checks pass)
    const batch2 = writeBatch(db);
    for (const m of SEED_MODULES) {
      batch2.set(doc(db, 'courses', m.courseId, 'modules', m.id), {
        courseId: m.courseId,
        title: m.title,
        description: m.description,
        sortOrder: m.sortOrder,
        isPublished: m.isPublished,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch2.commit();

    // Batch 3: Lessons + Owner watch progress + migration sentinel
    const batch3 = writeBatch(db);
    for (const l of SEED_LESSONS) {
      batch3.set(doc(db, 'courses', l.courseId, 'modules', l.moduleId, 'lessons', l.id), {
        courseId: l.courseId,
        moduleId: l.moduleId,
        title: l.title,
        description: l.description,
        youtubeUrl: `https://www.youtube.com/watch?v=${l.youtubeVideoId}`,
        youtubeVideoId: l.youtubeVideoId,
        thumbnailUrl: l.thumbnailUrl,
        durationSeconds: l.durationSeconds,
        sortOrder: l.sortOrder,
        isPublished: l.isPublished,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (isOwnerAccount) {
      for (const p of SEED_OWNER_PROGRESS) {
        batch3.set(doc(db, 'users', user.uid, 'progress', p.lessonId), {
          ownerId: user.uid,
          lessonId: p.lessonId,
          courseId: p.courseId,
          moduleId: p.moduleId,
          lastPositionSeconds: p.lastPositionSeconds,
          maxWatchedSeconds: p.maxWatchedSeconds,
          watchedSecondsTotal: p.watchedSecondsTotal,
          videoDurationSeconds: p.videoDurationSeconds,
          watchedPercentage: p.watchedPercentage,
          isCompleted: p.isCompleted,
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch3.set(sentinelRef, {
      seededV1: true,
      seededAt: serverTimestamp(),
      seededBy: user.email || user.uid,
    });
    await batch3.commit();
  } catch (err) {
    console.error('Initial seed error:', err);
  }
}

// ============================================================
// Mappers
// ============================================================

function mapStudentDoc(id: string, data: DocumentData): StudentProfile {
  return {
    id,
    name: String(data.name ?? ''),
    email: String(data.email ?? ''),
    mobile: String(data.mobile ?? ''),
    approvalStatus:
      data.approvalStatus === 'approved' || data.approvalStatus === 'rejected'
        ? data.approvalStatus
        : 'pending',
    planTier: data.planTier === 'premium' ? 'premium' : 'basic',
    isActive: data.isActive !== false,
    createdAt: toIso(data.createdAt) ?? new Date().toISOString(),
    lastLoginAt: toIso(data.lastLoginAt),
    termsAccepted: Boolean(data.termsAccepted),
    termsAcceptedAt: toIso(data.termsAcceptedAt),
    assignedCourseIds: Array.isArray(data.assignedCourseIds)
      ? data.assignedCourseIds.filter((x: unknown): x is string => typeof x === 'string')
      : [],
  };
}

function mapQuickLinkDoc(id: string, data: DocumentData): QuickLinkItem {
  return {
    id,
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    url: String(data.url ?? ''),
    imageUrl: String(data.imageUrl ?? ''),
    badge: String(data.badge ?? ''),
    sortOrder: Number(data.sortOrder ?? 1),
    isPublished: data.isPublished !== false,
    createdAt: toIso(data.createdAt) ?? new Date().toISOString(),
    updatedAt: toIso(data.updatedAt) ?? new Date().toISOString(),
  };
}

function mapNoticeDoc(id: string, data: DocumentData): NoticeItem {
  return {
    id,
    title: String(data.title ?? ''),
    message: String(data.message ?? ''),
    isImportant: Boolean(data.isImportant),
    createdAt: toIso(data.createdAt) ?? new Date().toISOString(),
    updatedAt: toIso(data.updatedAt) ?? new Date().toISOString(),
  };
}

// ============================================================
// Academy Settings
// ============================================================

export async function fetchAcademyInfo(): Promise<AcademyInfo> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'academy'));
    if (!snap.exists()) return DEFAULT_ACADEMY_INFO;
    const d = snap.data();
    return {
      academyName: String(d.academyName || DEFAULT_ACADEMY_INFO.academyName),
      courseName: String(d.courseName || DEFAULT_ACADEMY_INFO.courseName),
      tagline: String(d.tagline ?? DEFAULT_ACADEMY_INFO.tagline),
      supportEmail: String(d.supportEmail ?? DEFAULT_ACADEMY_INFO.supportEmail),
      supportPhone: String(d.supportPhone ?? DEFAULT_ACADEMY_INFO.supportPhone),
      courseOverview: String(d.courseOverview ?? DEFAULT_ACADEMY_INFO.courseOverview),
      announcement: String(d.announcement ?? DEFAULT_ACADEMY_INFO.announcement),
    };
  } catch {
    return DEFAULT_ACADEMY_INFO;
  }
}

export async function saveAcademyInfo(info: AcademyInfo): Promise<AcademyInfo> {
  const payload = {
    academyName: info.academyName.trim().slice(0, 120),
    courseName: info.courseName.trim().slice(0, 180),
    tagline: info.tagline.trim().slice(0, 240),
    supportEmail: info.supportEmail.trim().slice(0, 160),
    supportPhone: info.supportPhone.trim().slice(0, 30),
    courseOverview: info.courseOverview.trim().slice(0, 1200),
    announcement: info.announcement.trim().slice(0, 600),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'settings', 'academy'), payload);
    return info;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/academy');
  }
}

// ============================================================
// Student Profile & Real-Time Listeners
// ============================================================

export async function fetchStudentProfile(uid: string): Promise<StudentProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return mapStudentDoc(snap.id, snap.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }
}

export async function registerStudentProfile(
  user: User,
  input: { name: string; mobile: string; termsAccepted: boolean }
): Promise<StudentProfile> {
  if (!input.termsAccepted) {
    throw new Error('Please agree to the Terms & Conditions before submitting.');
  }
  const email = (user.email || '').trim().toLowerCase();
  const payload = {
    ownerId: user.uid,
    name: input.name.trim().slice(0, 100),
    email,
    mobile: input.mobile.trim().slice(0, 20),
    approvalStatus: 'pending' as ApprovalStatus,
    planTier: 'basic' as PlanTier,
    isActive: true,
    termsAccepted: true,
    termsAcceptedAt: serverTimestamp(),
    assignedCourseIds: [] as string[],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastLoginAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'users', user.uid), payload);
    return {
      id: user.uid,
      name: payload.name,
      email: payload.email,
      mobile: payload.mobile,
      approvalStatus: 'pending',
      planTier: 'basic',
      isActive: true,
      termsAccepted: true,
      termsAcceptedAt: new Date().toISOString(),
      assignedCourseIds: [],
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
  }
}

export async function updateStudentOwnProfile(
  uid: string,
  input: { name: string; mobile: string }
): Promise<StudentProfile> {
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Profile not found.');
    const cur = snap.data();
    await updateDoc(ref, {
      ownerId: cur.ownerId,
      name: input.name.trim().slice(0, 100),
      email: cur.email,
      mobile: input.mobile.trim().slice(0, 20),
      approvalStatus: cur.approvalStatus,
      planTier: cur.planTier,
      isActive: cur.isActive,
      termsAccepted: Boolean(cur.termsAccepted),
      termsAcceptedAt: cur.termsAcceptedAt ?? null,
      assignedCourseIds: Array.isArray(cur.assignedCourseIds) ? cur.assignedCourseIds : [],
      createdAt: cur.createdAt,
      lastLoginAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const updated = await getDoc(ref);
    return mapStudentDoc(updated.id, updated.data()!);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function touchStudentLastLogin(uid: string): Promise<void> {
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      lastLoginAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking login timestamp refresh
  }
}

export function subscribeStudentProfile(
  uid: string,
  onChange: (profile: StudentProfile | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onChange(snap.exists() ? mapStudentDoc(snap.id, snap.data()) : null);
    },
    (err) => {
      console.error('Student profile subscription error:', err);
    }
  );
}

export function subscribeCoursesCatalog(onChange: () => void): Unsubscribe {
  const q = query(
    collection(db, 'courses'),
    where('isPublished', '==', true),
    limit(100)
  );
  return onSnapshot(
    q,
    () => onChange(),
    (err) => {
      console.error('Courses catalog subscription error:', err);
    }
  );
}

export function subscribeStudentProgress(
  uid: string,
  onChange: (progressByLesson: Map<string, LessonProgressView>) => void
): Unsubscribe {
  const q = query(collection(db, 'users', uid, 'progress'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const map = new Map<string, LessonProgressView>();
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        map.set(docSnap.id, {
          lessonId: docSnap.id,
          lastPositionSeconds: Number(d.lastPositionSeconds ?? 0),
          maxWatchedSeconds: Number(d.maxWatchedSeconds ?? 0),
          watchedSecondsTotal: Number(d.watchedSecondsTotal ?? 0),
          videoDurationSeconds: Number(d.videoDurationSeconds ?? 0),
          watchedPercentage: roundOne(Math.min(100, Math.max(0, Number(d.watchedPercentage ?? 0)))),
          isCompleted: Boolean(d.isCompleted),
          lastWatchedAt: toIso(d.updatedAt),
        });
      });
      onChange(map);
    },
    (err) => {
      console.error('Student progress subscription error:', err);
    }
  );
}

export function subscribeNotices(onChange: (notices: NoticeItem[]) => void): Unsubscribe {
  const q = query(collection(db, 'notices'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapNoticeDoc(d.id, d.data()))
        .sort((a, b) => {
          if (a.isImportant !== b.isImportant) return a.isImportant ? -1 : 1;
          return b.createdAt.localeCompare(a.createdAt);
        });
      onChange(items);
    },
    (err) => {
      console.error('Notices subscription error:', err);
    }
  );
}

export function subscribeQuickLinks(
  includeUnpublished: boolean,
  onChange: (links: QuickLinkItem[]) => void
): Unsubscribe {
  const q = includeUnpublished
    ? query(collection(db, 'quickLinks'), limit(200))
    : query(collection(db, 'quickLinks'), where('isPublished', '==', true), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapQuickLinkDoc(d.id, d.data()))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
      onChange(items);
    },
    (err) => {
      console.error('Quick links subscription error:', err);
    }
  );
}

export function subscribeAdminStudents(onChange: () => void): Unsubscribe {
  const q = query(collection(db, 'users'), limit(500));
  return onSnapshot(
    q,
    () => onChange(),
    (err) => {
      console.error('Admin students subscription error:', err);
    }
  );
}

// ============================================================
// Student Dashboard & Progress Persistence
// ============================================================

export async function fetchStudentDashboard(
  uid: string,
  options?: { isAdminPreview?: boolean }
): Promise<StudentDashboardSummary> {
  const student = await fetchStudentProfile(uid);
  if (!student) throw new Error('Student profile not found.');
  const academy = await fetchAcademyInfo();
  const unlockedSet = new Set(student.assignedCourseIds ?? []);
  const adminView = Boolean(options?.isAdminPreview);

  const courseQuery = query(
    collection(db, 'courses'),
    where('isPublished', '==', true),
    limit(100)
  );
  const coursesSnap = await getDocs(courseQuery);
  const sortedCourses = coursesSnap.docs
    .map((d) => ({ id: d.id, data: d.data() }))
    .sort((a, b) => Number(a.data.sortOrder ?? 1) - Number(b.data.sortOrder ?? 1));

  const progressSnap = await getDocs(query(collection(db, 'users', uid, 'progress'), limit(500)));
  const progressMap = new Map<string, DocumentData>();
  progressSnap.forEach((p) => progressMap.set(p.id, p.data()));

  // Check unread notices via noticeRead meta timestamp
  let lastReadNoticesIso: string | null = null;
  try {
    const readMeta = await getDoc(doc(db, 'users', uid, 'meta', 'notices'));
    if (readMeta.exists()) {
      lastReadNoticesIso = toIso(readMeta.data()?.lastReadAt);
    }
  } catch {
    // Non-fatal
  }

  let unreadNoticeCount = 0;
  try {
    const noticesSnap = await getDocs(query(collection(db, 'notices'), limit(100)));
    noticesSnap.forEach((nd) => {
      const created = toIso(nd.data()?.createdAt);
      if (!lastReadNoticesIso || (created && created > lastReadNoticesIso)) {
        unreadNoticeCount += 1;
      }
    });
  } catch {
    // Non-fatal
  }

  let totalLessons = 0;
  let completedLessons = 0;
  let totalPctSum = 0;
  let lastWatched: StudentDashboardSummary['lastWatchedLesson'] = null;
  let firstIncompleteLessonId: string | null = null;
  let firstLessonId: string | null = null;
  const allUnlockedModules: StudentModule[] = [];

  const courses: StudentCourseSummary[] = [];

  for (const cDoc of sortedCourses) {
    const c = cDoc.data;
    const isUnlocked = adminView || unlockedSet.has(cDoc.id);

    if (!isUnlocked) {
      courses.push({
        id: cDoc.id,
        title: String(c.title ?? ''),
        description: String(c.description ?? ''),
        thumbnailUrl: String(c.thumbnailUrl ?? ''),
        badge: String(c.badge ?? ''),
        sortOrder: Number(c.sortOrder ?? 1),
        isPublished: c.isPublished !== false,
        isUnlocked: false,
        totalModules: Number(c.totalModules ?? 0),
        totalLessons: Number(c.totalLessons ?? 0),
        completedLessons: 0,
        progressPercentage: 0,
        continueLessonId: null,
        modules: [],
      });
      continue;
    }

    const modsSnap = await getDocs(
      query(
        collection(db, 'courses', cDoc.id, 'modules'),
        where('isPublished', '==', true),
        limit(100)
      )
    );
    const sortedMods = modsSnap.docs
      .map((d) => ({ id: d.id, data: d.data() }))
      .sort((a, b) => Number(a.data.sortOrder ?? 1) - Number(b.data.sortOrder ?? 1));

    let courseTotalLessons = 0;
    let courseCompletedLessons = 0;
    let coursePctSum = 0;
    let courseFirstIncomplete: string | null = null;
    let courseFirstLesson: string | null = null;
    let courseLastWatchedAt: string | null = null;
    let courseLastWatchedLessonId: string | null = null;
    const builtModules: StudentModule[] = [];

    for (const mDoc of sortedMods) {
      const m = mDoc.data;
      const lessonsSnap = await getDocs(
        query(
          collection(db, 'courses', cDoc.id, 'modules', mDoc.id, 'lessons'),
          where('isPublished', '==', true),
          limit(200)
        )
      );
      const sortedLessons = lessonsSnap.docs
        .map((d) => ({ id: d.id, data: d.data() }))
        .sort((a, b) => Number(a.data.sortOrder ?? 1) - Number(b.data.sortOrder ?? 1));

      let modCompleted = 0;
      let modPctSum = 0;

      const builtLessons: StudentLesson[] = sortedLessons.map((lDoc) => {
        const l = lDoc.data;
        const p = progressMap.get(lDoc.id);
        const rawDur = Number(l.durationSeconds ?? 0);
        const pDur = p ? Number(p.videoDurationSeconds ?? 0) : 0;
        const effectiveDuration = pDur > 0 ? pDur : rawDur;
        const lastAt = p ? toIso(p.updatedAt) : null;
        const progress: LessonProgressView = {
          lessonId: lDoc.id,
          lastPositionSeconds: p ? Number(p.lastPositionSeconds ?? 0) : 0,
          maxWatchedSeconds: p ? Number(p.maxWatchedSeconds ?? 0) : 0,
          watchedSecondsTotal: p ? Number(p.watchedSecondsTotal ?? 0) : 0,
          videoDurationSeconds: effectiveDuration,
          watchedPercentage: p
            ? roundOne(Math.min(100, Math.max(0, Number(p.watchedPercentage ?? 0))))
            : 0,
          isCompleted: Boolean(p?.isCompleted),
          lastWatchedAt: lastAt,
        };

        if (!courseFirstLesson) courseFirstLesson = lDoc.id;
        if (!courseFirstIncomplete && !progress.isCompleted) courseFirstIncomplete = lDoc.id;
        if (!firstLessonId) firstLessonId = lDoc.id;
        if (!firstIncompleteLessonId && !progress.isCompleted) firstIncompleteLessonId = lDoc.id;

        if (progress.isCompleted) {
          modCompleted += 1;
          courseCompletedLessons += 1;
          completedLessons += 1;
        }
        modPctSum += progress.watchedPercentage;
        coursePctSum += progress.watchedPercentage;
        totalPctSum += progress.watchedPercentage;
        courseTotalLessons += 1;
        totalLessons += 1;

        const thumb =
          String(l.thumbnailUrl ?? '') || youtubeThumbnail(String(l.youtubeVideoId ?? ''));

        if (lastAt) {
          if (!courseLastWatchedAt || lastAt > courseLastWatchedAt) {
            courseLastWatchedAt = lastAt;
            courseLastWatchedLessonId = lDoc.id;
          }
          if (!lastWatched || lastAt > lastWatched.lastWatchedAt) {
            lastWatched = {
              lessonId: lDoc.id,
              lessonTitle: String(l.title ?? ''),
              courseId: cDoc.id,
              moduleId: mDoc.id,
              moduleTitle: String(m.title ?? ''),
              thumbnailUrl: thumb,
              watchedPercentage: progress.watchedPercentage,
              lastPositionSeconds: progress.lastPositionSeconds,
              durationSeconds: effectiveDuration,
              lastWatchedAt: lastAt,
            };
          }
        }

        return {
          id: lDoc.id,
          courseId: cDoc.id,
          moduleId: mDoc.id,
          title: String(l.title ?? ''),
          description: String(l.description ?? ''),
          youtubeUrl: String(l.youtubeUrl ?? ''),
          youtubeVideoId: String(l.youtubeVideoId ?? ''),
          thumbnailUrl: thumb,
          durationSeconds: effectiveDuration,
          sortOrder: Number(l.sortOrder ?? 1),
          isPublished: l.isPublished !== false,
          progress,
        };
      });

      const builtMod: StudentModule = {
        id: mDoc.id,
        courseId: cDoc.id,
        title: String(m.title ?? ''),
        description: String(m.description ?? ''),
        sortOrder: Number(m.sortOrder ?? 1),
        isPublished: m.isPublished !== false,
        totalLessons: builtLessons.length,
        completedLessons: modCompleted,
        progressPercentage:
          builtLessons.length > 0 ? roundOne(modPctSum / builtLessons.length) : 0,
        lessons: builtLessons,
      };
      builtModules.push(builtMod);
      allUnlockedModules.push(builtMod);
    }

    courses.push({
      id: cDoc.id,
      title: String(c.title ?? ''),
      description: String(c.description ?? ''),
      thumbnailUrl: String(c.thumbnailUrl ?? ''),
      badge: String(c.badge ?? ''),
      sortOrder: Number(c.sortOrder ?? 1),
      isPublished: c.isPublished !== false,
      isUnlocked: true,
      totalModules: builtModules.length,
      totalLessons: courseTotalLessons,
      completedLessons: courseCompletedLessons,
      progressPercentage:
        courseTotalLessons > 0 ? roundOne(coursePctSum / courseTotalLessons) : 0,
      continueLessonId: courseLastWatchedLessonId ?? courseFirstIncomplete ?? courseFirstLesson,
      modules: builtModules,
    });
  }

  const lastWatchedLesson = lastWatched as StudentDashboardSummary['lastWatchedLesson'];
  const overallProgressPercentage =
    totalLessons > 0 ? roundOne(totalPctSum / totalLessons) : 0;

  return {
    courseName: academy.courseName,
    totalModules: allUnlockedModules.length,
    totalLessons,
    completedLessons,
    pendingLessons: Math.max(0, totalLessons - completedLessons),
    overallProgressPercentage,
    courseCompleted: totalLessons > 0 && completedLessons === totalLessons,
    unreadNoticeCount,
    lastWatchedLesson,
    continueLessonId:
      lastWatchedLesson?.lessonId ?? firstIncompleteLessonId ?? firstLessonId,
    courses,
    modules: allUnlockedModules,
    student,
    academy,
  };
}

export async function saveLessonProgress(
  studentUid: string,
  input: {
    lessonId: string;
    courseId: string;
    moduleId: string;
    currentPositionSeconds: number;
    durationSeconds: number;
    watchedDeltaSeconds?: number;
    markCompleted?: boolean;
  }
): Promise<LessonProgressView> {
  const ref = doc(db, 'users', studentUid, 'progress', input.lessonId);
  const clampNum = (n: number, max: number) =>
    Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0;

  try {
    const snap = await getDoc(ref);
    const prev = snap.exists() ? snap.data() : null;

    const prevMax = prev ? Number(prev.maxWatchedSeconds ?? 0) : 0;
    const prevTotal = prev ? Number(prev.watchedSecondsTotal ?? 0) : 0;
    const prevDur = prev ? Number(prev.videoDurationSeconds ?? 0) : 0;
    const prevPct = prev ? Number(prev.watchedPercentage ?? 0) : 0;
    const prevCompleted = Boolean(prev?.isCompleted);

    const lastPositionSeconds = clampNum(Math.round(input.currentPositionSeconds), 36000);
    const videoDurationSeconds = clampNum(
      Math.max(prevDur, Math.round(input.durationSeconds || 0)),
      36000
    );
    const maxWatchedSeconds = clampNum(
      Math.max(prevMax, lastPositionSeconds),
      36000
    );
    const delta = clampNum(input.watchedDeltaSeconds ?? 0, 120);
    const watchedSecondsTotal = clampNum(
      Math.round(prevTotal + delta),
      360000
    );

    const computedPct =
      videoDurationSeconds > 0
        ? roundOne(
            Math.min(100, Math.max(prevPct, (maxWatchedSeconds / videoDurationSeconds) * 100))
          )
        : prevPct;
    const isCompleted =
      prevCompleted || Boolean(input.markCompleted) || computedPct >= 90;
    const watchedPercentage = isCompleted ? 100 : computedPct;

    const data = {
      ownerId: studentUid,
      lessonId: input.lessonId,
      courseId: input.courseId,
      moduleId: input.moduleId,
      lastPositionSeconds,
      maxWatchedSeconds,
      watchedSecondsTotal,
      videoDurationSeconds,
      watchedPercentage,
      isCompleted,
      updatedAt: serverTimestamp(),
    };

    if (snap.exists()) {
      await updateDoc(ref, {
        lastPositionSeconds: data.lastPositionSeconds,
        maxWatchedSeconds: data.maxWatchedSeconds,
        watchedSecondsTotal: data.watchedSecondsTotal,
        videoDurationSeconds: data.videoDurationSeconds,
        watchedPercentage: data.watchedPercentage,
        isCompleted: data.isCompleted,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, data);
    }

    return {
      lessonId: input.lessonId,
      lastPositionSeconds,
      maxWatchedSeconds,
      watchedSecondsTotal,
      videoDurationSeconds,
      watchedPercentage,
      isCompleted,
      lastWatchedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${studentUid}/progress/${input.lessonId}`);
  }
}

export async function fetchStudentNotices(
  uid: string
): Promise<{ notices: NoticeItem[]; unreadCount: number }> {
  let lastReadIso: string | null = null;
  try {
    const meta = await getDoc(doc(db, 'users', uid, 'meta', 'notices'));
    if (meta.exists()) lastReadIso = toIso(meta.data()?.lastReadAt);
  } catch {
    // Non-fatal
  }

  const snap = await getDocs(query(collection(db, 'notices'), limit(100)));
  const notices = snap.docs
    .map((d) => {
      const n = mapNoticeDoc(d.id, d.data());
      return {
        ...n,
        isRead: lastReadIso ? n.createdAt <= lastReadIso : false,
      };
    })
    .sort((a, b) => {
      if (a.isImportant !== b.isImportant) return a.isImportant ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });

  return {
    notices,
    unreadCount: notices.filter((n) => !n.isRead).length,
  };
}

export async function markAllNoticesRead(uid: string): Promise<void> {
  try {
    await setDoc(doc(db, 'users', uid, 'meta', 'notices'), {
      ownerId: uid,
      lastReadAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
}

export async function fetchQuickLinks(includeUnpublished = false): Promise<QuickLinkItem[]> {
  const q = includeUnpublished
    ? query(collection(db, 'quickLinks'), limit(200))
    : query(collection(db, 'quickLinks'), where('isPublished', '==', true), limit(200));
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapQuickLinkDoc(d.id, d.data()))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'quickLinks');
  }
}

// ============================================================
// Admin Course / Module / Lesson Management
// ============================================================

export async function fetchAdminCoursesAndModules(): Promise<{
  courses: AdminCourse[];
  modules: AdminModule[];
}> {
  const [coursesSnap, usersSnap] = await Promise.all([
    getDocs(query(collection(db, 'courses'), limit(100))),
    getDocs(query(collection(db, 'users'), limit(500))),
  ]);

  const enrolledCounts = new Map<string, number>();
  usersSnap.forEach((uDoc) => {
    const ids = uDoc.data().assignedCourseIds;
    if (Array.isArray(ids)) {
      ids.forEach((cid) => {
        if (typeof cid === 'string') {
          enrolledCounts.set(cid, (enrolledCounts.get(cid) ?? 0) + 1);
        }
      });
    }
  });

  const sortedCourseDocs = coursesSnap.docs.sort(
    (a, b) => Number(a.data().sortOrder ?? 1) - Number(b.data().sortOrder ?? 1)
  );

  const courses: AdminCourse[] = [];
  const modules: AdminModule[] = [];

  for (const cDoc of sortedCourseDocs) {
    const c = cDoc.data();
    const modsSnap = await getDocs(query(collection(db, 'courses', cDoc.id, 'modules'), limit(100)));
    const sortedModDocs = modsSnap.docs.sort(
      (a, b) => Number(a.data().sortOrder ?? 1) - Number(b.data().sortOrder ?? 1)
    );

    let cLessonCount = 0;
    for (const mDoc of sortedModDocs) {
      const m = mDoc.data();
      const lessonsSnap = await getDocs(
        query(collection(db, 'courses', cDoc.id, 'modules', mDoc.id, 'lessons'), limit(200))
      );
      const lessons: AdminLesson[] = lessonsSnap.docs
        .map((lDoc) => {
          const l = lDoc.data();
          const vid = String(l.youtubeVideoId ?? '');
          return {
            id: lDoc.id,
            courseId: cDoc.id,
            moduleId: mDoc.id,
            title: String(l.title ?? ''),
            description: String(l.description ?? ''),
            youtubeUrl: String(l.youtubeUrl ?? ''),
            youtubeVideoId: vid,
            thumbnailUrl: String(l.thumbnailUrl ?? '') || youtubeThumbnail(vid),
            durationSeconds: Number(l.durationSeconds ?? 0),
            sortOrder: Number(l.sortOrder ?? 1),
            isPublished: l.isPublished !== false,
            createdAt: toIso(l.createdAt) ?? new Date().toISOString(),
            updatedAt: toIso(l.updatedAt) ?? new Date().toISOString(),
          };
        })
        .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));

      cLessonCount += lessons.length;
      modules.push({
        id: mDoc.id,
        courseId: cDoc.id,
        title: String(m.title ?? ''),
        description: String(m.description ?? ''),
        sortOrder: Number(m.sortOrder ?? 1),
        isPublished: m.isPublished !== false,
        createdAt: toIso(m.createdAt) ?? new Date().toISOString(),
        updatedAt: toIso(m.updatedAt) ?? new Date().toISOString(),
        lessons,
      });
    }

    courses.push({
      id: cDoc.id,
      title: String(c.title ?? ''),
      description: String(c.description ?? ''),
      thumbnailUrl: String(c.thumbnailUrl ?? ''),
      badge: String(c.badge ?? ''),
      sortOrder: Number(c.sortOrder ?? 1),
      isPublished: c.isPublished !== false,
      totalModules: sortedModDocs.length,
      totalLessons: cLessonCount,
      enrolledStudentsCount: enrolledCounts.get(cDoc.id) ?? 0,
      createdAt: toIso(c.createdAt) ?? new Date().toISOString(),
      updatedAt: toIso(c.updatedAt) ?? new Date().toISOString(),
    });
  }

  return { courses, modules };
}

async function syncCourseCounts(courseId: string): Promise<void> {
  const modsSnap = await getDocs(query(collection(db, 'courses', courseId, 'modules'), limit(100)));
  let totalLessons = 0;
  for (const mDoc of modsSnap.docs) {
    const lesSnap = await getDocs(
      query(collection(db, 'courses', courseId, 'modules', mDoc.id, 'lessons'), limit(200))
    );
    totalLessons += lesSnap.size;
  }
  await updateDoc(doc(db, 'courses', courseId), {
    totalModules: modsSnap.size,
    totalLessons,
    updatedAt: serverTimestamp(),
  });
}

export async function saveAdminCourse(input: {
  id?: string;
  title: string;
  description?: string;
  badge?: string;
  thumbnailUrl?: string;
  sortOrder?: number;
  isPublished?: boolean;
}): Promise<{ courses: AdminCourse[]; modules: AdminModule[] }> {
  const courseId = input.id || makeSafeId('course');
  const ref = doc(db, 'courses', courseId);
  try {
    const snap = input.id ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      const cur = snap.data();
      await updateDoc(ref, {
        title: (input.title ?? cur.title).trim().slice(0, 180),
        description: (input.description ?? cur.description ?? '').trim().slice(0, 1200),
        thumbnailUrl: (input.thumbnailUrl ?? cur.thumbnailUrl ?? '').trim().slice(0, 500),
        badge: (input.badge ?? cur.badge ?? '').trim().slice(0, 40),
        sortOrder: Number(input.sortOrder ?? cur.sortOrder ?? 1),
        isPublished: input.isPublished ?? cur.isPublished !== false,
        totalModules: Number(cur.totalModules ?? 0),
        totalLessons: Number(cur.totalLessons ?? 0),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        title: input.title.trim().slice(0, 180),
        description: (input.description ?? '').trim().slice(0, 1200),
        thumbnailUrl: (input.thumbnailUrl ?? '').trim().slice(0, 500),
        badge: (input.badge ?? '').trim().slice(0, 40),
        sortOrder: Number(input.sortOrder ?? 1),
        isPublished: input.isPublished !== false,
        totalModules: 0,
        totalLessons: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return await fetchAdminCoursesAndModules();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `courses/${courseId}`);
  }
}

export async function deleteAdminCourse(
  courseId: string
): Promise<{ courses: AdminCourse[]; modules: AdminModule[] }> {
  try {
    const modsSnap = await getDocs(query(collection(db, 'courses', courseId, 'modules'), limit(100)));
    const batch = writeBatch(db);
    for (const mDoc of modsSnap.docs) {
      const lessonsSnap = await getDocs(
        query(collection(db, 'courses', courseId, 'modules', mDoc.id, 'lessons'), limit(200))
      );
      lessonsSnap.forEach((lDoc) => batch.delete(lDoc.ref));
      batch.delete(mDoc.ref);
    }
    batch.delete(doc(db, 'courses', courseId));
    await batch.commit();
    return await fetchAdminCoursesAndModules();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `courses/${courseId}`);
  }
}

export async function saveAdminModule(input: {
  id?: string;
  courseId: string;
  title: string;
  description?: string;
  sortOrder?: number;
  isPublished?: boolean;
}): Promise<{ courses: AdminCourse[]; modules: AdminModule[] }> {
  const modId = input.id || makeSafeId('mod');
  const ref = doc(db, 'courses', input.courseId, 'modules', modId);
  try {
    const snap = input.id ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      const cur = snap.data();
      await updateDoc(ref, {
        title: (input.title ?? cur.title).trim().slice(0, 180),
        description: (input.description ?? cur.description ?? '').trim().slice(0, 1000),
        sortOrder: Number(input.sortOrder ?? cur.sortOrder ?? 1),
        isPublished: input.isPublished ?? cur.isPublished !== false,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        courseId: input.courseId,
        title: input.title.trim().slice(0, 180),
        description: (input.description ?? '').trim().slice(0, 1000),
        sortOrder: Number(input.sortOrder ?? 1),
        isPublished: input.isPublished !== false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await syncCourseCounts(input.courseId);
    return await fetchAdminCoursesAndModules();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `courses/${input.courseId}/modules/${modId}`
    );
  }
}

export async function deleteAdminModule(
  courseId: string,
  moduleId: string
): Promise<{ courses: AdminCourse[]; modules: AdminModule[] }> {
  try {
    const lessonsSnap = await getDocs(
      query(collection(db, 'courses', courseId, 'modules', moduleId, 'lessons'), limit(200))
    );
    const batch = writeBatch(db);
    lessonsSnap.forEach((lDoc) => batch.delete(lDoc.ref));
    batch.delete(doc(db, 'courses', courseId, 'modules', moduleId));
    await batch.commit();
    await syncCourseCounts(courseId);
    return await fetchAdminCoursesAndModules();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `courses/${courseId}/modules/${moduleId}`);
  }
}

export async function saveAdminLesson(input: {
  id?: string;
  courseId: string;
  moduleId: string;
  title: string;
  description?: string;
  youtubeUrl?: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  sortOrder?: number;
  isPublished?: boolean;
}): Promise<{ courses: AdminCourse[]; modules: AdminModule[] }> {
  const lessonId = input.id || makeSafeId('les');
  const ref = doc(db, 'courses', input.courseId, 'modules', input.moduleId, 'lessons', lessonId);

  try {
    const snap = input.id ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      const cur = snap.data();
      let youtubeVideoId = String(cur.youtubeVideoId ?? '');
      let youtubeUrl = String(cur.youtubeUrl ?? '');
      if (input.youtubeUrl !== undefined) {
        const parsed = parseVideoSourceClient(input.youtubeUrl);
        if (!parsed) {
          throw new Error('Please enter a valid YouTube or Google Drive video link.');
        }
        youtubeVideoId = parsed.kind === 'gdrive' ? `gdrive:${parsed.id}` : parsed.id;
        youtubeUrl = canonicalVideoUrl(input.youtubeUrl, parsed.id, parsed.kind);
      }
      await updateDoc(ref, {
        title: (input.title ?? cur.title).trim().slice(0, 200),
        description: (input.description ?? cur.description ?? '').trim().slice(0, 1500),
        youtubeUrl,
        youtubeVideoId,
        thumbnailUrl: (input.thumbnailUrl ?? cur.thumbnailUrl ?? '').trim().slice(0, 500),
        durationSeconds: Math.max(0, Math.round(input.durationSeconds ?? cur.durationSeconds ?? 0)),
        sortOrder: Number(input.sortOrder ?? cur.sortOrder ?? 1),
        isPublished: input.isPublished ?? cur.isPublished !== false,
        updatedAt: serverTimestamp(),
      });
    } else {
      const parsed = parseVideoSourceClient(input.youtubeUrl || '');
      if (!parsed) {
        throw new Error('Please enter a valid YouTube or Google Drive video link.');
      }
      const existingSnap = await getDocs(
        query(collection(db, 'courses', input.courseId, 'modules', input.moduleId, 'lessons'), limit(200))
      );
      const videoId = parsed.kind === 'gdrive' ? `gdrive:${parsed.id}` : parsed.id;
      const cleanUrl = canonicalVideoUrl(input.youtubeUrl || '', parsed.id, parsed.kind);
      await setDoc(ref, {
        courseId: input.courseId,
        moduleId: input.moduleId,
        title: input.title.trim().slice(0, 200),
        description: (input.description ?? '').trim().slice(0, 1500),
        youtubeUrl: cleanUrl,
        youtubeVideoId: videoId,
        thumbnailUrl: (input.thumbnailUrl ?? '').trim().slice(0, 500),
        durationSeconds: Math.max(0, Math.round(input.durationSeconds ?? 0)),
        sortOrder: Number(input.sortOrder ?? existingSnap.size + 1),
        isPublished: input.isPublished !== false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await syncCourseCounts(input.courseId);
    return await fetchAdminCoursesAndModules();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `courses/${input.courseId}/modules/${input.moduleId}/lessons/${lessonId}`
    );
  }
}

export async function deleteAdminLesson(
  courseId: string,
  moduleId: string,
  lessonId: string
): Promise<{ courses: AdminCourse[]; modules: AdminModule[] }> {
  try {
    await deleteDoc(doc(db, 'courses', courseId, 'modules', moduleId, 'lessons', lessonId));
    await syncCourseCounts(courseId);
    return await fetchAdminCoursesAndModules();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `courses/${courseId}/modules/${moduleId}/lessons/${lessonId}`
    );
  }
}

export async function reorderAdminLesson(
  courseId: string,
  moduleId: string,
  lessonId: string,
  direction: 'up' | 'down'
): Promise<{ courses: AdminCourse[]; modules: AdminModule[] }> {
  const snap = await getDocs(
    query(collection(db, 'courses', courseId, 'modules', moduleId, 'lessons'), limit(200))
  );
  const sorted = snap.docs
    .map((d) => ({ id: d.id, ref: d.ref, sortOrder: Number(d.data().sortOrder ?? 1) }))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const idx = sorted.findIndex((item) => item.id === lessonId);
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) {
    return await fetchAdminCoursesAndModules();
  }

  const batch = writeBatch(db);
  const temp = sorted[idx];
  sorted[idx] = sorted[swapIdx];
  sorted[swapIdx] = temp;
  sorted.forEach((item, i) => {
    batch.update(item.ref, { sortOrder: i + 1, updatedAt: serverTimestamp() });
  });
  await batch.commit();
  return await fetchAdminCoursesAndModules();
}

// ============================================================
// Admin Quick Links & Notices
// ============================================================

export async function saveAdminQuickLink(input: {
  id?: string;
  title?: string;
  description?: string;
  url?: string;
  imageUrl?: string;
  badge?: string;
  sortOrder?: number;
  isPublished?: boolean;
}): Promise<QuickLinkItem[]> {
  const id = input.id || makeSafeId('ql');
  const ref = doc(db, 'quickLinks', id);
  try {
    const snap = input.id ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      const cur = snap.data();
      await updateDoc(ref, {
        title: (input.title ?? cur.title).trim().slice(0, 140),
        description: (input.description ?? cur.description ?? '').trim().slice(0, 500),
        url: (input.url ?? cur.url).trim().slice(0, 600),
        imageUrl: (input.imageUrl ?? cur.imageUrl ?? '').trim().slice(0, 500),
        badge: (input.badge ?? cur.badge ?? '').trim().slice(0, 40),
        sortOrder: Number(input.sortOrder ?? cur.sortOrder ?? 1),
        isPublished: input.isPublished ?? cur.isPublished !== false,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        title: (input.title ?? '').trim().slice(0, 140),
        description: (input.description ?? '').trim().slice(0, 500),
        url: (input.url ?? '').trim().slice(0, 600),
        imageUrl: (input.imageUrl ?? '').trim().slice(0, 500),
        badge: (input.badge ?? '').trim().slice(0, 40),
        sortOrder: Number(input.sortOrder ?? 1),
        isPublished: input.isPublished !== false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return await fetchQuickLinks(true);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `quickLinks/${id}`);
  }
}

export async function deleteAdminQuickLink(id: string): Promise<QuickLinkItem[]> {
  try {
    await deleteDoc(doc(db, 'quickLinks', id));
    return await fetchQuickLinks(true);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `quickLinks/${id}`);
  }
}

export async function fetchAdminNotices(): Promise<NoticeItem[]> {
  try {
    const snap = await getDocs(query(collection(db, 'notices'), limit(100)));
    return snap.docs
      .map((d) => mapNoticeDoc(d.id, d.data()))
      .sort((a, b) => {
        if (a.isImportant !== b.isImportant) return a.isImportant ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'notices');
  }
}

export async function saveAdminNotice(input: {
  id?: string;
  title: string;
  message: string;
  isImportant: boolean;
}): Promise<NoticeItem[]> {
  const id = input.id || makeSafeId('notice');
  const ref = doc(db, 'notices', id);
  try {
    const snap = input.id ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      await updateDoc(ref, {
        title: input.title.trim().slice(0, 160),
        message: input.message.trim().slice(0, 2000),
        isImportant: Boolean(input.isImportant),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        title: input.title.trim().slice(0, 160),
        message: input.message.trim().slice(0, 2000),
        isImportant: Boolean(input.isImportant),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return await fetchAdminNotices();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `notices/${id}`);
  }
}

export async function deleteAdminNotice(id: string): Promise<NoticeItem[]> {
  try {
    await deleteDoc(doc(db, 'notices', id));
    return await fetchAdminNotices();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `notices/${id}`);
  }
}

// ============================================================
// Admin Student Management (includes Add Student via Secondary Auth)
// ============================================================

export async function createAdminStudentAccount(input: {
  name: string;
  email: string;
  mobile: string;
  password: string;
  planTier: PlanTier;
  isApproved: boolean;
  assignedCourseIds: string[];
}): Promise<StudentProfile> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const mobile = input.mobile.trim();

  if (name.length < 2) throw new Error('Student name must be at least 2 characters.');
  if (!email.includes('@')) throw new Error('Please enter a valid email address.');
  if (!/^[0-9+\-\s()]{7,20}$/.test(mobile)) {
    throw new Error('Please enter a valid mobile number.');
  }
  if (input.password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const secondaryAuth = getSecondaryAuth();
  const cred = await createUserWithEmailAndPassword(secondaryAuth, email, input.password);
  const newUid = cred.user.uid;
  try {
    await updateProfile(cred.user, { displayName: name });
  } catch {
    // Non-fatal
  }
  try {
    await signOut(secondaryAuth);
  } catch {
    // Keep secondary auth clean
  }

  try {
    await setDoc(doc(db, 'users', newUid), {
      ownerId: newUid,
      name: name.slice(0, 100),
      email,
      mobile: mobile.slice(0, 20),
      approvalStatus: input.isApproved ? 'approved' : 'pending',
      planTier: input.planTier,
      isActive: true,
      termsAccepted: true,
      termsAcceptedAt: serverTimestamp(),
      assignedCourseIds: input.assignedCourseIds,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
    });
    return {
      id: newUid,
      name,
      email,
      mobile,
      approvalStatus: input.isApproved ? 'approved' : 'pending',
      planTier: input.planTier,
      isActive: true,
      termsAccepted: true,
      termsAcceptedAt: new Date().toISOString(),
      assignedCourseIds: input.assignedCourseIds,
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${newUid}`);
  }
}

export async function fetchAdminStudents(
  search = '',
  statusFilter = 'all'
): Promise<AdminStudentRow[]> {
  const [{ courses, modules }, usersSnap] = await Promise.all([
    fetchAdminCoursesAndModules(),
    getDocs(query(collection(db, 'users'), limit(500))),
  ]);

  const courseTitleMap = new Map(courses.map((c) => [c.id, c.title]));
  const publishedLessonCountByCourse = new Map<string, number>();
  const lessonTitleMap = new Map<string, string>();
  const lessonPublishedSet = new Set<string>();
  let totalAllPublishedLessons = 0;

  for (const mod of modules) {
    if (!mod.isPublished) continue;
    for (const les of mod.lessons) {
      if (!les.isPublished) continue;
      totalAllPublishedLessons += 1;
      lessonPublishedSet.add(les.id);
      lessonTitleMap.set(les.id, les.title);
      if (mod.courseId) {
        publishedLessonCountByCourse.set(
          mod.courseId,
          (publishedLessonCountByCourse.get(mod.courseId) ?? 0) + 1
        );
      }
    }
  }

  const rows: AdminStudentRow[] = [];
  for (const uDoc of usersSnap.docs) {
    const profile = mapStudentDoc(uDoc.id, uDoc.data());
    const assignedCourseIds = profile.assignedCourseIds ?? [];
    const assignedCourseTitles = assignedCourseIds
      .map((cid) => courseTitleMap.get(cid))
      .filter((t): t is string => Boolean(t));

    const pSnap = await getDocs(query(collection(db, 'users', uDoc.id, 'progress'), limit(500)));
    let completedLessons = 0;
    let pctSum = 0;
    let lastWatchedAt: string | null = null;
    let lastWatchedLessonTitle: string | null = null;

    pSnap.forEach((pd) => {
      if (!lessonPublishedSet.has(pd.id)) return;
      const d = pd.data();
      if (d.isCompleted) completedLessons += 1;
      pctSum += Math.min(100, Math.max(0, Number(d.watchedPercentage ?? 0)));
      const updated = toIso(d.updatedAt);
      if (updated && (!lastWatchedAt || updated > lastWatchedAt)) {
        lastWatchedAt = updated;
        lastWatchedLessonTitle = lessonTitleMap.get(pd.id) ?? null;
      }
    });

    const enrolledTotal = assignedCourseIds.reduce(
      (sum, cid) => sum + (publishedLessonCountByCourse.get(cid) ?? 0),
      0
    );
    const effectiveTotal = assignedCourseIds.length > 0 ? enrolledTotal : totalAllPublishedLessons;
    const overallProgressPercentage =
      effectiveTotal > 0 ? roundOne(Math.min(100, pctSum / effectiveTotal)) : 0;

    rows.push({
      ...profile,
      completedLessons,
      totalLessons: effectiveTotal,
      pendingLessons: Math.max(0, effectiveTotal - completedLessons),
      overallProgressPercentage,
      lastWatchedLessonTitle,
      lastWatchedAt,
      hasOpenResetRequest: false,
      assignedCourseIds,
      assignedCourseTitles,
    });
  }

  const q = search.trim().toLowerCase();
  return rows
    .filter((s) => {
      if (q) {
        const hit =
          s.name.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q) ||
          s.mobile.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (statusFilter === 'pending' || statusFilter === 'approved' || statusFilter === 'rejected') {
        return s.approvalStatus === statusFilter;
      }
      if (statusFilter === 'active') return s.isActive;
      if (statusFilter === 'inactive') return !s.isActive;
      if (statusFilter === 'basic' || statusFilter === 'premium') return s.planTier === statusFilter;
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function fetchAdminOverview(): Promise<{
  stats: AdminStats;
  academy: AcademyInfo;
  courses: AdminCourse[];
  modules: AdminModule[];
  notices: NoticeItem[];
  quickLinks: QuickLinkItem[];
}> {
  const [academy, { courses, modules }, notices, quickLinks, students] = await Promise.all([
    fetchAcademyInfo(),
    fetchAdminCoursesAndModules(),
    fetchAdminNotices(),
    fetchQuickLinks(true),
    fetchAdminStudents(),
  ]);

  const approvedList = students.filter((s) => s.approvalStatus === 'approved');
  const avgProgress =
    approvedList.length > 0
      ? roundOne(
          approvedList.reduce((sum, s) => sum + s.overallProgressPercentage, 0) /
            approvedList.length
        )
      : 0;

  let publishedLessons = 0;
  let totalLessons = 0;
  modules.forEach((m) => {
    totalLessons += m.lessons.length;
    if (m.isPublished) {
      publishedLessons += m.lessons.filter((l) => l.isPublished).length;
    }
  });

  const stats: AdminStats = {
    totalStudents: students.length,
    approvedStudents: approvedList.length,
    pendingStudents: students.filter((s) => s.approvalStatus === 'pending').length,
    rejectedStudents: students.filter((s) => s.approvalStatus === 'rejected').length,
    activeStudents: students.filter((s) => s.isActive).length,
    inactiveStudents: students.filter((s) => !s.isActive).length,
    basicStudents: students.filter((s) => s.planTier === 'basic').length,
    premiumStudents: students.filter((s) => s.planTier === 'premium').length,
    totalCourses: courses.length,
    publishedCourses: courses.filter((c) => c.isPublished).length,
    totalModules: modules.length,
    publishedModules: modules.filter((m) => m.isPublished).length,
    totalLessons,
    publishedLessons,
    averageCourseProgress: avgProgress,
    totalCompletedEnrollments: approvedList.filter(
      (s) => s.totalLessons > 0 && s.completedLessons >= s.totalLessons
    ).length,
    openResetRequests: 0,
    totalNotices: notices.length,
  };

  return { stats, academy, courses, modules, notices, quickLinks };
}

export async function fetchAdminStudentDetail(studentId: string): Promise<AdminStudentDetail> {
  const [student, { courses, modules }, pSnap] = await Promise.all([
    fetchStudentProfile(studentId),
    fetchAdminCoursesAndModules(),
    getDocs(query(collection(db, 'users', studentId, 'progress'), limit(500))),
  ]);
  if (!student) throw new Error('Student not found.');

  const courseTitleMap = new Map(courses.map((c) => [c.id, c.title]));
  const assignedCourseIds = student.assignedCourseIds ?? [];
  const assignedCourseTitles = assignedCourseIds
    .map((cid) => courseTitleMap.get(cid))
    .filter((t): t is string => Boolean(t));

  const pMap = new Map<string, DocumentData>();
  pSnap.forEach((d) => pMap.set(d.id, d.data()));

  let totalLessons = 0;
  let completedLessons = 0;
  let overallPctSum = 0;
  let lastWatchedAt: string | null = null;
  let lastWatchedLessonTitle: string | null = null;

  const builtModules = modules.map((mod) => {
    let modCompleted = 0;
    let modPctSum = 0;
    let countedInMod = 0;
    const isInAssigned =
      assignedCourseIds.length === 0 ||
      Boolean(mod.courseId && assignedCourseIds.includes(mod.courseId));

    const lessons = mod.lessons.map((les) => {
      const p = pMap.get(les.id);
      const pct = p ? roundOne(Math.min(100, Math.max(0, Number(p.watchedPercentage ?? 0)))) : 0;
      const isCompleted = Boolean(p?.isCompleted);
      const lastAt = p ? toIso(p.updatedAt) : null;

      if (mod.isPublished && les.isPublished && isInAssigned) {
        totalLessons += 1;
        if (isCompleted) completedLessons += 1;
        overallPctSum += pct;
      }
      if (les.isPublished) {
        countedInMod += 1;
        if (isCompleted) modCompleted += 1;
        modPctSum += pct;
      }
      if (lastAt && (!lastWatchedAt || lastAt > lastWatchedAt)) {
        lastWatchedAt = lastAt;
        lastWatchedLessonTitle = les.title;
      }

      return {
        lessonId: les.id,
        title: les.title,
        sortOrder: les.sortOrder,
        isPublished: les.isPublished,
        durationSeconds:
          p && Number(p.videoDurationSeconds ?? 0) > 0
            ? Number(p.videoDurationSeconds)
            : les.durationSeconds,
        watchedPercentage: pct,
        lastPositionSeconds: p ? Number(p.lastPositionSeconds ?? 0) : 0,
        isCompleted,
        lastWatchedAt: lastAt,
      };
    });

    return {
      moduleId: mod.id,
      courseId: mod.courseId,
      courseTitle: mod.courseId ? courseTitleMap.get(mod.courseId) : undefined,
      moduleTitle: mod.title,
      sortOrder: mod.sortOrder,
      isPublished: mod.isPublished,
      totalLessons: countedInMod,
      completedLessons: modCompleted,
      progressPercentage: countedInMod > 0 ? roundOne(modPctSum / countedInMod) : 0,
      lessons,
    };
  });

  return {
    student,
    overallProgressPercentage: totalLessons > 0 ? roundOne(overallPctSum / totalLessons) : 0,
    completedLessons,
    totalLessons,
    pendingLessons: Math.max(0, totalLessons - completedLessons),
    lastWatchedLessonTitle,
    lastWatchedAt,
    hasOpenResetRequest: false,
    assignedCourseIds,
    assignedCourseTitles,
    modules: builtModules,
  };
}

export async function updateAdminStudentStatus(
  studentId: string,
  patch: Partial<{
    name: string;
    email: string;
    mobile: string;
    approvalStatus: ApprovalStatus;
    planTier: PlanTier;
    isActive: boolean;
    assignedCourseIds: string[];
  }>
): Promise<void> {
  const ref = doc(db, 'users', studentId);
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.name !== undefined) clean.name = patch.name.trim().slice(0, 100);
    if (patch.email !== undefined) clean.email = patch.email.trim().toLowerCase().slice(0, 160);
    if (patch.mobile !== undefined) clean.mobile = patch.mobile.trim().slice(0, 20);
    if (patch.approvalStatus !== undefined) clean.approvalStatus = patch.approvalStatus;
    if (patch.planTier !== undefined) clean.planTier = patch.planTier;
    if (patch.isActive !== undefined) clean.isActive = Boolean(patch.isActive);
    if (patch.assignedCourseIds !== undefined) {
      clean.assignedCourseIds = Array.from(new Set(patch.assignedCourseIds)).slice(0, 50);
    }
    await updateDoc(ref, clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${studentId}`);
  }
}

export async function updateAdminStudentCourses(
  studentId: string,
  courseIds: string[]
): Promise<void> {
  await updateAdminStudentStatus(studentId, { assignedCourseIds: courseIds });
}

export async function deleteAdminStudent(studentId: string): Promise<void> {
  try {
    const pSnap = await getDocs(query(collection(db, 'users', studentId, 'progress'), limit(500)));
    const batch = writeBatch(db);
    pSnap.forEach((d) => batch.delete(d.ref));
    const mSnap = await getDocs(query(collection(db, 'users', studentId, 'meta'), limit(50)));
    mSnap.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', studentId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${studentId}`);
  }
}

// ============================================================
// Admin Accounts (RBAC)
// ============================================================

export async function fetchAdminAccounts(): Promise<AdminAccountRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(50)));
    return snap.docs.map((d) => ({
      uid: d.id,
      email: String(d.data().email ?? ''),
      createdAt: toIso(d.data().createdAt) ?? new Date().toISOString(),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admins');
  }
}

export async function addAdminAccount(uid: string, email: string): Promise<AdminAccountRecord[]> {
  const cleanUid = uid.trim();
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanUid || !cleanEmail.includes('@')) {
    throw new Error('Please provide a valid User ID and email address.');
  }
  try {
    await setDoc(doc(db, 'admins', cleanUid), {
      uid: cleanUid,
      email: cleanEmail,
      createdAt: serverTimestamp(),
    });
    return await fetchAdminAccounts();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `admins/${cleanUid}`);
  }
}

export async function removeAdminAccount(uid: string): Promise<AdminAccountRecord[]> {
  try {
    await deleteDoc(doc(db, 'admins', uid));
    return await fetchAdminAccounts();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admins/${uid}`);
  }
}

export async function exportCloudBackup(): Promise<Record<string, unknown>> {
  const [academy, { courses, modules }, notices, quickLinks, students] = await Promise.all([
    fetchAcademyInfo(),
    fetchAdminCoursesAndModules(),
    fetchAdminNotices(),
    fetchQuickLinks(true),
    fetchAdminStudents(),
  ]);
  return {
    version: 2,
    storage: 'cloud-firestore',
    exportedAt: new Date().toISOString(),
    academy,
    courses,
    modules,
    notices,
    quickLinks,
    students,
  };
}
