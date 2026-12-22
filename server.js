// server.ts
import "dotenv/config";
import express from "express";
import fs2 from "node:fs";
import path2 from "node:path";
import crypto2 from "node:crypto";
import { createServer as createViteServer } from "vite";

// src/server/auth.ts
import crypto from "node:crypto";
var SCRYPT_KEY_LEN = 64;
var STUDENT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1e3;
var ADMIN_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1e3;
var SESSION_COOKIE_NAME = "wealthon_session";
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN).toString("hex");
  return { hash: derived, salt };
}
function verifyPassword(password, expectedHash, salt) {
  if (!password || !expectedHash || !salt) return false;
  try {
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN);
    const expectedBuf = Buffer.from(expectedHash, "hex");
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}
function generateSessionToken(userType = "student") {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashToken(rawToken);
  const sessionId = crypto.randomUUID();
  const ttl = userType === "admin" ? ADMIN_SESSION_TTL_MS : STUDENT_SESSION_TTL_MS;
  const expiresAt = new Date(Date.now() + ttl).toISOString();
  return { rawToken, tokenHash, sessionId, expiresAt };
}
function parseDeviceLabel(userAgent) {
  const ua = (userAgent || "").trim();
  if (!ua) return "Unknown Device";
  let os = "Desktop";
  if (/iphone/i.test(ua)) os = "iPhone";
  else if (/ipad/i.test(ua)) os = "iPad";
  else if (/android/i.test(ua)) os = "Android";
  else if (/windows/i.test(ua)) os = "Windows";
  else if (/mac os x|macintosh/i.test(ua)) os = "Mac";
  else if (/linux/i.test(ua)) os = "Linux";
  let browser = "Browser";
  if (/edg\//i.test(ua)) browser = "Edge";
  else if (/opr\//i.test(ua) || /opera/i.test(ua)) browser = "Opera";
  else if (/samsungbrowser/i.test(ua)) browser = "Samsung Browser";
  else if (/chrome\//i.test(ua) || /crios\//i.test(ua)) browser = "Chrome";
  else if (/firefox\//i.test(ua) || /fxios\//i.test(ua)) browser = "Firefox";
  else if (/safari\//i.test(ua)) browser = "Safari";
  return `${browser} on ${os}`;
}
function hashToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}
function parseBearerToken(authHeader) {
  if (!authHeader || typeof authHeader !== "string") return null;
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  return token.length >= 20 ? token : null;
}
function parseSessionCookie(cookieHeader) {
  if (!cookieHeader || typeof cookieHeader !== "string") return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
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
function buildSessionCookieHeader(rawToken, maxAgeSeconds) {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`;
}
function buildClearSessionCookieHeader() {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;
}
function isValidEmail(email) {
  const trimmed = email.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}
function isValidMobile(mobile) {
  const digits = mobile.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

// src/server/db.ts
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
var DATA_DIR = path.resolve(process.cwd(), "data");
var DB_PATH = path.join(DATA_DIR, "wealthon.sqlite");
var UPLOADS_DIR = path.resolve(process.cwd(), "uploads", "thumbnails");
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
var db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA journal_mode = WAL;");
function checkpointDatabase() {
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {
  }
}
function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      mobile TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
      plan_tier TEXT NOT NULL DEFAULT 'basic' CHECK (plan_tier IN ('basic', 'premium')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_type TEXT NOT NULL CHECK (user_type IN ('student', 'admin')),
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS modules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 1,
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lessons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      youtube_url TEXT NOT NULL,
      youtube_video_id TEXT NOT NULL,
      thumbnail_url TEXT NOT NULL DEFAULT '',
      duration_seconds INTEGER NOT NULL DEFAULT 600,
      sort_order INTEGER NOT NULL DEFAULT 1,
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lesson_progress (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      last_position_seconds REAL NOT NULL DEFAULT 0,
      max_watched_seconds REAL NOT NULL DEFAULT 0,
      watched_seconds_total REAL NOT NULL DEFAULT 0,
      video_duration_seconds REAL NOT NULL DEFAULT 0,
      watched_percentage REAL NOT NULL DEFAULT 0,
      is_completed INTEGER NOT NULL DEFAULT 0,
      last_watched_at TEXT,
      PRIMARY KEY (student_id, lesson_id)
    );

    CREATE TABLE IF NOT EXISTS watch_segments (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      segment_index INTEGER NOT NULL,
      PRIMARY KEY (student_id, lesson_id, segment_index)
    );

    CREATE TABLE IF NOT EXISTS password_reset_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      requested_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS academy_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_important INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notice_reads (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      notice_id INTEGER NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
      read_at TEXT NOT NULL,
      PRIMARY KEY (student_id, notice_id)
    );

    CREATE INDEX IF NOT EXISTS idx_lessons_module ON lessons(module_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_progress_student ON lesson_progress(student_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_type, user_id);
    CREATE INDEX IF NOT EXISTS idx_notice_reads_student ON notice_reads(student_id);
  `);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const studentCols = db.prepare("PRAGMA table_info(students)").all();
  if (!studentCols.some((c) => c.name === "plan_tier")) {
    db.exec("ALTER TABLE students ADD COLUMN plan_tier TEXT NOT NULL DEFAULT 'basic'");
  }
  const sessionCols = db.prepare("PRAGMA table_info(sessions)").all();
  if (!sessionCols.some((c) => c.name === "session_id")) {
    db.exec("ALTER TABLE sessions ADD COLUMN session_id TEXT");
  }
  if (!sessionCols.some((c) => c.name === "device_label")) {
    db.exec("ALTER TABLE sessions ADD COLUMN device_label TEXT NOT NULL DEFAULT 'Web Browser'");
  }
  if (!sessionCols.some((c) => c.name === "last_seen_at")) {
    db.exec("ALTER TABLE sessions ADD COLUMN last_seen_at TEXT");
  }
  db.prepare(
    "UPDATE sessions SET session_id = lower(hex(randomblob(8))) WHERE session_id IS NULL OR session_id = ''"
  ).run();
  db.prepare(
    "UPDATE sessions SET last_seen_at = created_at WHERE last_seen_at IS NULL OR last_seen_at = ''"
  ).run();
  const noticeCountRow = db.prepare("SELECT COUNT(*) AS count FROM notices").get();
  if (noticeCountRow.count === 0) {
    db.prepare(
      "INSERT INTO notices (title, message, is_important, created_at, updated_at) VALUES (?, ?, 1, ?, ?)"
    ).run(
      "Welcome to WealthOn Trading Academy",
      "Welcome to your Algo Trading Setup student portal. For account security, each student ID can be signed in on up to 2 devices at a time. If you try to sign in on a 3rd device, you can sign out one of your active devices right from the login limit screen. Student sessions automatically sign out after 8 hours. Check this Notices page anytime for new class updates and academy announcements.",
      now,
      now
    );
  }
  const defaultSettings = {
    academyName: "WealthOn Trading Academy",
    courseName: "Algo Trading Setup",
    tagline: "Structured algo trading education built for disciplined execution.",
    supportEmail: "help.wealthon@gmail.com",
    supportPhone: "8547742160",
    courseOverview: "Step-by-step recorded video training covering market fundamentals, intraday structure, candlestick analysis, chart interfaces, option chains, and ready-made algo deployment setup.",
    announcement: "Welcome to WealthOn Trading Academy. Follow each module sequentially to complete your algo trading setup."
  };
  const insertSetting = db.prepare(
    "INSERT OR IGNORE INTO academy_settings (key, value, updated_at) VALUES (?, ?, ?)"
  );
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v, now);
  }
  db.prepare(
    "UPDATE academy_settings SET value = 'help.wealthon@gmail.com', updated_at = ? WHERE key = 'supportEmail' AND value = 'support@wealthonacademy.com'"
  ).run(now);
  db.prepare(
    "UPDATE academy_settings SET value = '8547742160', updated_at = ? WHERE key = 'supportPhone' AND (value = '+91 98765 43210' OR value = '')"
  ).run(now);
  db.prepare(
    "UPDATE academy_settings SET value = 'Algo Trading Setup', updated_at = ? WHERE key = 'courseName' AND value = 'Basic Of Stock Market And Option Trading'"
  ).run(now);
  db.prepare(
    "UPDATE academy_settings SET value = 'Welcome to WealthOn Trading Academy. Follow each module sequentially to complete your algo trading setup.', updated_at = ? WHERE key = 'announcement' AND value LIKE 'Welcome to WealthOn Trading Academy. Complete at least 90%%'"
  ).run(now);
  const envAdminId = (process.env.ADMIN_ID || "Wealthonadmin").trim();
  const envAdminPassword = (process.env.ADMIN_INITIAL_PASSWORD || "").trim();
  if (envAdminPassword.length >= 6) {
    const existing = db.prepare("SELECT id FROM admin_accounts WHERE admin_id = ?").get(envAdminId);
    const { hash, salt } = hashPassword(envAdminPassword);
    if (existing) {
      db.prepare(
        "UPDATE admin_accounts SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?"
      ).run(hash, salt, now, existing.id);
    } else {
      db.prepare("DELETE FROM admin_accounts").run();
      db.prepare(
        "INSERT INTO admin_accounts (admin_id, password_hash, password_salt, updated_at) VALUES (?, ?, ?, ?)"
      ).run(envAdminId, hash, salt, now);
    }
  }
  const importedFlag = db.prepare("SELECT value FROM academy_settings WHERE key = 'seeded_wealthon_drive_v1'").get();
  if (!importedFlag) {
    const existingModCount = db.prepare("SELECT COUNT(*) AS count FROM modules").get().count;
    if (existingModCount === 0) {
      const wealthOnCourse = [
        {
          title: "Module 01 - Basics of Stock Market (Beginner)",
          description: "Foundation classes covering stock market essentials for beginners.",
          thumb: "/src/assets/images/thumb_stock_basics_1797873707364.jpg",
          lessons: [
            {
              title: "Class 1",
              description: "Basics of Stock Market \u2014 Recorded Class 1.",
              driveId: "1PmdHdiGq_zkjIwlXJPVBmOcNeN6xg6nR",
              durationSeconds: 1800
            },
            {
              title: "Class 2",
              description: "Basics of Stock Market \u2014 Recorded Class 2.",
              driveId: "1OO3sSafVEQgvP3bTtYHC_2EtHWwHx1Ov",
              durationSeconds: 1800
            },
            {
              title: "Class 3",
              description: "Basics of Stock Market \u2014 Recorded Class 3.",
              driveId: "1E16p7FgjtnhE-7ieiHIpqm1xqP-XLDiL",
              durationSeconds: 1800
            }
          ]
        },
        {
          title: "Module 02 \u2013 Intraday Trading (Beginner)",
          description: "Core intraday trading concepts and beginner execution fundamentals.",
          thumb: "/src/assets/images/thumb_live_strategies_1797873711252.jpg",
          lessons: [
            {
              title: "Class 1",
              description: "Intraday Trading (Beginner) \u2014 Recorded Class 1.",
              driveId: "1jMK32RWhz2BqfgBstTLfuPpFRyCN3uIR",
              durationSeconds: 1800
            }
          ]
        },
        {
          title: "Module 03 - Candlestick Basics (Beginner)",
          description: "Learn candlestick anatomy, buyer/seller psychology, and key patterns.",
          thumb: "/src/assets/images/thumb_technical_analysis_1797873708486.jpg",
          lessons: [
            {
              title: "Class 1",
              description: "Candlestick Basics (Beginner) \u2014 Recorded Class 1.",
              driveId: "1Mn5Msou3FpgRsjHy5vtuwQvGWb9WD8cK",
              durationSeconds: 1800
            }
          ]
        },
        {
          title: "Module 4 \u2013 Understanding the Trading Chart Interface",
          description: "Navigate trading charts, timeframes, tools, and workspace layouts confidently.",
          thumb: "/src/assets/images/thumb_technical_analysis_1797873708486.jpg",
          lessons: [
            {
              title: "Class 1",
              description: "Understanding the Trading Chart Interface \u2014 Recorded Class 1.",
              driveId: "1kg104GyZehtt23G9vMmMqKJ-PSfU9A6N",
              durationSeconds: 1800
            }
          ]
        },
        {
          title: "Module 5 \u2013 Understanding the Option Chain (Beginner Level)",
          description: "Read calls, puts, strikes, moneyness, and option chain structure.",
          thumb: "/src/assets/images/thumb_options_chain_1797873709283.jpg",
          lessons: [
            {
              title: "Class 1",
              description: "Understanding the Option Chain (Beginner Level) \u2014 Recorded Class 1.",
              driveId: "1siDxwVeqANUdhCsG110M2axKkckjzvsd",
              durationSeconds: 1800
            }
          ]
        },
        {
          title: "Module 6 \u2013 Ready-Made Algo Deployment Guidance (Important)",
          description: "Step-by-step guidance for deploying the ready-made algorithmic setup safely.",
          thumb: "/src/assets/images/thumb_greeks_risk_1797873708256.jpg",
          lessons: [
            {
              title: "Algo Deploy Guidance Video 1",
              description: "Ready-Made Algo Deployment Guidance \u2014 Video 1.",
              driveId: "1XlU3_wsMn-V9ZFkGawBM0GcIzLxkEVNj",
              durationSeconds: 1200
            }
          ]
        }
      ];
      const insertMod = db.prepare(
        "INSERT INTO modules (title, description, sort_order, is_published, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)"
      );
      const insertLesson = db.prepare(
        `INSERT INTO lessons
        (module_id, title, description, youtube_url, youtube_video_id, thumbnail_url, duration_seconds, sort_order, is_published, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      );
      wealthOnCourse.forEach((mod, mIdx) => {
        const modRes = insertMod.run(mod.title, mod.description, mIdx + 1, now, now);
        const moduleId = Number(modRes.lastInsertRowid);
        mod.lessons.forEach((lesson, lIdx) => {
          insertLesson.run(
            moduleId,
            lesson.title,
            lesson.description,
            `https://drive.google.com/file/d/${lesson.driveId}/view`,
            `gdrive:${lesson.driveId}`,
            mod.thumb,
            lesson.durationSeconds,
            lIdx + 1,
            now,
            now
          );
        });
      });
      db.prepare(
        "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('seeded_wealthon_drive_v1', '1', ?)"
      ).run(now);
      db.prepare(
        "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('cleared_initial_demo_v1', '1', ?)"
      ).run(now);
    }
  }
  const clearedDurFlag = db.prepare("SELECT value FROM academy_settings WHERE key = 'cleared_drive_fake_dur_v1'").get();
  if (!clearedDurFlag) {
    db.prepare(
      "UPDATE lessons SET duration_seconds = 0 WHERE youtube_video_id LIKE 'gdrive:%' AND duration_seconds IN (1800, 1200)"
    ).run();
    db.prepare(
      "UPDATE lesson_progress SET video_duration_seconds = 0 WHERE lesson_id IN (SELECT id FROM lessons WHERE youtube_video_id LIKE 'gdrive:%')"
    ).run();
    db.prepare(
      "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('cleared_drive_fake_dur_v1', '1', ?)"
    ).run(now);
  }
  const thumbsFlag = db.prepare("SELECT value FROM academy_settings WHERE key = 'assigned_custom_thumbs_v1'").get();
  if (!thumbsFlag) {
    const thumbMap = {
      "gdrive:1PmdHdiGq_zkjIwlXJPVBmOcNeN6xg6nR": "/assets/aistudio/thumbnails/m1_class1.jpg",
      "gdrive:1OO3sSafVEQgvP3bTtYHC_2EtHWwHx1Ov": "/assets/aistudio/thumbnails/m1_class2.jpg",
      "gdrive:1E16p7FgjtnhE-7ieiHIpqm1xqP-XLDiL": "/assets/aistudio/thumbnails/m1_class3.jpg",
      "gdrive:1jMK32RWhz2BqfgBstTLfuPpFRyCN3uIR": "/assets/aistudio/thumbnails/m2_class1.jpg",
      "gdrive:1Mn5Msou3FpgRsjHy5vtuwQvGWb9WD8cK": "/assets/aistudio/thumbnails/m3_class1.jpg",
      "gdrive:1kg104GyZehtt23G9vMmMqKJ-PSfU9A6N": "/assets/aistudio/thumbnails/m4_class1.jpg",
      "gdrive:1siDxwVeqANUdhCsG110M2axKkckjzvsd": "/assets/aistudio/thumbnails/m5_class1.jpg",
      "gdrive:1XlU3_wsMn-V9ZFkGawBM0GcIzLxkEVNj": "/assets/aistudio/thumbnails/m6_video1.jpg"
    };
    const updateThumb = db.prepare(
      "UPDATE lessons SET thumbnail_url = ?, updated_at = ? WHERE youtube_video_id = ?"
    );
    for (const [videoId, thumbUrl] of Object.entries(thumbMap)) {
      updateThumb.run(thumbUrl, now, videoId);
    }
    db.prepare(
      "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('assigned_custom_thumbs_v1', '1', ?)"
    ).run(now);
  }
  const logoThumbsFlag = db.prepare("SELECT value FROM academy_settings WHERE key = 'assigned_logo_thumbs_v2'").get();
  if (!logoThumbsFlag) {
    const logoThumbMap = {
      "gdrive:1PmdHdiGq_zkjIwlXJPVBmOcNeN6xg6nR": "/assets/aistudio/thumbnails/v2_m1_class1.jpg",
      "gdrive:1OO3sSafVEQgvP3bTtYHC_2EtHWwHx1Ov": "/assets/aistudio/thumbnails/v2_m1_class2.jpg",
      "gdrive:1E16p7FgjtnhE-7ieiHIpqm1xqP-XLDiL": "/assets/aistudio/thumbnails/v2_m1_class3.jpg",
      "gdrive:1jMK32RWhz2BqfgBstTLfuPpFRyCN3uIR": "/assets/aistudio/thumbnails/v2_m2_class1.jpg",
      "gdrive:1Mn5Msou3FpgRsjHy5vtuwQvGWb9WD8cK": "/assets/aistudio/thumbnails/v2_m3_class1.jpg",
      "gdrive:1kg104GyZehtt23G9vMmMqKJ-PSfU9A6N": "/assets/aistudio/thumbnails/v2_m4_class1.jpg",
      "gdrive:1siDxwVeqANUdhCsG110M2axKkckjzvsd": "/assets/aistudio/thumbnails/v2_m5_class1.jpg",
      "gdrive:1XlU3_wsMn-V9ZFkGawBM0GcIzLxkEVNj": "/assets/aistudio/thumbnails/v2_m6_video1.jpg"
    };
    const updateLogoThumb = db.prepare(
      "UPDATE lessons SET thumbnail_url = ?, updated_at = ? WHERE youtube_video_id = ?"
    );
    for (const [videoId, thumbUrl] of Object.entries(logoThumbMap)) {
      updateLogoThumb.run(thumbUrl, now, videoId);
    }
    db.prepare(
      "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('assigned_logo_thumbs_v2', '1', ?)"
    ).run(now);
  }
  const m1c4Flag = db.prepare("SELECT value FROM academy_settings WHERE key = 'added_m1_class4_yt_v1'").get();
  if (!m1c4Flag) {
    const mod1 = db.prepare("SELECT id FROM modules ORDER BY sort_order ASC, id ASC LIMIT 1").get();
    const existingYt = db.prepare("SELECT id FROM lessons WHERE youtube_video_id = ?").get("fcnDmrtj6Sk");
    if (mod1 && !existingYt) {
      db.prepare(
        `INSERT INTO lessons
          (module_id, title, description, youtube_url, youtube_video_id, thumbnail_url, duration_seconds, sort_order, is_published, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(
        mod1.id,
        "Class 4",
        "Basics of Stock Market \u2014 Recorded Class 4.",
        "https://www.youtube.com/watch?v=fcnDmrtj6Sk",
        "fcnDmrtj6Sk",
        "/assets/aistudio/thumbnails/v2_m1_class4.jpg",
        0,
        4,
        now,
        now
      );
    }
    db.prepare(
      "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('added_m1_class4_yt_v1', '1', ?)"
    ).run(now);
  }
  checkpointDatabase();
}
function getAcademySettings() {
  const rows = db.prepare("SELECT key, value FROM academy_settings").all();
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    academyName: map.get("academyName") ?? "WealthOn Trading Academy",
    courseName: map.get("courseName") ?? "Algo Trading Setup",
    tagline: map.get("tagline") ?? "Structured algo trading education built for disciplined execution.",
    supportEmail: map.get("supportEmail") ?? "help.wealthon@gmail.com",
    supportPhone: map.get("supportPhone") ?? "8547742160",
    courseOverview: map.get("courseOverview") ?? "",
    announcement: map.get("announcement") ?? ""
  };
}

// src/server/youtube.ts
var YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
var GDRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{15,80}$/;
var ALLOWED_YOUTUBE_HOSTS = /* @__PURE__ */ new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be"
]);
function extractYouTubeVideoId(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (YOUTUBE_ID_REGEX.test(trimmed)) {
    return trimmed;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }
  let candidate = null;
  if (host === "youtu.be") {
    const seg = parsed.pathname.split("/").filter(Boolean)[0];
    candidate = seg ?? null;
  } else if (parsed.pathname === "/watch") {
    candidate = parsed.searchParams.get("v");
  } else {
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length >= 2 && (parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live" || parts[0] === "v")) {
      candidate = parts[1];
    }
  }
  if (candidate && YOUTUBE_ID_REGEX.test(candidate)) {
    return candidate;
  }
  return null;
}
function extractGoogleDriveFileId(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("gdrive:")) {
    const id = trimmed.slice(7).trim();
    return GDRIVE_ID_REGEX.test(id) ? id : null;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "drive.google.com" && host !== "www.drive.google.com") {
    return null;
  }
  const fileMatch = parsed.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]{15,80})/);
  if (fileMatch && GDRIVE_ID_REGEX.test(fileMatch[1])) {
    return fileMatch[1];
  }
  const idParam = parsed.searchParams.get("id");
  if (idParam && GDRIVE_ID_REGEX.test(idParam)) {
    return idParam;
  }
  return null;
}
function parseVideoSource(rawUrl) {
  const yt = extractYouTubeVideoId(rawUrl);
  if (yt) {
    return {
      kind: "youtube",
      storedId: yt,
      rawId: yt,
      canonicalUrl: `https://www.youtube.com/watch?v=${yt}`
    };
  }
  const gd = extractGoogleDriveFileId(rawUrl);
  if (gd) {
    return {
      kind: "gdrive",
      storedId: `gdrive:${gd}`,
      rawId: gd,
      canonicalUrl: `https://drive.google.com/file/d/${gd}/view`
    };
  }
  return null;
}
function isSafeMediaUrl(url) {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/assets/") || trimmed.startsWith("/src/assets/") || trimmed.startsWith("/uploads/thumbnails/")) {
    return !trimmed.includes("..");
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
function defaultYouTubeThumbnail(videoId) {
  if (!videoId || videoId.startsWith("gdrive:")) {
    return "";
  }
  return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
}

// src/server/progress.ts
function mapStudentProfile(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    mobile: row.mobile,
    approvalStatus: row.approval_status,
    planTier: row.plan_tier === "premium" ? "premium" : "basic",
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at
  };
}
function roundOneDecimal(value) {
  return Math.round(value * 10) / 10;
}
function buildStudentDashboard(studentId) {
  const studentRow = db.prepare(
    "SELECT id, name, email, mobile, approval_status, plan_tier, is_active, created_at, last_login_at FROM students WHERE id = ?"
  ).get(studentId);
  if (!studentRow) return null;
  const moduleRows = db.prepare(
    "SELECT id, title, description, sort_order, is_published, created_at, updated_at FROM modules WHERE is_published = 1 ORDER BY sort_order ASC, id ASC"
  ).all();
  const lessonRows = db.prepare(
    `SELECT l.id, l.module_id, l.title, l.description, l.youtube_url, l.youtube_video_id,
              l.thumbnail_url, l.duration_seconds, l.sort_order, l.is_published, l.created_at, l.updated_at
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id
       WHERE m.is_published = 1 AND l.is_published = 1
       ORDER BY l.sort_order ASC, l.id ASC`
  ).all();
  const progressRows = db.prepare(
    `SELECT student_id, lesson_id, last_position_seconds, max_watched_seconds,
              watched_seconds_total, video_duration_seconds, watched_percentage,
              is_completed, last_watched_at
       FROM lesson_progress WHERE student_id = ?`
  ).all(studentId);
  const progressByLesson = new Map(progressRows.map((p) => [p.lesson_id, p]));
  const lessonsByModule = /* @__PURE__ */ new Map();
  for (const lesson of lessonRows) {
    const arr = lessonsByModule.get(lesson.module_id) ?? [];
    arr.push(lesson);
    lessonsByModule.set(lesson.module_id, arr);
  }
  let totalLessons = 0;
  let completedLessons = 0;
  let totalLessonPctSum = 0;
  let lastWatched = null;
  let firstIncompleteLessonId = null;
  let firstLessonId = null;
  const modules = moduleRows.map((mod) => {
    const mLessons = lessonsByModule.get(mod.id) ?? [];
    let modCompleted = 0;
    let modPctSum = 0;
    const lessons = mLessons.map((lesson) => {
      const p = progressByLesson.get(lesson.id);
      const effectiveDuration = p && p.video_duration_seconds > 0 ? p.video_duration_seconds : lesson.duration_seconds;
      const progress = {
        lessonId: lesson.id,
        lastPositionSeconds: p ? p.last_position_seconds : 0,
        watchedSecondsTotal: p ? p.watched_seconds_total : 0,
        videoDurationSeconds: effectiveDuration,
        watchedPercentage: p ? roundOneDecimal(Math.min(100, Math.max(0, p.watched_percentage))) : 0,
        isCompleted: p ? p.is_completed === 1 : false,
        lastWatchedAt: p ? p.last_watched_at : null
      };
      if (firstLessonId === null) firstLessonId = lesson.id;
      if (firstIncompleteLessonId === null && !progress.isCompleted) {
        firstIncompleteLessonId = lesson.id;
      }
      if (progress.isCompleted) modCompleted += 1;
      modPctSum += progress.watchedPercentage;
      totalLessonPctSum += progress.watchedPercentage;
      totalLessons += 1;
      if (progress.isCompleted) completedLessons += 1;
      if (progress.lastWatchedAt) {
        if (!lastWatched || progress.lastWatchedAt > lastWatched.lastWatchedAt) {
          lastWatched = {
            lessonId: lesson.id,
            lessonTitle: lesson.title,
            moduleId: mod.id,
            moduleTitle: mod.title,
            thumbnailUrl: lesson.thumbnail_url || defaultYouTubeThumbnail(lesson.youtube_video_id),
            watchedPercentage: progress.watchedPercentage,
            lastPositionSeconds: progress.lastPositionSeconds,
            durationSeconds: effectiveDuration,
            lastWatchedAt: progress.lastWatchedAt
          };
        }
      }
      return {
        id: lesson.id,
        moduleId: lesson.module_id,
        title: lesson.title,
        description: lesson.description,
        youtubeUrl: "",
        youtubeVideoId: lesson.youtube_video_id,
        thumbnailUrl: lesson.thumbnail_url || defaultYouTubeThumbnail(lesson.youtube_video_id),
        durationSeconds: effectiveDuration,
        sortOrder: lesson.sort_order,
        isPublished: lesson.is_published === 1,
        progress
      };
    });
    const modPct = mLessons.length > 0 ? roundOneDecimal(modPctSum / mLessons.length) : 0;
    return {
      id: mod.id,
      title: mod.title,
      description: mod.description,
      sortOrder: mod.sort_order,
      isPublished: mod.is_published === 1,
      totalLessons: mLessons.length,
      completedLessons: modCompleted,
      progressPercentage: modPct,
      lessons
    };
  });
  const lastWatchedLesson = lastWatched;
  const overallPct = totalLessons > 0 ? roundOneDecimal(totalLessonPctSum / totalLessons) : 0;
  const academy = getAcademySettings();
  const unreadNoticeRow = db.prepare(
    `SELECT COUNT(*) AS count
       FROM notices n
       LEFT JOIN notice_reads nr ON nr.notice_id = n.id AND nr.student_id = ?
       WHERE nr.notice_id IS NULL`
  ).get(studentId);
  return {
    courseName: academy.courseName,
    totalModules: modules.length,
    totalLessons,
    completedLessons,
    pendingLessons: Math.max(0, totalLessons - completedLessons),
    overallProgressPercentage: overallPct,
    courseCompleted: totalLessons > 0 && completedLessons === totalLessons,
    unreadNoticeCount: unreadNoticeRow.count,
    lastWatchedLesson,
    continueLessonId: lastWatchedLesson?.lessonId ?? firstIncompleteLessonId ?? firstLessonId,
    modules,
    student: mapStudentProfile(studentRow),
    academy
  };
}
function getAdminModules() {
  const moduleRows = db.prepare(
    "SELECT id, title, description, sort_order, is_published, created_at, updated_at FROM modules ORDER BY sort_order ASC, id ASC"
  ).all();
  const lessonRows = db.prepare(
    `SELECT id, module_id, title, description, youtube_url, youtube_video_id, thumbnail_url,
              duration_seconds, sort_order, is_published, created_at, updated_at
       FROM lessons ORDER BY sort_order ASC, id ASC`
  ).all();
  const byMod = /* @__PURE__ */ new Map();
  for (const l of lessonRows) {
    const arr = byMod.get(l.module_id) ?? [];
    arr.push({
      id: l.id,
      moduleId: l.module_id,
      title: l.title,
      description: l.description,
      youtubeUrl: l.youtube_url,
      youtubeVideoId: l.youtube_video_id,
      thumbnailUrl: l.thumbnail_url || defaultYouTubeThumbnail(l.youtube_video_id),
      durationSeconds: l.duration_seconds,
      sortOrder: l.sort_order,
      isPublished: l.is_published === 1,
      createdAt: l.created_at,
      updatedAt: l.updated_at
    });
    byMod.set(l.module_id, arr);
  }
  return moduleRows.map((m) => ({
    id: m.id,
    title: m.title,
    description: m.description,
    sortOrder: m.sort_order,
    isPublished: m.is_published === 1,
    createdAt: m.created_at,
    updatedAt: m.updated_at,
    lessons: byMod.get(m.id) ?? []
  }));
}
function getAdminStudentsList(search, statusFilter) {
  const conditions = [];
  const params = [];
  if (search && search.trim()) {
    const q = `%${search.trim().toLowerCase()}%`;
    conditions.push("(LOWER(name) LIKE ? OR LOWER(email) LIKE ? OR LOWER(mobile) LIKE ?)");
    params.push(q, q, q);
  }
  if (statusFilter === "pending" || statusFilter === "approved" || statusFilter === "rejected") {
    conditions.push("approval_status = ?");
    params.push(statusFilter);
  } else if (statusFilter === "active") {
    conditions.push("is_active = 1");
  } else if (statusFilter === "inactive") {
    conditions.push("is_active = 0");
  } else if (statusFilter === "basic" || statusFilter === "premium") {
    conditions.push("plan_tier = ?");
    params.push(statusFilter);
  }
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const rows = db.prepare(
    `SELECT id, name, email, mobile, approval_status, plan_tier, is_active, created_at, last_login_at
       FROM students ${whereClause}
       ORDER BY created_at DESC, id DESC`
  ).all(...params);
  const publishedLessonCountRow = db.prepare(
    `SELECT COUNT(*) AS count
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id
       WHERE m.is_published = 1 AND l.is_published = 1`
  ).get();
  const totalLessons = publishedLessonCountRow.count;
  const openResets = db.prepare("SELECT DISTINCT student_id FROM password_reset_requests WHERE status = 'open'").all();
  const openResetSet = new Set(openResets.map((r) => r.student_id));
  const progressStmt = db.prepare(
    `SELECT lp.watched_percentage, lp.is_completed, lp.last_watched_at, l.title AS lesson_title
     FROM lesson_progress lp
     INNER JOIN lessons l ON l.id = lp.lesson_id
     INNER JOIN modules m ON m.id = l.module_id
     WHERE lp.student_id = ? AND m.is_published = 1 AND l.is_published = 1`
  );
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const activeDeviceRows = db.prepare(
    "SELECT user_id, COUNT(*) AS count FROM sessions WHERE user_type = 'student' AND expires_at > ? GROUP BY user_id"
  ).all(nowIso);
  const activeDevicesMap = new Map(activeDeviceRows.map((r) => [r.user_id, r.count]));
  return rows.map((row) => {
    const pRows = progressStmt.all(row.id);
    let completed = 0;
    let pctSum = 0;
    let lastWatchedAt = null;
    let lastWatchedLessonTitle = null;
    for (const p of pRows) {
      if (p.is_completed === 1) completed += 1;
      pctSum += Math.min(100, Math.max(0, p.watched_percentage));
      if (p.last_watched_at && (!lastWatchedAt || p.last_watched_at > lastWatchedAt)) {
        lastWatchedAt = p.last_watched_at;
        lastWatchedLessonTitle = p.lesson_title;
      }
    }
    const overallPct = totalLessons > 0 ? roundOneDecimal(pctSum / totalLessons) : 0;
    return {
      ...mapStudentProfile(row),
      completedLessons: completed,
      totalLessons,
      pendingLessons: Math.max(0, totalLessons - completed),
      overallProgressPercentage: overallPct,
      lastWatchedLessonTitle,
      lastWatchedAt,
      hasOpenResetRequest: openResetSet.has(row.id),
      activeDevicesCount: activeDevicesMap.get(row.id) ?? 0
    };
  });
}
function getAdminStudentDetail(studentId) {
  const row = db.prepare(
    "SELECT id, name, email, mobile, approval_status, plan_tier, is_active, created_at, last_login_at FROM students WHERE id = ?"
  ).get(studentId);
  if (!row) return null;
  const openResetRow = db.prepare("SELECT COUNT(*) AS count FROM password_reset_requests WHERE student_id = ? AND status = 'open'").get(studentId);
  const allModules = getAdminModules();
  const progressRows = db.prepare(
    `SELECT lesson_id, last_position_seconds, watched_percentage, is_completed, last_watched_at, video_duration_seconds
       FROM lesson_progress WHERE student_id = ?`
  ).all(studentId);
  const progressMap = new Map(progressRows.map((p) => [p.lesson_id, p]));
  let totalLessons = 0;
  let completedLessons = 0;
  let overallPctSum = 0;
  let lastWatchedAt = null;
  let lastWatchedLessonTitle = null;
  const modules = allModules.map((mod) => {
    let modCompleted = 0;
    let modPctSum = 0;
    let countedInMod = 0;
    const lessons = mod.lessons.map((lesson) => {
      const p = progressMap.get(lesson.id);
      const pct = p ? roundOneDecimal(Math.min(100, Math.max(0, p.watched_percentage))) : 0;
      const isCompleted = p ? p.is_completed === 1 : false;
      const lastAt = p ? p.last_watched_at : null;
      if (mod.isPublished && lesson.isPublished) {
        totalLessons += 1;
        if (isCompleted) completedLessons += 1;
        overallPctSum += pct;
      }
      if (lesson.isPublished) {
        countedInMod += 1;
        if (isCompleted) modCompleted += 1;
        modPctSum += pct;
      }
      if (lastAt && (!lastWatchedAt || lastAt > lastWatchedAt)) {
        lastWatchedAt = lastAt;
        lastWatchedLessonTitle = lesson.title;
      }
      return {
        lessonId: lesson.id,
        title: lesson.title,
        sortOrder: lesson.sortOrder,
        isPublished: lesson.isPublished,
        durationSeconds: p && p.video_duration_seconds > 0 ? p.video_duration_seconds : lesson.durationSeconds,
        watchedPercentage: pct,
        lastPositionSeconds: p ? p.last_position_seconds : 0,
        isCompleted,
        lastWatchedAt: lastAt
      };
    });
    return {
      moduleId: mod.id,
      moduleTitle: mod.title,
      sortOrder: mod.sortOrder,
      isPublished: mod.isPublished,
      totalLessons: countedInMod,
      completedLessons: modCompleted,
      progressPercentage: countedInMod > 0 ? roundOneDecimal(modPctSum / countedInMod) : 0,
      lessons
    };
  });
  return {
    student: mapStudentProfile(row),
    overallProgressPercentage: totalLessons > 0 ? roundOneDecimal(overallPctSum / totalLessons) : 0,
    completedLessons,
    totalLessons,
    pendingLessons: Math.max(0, totalLessons - completedLessons),
    lastWatchedLessonTitle,
    lastWatchedAt,
    hasOpenResetRequest: openResetRow.count > 0,
    modules
  };
}
function getAdminStats() {
  const counts = db.prepare(
    `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN approval_status = 'approved' THEN 1 ELSE 0 END) AS approved,
        SUM(CASE WHEN approval_status = 'pending' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN approval_status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
        SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END) AS inactive,
        SUM(CASE WHEN plan_tier = 'basic' THEN 1 ELSE 0 END) AS basic_count,
        SUM(CASE WHEN plan_tier = 'premium' THEN 1 ELSE 0 END) AS premium_count
       FROM students`
  ).get();
  const modCounts = db.prepare(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN is_published = 1 THEN 1 ELSE 0 END) AS published FROM modules`
  ).get();
  const lessonCounts = db.prepare(
    `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN l.is_published = 1 AND m.is_published = 1 THEN 1 ELSE 0 END) AS published
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id`
  ).get();
  const resetRow = db.prepare("SELECT COUNT(*) AS count FROM password_reset_requests WHERE status = 'open'").get();
  const approvedStudentsList = getAdminStudentsList(void 0, "approved");
  const avgProgress = approvedStudentsList.length > 0 ? roundOneDecimal(
    approvedStudentsList.reduce((acc, s) => acc + s.overallProgressPercentage, 0) / approvedStudentsList.length
  ) : 0;
  const totalCompleted = approvedStudentsList.filter(
    (s) => s.totalLessons > 0 && s.completedLessons === s.totalLessons
  ).length;
  const noticeRow = db.prepare("SELECT COUNT(*) AS count FROM notices").get();
  return {
    totalStudents: counts.total,
    approvedStudents: counts.approved ?? 0,
    pendingStudents: counts.pending ?? 0,
    rejectedStudents: counts.rejected ?? 0,
    activeStudents: counts.active ?? 0,
    inactiveStudents: counts.inactive ?? 0,
    basicStudents: counts.basic_count ?? 0,
    premiumStudents: counts.premium_count ?? 0,
    totalModules: modCounts.total,
    publishedModules: modCounts.published ?? 0,
    totalLessons: lessonCounts.total,
    publishedLessons: lessonCounts.published ?? 0,
    averageCourseProgress: avgProgress,
    totalCompletedEnrollments: totalCompleted,
    openResetRequests: resetRow.count,
    totalNotices: noticeRow.count
  };
}
function getNoticesForStudent(studentId) {
  const rows = db.prepare(
    `SELECT n.id, n.title, n.message, n.is_important, n.created_at, n.updated_at,
              CASE WHEN nr.notice_id IS NOT NULL THEN 1 ELSE 0 END AS is_read
       FROM notices n
       LEFT JOIN notice_reads nr ON nr.notice_id = n.id AND nr.student_id = ?
       ORDER BY n.is_important DESC, n.created_at DESC, n.id DESC`
  ).all(studentId);
  const notices = rows.map((r) => ({
    id: r.id,
    title: r.title,
    message: r.message,
    isImportant: r.is_important === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    isRead: r.is_read === 1
  }));
  const unreadCount = notices.filter((n) => !n.isRead).length;
  return { notices, unreadCount };
}
function getAllNoticesAdmin() {
  const rows = db.prepare(
    "SELECT id, title, message, is_important, created_at, updated_at FROM notices ORDER BY is_important DESC, created_at DESC, id DESC"
  ).all();
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    message: r.message,
    isImportant: r.is_important === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }));
}
function exportDatabaseBackup() {
  return {
    version: 1,
    exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
    data: {
      academy_settings: db.prepare("SELECT key, value, updated_at FROM academy_settings ORDER BY key ASC").all(),
      modules: db.prepare(
        "SELECT id, title, description, sort_order, is_published, created_at, updated_at FROM modules ORDER BY id ASC"
      ).all(),
      lessons: db.prepare(
        `SELECT id, module_id, title, description, youtube_url, youtube_video_id, thumbnail_url,
                  duration_seconds, sort_order, is_published, created_at, updated_at
           FROM lessons ORDER BY id ASC`
      ).all(),
      students: db.prepare(
        `SELECT id, name, email, mobile, password_hash, password_salt, approval_status, plan_tier,
                  is_active, created_at, last_login_at
           FROM students ORDER BY id ASC`
      ).all(),
      lesson_progress: db.prepare(
        `SELECT student_id, lesson_id, last_position_seconds, max_watched_seconds,
                  watched_seconds_total, video_duration_seconds, watched_percentage,
                  is_completed, last_watched_at
           FROM lesson_progress ORDER BY student_id ASC, lesson_id ASC`
      ).all(),
      watch_segments: db.prepare(
        "SELECT student_id, lesson_id, segment_index FROM watch_segments ORDER BY student_id ASC, lesson_id ASC, segment_index ASC"
      ).all(),
      notices: db.prepare(
        "SELECT id, title, message, is_important, created_at, updated_at FROM notices ORDER BY id ASC"
      ).all(),
      notice_reads: db.prepare(
        "SELECT student_id, notice_id, read_at FROM notice_reads ORDER BY student_id ASC, notice_id ASC"
      ).all()
    }
  };
}
function restoreDatabaseBackup(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid backup file format.");
  }
  const obj = payload;
  const data = obj.data;
  if (!data || typeof data !== "object") {
    throw new Error("Backup file is missing required data section.");
  }
  const requiredArrays = [
    "academy_settings",
    "modules",
    "lessons",
    "students",
    "lesson_progress",
    "watch_segments",
    "notices",
    "notice_reads"
  ];
  for (const key of requiredArrays) {
    if (!Array.isArray(data[key])) {
      throw new Error(`Backup file is missing "${key}" records.`);
    }
  }
  const settings = data.academy_settings;
  const modules = data.modules;
  const lessons = data.lessons;
  const students = data.students;
  const progress = data.lesson_progress;
  const segments = data.watch_segments;
  const notices = data.notices;
  const noticeReads = data.notice_reads;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db.exec("PRAGMA foreign_keys = OFF;");
  db.exec("BEGIN IMMEDIATE;");
  try {
    db.exec("DELETE FROM notice_reads;");
    db.exec("DELETE FROM watch_segments;");
    db.exec("DELETE FROM lesson_progress;");
    db.exec("DELETE FROM lessons;");
    db.exec("DELETE FROM modules;");
    db.exec("DELETE FROM notices;");
    db.exec("DELETE FROM students;");
    db.exec("DELETE FROM academy_settings;");
    const insSetting = db.prepare(
      "INSERT INTO academy_settings (key, value, updated_at) VALUES (?, ?, ?)"
    );
    for (const r of settings) {
      if (typeof r.key !== "string" || typeof r.value !== "string") continue;
      insSetting.run(r.key, r.value, typeof r.updated_at === "string" ? r.updated_at : now);
    }
    const insModule = db.prepare(
      "INSERT INTO modules (id, title, description, sort_order, is_published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    let modCount = 0;
    for (const r of modules) {
      const id = Number(r.id);
      if (!Number.isInteger(id) || id <= 0 || typeof r.title !== "string") continue;
      insModule.run(
        id,
        r.title,
        typeof r.description === "string" ? r.description : "",
        Number.isInteger(Number(r.sort_order)) ? Number(r.sort_order) : 1,
        r.is_published ? 1 : 0,
        typeof r.created_at === "string" ? r.created_at : now,
        typeof r.updated_at === "string" ? r.updated_at : now
      );
      modCount += 1;
    }
    const insLesson = db.prepare(
      `INSERT INTO lessons
        (id, module_id, title, description, youtube_url, youtube_video_id, thumbnail_url,
         duration_seconds, sort_order, is_published, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    let lessonCount = 0;
    for (const r of lessons) {
      const id = Number(r.id);
      const moduleId = Number(r.module_id);
      if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(moduleId) || typeof r.title !== "string") {
        continue;
      }
      insLesson.run(
        id,
        moduleId,
        r.title,
        typeof r.description === "string" ? r.description : "",
        typeof r.youtube_url === "string" ? r.youtube_url : "",
        typeof r.youtube_video_id === "string" ? r.youtube_video_id : "",
        typeof r.thumbnail_url === "string" ? r.thumbnail_url : "",
        Number.isFinite(Number(r.duration_seconds)) ? Math.max(0, Math.round(Number(r.duration_seconds))) : 0,
        Number.isInteger(Number(r.sort_order)) ? Number(r.sort_order) : 1,
        r.is_published ? 1 : 0,
        typeof r.created_at === "string" ? r.created_at : now,
        typeof r.updated_at === "string" ? r.updated_at : now
      );
      lessonCount += 1;
    }
    const insStudent = db.prepare(
      `INSERT INTO students
        (id, name, email, mobile, password_hash, password_salt, approval_status, plan_tier,
         is_active, created_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    let studentCount = 0;
    for (const r of students) {
      const id = Number(r.id);
      if (!Number.isInteger(id) || id <= 0 || typeof r.name !== "string" || typeof r.email !== "string" || typeof r.password_hash !== "string" || typeof r.password_salt !== "string") {
        continue;
      }
      const approval = r.approval_status === "approved" || r.approval_status === "rejected" ? r.approval_status : "pending";
      const tier = r.plan_tier === "premium" ? "premium" : "basic";
      insStudent.run(
        id,
        r.name,
        r.email,
        typeof r.mobile === "string" ? r.mobile : "",
        r.password_hash,
        r.password_salt,
        approval,
        tier,
        r.is_active ? 1 : 0,
        typeof r.created_at === "string" ? r.created_at : now,
        typeof r.last_login_at === "string" ? r.last_login_at : null
      );
      studentCount += 1;
    }
    const insProgress = db.prepare(
      `INSERT INTO lesson_progress
        (student_id, lesson_id, last_position_seconds, max_watched_seconds, watched_seconds_total,
         video_duration_seconds, watched_percentage, is_completed, last_watched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of progress) {
      const sid = Number(r.student_id);
      const lid = Number(r.lesson_id);
      if (!Number.isInteger(sid) || !Number.isInteger(lid)) continue;
      insProgress.run(
        sid,
        lid,
        Number.isFinite(Number(r.last_position_seconds)) ? Math.max(0, Number(r.last_position_seconds)) : 0,
        Number.isFinite(Number(r.max_watched_seconds)) ? Math.max(0, Number(r.max_watched_seconds)) : 0,
        Number.isFinite(Number(r.watched_seconds_total)) ? Math.max(0, Number(r.watched_seconds_total)) : 0,
        Number.isFinite(Number(r.video_duration_seconds)) ? Math.max(0, Number(r.video_duration_seconds)) : 0,
        Number.isFinite(Number(r.watched_percentage)) ? Math.min(100, Math.max(0, Number(r.watched_percentage))) : 0,
        r.is_completed ? 1 : 0,
        typeof r.last_watched_at === "string" ? r.last_watched_at : null
      );
    }
    const insSeg = db.prepare(
      "INSERT OR IGNORE INTO watch_segments (student_id, lesson_id, segment_index) VALUES (?, ?, ?)"
    );
    for (const r of segments) {
      const sid = Number(r.student_id);
      const lid = Number(r.lesson_id);
      const idx = Number(r.segment_index);
      if (!Number.isInteger(sid) || !Number.isInteger(lid) || !Number.isInteger(idx) || idx < 0) continue;
      insSeg.run(sid, lid, idx);
    }
    const insNotice = db.prepare(
      "INSERT INTO notices (id, title, message, is_important, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    );
    let noticeCount = 0;
    for (const r of notices) {
      const id = Number(r.id);
      if (!Number.isInteger(id) || id <= 0 || typeof r.title !== "string" || typeof r.message !== "string") {
        continue;
      }
      insNotice.run(
        id,
        r.title,
        r.message,
        r.is_important ? 1 : 0,
        typeof r.created_at === "string" ? r.created_at : now,
        typeof r.updated_at === "string" ? r.updated_at : now
      );
      noticeCount += 1;
    }
    const insNoticeRead = db.prepare(
      "INSERT OR IGNORE INTO notice_reads (student_id, notice_id, read_at) VALUES (?, ?, ?)"
    );
    for (const r of noticeReads) {
      const sid = Number(r.student_id);
      const nid = Number(r.notice_id);
      if (!Number.isInteger(sid) || !Number.isInteger(nid)) continue;
      insNoticeRead.run(sid, nid, typeof r.read_at === "string" ? r.read_at : now);
    }
    db.exec("COMMIT;");
    db.exec("PRAGMA foreign_keys = ON;");
    return {
      students: studentCount,
      modules: modCount,
      lessons: lessonCount,
      notices: noticeCount
    };
  } catch (err) {
    db.exec("ROLLBACK;");
    db.exec("PRAGMA foreign_keys = ON;");
    throw err;
  }
}

// server.ts
initDatabase();
var app = express();
var PORT = 3e3;
var SEGMENT_SECONDS = 5;
var MAX_STUDENT_DEVICES = 2;
app.disable("x-powered-by");
app.set("trust proxy", 1);
var defaultJsonParser = express.json({ limit: "4mb" });
app.use((req, res, next) => {
  if (req.path === "/api/admin/restore") {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
app.get("/uploads/thumbnails/:filename", (req, res) => {
  const filename = path2.basename(String(req.params.filename || ""));
  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/i.test(filename)) {
    res.status(400).json({ error: "Invalid filename" });
    return;
  }
  const resolved = path2.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path2.sep)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  if (!fs2.existsSync(resolved)) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(resolved);
});
function getActiveStudentDevices(studentId) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare(
    "DELETE FROM sessions WHERE user_type = 'student' AND user_id = ? AND expires_at <= ?"
  ).run(studentId, nowIso);
  const rows = db.prepare(
    `SELECT session_id, device_label, created_at, last_seen_at, expires_at
       FROM sessions
       WHERE user_type = 'student' AND user_id = ? AND expires_at > ?
       ORDER BY created_at ASC`
  ).all(studentId, nowIso);
  return rows.map((r) => ({
    id: r.session_id,
    deviceLabel: r.device_label || "Web Browser",
    createdAt: r.created_at,
    lastSeenAt: r.last_seen_at || r.created_at,
    expiresAt: r.expires_at
  }));
}
function isValidCookieCsrf(req) {
  const customHeader = req.headers["x-requested-with"];
  if (typeof customHeader === "string" && customHeader === "WealthOnPortal") {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin !== "string" || !origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim().toLowerCase();
    const host = String(req.headers.host || "").trim().toLowerCase();
    return Boolean(originHost && (originHost === forwardedHost || originHost === host));
  } catch {
    return false;
  }
}
function extractRequestToken(req) {
  const bearer = parseBearerToken(req.headers.authorization);
  if (bearer) return { token: bearer, viaCookie: false };
  const cookieToken = parseSessionCookie(req.headers.cookie);
  if (cookieToken) return { token: cookieToken, viaCookie: true };
  return null;
}
function lookupSession(req) {
  const extracted = extractRequestToken(req);
  if (!extracted) return null;
  const tokenHash = hashToken(extracted.token);
  const row = db.prepare("SELECT user_type, user_id, expires_at, last_seen_at FROM sessions WHERE token_hash = ?").get(tokenHash);
  if (!row) return null;
  const nowMs = Date.now();
  if (new Date(row.expires_at).getTime() <= nowMs) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return null;
  }
  const lastSeenMs = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
  if (!lastSeenMs || nowMs - lastSeenMs > 6e4) {
    db.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?").run(
      new Date(nowMs).toISOString(),
      tokenHash
    );
  }
  return {
    userType: row.user_type,
    userId: row.user_id,
    tokenHash,
    expiresAt: row.expires_at,
    viaCookie: extracted.viaCookie
  };
}
function isMutatingMethod(method) {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}
function requireStudent(req, res, next) {
  const session = lookupSession(req);
  if (!session || session.userType !== "student") {
    res.status(401).json({ error: "Student authentication required." });
    return;
  }
  if (session.viaCookie && isMutatingMethod(req.method) && !isValidCookieCsrf(req)) {
    res.status(403).json({ error: "Invalid request origin." });
    return;
  }
  const student = db.prepare("SELECT approval_status, is_active FROM students WHERE id = ?").get(session.userId);
  if (!student) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(session.tokenHash);
    res.status(401).json({ error: "Account not found." });
    return;
  }
  if (student.approval_status !== "approved") {
    res.status(403).json({
      error: student.approval_status === "pending" ? "Your account is pending admin approval." : "Your account registration was rejected."
    });
    return;
  }
  if (student.is_active !== 1) {
    res.status(403).json({ error: "Your account has been deactivated. Contact the academy administrator." });
    return;
  }
  req.sessionUser = session;
  next();
}
function requireAdmin(req, res, next) {
  const session = lookupSession(req);
  if (!session || session.userType !== "admin") {
    res.status(401).json({ error: "Admin authentication required." });
    return;
  }
  if (session.viaCookie && isMutatingMethod(req.method) && !isValidCookieCsrf(req)) {
    res.status(403).json({ error: "Invalid request origin." });
    return;
  }
  const admin = db.prepare("SELECT id FROM admin_accounts WHERE id = ?").get(session.userId);
  if (!admin) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(session.tokenHash);
    res.status(401).json({ error: "Admin session expired." });
    return;
  }
  req.sessionUser = session;
  next();
}
function parsePositiveInt(val) {
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}
app.get("/api/public/overview", (_req, res) => {
  const academy = getAcademySettings();
  const modules = db.prepare(
    "SELECT id, title, description, sort_order FROM modules WHERE is_published = 1 ORDER BY sort_order ASC, id ASC"
  ).all();
  const lessons = db.prepare(
    `SELECT l.module_id, l.title
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id
       WHERE m.is_published = 1 AND l.is_published = 1
       ORDER BY l.sort_order ASC, l.id ASC`
  ).all();
  const lessonsByMod = /* @__PURE__ */ new Map();
  for (const l of lessons) {
    const arr = lessonsByMod.get(l.module_id) ?? [];
    arr.push(l.title);
    lessonsByMod.set(l.module_id, arr);
  }
  res.json({
    academy,
    totalModules: modules.length,
    totalLessons: lessons.length,
    modules: modules.map((m) => ({
      id: m.id,
      title: m.title,
      description: m.description,
      sortOrder: m.sort_order,
      lessonCount: (lessonsByMod.get(m.id) ?? []).length,
      lessonTitles: lessonsByMod.get(m.id) ?? []
    }))
  });
});
app.post("/api/auth/student/register", (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const mobile = typeof req.body?.mobile === "string" ? req.body.mobile.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (name.length < 2 || name.length > 100) {
    res.status(400).json({ error: "Please enter your full name (2 to 100 characters)." });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: "Please enter a valid email address." });
    return;
  }
  if (!isValidMobile(mobile)) {
    res.status(400).json({ error: "Please enter a valid mobile number (7 to 15 digits)." });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: "Password must be at least 6 characters long." });
    return;
  }
  const existing = db.prepare("SELECT id FROM students WHERE LOWER(email) = ?").get(email);
  if (existing) {
    res.status(409).json({ error: "An account with this email address is already registered." });
    return;
  }
  const { hash, salt } = hashPassword(password);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare(
    `INSERT INTO students (name, email, mobile, password_hash, password_salt, approval_status, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending', 1, ?)`
  ).run(name, email, mobile, hash, salt, now);
  res.status(201).json({
    message: "Registration submitted successfully. Your account status is Pending Approval. You can log in once the academy administrator approves your request.",
    approvalStatus: "pending"
  });
});
app.post("/api/auth/student/login", (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!email || !password) {
    res.status(400).json({ error: "Please enter both your email address and password." });
    return;
  }
  const student = db.prepare(
    `SELECT id, name, email, mobile, password_hash, password_salt, approval_status, plan_tier, is_active, created_at, last_login_at
       FROM students WHERE LOWER(email) = ?`
  ).get(email);
  if (!student || !verifyPassword(password, student.password_hash, student.password_salt)) {
    res.status(401).json({ error: "Invalid email address or password." });
    return;
  }
  if (student.approval_status === "pending") {
    res.status(403).json({
      error: "Your account is Pending Approval. Please wait for the WealthOn Trading Academy administrator to approve your registration.",
      code: "PENDING_APPROVAL"
    });
    return;
  }
  if (student.approval_status === "rejected") {
    res.status(403).json({
      error: "Your registration request was declined. Please contact the academy for assistance.",
      code: "REJECTED"
    });
    return;
  }
  if (student.is_active !== 1) {
    res.status(403).json({
      error: "Your student account is currently deactivated. Please contact the academy administrator.",
      code: "DEACTIVATED"
    });
    return;
  }
  const activeDevices = getActiveStudentDevices(student.id);
  if (activeDevices.length >= MAX_STUDENT_DEVICES) {
    res.status(409).json({
      error: `Login limit reached. This student ID is already signed in on ${MAX_STUDENT_DEVICES} devices. Sign out one device below to continue.`,
      code: "DEVICE_LIMIT_REACHED",
      maxDevices: MAX_STUDENT_DEVICES,
      devices: activeDevices
    });
    return;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare("UPDATE students SET last_login_at = ? WHERE id = ?").run(now, student.id);
  const { rawToken, tokenHash, sessionId, expiresAt } = generateSessionToken("student");
  const deviceLabel = parseDeviceLabel(req.headers["user-agent"]);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_type, user_id, created_at, expires_at, session_id, device_label, last_seen_at) VALUES (?, 'student', ?, ?, ?, ?, ?, ?)"
  ).run(tokenHash, student.id, now, expiresAt, sessionId, deviceLabel, now);
  res.setHeader(
    "Set-Cookie",
    buildSessionCookieHeader(rawToken, Math.floor(STUDENT_SESSION_TTL_MS / 1e3))
  );
  res.json({
    token: rawToken,
    role: "student",
    expiresAt,
    student: mapStudentProfile({ ...student, last_login_at: now })
  });
});
app.post("/api/auth/student/signout-device", (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const targetSessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
  if (!email || !password || !targetSessionId) {
    res.status(400).json({ error: "Missing required credentials or device selection." });
    return;
  }
  const student = db.prepare(
    `SELECT id, name, email, mobile, password_hash, password_salt, approval_status, plan_tier, is_active, created_at, last_login_at
       FROM students WHERE LOWER(email) = ?`
  ).get(email);
  if (!student || !verifyPassword(password, student.password_hash, student.password_salt)) {
    res.status(401).json({ error: "Invalid email address or password." });
    return;
  }
  if (student.approval_status !== "approved" || student.is_active !== 1) {
    res.status(403).json({ error: "This student account is not currently active." });
    return;
  }
  db.prepare(
    "DELETE FROM sessions WHERE user_type = 'student' AND user_id = ? AND session_id = ?"
  ).run(student.id, targetSessionId);
  const remaining = getActiveStudentDevices(student.id);
  if (remaining.length >= MAX_STUDENT_DEVICES) {
    res.status(409).json({
      error: `Please sign out another active device to free a slot (maximum ${MAX_STUDENT_DEVICES} devices).`,
      code: "DEVICE_LIMIT_REACHED",
      maxDevices: MAX_STUDENT_DEVICES,
      devices: remaining
    });
    return;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare("UPDATE students SET last_login_at = ? WHERE id = ?").run(now, student.id);
  const { rawToken, tokenHash, sessionId, expiresAt } = generateSessionToken("student");
  const deviceLabel = parseDeviceLabel(req.headers["user-agent"]);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_type, user_id, created_at, expires_at, session_id, device_label, last_seen_at) VALUES (?, 'student', ?, ?, ?, ?, ?, ?)"
  ).run(tokenHash, student.id, now, expiresAt, sessionId, deviceLabel, now);
  res.setHeader(
    "Set-Cookie",
    buildSessionCookieHeader(rawToken, Math.floor(STUDENT_SESSION_TTL_MS / 1e3))
  );
  res.json({
    token: rawToken,
    role: "student",
    expiresAt,
    student: mapStudentProfile({ ...student, last_login_at: now })
  });
});
app.post("/api/auth/forgot-password", (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!isValidEmail(email)) {
    res.status(400).json({ error: "Please enter a valid email address." });
    return;
  }
  const student = db.prepare("SELECT id, email FROM students WHERE LOWER(email) = ?").get(email);
  if (student) {
    const existingOpen = db.prepare("SELECT id FROM password_reset_requests WHERE student_id = ? AND status = 'open'").get(student.id);
    if (!existingOpen) {
      db.prepare(
        "INSERT INTO password_reset_requests (student_id, email, status, requested_at) VALUES (?, ?, 'open', ?)"
      ).run(student.id, student.email, (/* @__PURE__ */ new Date()).toISOString());
    }
  }
  res.json({
    message: "If an account matches that email address, a password reset request has been sent to the academy administrator."
  });
});
app.get("/api/auth/admin/status", (_req, res) => {
  const countRow = db.prepare("SELECT COUNT(*) AS count FROM admin_accounts").get();
  res.json({
    setupRequired: countRow.count === 0,
    suggestedAdminId: (process.env.ADMIN_ID || "Wealthonadmin").trim()
  });
});
app.post("/api/auth/admin/setup", (req, res) => {
  const adminId = typeof req.body?.adminId === "string" ? req.body.adminId.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (adminId.length < 4 || adminId.length > 64) {
    res.status(400).json({ error: "Admin ID must be between 4 and 64 characters." });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: "Admin password must be at least 8 characters long." });
    return;
  }
  const existingCount = db.prepare("SELECT COUNT(*) AS count FROM admin_accounts").get();
  if (existingCount.count > 0) {
    res.status(409).json({ error: "Admin account is already configured. Please sign in." });
    return;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const { hash, salt } = hashPassword(password);
  const result = db.prepare(
    "INSERT INTO admin_accounts (admin_id, password_hash, password_salt, updated_at) VALUES (?, ?, ?, ?)"
  ).run(adminId, hash, salt, now);
  const userId = Number(result.lastInsertRowid);
  const { rawToken, tokenHash, sessionId, expiresAt } = generateSessionToken("admin");
  const deviceLabel = parseDeviceLabel(req.headers["user-agent"]);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_type, user_id, created_at, expires_at, session_id, device_label, last_seen_at) VALUES (?, 'admin', ?, ?, ?, ?, ?, ?)"
  ).run(tokenHash, userId, now, expiresAt, sessionId, deviceLabel, now);
  res.setHeader(
    "Set-Cookie",
    buildSessionCookieHeader(rawToken, Math.floor(ADMIN_SESSION_TTL_MS / 1e3))
  );
  res.status(201).json({
    token: rawToken,
    role: "admin",
    expiresAt,
    admin: { id: userId, adminId, updatedAt: now }
  });
});
app.post("/api/auth/admin/login", (req, res) => {
  const adminId = typeof req.body?.adminId === "string" ? req.body.adminId.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!adminId || !password) {
    res.status(400).json({ error: "Please enter both Admin ID and password." });
    return;
  }
  const admin = db.prepare(
    "SELECT id, admin_id, password_hash, password_salt, updated_at FROM admin_accounts WHERE LOWER(admin_id) = LOWER(?)"
  ).get(adminId);
  if (!admin || !verifyPassword(password, admin.password_hash, admin.password_salt)) {
    res.status(401).json({ error: "Invalid Admin ID or password." });
    return;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const { rawToken, tokenHash, sessionId, expiresAt } = generateSessionToken("admin");
  const deviceLabel = parseDeviceLabel(req.headers["user-agent"]);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_type, user_id, created_at, expires_at, session_id, device_label, last_seen_at) VALUES (?, 'admin', ?, ?, ?, ?, ?, ?)"
  ).run(tokenHash, admin.id, now, expiresAt, sessionId, deviceLabel, now);
  res.setHeader(
    "Set-Cookie",
    buildSessionCookieHeader(rawToken, Math.floor(ADMIN_SESSION_TTL_MS / 1e3))
  );
  res.json({
    token: rawToken,
    role: "admin",
    expiresAt,
    admin: { id: admin.id, adminId: admin.admin_id, updatedAt: admin.updated_at }
  });
});
app.post("/api/auth/logout", (req, res) => {
  const extracted = extractRequestToken(req);
  if (extracted) {
    if (!extracted.viaCookie || isValidCookieCsrf(req)) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(extracted.token));
    }
  }
  res.setHeader("Set-Cookie", buildClearSessionCookieHeader());
  res.json({ ok: true });
});
app.get("/api/auth/me", (req, res) => {
  const session = lookupSession(req);
  if (!session) {
    if (parseSessionCookie(req.headers.cookie)) {
      res.setHeader("Set-Cookie", buildClearSessionCookieHeader());
    }
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (session.userType === "admin") {
    const admin = db.prepare("SELECT id, admin_id, updated_at FROM admin_accounts WHERE id = ?").get(session.userId);
    if (!admin) {
      res.setHeader("Set-Cookie", buildClearSessionCookieHeader());
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    res.json({
      role: "admin",
      expiresAt: session.expiresAt,
      admin: { id: admin.id, adminId: admin.admin_id, updatedAt: admin.updated_at }
    });
    return;
  }
  const student = db.prepare(
    "SELECT id, name, email, mobile, approval_status, plan_tier, is_active, created_at, last_login_at FROM students WHERE id = ?"
  ).get(session.userId);
  if (!student || student.approval_status !== "approved" || student.is_active !== 1) {
    res.setHeader("Set-Cookie", buildClearSessionCookieHeader());
    res.status(401).json({ error: "Session no longer active" });
    return;
  }
  res.json({ role: "student", expiresAt: session.expiresAt, student: mapStudentProfile(student) });
});
app.get("/api/student/dashboard", requireStudent, (req, res) => {
  const dashboard = buildStudentDashboard(req.sessionUser.userId);
  if (!dashboard) {
    res.status(404).json({ error: "Student profile not found." });
    return;
  }
  res.json(dashboard);
});
app.get("/api/student/notices", requireStudent, (req, res) => {
  res.json(getNoticesForStudent(req.sessionUser.userId));
});
app.post("/api/student/notices/mark-read", requireStudent, (req, res) => {
  const studentId = req.sessionUser.userId;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const specificId = req.body?.noticeId ? parsePositiveInt(req.body.noticeId) : null;
  if (specificId) {
    const exists = db.prepare("SELECT id FROM notices WHERE id = ?").get(specificId);
    if (exists) {
      db.prepare(
        "INSERT OR IGNORE INTO notice_reads (student_id, notice_id, read_at) VALUES (?, ?, ?)"
      ).run(studentId, specificId, now);
    }
  } else {
    const allIds = db.prepare("SELECT id FROM notices").all();
    const insertRead = db.prepare(
      "INSERT OR IGNORE INTO notice_reads (student_id, notice_id, read_at) VALUES (?, ?, ?)"
    );
    for (const row of allIds) {
      insertRead.run(studentId, row.id, now);
    }
  }
  res.json(getNoticesForStudent(studentId));
});
app.put("/api/student/profile", requireStudent, (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const mobile = typeof req.body?.mobile === "string" ? req.body.mobile.trim() : "";
  if (name.length < 2 || name.length > 100) {
    res.status(400).json({ error: "Please enter a valid full name." });
    return;
  }
  if (!isValidMobile(mobile)) {
    res.status(400).json({ error: "Please enter a valid mobile number." });
    return;
  }
  db.prepare("UPDATE students SET name = ?, mobile = ? WHERE id = ?").run(
    name,
    mobile,
    req.sessionUser.userId
  );
  const row = db.prepare(
    "SELECT id, name, email, mobile, approval_status, plan_tier, is_active, created_at, last_login_at FROM students WHERE id = ?"
  ).get(req.sessionUser.userId);
  res.json({ student: mapStudentProfile(row) });
});
app.post("/api/student/change-password", requireStudent, (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  if (!currentPassword || newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: "New password must be at least 6 characters long." });
    return;
  }
  const row = db.prepare("SELECT password_hash, password_salt FROM students WHERE id = ?").get(req.sessionUser.userId);
  if (!row || !verifyPassword(currentPassword, row.password_hash, row.password_salt)) {
    res.status(401).json({ error: "Current password is incorrect." });
    return;
  }
  const { hash, salt } = hashPassword(newPassword);
  db.prepare("UPDATE students SET password_hash = ?, password_salt = ? WHERE id = ?").run(
    hash,
    salt,
    req.sessionUser.userId
  );
  res.json({ message: "Your password has been updated successfully." });
});
app.post(
  "/api/student/lessons/:lessonId/progress",
  requireStudent,
  (req, res) => {
    const studentId = req.sessionUser.userId;
    const lessonId = parsePositiveInt(req.params.lessonId);
    if (!lessonId) {
      res.status(400).json({ error: "Invalid lesson ID." });
      return;
    }
    const lesson = db.prepare(
      `SELECT l.id, l.duration_seconds
         FROM lessons l
         INNER JOIN modules m ON m.id = l.module_id
         WHERE l.id = ? AND m.is_published = 1 AND l.is_published = 1`
    ).get(lessonId);
    if (!lesson) {
      res.status(404).json({ error: "Lesson not found." });
      return;
    }
    const rawCurrentTime = Number(req.body?.currentTimeSeconds);
    const rawPrevTime = Number(req.body?.previousTimeSeconds);
    const rawDuration = Number(req.body?.durationSeconds);
    const event = typeof req.body?.event === "string" ? req.body.event : "tick";
    if (!Number.isFinite(rawCurrentTime) || rawCurrentTime < 0) {
      res.status(400).json({ error: "Invalid playback timestamp." });
      return;
    }
    const effectiveDuration = Number.isFinite(rawDuration) && rawDuration >= 10 && rawDuration <= 36e3 ? Math.round(rawDuration) : lesson.duration_seconds;
    if (Number.isFinite(rawDuration) && rawDuration >= 10 && rawDuration <= 36e3 && Math.abs(Math.round(rawDuration) - lesson.duration_seconds) >= 3) {
      db.prepare("UPDATE lessons SET duration_seconds = ? WHERE id = ?").run(
        Math.round(rawDuration),
        lessonId
      );
    }
    const clampedPos = Math.min(effectiveDuration, Math.max(0, rawCurrentTime));
    const existing = db.prepare(
      `SELECT last_position_seconds, max_watched_seconds, watched_seconds_total,
                video_duration_seconds, watched_percentage, is_completed
         FROM lesson_progress WHERE student_id = ? AND lesson_id = ?`
    ).get(studentId, lessonId);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const segCountRowPre = db.prepare("SELECT COUNT(*) AS count FROM watch_segments WHERE student_id = ? AND lesson_id = ?").get(studentId, lessonId);
    let computedPct = 0;
    let coveredSeconds = segCountRowPre.count * SEGMENT_SECONDS;
    if (effectiveDuration >= 10) {
      if (event === "tick" || event === "pause" || event === "ended") {
        const insertSeg = db.prepare(
          "INSERT OR IGNORE INTO watch_segments (student_id, lesson_id, segment_index) VALUES (?, ?, ?)"
        );
        const maxSegIndex = Math.max(0, Math.floor((effectiveDuration - 0.1) / SEGMENT_SECONDS));
        if (Number.isFinite(rawPrevTime) && rawPrevTime >= 0) {
          const delta = clampedPos - rawPrevTime;
          if (delta >= 0 && delta <= 30) {
            const startSeg = Math.max(0, Math.min(maxSegIndex, Math.floor(rawPrevTime / SEGMENT_SECONDS)));
            const endSeg = Math.max(0, Math.min(maxSegIndex, Math.floor(clampedPos / SEGMENT_SECONDS)));
            for (let seg = startSeg; seg <= endSeg; seg += 1) {
              insertSeg.run(studentId, lessonId, seg);
            }
          } else {
            const curSeg = Math.max(0, Math.min(maxSegIndex, Math.floor(clampedPos / SEGMENT_SECONDS)));
            if (Math.abs(clampedPos - (existing?.last_position_seconds ?? 0)) <= 30) {
              insertSeg.run(studentId, lessonId, curSeg);
            }
          }
        }
      }
      const segCountRow = db.prepare("SELECT COUNT(*) AS count FROM watch_segments WHERE student_id = ? AND lesson_id = ?").get(studentId, lessonId);
      const totalPossibleSegments = Math.max(1, Math.ceil(effectiveDuration / SEGMENT_SECONDS));
      coveredSeconds = Math.min(effectiveDuration, segCountRow.count * SEGMENT_SECONDS);
      computedPct = Math.min(100, Math.round(segCountRow.count / totalPossibleSegments * 1e3) / 10);
      if (event === "ended" && computedPct >= 90) {
        computedPct = 100;
      }
    }
    const persistedPct = Math.max(existing?.watched_percentage ?? 0, computedPct);
    const isCompleted = existing?.is_completed === 1 || persistedPct >= 90 ? 1 : 0;
    const maxWatched = Math.max(existing?.max_watched_seconds ?? 0, clampedPos);
    if (existing) {
      db.prepare(
        `UPDATE lesson_progress
         SET last_position_seconds = ?,
             max_watched_seconds = ?,
             watched_seconds_total = ?,
             video_duration_seconds = ?,
             watched_percentage = ?,
             is_completed = ?,
             last_watched_at = ?
         WHERE student_id = ? AND lesson_id = ?`
      ).run(
        clampedPos,
        maxWatched,
        Math.max(existing.watched_seconds_total, coveredSeconds),
        effectiveDuration,
        persistedPct,
        isCompleted,
        now,
        studentId,
        lessonId
      );
    } else {
      db.prepare(
        `INSERT INTO lesson_progress
          (student_id, lesson_id, last_position_seconds, max_watched_seconds, watched_seconds_total, video_duration_seconds, watched_percentage, is_completed, last_watched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(studentId, lessonId, clampedPos, maxWatched, coveredSeconds, effectiveDuration, persistedPct, isCompleted, now);
    }
    const dashboard = buildStudentDashboard(studentId);
    res.json({
      lessonProgress: {
        lessonId,
        lastPositionSeconds: clampedPos,
        watchedSecondsTotal: Math.max(existing?.watched_seconds_total ?? 0, coveredSeconds),
        videoDurationSeconds: effectiveDuration,
        watchedPercentage: persistedPct,
        isCompleted: isCompleted === 1,
        lastWatchedAt: now
      },
      dashboard
    });
  }
);
app.get("/api/admin/overview", requireAdmin, (_req, res) => {
  res.json({
    stats: getAdminStats(),
    academy: getAcademySettings()
  });
});
app.get("/api/admin/students", requireAdmin, (req, res) => {
  const search = typeof req.query.search === "string" ? req.query.search : "";
  const status = typeof req.query.status === "string" ? req.query.status : "all";
  res.json({ students: getAdminStudentsList(search, status) });
});
app.get("/api/admin/students/:id", requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid student ID." });
    return;
  }
  const detail = getAdminStudentDetail(id);
  if (!detail) {
    res.status(404).json({ error: "Student not found." });
    return;
  }
  res.json(detail);
});
app.patch("/api/admin/students/:id/status", requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid student ID." });
    return;
  }
  const approvalStatus = req.body?.approvalStatus;
  const planTier = req.body?.planTier;
  const isActive = req.body?.isActive;
  const existing = db.prepare("SELECT id FROM students WHERE id = ?").get(id);
  if (!existing) {
    res.status(404).json({ error: "Student not found." });
    return;
  }
  if (approvalStatus === "pending" || approvalStatus === "approved" || approvalStatus === "rejected") {
    db.prepare("UPDATE students SET approval_status = ? WHERE id = ?").run(approvalStatus, id);
    if (approvalStatus !== "approved") {
      db.prepare("DELETE FROM sessions WHERE user_type = 'student' AND user_id = ?").run(id);
    }
  }
  if (planTier === "basic" || planTier === "premium") {
    db.prepare("UPDATE students SET plan_tier = ? WHERE id = ?").run(planTier, id);
  }
  if (typeof isActive === "boolean") {
    db.prepare("UPDATE students SET is_active = ? WHERE id = ?").run(isActive ? 1 : 0, id);
    if (!isActive) {
      db.prepare("DELETE FROM sessions WHERE user_type = 'student' AND user_id = ?").run(id);
    }
  }
  res.json({ student: getAdminStudentDetail(id) });
});
app.post("/api/admin/students/:id/reset-password", requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  if (!id) {
    res.status(400).json({ error: "Invalid student ID." });
    return;
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: "Temporary password must be at least 6 characters long." });
    return;
  }
  const existing = db.prepare("SELECT id FROM students WHERE id = ?").get(id);
  if (!existing) {
    res.status(404).json({ error: "Student not found." });
    return;
  }
  const { hash, salt } = hashPassword(newPassword);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare("UPDATE students SET password_hash = ?, password_salt = ? WHERE id = ?").run(hash, salt, id);
  db.prepare("UPDATE password_reset_requests SET status = 'resolved', resolved_at = ? WHERE student_id = ? AND status = 'open'").run(
    now,
    id
  );
  db.prepare("DELETE FROM sessions WHERE user_type = 'student' AND user_id = ?").run(id);
  res.json({ message: "Student password reset successfully. All previous sessions have been signed out." });
});
app.delete("/api/admin/students/:id", requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid student ID." });
    return;
  }
  db.prepare("DELETE FROM sessions WHERE user_type = 'student' AND user_id = ?").run(id);
  const result = db.prepare("DELETE FROM students WHERE id = ?").run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: "Student not found." });
    return;
  }
  res.json({ ok: true });
});
app.post("/api/admin/students/:id/logout-devices", requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid student ID." });
    return;
  }
  const existing = db.prepare("SELECT id FROM students WHERE id = ?").get(id);
  if (!existing) {
    res.status(404).json({ error: "Student not found." });
    return;
  }
  const result = db.prepare("DELETE FROM sessions WHERE user_type = 'student' AND user_id = ?").run(id);
  res.json({
    ok: true,
    cleared: Number(result.changes || 0),
    message: "All active student devices have been signed out."
  });
});
app.get("/api/admin/notices", requireAdmin, (_req, res) => {
  res.json({ notices: getAllNoticesAdmin() });
});
app.post("/api/admin/notices", requireAdmin, (req, res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  const isImportant = req.body?.isImportant === true;
  if (title.length < 2 || title.length > 160) {
    res.status(400).json({ error: "Notice title must be between 2 and 160 characters." });
    return;
  }
  if (message.length < 2 || message.length > 2e3) {
    res.status(400).json({ error: "Notice message must be between 2 and 2000 characters." });
    return;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare(
    "INSERT INTO notices (title, message, is_important, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
  ).run(title, message, isImportant ? 1 : 0, now, now);
  res.status(201).json({ notices: getAllNoticesAdmin(), message: "Notice published to all students." });
});
app.put("/api/admin/notices/:id", requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid notice ID." });
    return;
  }
  const existing = db.prepare("SELECT id, title, message, is_important FROM notices WHERE id = ?").get(id);
  if (!existing) {
    res.status(404).json({ error: "Notice not found." });
    return;
  }
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : existing.title;
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : existing.message;
  const isImportant = typeof req.body?.isImportant === "boolean" ? req.body.isImportant ? 1 : 0 : existing.is_important;
  if (title.length < 2 || title.length > 160) {
    res.status(400).json({ error: "Notice title must be between 2 and 160 characters." });
    return;
  }
  if (message.length < 2 || message.length > 2e3) {
    res.status(400).json({ error: "Notice message must be between 2 and 2000 characters." });
    return;
  }
  db.prepare("UPDATE notices SET title = ?, message = ?, is_important = ?, updated_at = ? WHERE id = ?").run(
    title,
    message,
    isImportant,
    (/* @__PURE__ */ new Date()).toISOString(),
    id
  );
  res.json({ notices: getAllNoticesAdmin(), message: "Notice updated." });
});
app.delete("/api/admin/notices/:id", requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid notice ID." });
    return;
  }
  const result = db.prepare("DELETE FROM notices WHERE id = ?").run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: "Notice not found." });
    return;
  }
  res.json({ notices: getAllNoticesAdmin(), message: "Notice deleted." });
});
app.get("/api/admin/course", requireAdmin, (_req, res) => {
  res.json({ modules: getAdminModules() });
});
app.post("/api/admin/modules", requireAdmin, (req, res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const description = typeof req.body?.description === "string" ? req.body.description.trim() : "";
  const isPublished = req.body?.isPublished !== false;
  if (title.length < 2 || title.length > 160) {
    res.status(400).json({ error: "Module title must be 2 to 160 characters." });
    return;
  }
  const maxOrderRow = db.prepare("SELECT MAX(sort_order) AS max_order FROM modules").get();
  const sortOrder = Number.isInteger(Number(req.body?.sortOrder)) && Number(req.body?.sortOrder) > 0 ? Number(req.body.sortOrder) : (maxOrderRow.max_order ?? 0) + 1;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const result = db.prepare(
    "INSERT INTO modules (title, description, sort_order, is_published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(title, description.slice(0, 800), sortOrder, isPublished ? 1 : 0, now, now);
  res.status(201).json({ id: Number(result.lastInsertRowid), modules: getAdminModules() });
});
app.put("/api/admin/modules/:id", requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid module ID." });
    return;
  }
  const existing = db.prepare("SELECT id, title, description, sort_order, is_published FROM modules WHERE id = ?").get(id);
  if (!existing) {
    res.status(404).json({ error: "Module not found." });
    return;
  }
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : existing.title;
  const description = typeof req.body?.description === "string" ? req.body.description.trim() : existing.description;
  const sortOrder = req.body?.sortOrder !== void 0 && Number.isInteger(Number(req.body.sortOrder)) ? Math.max(1, Number(req.body.sortOrder)) : existing.sort_order;
  const isPublished = typeof req.body?.isPublished === "boolean" ? req.body.isPublished ? 1 : 0 : existing.is_published;
  if (title.length < 2 || title.length > 160) {
    res.status(400).json({ error: "Module title must be 2 to 160 characters." });
    return;
  }
  db.prepare(
    "UPDATE modules SET title = ?, description = ?, sort_order = ?, is_published = ?, updated_at = ? WHERE id = ?"
  ).run(title, description.slice(0, 800), sortOrder, isPublished, (/* @__PURE__ */ new Date()).toISOString(), id);
  res.json({ modules: getAdminModules() });
});
app.delete("/api/admin/modules/:id", requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid module ID." });
    return;
  }
  const result = db.prepare("DELETE FROM modules WHERE id = ?").run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: "Module not found." });
    return;
  }
  res.json({ modules: getAdminModules() });
});
app.post("/api/admin/lessons", requireAdmin, (req, res) => {
  const moduleId = parsePositiveInt(req.body?.moduleId);
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const description = typeof req.body?.description === "string" ? req.body.description.trim() : "";
  const youtubeUrl = typeof req.body?.youtubeUrl === "string" ? req.body.youtubeUrl.trim() : "";
  const thumbnailUrl = typeof req.body?.thumbnailUrl === "string" ? req.body.thumbnailUrl.trim() : "";
  const isPublished = req.body?.isPublished !== false;
  const durationSecondsRaw = Number(req.body?.durationSeconds);
  const durationSeconds = Number.isFinite(durationSecondsRaw) && durationSecondsRaw >= 0 && durationSecondsRaw <= 36e3 ? Math.round(durationSecondsRaw) : 0;
  if (!moduleId) {
    res.status(400).json({ error: "Please select a valid module." });
    return;
  }
  const modExists = db.prepare("SELECT id FROM modules WHERE id = ?").get(moduleId);
  if (!modExists) {
    res.status(404).json({ error: "Selected module not found." });
    return;
  }
  if (title.length < 2 || title.length > 180) {
    res.status(400).json({ error: "Lesson title must be 2 to 180 characters." });
    return;
  }
  const parsedVideo = parseVideoSource(youtubeUrl);
  if (!parsedVideo) {
    res.status(400).json({
      error: "Please enter a valid YouTube video URL or Google Drive video share link."
    });
    return;
  }
  if (!isSafeMediaUrl(thumbnailUrl)) {
    res.status(400).json({ error: "Thumbnail URL must use http, https, or an uploaded academy image path." });
    return;
  }
  const maxOrderRow = db.prepare("SELECT MAX(sort_order) AS max_order FROM lessons WHERE module_id = ?").get(moduleId);
  const sortOrder = req.body?.sortOrder !== void 0 && Number.isInteger(Number(req.body.sortOrder)) ? Math.max(1, Number(req.body.sortOrder)) : (maxOrderRow.max_order ?? 0) + 1;
  const finalThumb = thumbnailUrl || defaultYouTubeThumbnail(parsedVideo.storedId);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const result = db.prepare(
    `INSERT INTO lessons
        (module_id, title, description, youtube_url, youtube_video_id, thumbnail_url, duration_seconds, sort_order, is_published, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    moduleId,
    title,
    description.slice(0, 1500),
    parsedVideo.canonicalUrl,
    parsedVideo.storedId,
    finalThumb,
    durationSeconds,
    sortOrder,
    isPublished ? 1 : 0,
    now,
    now
  );
  res.status(201).json({ id: Number(result.lastInsertRowid), modules: getAdminModules() });
});
app.put("/api/admin/lessons/:id", requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid lesson ID." });
    return;
  }
  const existing = db.prepare(
    `SELECT id, module_id, title, description, youtube_url, youtube_video_id, thumbnail_url, duration_seconds, sort_order, is_published
       FROM lessons WHERE id = ?`
  ).get(id);
  if (!existing) {
    res.status(404).json({ error: "Lesson not found." });
    return;
  }
  const moduleId = req.body?.moduleId !== void 0 ? parsePositiveInt(req.body.moduleId) ?? existing.module_id : existing.module_id;
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : existing.title;
  const description = typeof req.body?.description === "string" ? req.body.description.trim() : existing.description;
  const rawYt = typeof req.body?.youtubeUrl === "string" ? req.body.youtubeUrl.trim() : existing.youtube_url;
  const parsedVideo = parseVideoSource(rawYt);
  if (!parsedVideo) {
    res.status(400).json({
      error: "Please provide a valid YouTube video URL or Google Drive video share link."
    });
    return;
  }
  const rawThumb = typeof req.body?.thumbnailUrl === "string" ? req.body.thumbnailUrl.trim() : existing.thumbnail_url;
  if (!isSafeMediaUrl(rawThumb)) {
    res.status(400).json({ error: "Invalid thumbnail URL." });
    return;
  }
  const durRaw = Number(req.body?.durationSeconds);
  const durationSeconds = req.body?.durationSeconds !== void 0 && Number.isFinite(durRaw) && durRaw >= 0 && durRaw <= 36e3 ? Math.round(durRaw) : existing.duration_seconds;
  const sortOrder = req.body?.sortOrder !== void 0 && Number.isInteger(Number(req.body.sortOrder)) ? Math.max(1, Number(req.body.sortOrder)) : existing.sort_order;
  const isPublished = typeof req.body?.isPublished === "boolean" ? req.body.isPublished ? 1 : 0 : existing.is_published;
  db.prepare(
    `UPDATE lessons
     SET module_id = ?, title = ?, description = ?, youtube_url = ?, youtube_video_id = ?,
         thumbnail_url = ?, duration_seconds = ?, sort_order = ?, is_published = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    moduleId,
    title.slice(0, 180),
    description.slice(0, 1500),
    parsedVideo.canonicalUrl,
    parsedVideo.storedId,
    rawThumb || defaultYouTubeThumbnail(parsedVideo.storedId),
    durationSeconds,
    sortOrder,
    isPublished,
    (/* @__PURE__ */ new Date()).toISOString(),
    id
  );
  res.json({ modules: getAdminModules() });
});
app.post("/api/admin/lessons/reorder", requireAdmin, (req, res) => {
  const lessonId = parsePositiveInt(req.body?.lessonId);
  const direction = req.body?.direction;
  if (!lessonId || direction !== "up" && direction !== "down") {
    res.status(400).json({ error: "Invalid reorder request." });
    return;
  }
  const current = db.prepare("SELECT id, module_id, sort_order FROM lessons WHERE id = ?").get(lessonId);
  if (!current) {
    res.status(404).json({ error: "Lesson not found." });
    return;
  }
  const siblings = db.prepare("SELECT id, sort_order FROM lessons WHERE module_id = ? ORDER BY sort_order ASC, id ASC").all(current.module_id);
  const idx = siblings.findIndex((s) => s.id === lessonId);
  const swapIdx = direction === "up" ? idx - 1 : idx + 1;
  if (idx >= 0 && swapIdx >= 0 && swapIdx < siblings.length) {
    const temp = siblings[idx];
    siblings[idx] = siblings[swapIdx];
    siblings[swapIdx] = temp;
    const upd = db.prepare("UPDATE lessons SET sort_order = ?, updated_at = ? WHERE id = ?");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    siblings.forEach((s, i) => upd.run(i + 1, now, s.id));
  }
  res.json({ modules: getAdminModules() });
});
app.delete("/api/admin/lessons/:id", requireAdmin, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid lesson ID." });
    return;
  }
  const result = db.prepare("DELETE FROM lessons WHERE id = ?").run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: "Lesson not found." });
    return;
  }
  res.json({ modules: getAdminModules() });
});
app.post("/api/admin/upload-thumbnail", requireAdmin, (req, res) => {
  const dataUrl = typeof req.body?.dataUrl === "string" ? req.body.dataUrl : "";
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: "Please upload a valid PNG, JPEG, or WebP image file." });
    return;
  }
  const ext = match[1] === "jpeg" ? "jpg" : match[1];
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
    res.status(400).json({ error: "Thumbnail image must be smaller than 2 MB." });
    return;
  }
  const isPng = buffer[0] === 137 && buffer[1] === 80 && buffer[2] === 78 && buffer[3] === 71;
  const isJpg = buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  const isWebp = buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  if (!isPng && !isJpg && !isWebp) {
    res.status(400).json({ error: "Uploaded file content does not match a valid image format." });
    return;
  }
  const verifiedExt = isPng ? "png" : isWebp ? "webp" : "jpg";
  const filename = `${crypto2.randomUUID()}.${verifiedExt}`;
  const target = path2.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path2.sep)) {
    res.status(403).json({ error: "Invalid upload destination." });
    return;
  }
  fs2.writeFileSync(target, buffer);
  res.status(201).json({ url: `/uploads/thumbnails/${filename}`, ext });
});
app.get("/api/admin/settings", requireAdmin, (req, res) => {
  const admin = db.prepare("SELECT id, admin_id, updated_at FROM admin_accounts WHERE id = ?").get(req.sessionUser.userId);
  res.json({
    academy: getAcademySettings(),
    admin: admin ? { id: admin.id, adminId: admin.admin_id, updatedAt: admin.updated_at } : null
  });
});
app.put("/api/admin/settings/academy", requireAdmin, (req, res) => {
  const allowedKeys = [
    "academyName",
    "courseName",
    "tagline",
    "supportEmail",
    "supportPhone",
    "courseOverview",
    "announcement"
  ];
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const upsert = db.prepare(
    `INSERT INTO academy_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  );
  for (const key of allowedKeys) {
    if (typeof req.body?.[key] === "string") {
      upsert.run(key, req.body[key].trim().slice(0, 1200), now);
    }
  }
  res.json({ academy: getAcademySettings(), message: "Academy information updated successfully." });
});
app.post("/api/admin/settings/password", requireAdmin, (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  const newAdminId = typeof req.body?.newAdminId === "string" ? req.body.newAdminId.trim() : "";
  if (newPassword && (newPassword.length < 8 || newPassword.length > 128)) {
    res.status(400).json({ error: "New admin password must be at least 8 characters long." });
    return;
  }
  const admin = db.prepare("SELECT id, admin_id, password_hash, password_salt FROM admin_accounts WHERE id = ?").get(req.sessionUser.userId);
  if (!admin || !verifyPassword(currentPassword, admin.password_hash, admin.password_salt)) {
    res.status(401).json({ error: "Current admin password is incorrect." });
    return;
  }
  const finalAdminId = newAdminId.length >= 4 && newAdminId.length <= 64 ? newAdminId : admin.admin_id;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  if (newPassword) {
    const { hash, salt } = hashPassword(newPassword);
    db.prepare(
      "UPDATE admin_accounts SET admin_id = ?, password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?"
    ).run(finalAdminId, hash, salt, now, admin.id);
  } else {
    db.prepare("UPDATE admin_accounts SET admin_id = ?, updated_at = ? WHERE id = ?").run(
      finalAdminId,
      now,
      admin.id
    );
  }
  res.json({
    admin: { id: admin.id, adminId: finalAdminId, updatedAt: now },
    message: "Admin account credentials updated securely."
  });
});
app.get("/api/admin/backup", requireAdmin, (_req, res) => {
  checkpointDatabase();
  const backup = exportDatabaseBackup();
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const dateStamp = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  res.setHeader("Content-Disposition", `attachment; filename="wealthon-backup-${dateStamp}.json"`);
  res.send(JSON.stringify(backup, null, 2));
});
app.post(
  "/api/admin/restore",
  express.json({ limit: "10mb" }),
  requireAdmin,
  (req, res) => {
    if (req.body?.confirmRestore !== true) {
      res.status(400).json({ error: "Explicit admin confirmation is required to restore a backup." });
      return;
    }
    const backup = req.body?.backup;
    if (!backup || typeof backup !== "object") {
      res.status(400).json({ error: "Please select a valid WealthOn backup JSON file." });
      return;
    }
    try {
      const counts = restoreDatabaseBackup(backup);
      checkpointDatabase();
      res.json({
        ok: true,
        counts,
        message: `Backup restored: ${counts.students} students, ${counts.modules} modules, ${counts.lessons} lessons, and ${counts.notices} notices.`
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Unable to restore backup file."
      });
    }
  }
);
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path2.join(distDir, "index.html"));
    });
  }
  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`WealthOn Trading Academy server running on http://localhost:${PORT}`);
  });
  const handleShutdown = () => {
    checkpointDatabase();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2e3).unref();
  };
  process.on("SIGTERM", handleShutdown);
  process.on("SIGINT", handleShutdown);
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
