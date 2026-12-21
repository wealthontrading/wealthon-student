const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const GDRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{15,80}$/;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
]);

export interface ParsedVideoSource {
  kind: 'youtube' | 'gdrive';
  storedId: string;
  rawId: string;
  canonicalUrl: string;
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (YOUTUBE_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  let candidate: string | null = null;

  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0];
    candidate = seg ?? null;
  } else if (parsed.pathname === '/watch') {
    candidate = parsed.searchParams.get('v');
  } else {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'v')) {
      candidate = parts[1];
    }
  }

  if (candidate && YOUTUBE_ID_REGEX.test(candidate)) {
    return candidate;
  }
  return null;
}

export function extractGoogleDriveFileId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('gdrive:')) {
    const id = trimmed.slice(7).trim();
    return GDRIVE_ID_REGEX.test(id) ? id : null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'drive.google.com' && host !== 'www.drive.google.com') {
    return null;
  }

  const fileMatch = parsed.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]{15,80})/);
  if (fileMatch && GDRIVE_ID_REGEX.test(fileMatch[1])) {
    return fileMatch[1];
  }

  const idParam = parsed.searchParams.get('id');
  if (idParam && GDRIVE_ID_REGEX.test(idParam)) {
    return idParam;
  }

  return null;
}

export function parseVideoSource(rawUrl: string): ParsedVideoSource | null {
  const yt = extractYouTubeVideoId(rawUrl);
  if (yt) {
    return {
      kind: 'youtube',
      storedId: yt,
      rawId: yt,
      canonicalUrl: `https://www.youtube.com/watch?v=${yt}`,
    };
  }
  const gd = extractGoogleDriveFileId(rawUrl);
  if (gd) {
    return {
      kind: 'gdrive',
      storedId: `gdrive:${gd}`,
      rawId: gd,
      canonicalUrl: `https://drive.google.com/file/d/${gd}/view`,
    };
  }
  return null;
}

export function isSafeMediaUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('/src/assets/') || trimmed.startsWith('/uploads/thumbnails/')) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function defaultYouTubeThumbnail(videoId: string): string {
  if (!videoId || videoId.startsWith('gdrive:')) {
    return '';
  }
  return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
}
