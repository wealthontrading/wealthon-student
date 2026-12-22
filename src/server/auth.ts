import crypto from 'node:crypto';

const SCRYPT_KEY_LEN = 64;
export const STUDENT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days — stays signed in across reloads until explicit Sign Out
export const ADMIN_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days — stays signed in across reloads until explicit Sign Out
export const SESSION_COOKIE_NAME = 'wealthon_session';

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  if (!password || !expectedHash || !salt) return false;
  try {
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN);
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

export function generateSessionToken(userType: 'student' | 'admin' = 'student'): {
  rawToken: string;
  tokenHash: string;
  sessionId: string;
  expiresAt: string;
} {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const sessionId = crypto.randomUUID();
  const ttl = userType === 'admin' ? ADMIN_SESSION_TTL_MS : STUDENT_SESSION_TTL_MS;
  const expiresAt = new Date(Date.now() + ttl).toISOString();
  return { rawToken, tokenHash, sessionId, expiresAt };
}

export function parseDeviceLabel(userAgent: string | undefined): string {
  const ua = (userAgent || '').trim();
  if (!ua) return 'Unknown Device';

  let os = 'Desktop';
  if (/iphone/i.test(ua)) os = 'iPhone';
  else if (/ipad/i.test(ua)) os = 'iPad';
  else if (/android/i.test(ua)) os = 'Android';
  else if (/windows/i.test(ua)) os = 'Windows';
  else if (/mac os x|macintosh/i.test(ua)) os = 'Mac';
  else if (/linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/opr\//i.test(ua) || /opera/i.test(ua)) browser = 'Opera';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Browser';
  else if (/chrome\//i.test(ua) || /crios\//i.test(ua)) browser = 'Chrome';
  else if (/firefox\//i.test(ua) || /fxios\//i.test(ua)) browser = 'Firefox';
  else if (/safari\//i.test(ua)) browser = 'Safari';

  return `${browser} on ${os}`;
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function parseBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length >= 20 ? token : null;
}

export function parseSessionCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name !== SESSION_COOKIE_NAME) continue;
    try {
      const value = decodeURIComponent(part.slice(eqIdx + 1).trim());
      return value.length >= 20 ? value : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function buildSessionCookieHeader(rawToken: string, maxAgeSeconds: number): string {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`;
}

export function buildClearSessionCookieHeader(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isValidMobile(mobile: string): boolean {
  const digits = mobile.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}
