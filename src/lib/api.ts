// In-memory auth token holder (never persisted to localStorage/sessionStorage for security)
let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: unknown;

  constructor(message: string, status: number, code?: string, data?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { json?: unknown } = {}
): Promise<T> {
  const { json, headers, ...rest } = options;
  const finalHeaders = new Headers(headers);

  if (memoryToken) {
    finalHeaders.set('Authorization', `Bearer ${memoryToken}`);
  }
  finalHeaders.set('X-Requested-With', 'WealthOnPortal');
  if (json !== undefined) {
    finalHeaders.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    cache: 'no-store',
    ...rest,
    credentials: 'include',
    headers: finalHeaders,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const errObj = data && typeof data === 'object' ? (data as { error?: string; code?: string }) : {};
    throw new ApiError(
      errObj.error || `Request failed (${response.status})`,
      response.status,
      errObj.code,
      data
    );
  }

  return data as T;
}

export function sendProgressKeepalive(
  lessonId: number,
  payload: {
    currentTimeSeconds: number;
    previousTimeSeconds: number;
    durationSeconds: number;
    event: string;
  }
): void {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'WealthOnPortal',
    };
    if (memoryToken) {
      headers.Authorization = `Bearer ${memoryToken}`;
    }
    void fetch(`/api/student/lessons/${lessonId}/progress`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    // Ignore unload network errors
  }
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function parseVideoSourceClient(
  rawUrl: string
): { kind: 'youtube' | 'gdrive'; id: string } | null {
  const yt = extractYouTubeIdClient(rawUrl);
  if (yt) return { kind: 'youtube', id: yt };
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('gdrive:')) {
    const id = trimmed.slice(7).trim();
    return /^[a-zA-Z0-9_-]{15,80}$/.test(id) ? { kind: 'gdrive', id } : null;
  }
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    if (host === 'drive.google.com' || host === 'www.drive.google.com') {
      const m = u.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]{15,80})/);
      if (m) return { kind: 'gdrive', id: m[1] };
      const idParam = u.searchParams.get('id');
      if (idParam && /^[a-zA-Z0-9_-]{15,80}$/.test(idParam)) {
        return { kind: 'gdrive', id: idParam };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function extractYouTubeIdClient(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      if (u.pathname === '/watch') {
        const v = u.searchParams.get('v');
        return v && /^[a-zA-Z0-9_-]{11}$/.test(v) ? v : null;
      }
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}
