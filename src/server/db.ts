import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AcademyInfo } from '../shared/types.js';
import { hashPassword } from './auth.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'wealthon.sqlite');

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads', 'thumbnails');
export const EBOOKS_DIR = path.resolve(DATA_DIR, 'ebooks');
export const CHAT_AUDIO_DIR = path.resolve(DATA_DIR, 'chat-audio');
export const CHAT_IMAGES_DIR = path.resolve(DATA_DIR, 'chat-images');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(EBOOKS_DIR, { recursive: true });
fs.mkdirSync(CHAT_AUDIO_DIR, { recursive: true });
fs.mkdirSync(CHAT_IMAGES_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function checkpointDatabase(): void {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Non-fatal if another connection holds a read lock momentarily
  }
}

export function initDatabase(): void {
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

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      thumbnail_url TEXT NOT NULL DEFAULT '',
      badge TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 1,
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_courses (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      granted_at TEXT NOT NULL,
      PRIMARY KEY (student_id, course_id)
    );

    CREATE TABLE IF NOT EXISTS modules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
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

    CREATE TABLE IF NOT EXISTS quick_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL,
      image_url TEXT NOT NULL DEFAULT '',
      badge TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 1,
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      student_name TEXT NOT NULL,
      student_email TEXT NOT NULL,
      student_mobile TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT 'Course Support Request',
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'replied', 'resolved')),
      admin_reply TEXT NOT NULL DEFAULT '',
      replied_at TEXT,
      student_has_unread_reply INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS upgrade_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      student_name TEXT NOT NULL,
      student_email TEXT NOT NULL,
      student_mobile TEXT NOT NULL DEFAULT '',
      current_plan TEXT NOT NULL DEFAULT 'basic',
      amount_inr INTEGER NOT NULL DEFAULT 1000,
      wants_upgrade INTEGER NOT NULL DEFAULT 1,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS journal_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      student_name TEXT NOT NULL,
      student_email TEXT NOT NULL,
      student_mobile TEXT NOT NULL DEFAULT '',
      plan_tier TEXT NOT NULL DEFAULT 'premium',
      months INTEGER NOT NULL DEFAULT 2,
      note TEXT NOT NULL DEFAULT '',
      is_confirmed INTEGER NOT NULL DEFAULT 0,
      confirmed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ebooks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      description TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL,
      original_name TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      page_count INTEGER NOT NULL DEFAULT 0,
      visibility_mode TEXT NOT NULL DEFAULT 'all' CHECK (visibility_mode IN ('all', 'selected')),
      is_published INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ebook_students (
      ebook_id INTEGER NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      granted_at TEXT NOT NULL,
      PRIMARY KEY (ebook_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      sender_role TEXT NOT NULL CHECK (sender_role IN ('student', 'admin')),
      message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'voice')),
      body TEXT NOT NULL DEFAULT '',
      audio_file_name TEXT NOT NULL DEFAULT '',
      audio_mime_type TEXT NOT NULL DEFAULT '',
      audio_duration_seconds REAL NOT NULL DEFAULT 0,
      image_file_name TEXT NOT NULL DEFAULT '',
      image_mime_type TEXT NOT NULL DEFAULT '',
      is_read_by_admin INTEGER NOT NULL DEFAULT 0,
      is_read_by_student INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quick_link_clicks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quick_link_id INTEGER NOT NULL REFERENCES quick_links(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      clicked_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ebook_views (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ebook_id INTEGER NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      action TEXT NOT NULL DEFAULT 'view' CHECK (action IN ('view', 'download')),
      viewed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_secrets (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_type TEXT NOT NULL CHECK (user_type IN ('student', 'admin')),
      user_id INTEGER NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL UNIQUE REFERENCES students(id) ON DELETE CASCADE,
      certificate_code TEXT UNIQUE,
      recipient_name TEXT NOT NULL,
      course_name TEXT NOT NULL,
      join_date TEXT NOT NULL,
      completion_date TEXT NOT NULL,
      progress_percentage REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      is_early_grant INTEGER NOT NULL DEFAULT 0,
      student_note TEXT NOT NULL DEFAULT '',
      admin_note TEXT NOT NULL DEFAULT '',
      submitted_at TEXT NOT NULL,
      approved_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_lessons_module ON lessons(module_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_progress_student ON lesson_progress(student_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_type, user_id);
    CREATE INDEX IF NOT EXISTS idx_notice_reads_student ON notice_reads(student_id);
    CREATE INDEX IF NOT EXISTS idx_quick_links_order ON quick_links(sort_order, id);
    CREATE INDEX IF NOT EXISTS idx_student_courses_course ON student_courses(course_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_student ON support_tickets(student_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_upgrade_requests_student ON upgrade_requests(student_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_journal_claims_student ON journal_claims(student_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_ebooks_category ON ebooks(category, sort_order, id);
    CREATE INDEX IF NOT EXISTS idx_ebook_students_student ON ebook_students(student_id);
    CREATE INDEX IF NOT EXISTS idx_ebook_views_ebook ON ebook_views(ebook_id, viewed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ebook_views_student ON ebook_views(student_id, ebook_id);
    CREATE INDEX IF NOT EXISTS idx_chat_messages_student ON chat_messages(student_id, created_at, id);
    CREATE INDEX IF NOT EXISTS idx_chat_messages_unread_admin ON chat_messages(sender_role, is_read_by_admin);
    CREATE INDEX IF NOT EXISTS idx_quick_link_clicks_link ON quick_link_clicks(quick_link_id, clicked_at DESC);
    CREATE INDEX IF NOT EXISTS idx_quick_link_clicks_student ON quick_link_clicks(student_id, quick_link_id);
    CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_type, user_id);
    CREATE INDEX IF NOT EXISTS idx_certificates_status ON certificates(status, updated_at DESC);
  `);

  const now = new Date().toISOString();

  // Safe migration for journal_claims missing journal_id / journal_password columns
  const claimCols = db.prepare('PRAGMA table_info(journal_claims)').all() as Array<{ name: string }>;
  if (!claimCols.some((c) => c.name === 'journal_id')) {
    db.exec("ALTER TABLE journal_claims ADD COLUMN journal_id TEXT NOT NULL DEFAULT ''");
  }
  if (!claimCols.some((c) => c.name === 'journal_password')) {
    db.exec("ALTER TABLE journal_claims ADD COLUMN journal_password TEXT NOT NULL DEFAULT ''");
  }

  // Safe migration for existing databases missing course_id on modules
  const moduleCols = db.prepare('PRAGMA table_info(modules)').all() as Array<{ name: string }>;
  if (!moduleCols.some((c) => c.name === 'course_id')) {
    db.exec('ALTER TABLE modules ADD COLUMN course_id INTEGER');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_modules_course ON modules(course_id, sort_order);');

  // Safe migration for existing databases missing plan_tier or terms columns
  const studentCols = db.prepare('PRAGMA table_info(students)').all() as Array<{ name: string }>;
  if (!studentCols.some((c) => c.name === 'plan_tier')) {
    db.exec("ALTER TABLE students ADD COLUMN plan_tier TEXT NOT NULL DEFAULT 'basic'");
  }
  if (!studentCols.some((c) => c.name === 'terms_accepted')) {
    db.exec('ALTER TABLE students ADD COLUMN terms_accepted INTEGER NOT NULL DEFAULT 0');
  }
  if (!studentCols.some((c) => c.name === 'terms_accepted_at')) {
    db.exec('ALTER TABLE students ADD COLUMN terms_accepted_at TEXT');
  }
  if (!studentCols.some((c) => c.name === 'last_active_at')) {
    db.exec('ALTER TABLE students ADD COLUMN last_active_at TEXT');
    db.exec('UPDATE students SET last_active_at = COALESCE(last_login_at, created_at) WHERE last_active_at IS NULL');
  }
  if (!studentCols.some((c) => c.name === 'last_inactivity_push_at')) {
    db.exec('ALTER TABLE students ADD COLUMN last_inactivity_push_at TEXT');
  }

  // Safe migration for push_subscriptions to tag installed mobile app subscriptions only
  const pushSubCols = db.prepare('PRAGMA table_info(push_subscriptions)').all() as Array<{ name: string }>;
  if (!pushSubCols.some((c) => c.name === 'is_installed_app')) {
    db.exec('ALTER TABLE push_subscriptions ADD COLUMN is_installed_app INTEGER NOT NULL DEFAULT 0');
  }

  // Safe migration for chat_messages table to support 'image' message_type & photo columns
  const chatTableSqlRow = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'chat_messages'")
    .get() as { sql?: string } | undefined;
  const chatTableSql = chatTableSqlRow?.sql || '';
  if (chatTableSql && !chatTableSql.includes("'image'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec(`
        BEGIN TRANSACTION;
        CREATE TABLE chat_messages_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          sender_role TEXT NOT NULL CHECK (sender_role IN ('student', 'admin')),
          message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'voice')),
          body TEXT NOT NULL DEFAULT '',
          audio_file_name TEXT NOT NULL DEFAULT '',
          audio_mime_type TEXT NOT NULL DEFAULT '',
          audio_duration_seconds REAL NOT NULL DEFAULT 0,
          image_file_name TEXT NOT NULL DEFAULT '',
          image_mime_type TEXT NOT NULL DEFAULT '',
          is_read_by_admin INTEGER NOT NULL DEFAULT 0,
          is_read_by_student INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        INSERT INTO chat_messages_new
          (id, student_id, sender_role, message_type, body, audio_file_name,
           audio_mime_type, audio_duration_seconds, image_file_name, image_mime_type,
           is_read_by_admin, is_read_by_student, created_at)
        SELECT id, student_id, sender_role, message_type, body, audio_file_name,
               audio_mime_type, audio_duration_seconds, '', '',
               is_read_by_admin, is_read_by_student, created_at
        FROM chat_messages;
        DROP TABLE chat_messages;
        ALTER TABLE chat_messages_new RENAME TO chat_messages;
        CREATE INDEX IF NOT EXISTS idx_chat_messages_student ON chat_messages(student_id, created_at, id);
        CREATE INDEX IF NOT EXISTS idx_chat_messages_unread_admin ON chat_messages(sender_role, is_read_by_admin);
        COMMIT;
      `);
    } catch (err) {
      try { db.exec('ROLLBACK;'); } catch { /* ignore */ }
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  } else {
    const chatCols = db.prepare('PRAGMA table_info(chat_messages)').all() as Array<{ name: string }>;
    if (!chatCols.some((c) => c.name === 'image_file_name')) {
      db.exec("ALTER TABLE chat_messages ADD COLUMN image_file_name TEXT NOT NULL DEFAULT ''");
    }
    if (!chatCols.some((c) => c.name === 'image_mime_type')) {
      db.exec("ALTER TABLE chat_messages ADD COLUMN image_mime_type TEXT NOT NULL DEFAULT ''");
    }
  }

  // Safe migration for existing sessions table missing device tracking columns
  const sessionCols = db.prepare('PRAGMA table_info(sessions)').all() as Array<{ name: string }>;
  if (!sessionCols.some((c) => c.name === 'session_id')) {
    db.exec('ALTER TABLE sessions ADD COLUMN session_id TEXT');
  }
  if (!sessionCols.some((c) => c.name === 'device_label')) {
    db.exec("ALTER TABLE sessions ADD COLUMN device_label TEXT NOT NULL DEFAULT 'Web Browser'");
  }
  if (!sessionCols.some((c) => c.name === 'last_seen_at')) {
    db.exec('ALTER TABLE sessions ADD COLUMN last_seen_at TEXT');
  }
  db.prepare(
    "UPDATE sessions SET session_id = lower(hex(randomblob(8))) WHERE session_id IS NULL OR session_id = ''"
  ).run();
  db.prepare(
    "UPDATE sessions SET last_seen_at = created_at WHERE last_seen_at IS NULL OR last_seen_at = ''"
  ).run();

  // Seed one default welcome notice only if none exist yet
  const noticeCountRow = db.prepare('SELECT COUNT(*) AS count FROM notices').get() as {
    count: number;
  };
  if (noticeCountRow.count === 0) {
    db.prepare(
      'INSERT INTO notices (title, message, is_important, created_at, updated_at) VALUES (?, ?, 1, ?, ?)'
    ).run(
      'Welcome to WealthOn Trading Academy',
      'Welcome to your Algo Trading Setup student portal. For account security, each student ID can be signed in on up to 2 devices at a time. If you try to sign in on a 3rd device, you can sign out one of your active devices right from the login limit screen. Student sessions automatically sign out after 8 hours. Check this Notices page anytime for new class updates and academy announcements.',
      now,
      now
    );
  }

  // Seed default academy settings if not present
  const defaultSettings: Record<keyof AcademyInfo, string> = {
    academyName: 'WealthOn Trading Academy',
    courseName: 'Algo Trading Setup',
    tagline: 'Structured algo trading education built for disciplined execution.',
    supportEmail: 'help.wealthon@gmail.com',
    supportPhone: '8547742160',
    courseOverview:
      'Step-by-step recorded video training covering market fundamentals, intraday structure, candlestick analysis, chart interfaces, option chains, and ready-made algo deployment setup.',
    announcement:
      'Welcome to WealthOn Trading Academy. Follow each module sequentially to complete your algo trading setup.',
  };

  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO academy_settings (key, value, updated_at) VALUES (?, ?, ?)'
  );
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v, now);
  }

  // Migrate legacy seeded placeholder contact & course name if unchanged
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

  // One-time initial admin seed from env ONLY when zero admin accounts exist.
  // Once an admin account is created or its password is changed inside the portal, it stays permanently untouched across restarts and updates.
  const envAdminId = (process.env.ADMIN_ID || 'Wealthonadmin').trim();
  const envAdminPassword = (process.env.ADMIN_INITIAL_PASSWORD || '').trim();
  const existingAdminCount = (
    db.prepare('SELECT COUNT(*) AS count FROM admin_accounts').get() as { count: number }
  ).count;
  if (existingAdminCount === 0 && envAdminPassword.length >= 6) {
    const { hash, salt } = hashPassword(envAdminPassword);
    db.prepare(
      'INSERT OR IGNORE INTO admin_accounts (admin_id, password_hash, password_salt, updated_at) VALUES (?, ?, ?, ?)'
    ).run(envAdminId, hash, salt, now);
  }

  // One-time import: load the exact 6 modules & 8 lessons from the WealthOn Course Google Drive folder
  const importedFlag = db
    .prepare("SELECT value FROM academy_settings WHERE key = 'seeded_wealthon_drive_v1'")
    .get() as { value: string } | undefined;

  if (!importedFlag) {
    // Safety guard: never re-seed once any modules or courses exist, and always persist the flag
    const existingModCount = (
      db.prepare('SELECT COUNT(*) AS count FROM modules').get() as { count: number }
    ).count;
    const existingCourseCount = (
      db.prepare('SELECT COUNT(*) AS count FROM courses').get() as { count: number }
    ).count;
    if (existingModCount === 0 && existingCourseCount === 0) {
      const wealthOnCourse = [
        {
          title: 'Module 01 - Basics of Stock Market (Beginner)',
          description: 'Foundation classes covering stock market essentials for beginners.',
          lessons: [
            {
              title: 'Class 1',
              description: 'Basics of Stock Market — Recorded Class 1.',
              videoId: '_sdfew3BfAU',
              thumb: '/assets/aistudio/thumbnails/v2_m1_class1.jpg',
              durationSeconds: 0,
            },
            {
              title: 'Class 2',
              description: 'Basics of Stock Market — Recorded Class 2.',
              videoId: 'Zi35tP9em5Y',
              thumb: '/assets/aistudio/thumbnails/v2_m1_class2.jpg',
              durationSeconds: 0,
            },
            {
              title: 'Class 3',
              description: 'Basics of Stock Market — Recorded Class 3.',
              videoId: 'RIk4UMBUN3c',
              thumb: '/assets/aistudio/thumbnails/v2_m1_class3.jpg',
              durationSeconds: 0,
            },
          ],
        },
        {
          title: 'Module 02 – Intraday Trading (Beginner)',
          description: 'Core intraday trading concepts and beginner execution fundamentals.',
          lessons: [
            {
              title: 'Class 1',
              description: 'Intraday Trading (Beginner) — Recorded Class 1.',
              videoId: '-n9hxzrgllc',
              thumb: '/assets/aistudio/thumbnails/v2_m2_class1.jpg',
              durationSeconds: 0,
            },
          ],
        },
        {
          title: 'Module 03 - Candlestick Basics (Beginner)',
          description: 'Learn candlestick anatomy, buyer/seller psychology, and key patterns.',
          lessons: [
            {
              title: 'Class 1',
              description: 'Candlestick Basics (Beginner) — Recorded Class 1.',
              videoId: 'lNqpzE8rvnA',
              thumb: '/assets/aistudio/thumbnails/v2_m3_class1.jpg',
              durationSeconds: 0,
            },
          ],
        },
        {
          title: 'Module 4 – Understanding the Trading Chart Interface',
          description: 'Navigate trading charts, timeframes, tools, and workspace layouts confidently.',
          lessons: [
            {
              title: 'Class 1',
              description: 'Understanding the Trading Chart Interface — Recorded Class 1.',
              videoId: 'DOtiOkF_cMU',
              thumb: '/assets/aistudio/thumbnails/v2_m4_class1.jpg',
              durationSeconds: 0,
            },
          ],
        },
        {
          title: 'Module 5 – Understanding the Option Chain (Beginner Level)',
          description: 'Read calls, puts, strikes, moneyness, and option chain structure.',
          lessons: [
            {
              title: 'Class 1',
              description: 'Understanding the Option Chain (Beginner Level) — Recorded Class 1.',
              videoId: '-VDP6RL82RY',
              thumb: '/assets/aistudio/thumbnails/v2_m5_class1.jpg',
              durationSeconds: 0,
            },
          ],
        },
        {
          title: 'Module 6 – Ready-Made Algo Deployment Guidance (Important)',
          description: 'Step-by-step guidance for deploying the ready-made algorithmic setup safely.',
          lessons: [
            {
              title: 'Algo Deploy Guidance Video 1',
              description: 'Ready-Made Algo Deployment Guidance — Video 1.',
              videoId: 'ob4_toCSULs',
              thumb: '/assets/aistudio/thumbnails/v2_m6_video1.jpg',
              durationSeconds: 0,
            },
          ],
        },
      ];

      const insertMod = db.prepare(
        'INSERT INTO modules (title, description, sort_order, is_published, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)'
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
            `https://www.youtube.com/watch?v=${lesson.videoId}`,
            lesson.videoId,
            lesson.thumb,
            lesson.durationSeconds,
            lIdx + 1,
            now,
            now
          );
        });
      });
    }

    // Always mark seeded so deleting all modules later can NEVER re-insert defaults
    db.prepare(
      "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('seeded_wealthon_drive_v1', '1', ?)"
    ).run(now);
    db.prepare(
      "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('cleared_initial_demo_v1', '1', ?)"
    ).run(now);
  }

  // One-time cleanup: clear placeholder 1800s/1200s Drive video durations so wrong minutes are not shown
  const clearedDurFlag = db
    .prepare("SELECT value FROM academy_settings WHERE key = 'cleared_drive_fake_dur_v1'")
    .get() as { value: string } | undefined;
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

  // One-time migration: assign custom color-coded instructor thumbnails for every video lesson
  const thumbsFlag = db
    .prepare("SELECT value FROM academy_settings WHERE key = 'assigned_custom_thumbs_v1'")
    .get() as { value: string } | undefined;
  if (!thumbsFlag) {
    const thumbMap: Record<string, string> = {
      'gdrive:1PmdHdiGq_zkjIwlXJPVBmOcNeN6xg6nR': '/assets/aistudio/thumbnails/m1_class1.jpg',
      'gdrive:1OO3sSafVEQgvP3bTtYHC_2EtHWwHx1Ov': '/assets/aistudio/thumbnails/m1_class2.jpg',
      'gdrive:1E16p7FgjtnhE-7ieiHIpqm1xqP-XLDiL': '/assets/aistudio/thumbnails/m1_class3.jpg',
      'gdrive:1jMK32RWhz2BqfgBstTLfuPpFRyCN3uIR': '/assets/aistudio/thumbnails/m2_class1.jpg',
      'gdrive:1Mn5Msou3FpgRsjHy5vtuwQvGWb9WD8cK': '/assets/aistudio/thumbnails/m3_class1.jpg',
      'gdrive:1kg104GyZehtt23G9vMmMqKJ-PSfU9A6N': '/assets/aistudio/thumbnails/m4_class1.jpg',
      'gdrive:1siDxwVeqANUdhCsG110M2axKkckjzvsd': '/assets/aistudio/thumbnails/m5_class1.jpg',
      'gdrive:1XlU3_wsMn-V9ZFkGawBM0GcIzLxkEVNj': '/assets/aistudio/thumbnails/m6_video1.jpg',
    };
    const updateThumb = db.prepare(
      'UPDATE lessons SET thumbnail_url = ?, updated_at = ? WHERE youtube_video_id = ?'
    );
    for (const [videoId, thumbUrl] of Object.entries(thumbMap)) {
      updateThumb.run(thumbUrl, now, videoId);
    }
    db.prepare(
      "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('assigned_custom_thumbs_v1', '1', ?)"
    ).run(now);
  }

  // One-time migration: replace all video thumbnails with WealthOn logo-branded v2 thumbnails (no human photos)
  const logoThumbsFlag = db
    .prepare("SELECT value FROM academy_settings WHERE key = 'assigned_logo_thumbs_v2'")
    .get() as { value: string } | undefined;
  if (!logoThumbsFlag) {
    const logoThumbMap: Record<string, string> = {
      'gdrive:1PmdHdiGq_zkjIwlXJPVBmOcNeN6xg6nR': '/assets/aistudio/thumbnails/v2_m1_class1.jpg',
      'gdrive:1OO3sSafVEQgvP3bTtYHC_2EtHWwHx1Ov': '/assets/aistudio/thumbnails/v2_m1_class2.jpg',
      'gdrive:1E16p7FgjtnhE-7ieiHIpqm1xqP-XLDiL': '/assets/aistudio/thumbnails/v2_m1_class3.jpg',
      'gdrive:1jMK32RWhz2BqfgBstTLfuPpFRyCN3uIR': '/assets/aistudio/thumbnails/v2_m2_class1.jpg',
      'gdrive:1Mn5Msou3FpgRsjHy5vtuwQvGWb9WD8cK': '/assets/aistudio/thumbnails/v2_m3_class1.jpg',
      'gdrive:1kg104GyZehtt23G9vMmMqKJ-PSfU9A6N': '/assets/aistudio/thumbnails/v2_m4_class1.jpg',
      'gdrive:1siDxwVeqANUdhCsG110M2axKkckjzvsd': '/assets/aistudio/thumbnails/v2_m5_class1.jpg',
      'gdrive:1XlU3_wsMn-V9ZFkGawBM0GcIzLxkEVNj': '/assets/aistudio/thumbnails/v2_m6_video1.jpg',
    };
    const updateLogoThumb = db.prepare(
      'UPDATE lessons SET thumbnail_url = ?, updated_at = ? WHERE youtube_video_id = ?'
    );
    for (const [videoId, thumbUrl] of Object.entries(logoThumbMap)) {
      updateLogoThumb.run(thumbUrl, now, videoId);
    }
    db.prepare(
      "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('assigned_logo_thumbs_v2', '1', ?)"
    ).run(now);
  }

  // One-time migration: add Module 1 Class 4 (YouTube lesson) without touching existing data
  const m1c4Flag = db
    .prepare("SELECT value FROM academy_settings WHERE key = 'added_m1_class4_yt_v1'")
    .get() as { value: string } | undefined;
  if (!m1c4Flag) {
    const mod1 = db
      .prepare('SELECT id FROM modules ORDER BY sort_order ASC, id ASC LIMIT 1')
      .get() as { id: number } | undefined;
    const existingYt = db
      .prepare('SELECT id FROM lessons WHERE youtube_video_id = ?')
      .get('fcnDmrtj6Sk') as { id: number } | undefined;
    if (mod1 && !existingYt) {
      db.prepare(
        `INSERT INTO lessons
          (module_id, title, description, youtube_url, youtube_video_id, thumbnail_url, duration_seconds, sort_order, is_published, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(
        mod1.id,
        'Class 4',
        'Basics of Stock Market — Recorded Class 4.',
        'https://www.youtube.com/watch?v=fcnDmrtj6Sk',
        'fcnDmrtj6Sk',
        '/assets/aistudio/thumbnails/v2_m1_class4.jpg',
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

  // One-time safe in-place migration: replace all Google Drive lessons with YouTube links while preserving old IDs, progress, and v2 thumbnails
  const replacedDriveFlag = db
    .prepare("SELECT value FROM academy_settings WHERE key = 'replaced_drive_with_youtube_v1'")
    .get() as { value: string } | undefined;
  if (!replacedDriveFlag) {
    const driveToYouTube: Array<{ driveId: string; videoId: string; thumb: string }> = [
      {
        driveId: 'gdrive:1PmdHdiGq_zkjIwlXJPVBmOcNeN6xg6nR',
        videoId: '_sdfew3BfAU',
        thumb: '/assets/aistudio/thumbnails/v2_m1_class1.jpg',
      },
      {
        driveId: 'gdrive:1OO3sSafVEQgvP3bTtYHC_2EtHWwHx1Ov',
        videoId: 'Zi35tP9em5Y',
        thumb: '/assets/aistudio/thumbnails/v2_m1_class2.jpg',
      },
      {
        driveId: 'gdrive:1E16p7FgjtnhE-7ieiHIpqm1xqP-XLDiL',
        videoId: 'RIk4UMBUN3c',
        thumb: '/assets/aistudio/thumbnails/v2_m1_class3.jpg',
      },
      {
        driveId: 'gdrive:1jMK32RWhz2BqfgBstTLfuPpFRyCN3uIR',
        videoId: '-n9hxzrgllc',
        thumb: '/assets/aistudio/thumbnails/v2_m2_class1.jpg',
      },
      {
        driveId: 'gdrive:1Mn5Msou3FpgRsjHy5vtuwQvGWb9WD8cK',
        videoId: 'lNqpzE8rvnA',
        thumb: '/assets/aistudio/thumbnails/v2_m3_class1.jpg',
      },
      {
        driveId: 'gdrive:1kg104GyZehtt23G9vMmMqKJ-PSfU9A6N',
        videoId: 'DOtiOkF_cMU',
        thumb: '/assets/aistudio/thumbnails/v2_m4_class1.jpg',
      },
      {
        driveId: 'gdrive:1siDxwVeqANUdhCsG110M2axKkckjzvsd',
        videoId: '-VDP6RL82RY',
        thumb: '/assets/aistudio/thumbnails/v2_m5_class1.jpg',
      },
      {
        driveId: 'gdrive:1XlU3_wsMn-V9ZFkGawBM0GcIzLxkEVNj',
        videoId: 'ob4_toCSULs',
        thumb: '/assets/aistudio/thumbnails/v2_m6_video1.jpg',
      },
    ];

    const updateLessonVideo = db.prepare(
      `UPDATE lessons
       SET youtube_url = ?,
           youtube_video_id = ?,
           thumbnail_url = CASE WHEN thumbnail_url = '' THEN ? ELSE thumbnail_url END,
           updated_at = ?
       WHERE youtube_video_id = ?`
    );

    db.exec('BEGIN TRANSACTION;');
    try {
      for (const item of driveToYouTube) {
        updateLessonVideo.run(
          `https://www.youtube.com/watch?v=${item.videoId}`,
          item.videoId,
          item.thumb,
          now,
          item.driveId
        );
      }
      db.prepare(
        "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('replaced_drive_with_youtube_v1', '1', ?)"
      ).run(now);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  // One-time idempotent seed: official WealthOn Quick Links
  const quickLinksSeeded = db
    .prepare("SELECT value FROM academy_settings WHERE key = 'seeded_quick_links_v1'")
    .get() as { value: string } | undefined;
  if (!quickLinksSeeded) {
    const existingQlCount = (
      db.prepare('SELECT COUNT(*) AS count FROM quick_links').get() as { count: number }
    ).count;
    if (existingQlCount === 0) {
      const initialQuickLinks = [
        {
          title: 'Dhan Broker & Trading Account',
          description: "Open your Dhan trading account with exclusive WealthOn benefits — don't miss it.",
          url: 'https://login.dhan.co/?location=DH_WEB&refer=ORQPJ74320',
          imageUrl: '/src/assets/images/ql_dhan_broker_hq_1797944378085.jpg',
          badge: 'Broker',
        },
        {
          title: 'DhanHQ — APIs & Ready-Made Algo',
          description: 'Your one-stop solution for Algo trading, ready-made strategies, and APIs.',
          url: 'https://partner-login.dhan.co/?consentID=5ef54060-2ca7-40da-8c02-18aa955b1509',
          imageUrl: '/src/assets/images/ql_dhanhq_algo_hq_1797944380373.jpg',
          badge: 'Algo & API',
        },
        {
          title: 'Create & Deploy in Dhan Cloud AI',
          description: 'Create and deploy your trading strategy seamlessly inside Dhan Cloud AI.',
          url: 'https://cloud.dhanhq.co/',
          imageUrl: '/src/assets/images/ql_dhan_cloud_hq_1797944379118.jpg',
          badge: 'Cloud AI',
        },
        {
          title: 'WealthOn Trading Journal Login',
          description: 'Log your trades, analyze performance, and stay disciplined every session.',
          url: 'https://wealthonjournal.in/',
          imageUrl: '/src/assets/images/ql_trading_journal_1797942422255.jpg',
          badge: 'Journal',
        },
        {
          title: 'WealthOn Risk Calculator',
          description: 'Calculate position sizing, stop-loss risk, and capital allocation before trading.',
          url: 'https://wealthonriskcalculator.netlify.app/',
          imageUrl: '/src/assets/images/ql_risk_calculator_1797942423833.jpg',
          badge: 'Tool',
        },
        {
          title: 'WealthOn Community (WhatsApp)',
          description: 'Connect with fellow WealthOn traders, share insights, and stay updated together.',
          url: 'https://chat.whatsapp.com/G1K71fTDXwlHXvq1F2SP7b',
          imageUrl: '/src/assets/images/ql_whatsapp_community_1797942424254.jpg',
          badge: 'Community',
        },
        {
          title: 'WealthOn WhatsApp Channel',
          description: 'Follow the official WealthOn channel for announcements, alerts, and updates.',
          url: 'https://whatsapp.com/channel/0029Vb9BfDgDDmFLRynKzt1u',
          imageUrl: '/src/assets/images/ql_whatsapp_channel_1797942425223.jpg',
          badge: 'Channel',
        },
      ];

      const insertQl = db.prepare(
        `INSERT INTO quick_links (title, description, url, image_url, badge, sort_order, is_published, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
      );
      initialQuickLinks.forEach((ql, idx) => {
        insertQl.run(ql.title, ql.description, ql.url, ql.imageUrl, ql.badge, idx + 1, now, now);
      });
    }
    db.prepare(
      "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('seeded_quick_links_v1', '1', ?)"
    ).run(now);
  }

  // One-time idempotent migration: upgrade Dhan, DhanHQ & Dhan Cloud AI Quick Link banners to centered HQ brand logos
  const dhanHqMigrated = db
    .prepare("SELECT value FROM academy_settings WHERE key = 'migrated_quick_links_dhan_hq_v1'")
    .get() as { value: string } | undefined;
  if (!dhanHqMigrated) {
    const updateQlImg = db.prepare(
      'UPDATE quick_links SET image_url = ?, updated_at = ? WHERE url = ? AND image_url = ?'
    );
    updateQlImg.run(
      '/src/assets/images/ql_dhan_broker_hq_1797944378085.jpg',
      now,
      'https://login.dhan.co/?location=DH_WEB&refer=ORQPJ74320',
      '/src/assets/images/ql_dhan_broker_1797942422806.jpg'
    );
    updateQlImg.run(
      '/src/assets/images/ql_dhanhq_algo_hq_1797944380373.jpg',
      now,
      'https://partner-login.dhan.co/?consentID=5ef54060-2ca7-40da-8c02-18aa955b1509',
      '/src/assets/images/ql_dhanhq_algo_1797942423823.jpg'
    );
    updateQlImg.run(
      '/src/assets/images/ql_dhan_cloud_hq_1797944379118.jpg',
      now,
      'https://cloud.dhanhq.co/',
      '/src/assets/images/ql_dhan_cloud_ai_1797942421251.jpg'
    );
    db.prepare(
      "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('migrated_quick_links_dhan_hq_v1', '1', ?)"
    ).run(now);
  }

  // One-time idempotent migration: multi-course catalog with course-level student access control
  const multiCourseMigrated = db
    .prepare("SELECT value FROM academy_settings WHERE key = 'migrated_multi_courses_v1'")
    .get() as { value: string } | undefined;
  if (!multiCourseMigrated) {
    db.exec('BEGIN TRANSACTION;');
    try {
      const existingCourseTotal = (
        db.prepare('SELECT COUNT(*) AS count FROM courses').get() as { count: number }
      ).count;

      const insertCourse = db.prepare(
        `INSERT INTO courses (title, description, thumbnail_url, badge, sort_order, is_published, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      );

      // 1. Flagship existing course
      let flagshipCourse = db
        .prepare('SELECT id FROM courses WHERE sort_order = 1 ORDER BY id ASC LIMIT 1')
        .get() as { id: number } | undefined;
      if (!flagshipCourse && existingCourseTotal === 0) {
        const res1 = insertCourse.run(
          'Ready Made Algo Full Guidance & Basics of Indian Stock Market',
          'Step-by-step recorded video training covering Indian stock market basics, intraday trading, candlesticks, chart reading, option chain fundamentals, and ready-made algo deployment guidance.',
          '/src/assets/images/course_ready_algo_basics_1797956769587.jpg',
          'Flagship',
          1,
          now,
          now
        );
        flagshipCourse = { id: Number(res1.lastInsertRowid) };
      }

      if (flagshipCourse) {
        // Attach all existing modules without a course_id to the flagship course (preserves every ID, lesson & progress)
        db.prepare('UPDATE modules SET course_id = ? WHERE course_id IS NULL OR course_id = 0').run(
          flagshipCourse.id
        );

        // Update default academy courseName display to match the flagship course title
        db.prepare(
          "UPDATE academy_settings SET value = 'Ready Made Algo Full Guidance & Basics of Indian Stock Market', updated_at = ? WHERE key = 'courseName' AND value IN ('Algo Trading Setup', 'Basic Of Stock Market And Option Trading')"
        ).run(now);

        // Grant every existing approved student access to Course 1 so no active student loses access
        const existingApprovedStudents = db
          .prepare("SELECT id FROM students WHERE approval_status = 'approved'")
          .all() as Array<{ id: number }>;
        const grantStmt = db.prepare(
          'INSERT OR IGNORE INTO student_courses (student_id, course_id, granted_at) VALUES (?, ?, ?)'
        );
        for (const s of existingApprovedStudents) {
          grantStmt.run(s.id, flagshipCourse.id, now);
        }
      }

      // Only seed the extra starter courses on a brand-new database with zero pre-existing courses
      if (existingCourseTotal === 0) {
        const insertMod = db.prepare(
          'INSERT INTO modules (course_id, title, description, sort_order, is_published, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)'
        );
        const insertLesson = db.prepare(
          `INSERT INTO lessons
            (module_id, title, description, youtube_url, youtube_video_id, thumbnail_url, duration_seconds, sort_order, is_published, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1, ?, ?)`
        );

        // 2. Dhan Cloud for Algo Traders
        const existingDhanCloud = db
          .prepare("SELECT id FROM courses WHERE title = 'Dhan Cloud for Algo Traders' LIMIT 1")
          .get() as { id: number } | undefined;
        if (!existingDhanCloud) {
          const res2 = insertCourse.run(
            'Dhan Cloud for Algo Traders',
            'Introducing Dhan Cloud for Algo Traders: Deploy & Run Strategies Directly on DhanHQ.',
            '/src/assets/images/course_dhan_cloud_algo_1797956770730.jpg',
            'Algo Cloud',
            2,
            now,
            now
          );
          const c2Id = Number(res2.lastInsertRowid);
          const mod2 = insertMod.run(
            c2Id,
            'Module 01 - Dhan Cloud Deployment',
            'Learn how to deploy and run your algorithmic trading strategies directly on DhanHQ Cloud.',
            1,
            now,
            now
          );
          insertLesson.run(
            Number(mod2.lastInsertRowid),
            'Introducing Dhan Cloud for Algo Traders',
            'Introducing Dhan Cloud for Algo Traders: Deploy & Run Strategies Directly on DhanHQ.',
            'https://www.youtube.com/watch?v=tGx51-PzMEY',
            'tGx51-PzMEY',
            '/src/assets/images/course_dhan_cloud_algo_1797956770730.jpg',
            1,
            now,
            now
          );
        }

        // 3. Smart Money Concepts Guide (Full SMC Course)
        const existingSmc = db
          .prepare("SELECT id FROM courses WHERE title LIKE 'Smart Money Concepts Guide%' LIMIT 1")
          .get() as { id: number } | undefined;
        if (!existingSmc) {
          const res3 = insertCourse.run(
            'Smart Money Concepts Guide (Full SMC Course)',
            'Complete Smart Money Concepts trading guide covering market structure, order blocks, liquidity sweeps, and institutional setups.',
            '/src/assets/images/course_smc_full_guide_1797956771589.jpg',
            'Full Course',
            3,
            now,
            now
          );
          const c3Id = Number(res3.lastInsertRowid);
          const mod3 = insertMod.run(
            c3Id,
            'Module 01 - Full SMC Course',
            'Complete Smart Money Concepts video training module.',
            1,
            now,
            now
          );
          insertLesson.run(
            Number(mod3.lastInsertRowid),
            'Smart Money Concepts Guide (Full SMC Course)',
            'Complete Smart Money Concepts training guide from foundation to execution.',
            'https://www.youtube.com/watch?v=zrkfntcsorg',
            'zrkfntcsorg',
            '/src/assets/images/course_smc_full_guide_1797956771589.jpg',
            1,
            now,
            now
          );
        }
      }

      db.prepare(
        "INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES ('migrated_multi_courses_v1', '1', ?)"
      ).run(now);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  checkpointDatabase();
}


export function getAcademySettings(): AcademyInfo {
  const rows = db.prepare('SELECT key, value FROM academy_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    academyName: map.get('academyName') ?? 'WealthOn Trading Academy',
    courseName: map.get('courseName') ?? 'Algo Trading Setup',
    tagline: map.get('tagline') ?? 'Structured algo trading education built for disciplined execution.',
    supportEmail: map.get('supportEmail') ?? 'help.wealthon@gmail.com',
    supportPhone: map.get('supportPhone') ?? '8547742160',
    courseOverview: map.get('courseOverview') ?? '',
    announcement: map.get('announcement') ?? '',
  };
}
