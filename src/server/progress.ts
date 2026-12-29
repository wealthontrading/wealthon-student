// Local aliases keep legacy server SQLite types independent of client Firestore string IDs
type AdminCourse = any;
type AdminLesson = any;
type AdminModule = any;
type AdminStats = any;
type AdminStudentDetail = any;
type AdminStudentRow = any;
type LessonProgressView = any;
type NoticeItem = any;
type QuickLinkItem = any;
type StudentCourseSummary = any;
type StudentDashboardSummary = any;
type StudentLesson = any;
type StudentModule = any;
type StudentProfile = any;
import fs from 'node:fs';
import path from 'node:path';
import { checkpointDatabase, db, EBOOKS_DIR, getAcademySettings } from './db.js';
import { defaultYouTubeThumbnail } from './youtube.js';

interface DbStudentRow {
  id: number;
  name: string;
  email: string;
  mobile: string;
  approval_status: 'pending' | 'approved' | 'rejected';
  plan_tier?: 'basic' | 'premium';
  is_active: number;
  created_at: string;
  last_login_at: string | null;
  terms_accepted?: number;
  terms_accepted_at?: string | null;
}

interface DbCourseRow {
  id: number;
  title: string;
  description: string;
  thumbnail_url: string;
  badge: string;
  sort_order: number;
  is_published: number;
  created_at: string;
  updated_at: string;
}

interface DbModuleRow {
  id: number;
  course_id?: number | null;
  title: string;
  description: string;
  sort_order: number;
  is_published: number;
  created_at: string;
  updated_at: string;
}

interface DbLessonRow {
  id: number;
  module_id: number;
  title: string;
  description: string;
  youtube_url: string;
  youtube_video_id: string;
  thumbnail_url: string;
  duration_seconds: number;
  sort_order: number;
  is_published: number;
  created_at: string;
  updated_at: string;
}

interface DbProgressRow {
  student_id: number;
  lesson_id: number;
  last_position_seconds: number;
  max_watched_seconds: number;
  watched_seconds_total: number;
  video_duration_seconds: number;
  watched_percentage: number;
  is_completed: number;
  last_watched_at: string | null;
}

export function mapStudentProfile(row: DbStudentRow): StudentProfile {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    mobile: row.mobile,
    approvalStatus: row.approval_status,
    planTier: row.plan_tier === 'premium' ? 'premium' : 'basic',
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
    termsAccepted: row.terms_accepted === 1,
    termsAcceptedAt: row.terms_accepted_at ?? null,
  };
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function getStudentCourseIds(studentId: number): number[] {
  const rows = db
    .prepare('SELECT course_id FROM student_courses WHERE student_id = ? ORDER BY course_id ASC')
    .all(studentId) as Array<{ course_id: number }>;
  return rows.map((r) => r.course_id);
}

export function setStudentCourses(studentId: number, courseIds: number[]): number[] {
  const uniqueIds = Array.from(
    new Set(courseIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))
  );
  const validRows =
    uniqueIds.length > 0
      ? (db
          .prepare(`SELECT id FROM courses WHERE id IN (${uniqueIds.map(() => '?').join(',')})`)
          .all(...uniqueIds) as Array<{ id: number }>)
      : [];
  const validIds = validRows.map((r) => r.id);
  const now = new Date().toISOString();

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('DELETE FROM student_courses WHERE student_id = ?').run(studentId);
    const ins = db.prepare(
      'INSERT OR IGNORE INTO student_courses (student_id, course_id, granted_at) VALUES (?, ?, ?)'
    );
    for (const cid of validIds) {
      ins.run(studentId, cid, now);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  return validIds;
}

export function getAdminCourses(): AdminCourse[] {
  const courseRows = db
    .prepare(
      `SELECT id, title, description, thumbnail_url, badge, sort_order, is_published, created_at, updated_at
       FROM courses ORDER BY sort_order ASC, id ASC`
    )
    .all() as unknown as DbCourseRow[];

  const modCounts = db
    .prepare('SELECT course_id, COUNT(*) AS count FROM modules GROUP BY course_id')
    .all() as Array<{ course_id: number | null; count: number }>;
  const modCountMap = new Map(modCounts.map((r) => [r.course_id ?? 0, r.count]));

  const lessonCounts = db
    .prepare(
      `SELECT m.course_id, COUNT(l.id) AS count
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id
       GROUP BY m.course_id`
    )
    .all() as Array<{ course_id: number | null; count: number }>;
  const lessonCountMap = new Map(lessonCounts.map((r) => [r.course_id ?? 0, r.count]));

  const enrolledCounts = db
    .prepare('SELECT course_id, COUNT(*) AS count FROM student_courses GROUP BY course_id')
    .all() as Array<{ course_id: number; count: number }>;
  const enrolledMap = new Map(enrolledCounts.map((r) => [r.course_id, r.count]));

  return courseRows.map((c) => ({
    id: c.id,
    title: c.title,
    description: c.description,
    thumbnailUrl: c.thumbnail_url,
    badge: c.badge,
    sortOrder: c.sort_order,
    isPublished: c.is_published === 1,
    totalModules: modCountMap.get(c.id) ?? 0,
    totalLessons: lessonCountMap.get(c.id) ?? 0,
    enrolledStudentsCount: enrolledMap.get(c.id) ?? 0,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  }));
}

export function buildStudentDashboard(studentId: number): StudentDashboardSummary | null {
  const studentRow = db
    .prepare(
      'SELECT id, name, email, mobile, approval_status, plan_tier, is_active, created_at, last_login_at, terms_accepted, terms_accepted_at FROM students WHERE id = ?'
    )
    .get(studentId) as DbStudentRow | undefined;

  if (!studentRow) return null;

  const unlockedCourseSet = new Set(getStudentCourseIds(studentId));

  const courseRows = db
    .prepare(
      `SELECT id, title, description, thumbnail_url, badge, sort_order, is_published, created_at, updated_at
       FROM courses WHERE is_published = 1 ORDER BY sort_order ASC, id ASC`
    )
    .all() as unknown as DbCourseRow[];

  const moduleRows = db
    .prepare(
      'SELECT id, course_id, title, description, sort_order, is_published, created_at, updated_at FROM modules WHERE is_published = 1 ORDER BY sort_order ASC, id ASC'
    )
    .all() as unknown as DbModuleRow[];

  const lessonRows = db
    .prepare(
      `SELECT l.id, l.module_id, l.title, l.description, l.youtube_url, l.youtube_video_id,
              l.thumbnail_url, l.duration_seconds, l.sort_order, l.is_published, l.created_at, l.updated_at
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id
       WHERE m.is_published = 1 AND l.is_published = 1
       ORDER BY l.sort_order ASC, l.id ASC`
    )
    .all() as unknown as DbLessonRow[];

  const progressRows = db
    .prepare(
      `SELECT student_id, lesson_id, last_position_seconds, max_watched_seconds,
              watched_seconds_total, video_duration_seconds, watched_percentage,
              is_completed, last_watched_at
       FROM lesson_progress WHERE student_id = ?`
    )
    .all(studentId) as unknown as DbProgressRow[];

  const progressByLesson = new Map<number, DbProgressRow>(progressRows.map((p) => [p.lesson_id, p]));
  const lessonsByModule = new Map<number, DbLessonRow[]>();
  for (const lesson of lessonRows) {
    const arr = lessonsByModule.get(lesson.module_id) ?? [];
    arr.push(lesson);
    lessonsByModule.set(lesson.module_id, arr);
  }

  const modulesByCourse = new Map<number, DbModuleRow[]>();
  for (const mod of moduleRows) {
    const cid = mod.course_id ?? 0;
    const arr = modulesByCourse.get(cid) ?? [];
    arr.push(mod);
    modulesByCourse.set(cid, arr);
  }

  let totalLessons = 0;
  let completedLessons = 0;
  let totalLessonPctSum = 0;

  let lastWatched: StudentDashboardSummary['lastWatchedLesson'] = null;
  let firstIncompleteLessonId: number | null = null;
  let firstLessonId: number | null = null;
  const allUnlockedModules: StudentModule[] = [];

  const courses: StudentCourseSummary[] = courseRows.map((c) => {
    const cMods = modulesByCourse.get(c.id) ?? [];
    const isUnlocked = unlockedCourseSet.has(c.id);

    // Count total modules & lessons for card preview without leaking locked video IDs
    let courseTotalLessons = 0;
    let courseCompletedLessons = 0;
    let coursePctSum = 0;
    let courseFirstIncomplete: number | null = null;
    let courseFirstLesson: number | null = null;
    let courseLastWatchedAt: string | null = null;
    let courseLastWatchedLessonId: number | null = null;

    if (!isUnlocked) {
      for (const mod of cMods) {
        courseTotalLessons += (lessonsByModule.get(mod.id) ?? []).length;
      }
      return {
        id: c.id,
        title: c.title,
        description: c.description,
        thumbnailUrl: c.thumbnail_url,
        badge: c.badge,
        sortOrder: c.sort_order,
        isPublished: c.is_published === 1,
        isUnlocked: false,
        totalModules: cMods.length,
        totalLessons: courseTotalLessons,
        completedLessons: 0,
        progressPercentage: 0,
        continueLessonId: null,
        modules: [],
      };
    }

    const builtModules: StudentModule[] = cMods.map((mod) => {
      const mLessons = lessonsByModule.get(mod.id) ?? [];
      let modCompleted = 0;
      let modPctSum = 0;

      const lessons: StudentLesson[] = mLessons.map((lesson) => {
        const p = progressByLesson.get(lesson.id);
        const effectiveDuration =
          p && p.video_duration_seconds > 0 ? p.video_duration_seconds : lesson.duration_seconds;
        const progress: LessonProgressView = {
          lessonId: lesson.id,
          lastPositionSeconds: p ? p.last_position_seconds : 0,
          watchedSecondsTotal: p ? p.watched_seconds_total : 0,
          videoDurationSeconds: effectiveDuration,
          watchedPercentage: p ? roundOneDecimal(Math.min(100, Math.max(0, p.watched_percentage))) : 0,
          isCompleted: p ? p.is_completed === 1 : false,
          lastWatchedAt: p ? p.last_watched_at : null,
        };

        if (courseFirstLesson === null) courseFirstLesson = lesson.id;
        if (courseFirstIncomplete === null && !progress.isCompleted) courseFirstIncomplete = lesson.id;
        if (firstLessonId === null) firstLessonId = lesson.id;
        if (firstIncompleteLessonId === null && !progress.isCompleted) firstIncompleteLessonId = lesson.id;

        if (progress.isCompleted) {
          modCompleted += 1;
          courseCompletedLessons += 1;
          completedLessons += 1;
        }
        modPctSum += progress.watchedPercentage;
        coursePctSum += progress.watchedPercentage;
        totalLessonPctSum += progress.watchedPercentage;
        courseTotalLessons += 1;
        totalLessons += 1;

        if (progress.lastWatchedAt) {
          if (!courseLastWatchedAt || progress.lastWatchedAt > courseLastWatchedAt) {
            courseLastWatchedAt = progress.lastWatchedAt;
            courseLastWatchedLessonId = lesson.id;
          }
          if (!lastWatched || progress.lastWatchedAt > lastWatched.lastWatchedAt) {
            lastWatched = {
              lessonId: lesson.id,
              lessonTitle: lesson.title,
              courseId: c.id,
              moduleId: mod.id,
              moduleTitle: mod.title,
              thumbnailUrl: lesson.thumbnail_url || defaultYouTubeThumbnail(lesson.youtube_video_id),
              watchedPercentage: progress.watchedPercentage,
              lastPositionSeconds: progress.lastPositionSeconds,
              durationSeconds: effectiveDuration,
              lastWatchedAt: progress.lastWatchedAt,
            };
          }
        }

        return {
          id: lesson.id,
          moduleId: lesson.module_id,
          title: lesson.title,
          description: lesson.description,
          youtubeUrl: '',
          youtubeVideoId: lesson.youtube_video_id,
          thumbnailUrl: lesson.thumbnail_url || defaultYouTubeThumbnail(lesson.youtube_video_id),
          durationSeconds: effectiveDuration,
          sortOrder: lesson.sort_order,
          isPublished: lesson.is_published === 1,
          progress,
        };
      });

      const modPct = mLessons.length > 0 ? roundOneDecimal(modPctSum / mLessons.length) : 0;

      const built: StudentModule = {
        id: mod.id,
        courseId: c.id,
        title: mod.title,
        description: mod.description,
        sortOrder: mod.sort_order,
        isPublished: mod.is_published === 1,
        totalLessons: mLessons.length,
        completedLessons: modCompleted,
        progressPercentage: modPct,
        lessons,
      };
      allUnlockedModules.push(built);
      return built;
    });

    const coursePct = courseTotalLessons > 0 ? roundOneDecimal(coursePctSum / courseTotalLessons) : 0;

    return {
      id: c.id,
      title: c.title,
      description: c.description,
      thumbnailUrl: c.thumbnail_url,
      badge: c.badge,
      sortOrder: c.sort_order,
      isPublished: c.is_published === 1,
      isUnlocked: true,
      totalModules: builtModules.length,
      totalLessons: courseTotalLessons,
      completedLessons: courseCompletedLessons,
      progressPercentage: coursePct,
      continueLessonId: courseLastWatchedLessonId ?? courseFirstIncomplete ?? courseFirstLesson,
      modules: builtModules,
    };
  });

  const lastWatchedLesson = lastWatched as StudentDashboardSummary['lastWatchedLesson'];
  const overallPct = totalLessons > 0 ? roundOneDecimal(totalLessonPctSum / totalLessons) : 0;
  const academy = getAcademySettings();

  const unreadNoticeRow = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM notices n
       LEFT JOIN notice_reads nr ON nr.notice_id = n.id AND nr.student_id = ?
       WHERE nr.notice_id IS NULL`
    )
    .get(studentId) as { count: number };

  return {
    courseName: academy.courseName,
    totalModules: allUnlockedModules.length,
    totalLessons,
    completedLessons,
    pendingLessons: Math.max(0, totalLessons - completedLessons),
    overallProgressPercentage: overallPct,
    courseCompleted: totalLessons > 0 && completedLessons === totalLessons,
    unreadNoticeCount: unreadNoticeRow.count,
    lastWatchedLesson,
    continueLessonId: lastWatchedLesson?.lessonId ?? firstIncompleteLessonId ?? firstLessonId,
    courses,
    modules: allUnlockedModules,
    student: mapStudentProfile(studentRow),
    academy,
  };
}

export function getAdminModules(courseId?: number): AdminModule[] {
  const moduleRows =
    courseId && courseId > 0
      ? (db
          .prepare(
            'SELECT id, course_id, title, description, sort_order, is_published, created_at, updated_at FROM modules WHERE course_id = ? ORDER BY sort_order ASC, id ASC'
          )
          .all(courseId) as unknown as DbModuleRow[])
      : (db
          .prepare(
            'SELECT id, course_id, title, description, sort_order, is_published, created_at, updated_at FROM modules ORDER BY sort_order ASC, id ASC'
          )
          .all() as unknown as DbModuleRow[]);

  const lessonRows = db
    .prepare(
      `SELECT id, module_id, title, description, youtube_url, youtube_video_id, thumbnail_url,
              duration_seconds, sort_order, is_published, created_at, updated_at
       FROM lessons ORDER BY sort_order ASC, id ASC`
    )
    .all() as unknown as DbLessonRow[];

  const byMod = new Map<number, AdminLesson[]>();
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
      updatedAt: l.updated_at,
    });
    byMod.set(l.module_id, arr);
  }

  return moduleRows.map((m) => ({
    id: m.id,
    courseId: m.course_id ?? undefined,
    title: m.title,
    description: m.description,
    sortOrder: m.sort_order,
    isPublished: m.is_published === 1,
    createdAt: m.created_at,
    updatedAt: m.updated_at,
    lessons: byMod.get(m.id) ?? [],
  }));
}

export function getAdminStudentsList(search?: string, statusFilter?: string): AdminStudentRow[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (search && search.trim()) {
    const q = `%${search.trim().toLowerCase()}%`;
    conditions.push('(LOWER(name) LIKE ? OR LOWER(email) LIKE ? OR LOWER(mobile) LIKE ?)');
    params.push(q, q, q);
  }

  if (statusFilter === 'pending' || statusFilter === 'approved' || statusFilter === 'rejected') {
    conditions.push('approval_status = ?');
    params.push(statusFilter);
  } else if (statusFilter === 'active') {
    conditions.push('is_active = 1');
  } else if (statusFilter === 'inactive') {
    conditions.push('is_active = 0');
  } else if (statusFilter === 'basic' || statusFilter === 'premium') {
    conditions.push('plan_tier = ?');
    params.push(statusFilter);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT id, name, email, mobile, approval_status, plan_tier, is_active, created_at, last_login_at, terms_accepted, terms_accepted_at
       FROM students ${whereClause}
       ORDER BY created_at DESC, id DESC`
    )
    .all(...params) as unknown as DbStudentRow[];

  const publishedLessonCountRow = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id
       WHERE m.is_published = 1 AND l.is_published = 1`
    )
    .get() as { count: number };
  const totalLessons = publishedLessonCountRow.count;

  const openResets = db
    .prepare("SELECT DISTINCT student_id FROM password_reset_requests WHERE status = 'open'")
    .all() as Array<{ student_id: number }>;
  const openResetSet = new Set(openResets.map((r) => r.student_id));

  const progressStmt = db.prepare(
    `SELECT lp.watched_percentage, lp.is_completed, lp.last_watched_at, l.title AS lesson_title
     FROM lesson_progress lp
     INNER JOIN lessons l ON l.id = lp.lesson_id
     INNER JOIN modules m ON m.id = l.module_id
     WHERE lp.student_id = ? AND m.is_published = 1 AND l.is_published = 1`
  );

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const onlineThresholdMs = 120_000; // active within last 2 minutes = Live
  const activeDeviceRows = db
    .prepare(
      "SELECT user_id, COUNT(*) AS count, MAX(last_seen_at) AS max_last_seen FROM sessions WHERE user_type = 'student' AND expires_at > ? GROUP BY user_id"
    )
    .all(nowIso) as Array<{ user_id: number; count: number; max_last_seen: string | null }>;
  const activeDevicesMap = new Map(activeDeviceRows.map((r) => [r.user_id, r.count]));
  const lastSeenMap = new Map(activeDeviceRows.map((r) => [r.user_id, r.max_last_seen || null]));
  const onlineSet = new Set(
    activeDeviceRows
      .filter((r) => r.max_last_seen && nowMs - new Date(r.max_last_seen).getTime() <= onlineThresholdMs)
      .map((r) => r.user_id)
  );

  const courseTitleRows = db
    .prepare('SELECT id, title FROM courses ORDER BY sort_order ASC, id ASC')
    .all() as Array<{ id: number; title: string }>;
  const courseTitleMap = new Map(courseTitleRows.map((c) => [c.id, c.title]));

  const enrollmentRows = db
    .prepare(
      `SELECT sc.student_id, sc.course_id
       FROM student_courses sc
       INNER JOIN courses c ON c.id = sc.course_id
       ORDER BY c.sort_order ASC, c.id ASC`
    )
    .all() as Array<{ student_id: number; course_id: number }>;
  const enrollmentsByStudent = new Map<number, number[]>();
  for (const er of enrollmentRows) {
    const arr = enrollmentsByStudent.get(er.student_id) ?? [];
    arr.push(er.course_id);
    enrollmentsByStudent.set(er.student_id, arr);
  }

  const publishedLessonsByCourse = new Map<number, number>();
  const lbcRows = db
    .prepare(
      `SELECT m.course_id, COUNT(l.id) AS count
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id
       WHERE m.is_published = 1 AND l.is_published = 1
       GROUP BY m.course_id`
    )
    .all() as Array<{ course_id: number | null; count: number }>;
  for (const r of lbcRows) {
    if (r.course_id) publishedLessonsByCourse.set(r.course_id, r.count);
  }

  return rows.map((row) => {
    const assignedCourseIds = enrollmentsByStudent.get(row.id) ?? [];
    const assignedCourseTitles = assignedCourseIds
      .map((cid) => courseTitleMap.get(cid))
      .filter((t): t is string => Boolean(t));
    const enrolledTotalLessons = assignedCourseIds.reduce(
      (sum, cid) => sum + (publishedLessonsByCourse.get(cid) ?? 0),
      0
    );
    const effectiveTotalLessons =
      assignedCourseIds.length > 0 ? enrolledTotalLessons : totalLessons;

    const pRows = progressStmt.all(row.id) as unknown as Array<{
      watched_percentage: number;
      is_completed: number;
      last_watched_at: string | null;
      lesson_title: string;
    }>;

    let completed = 0;
    let pctSum = 0;
    let lastWatchedAt: string | null = null;
    let lastWatchedLessonTitle: string | null = null;

    for (const p of pRows) {
      if (p.is_completed === 1) completed += 1;
      pctSum += Math.min(100, Math.max(0, p.watched_percentage));
      if (p.last_watched_at && (!lastWatchedAt || p.last_watched_at > lastWatchedAt)) {
        lastWatchedAt = p.last_watched_at;
        lastWatchedLessonTitle = p.lesson_title;
      }
    }

    const overallPct =
      effectiveTotalLessons > 0 ? roundOneDecimal(Math.min(100, pctSum / effectiveTotalLessons)) : 0;

    return {
      ...mapStudentProfile(row),
      completedLessons: completed,
      totalLessons: effectiveTotalLessons,
      pendingLessons: Math.max(0, effectiveTotalLessons - completed),
      overallProgressPercentage: overallPct,
      lastWatchedLessonTitle,
      lastWatchedAt,
      hasOpenResetRequest: openResetSet.has(row.id),
      activeDevicesCount: activeDevicesMap.get(row.id) ?? 0,
      isOnlineNow: onlineSet.has(row.id),
      lastSeenAt: lastSeenMap.get(row.id) ?? null,
      assignedCourseIds,
      assignedCourseTitles,
    };
  });
}

export function getAdminStudentDetail(studentId: number): AdminStudentDetail | null {
  const row = db
    .prepare(
      'SELECT id, name, email, mobile, approval_status, plan_tier, is_active, created_at, last_login_at, terms_accepted, terms_accepted_at FROM students WHERE id = ?'
    )
    .get(studentId) as DbStudentRow | undefined;

  if (!row) return null;

  const openResetRow = db
    .prepare("SELECT COUNT(*) AS count FROM password_reset_requests WHERE student_id = ? AND status = 'open'")
    .get(studentId) as { count: number };

  const assignedCourseIds = getStudentCourseIds(studentId);
  const courseTitleRows = db
    .prepare('SELECT id, title FROM courses ORDER BY sort_order ASC, id ASC')
    .all() as Array<{ id: number; title: string }>;
  const courseTitleMap = new Map(courseTitleRows.map((c) => [c.id, c.title]));
  const assignedCourseTitles = assignedCourseIds
    .map((cid) => courseTitleMap.get(cid))
    .filter((t): t is string => Boolean(t));

  const allModules = getAdminModules();
  const progressRows = db
    .prepare(
      `SELECT lesson_id, last_position_seconds, watched_percentage, is_completed, last_watched_at, video_duration_seconds
       FROM lesson_progress WHERE student_id = ?`
    )
    .all(studentId) as unknown as Array<{
    lesson_id: number;
    last_position_seconds: number;
    watched_percentage: number;
    is_completed: number;
    last_watched_at: string | null;
    video_duration_seconds: number;
  }>;

  const progressMap = new Map(progressRows.map((p) => [p.lesson_id, p]));

  let totalLessons = 0;
  let completedLessons = 0;
  let overallPctSum = 0;
  let lastWatchedAt: string | null = null;
  let lastWatchedLessonTitle: string | null = null;

  const modules = allModules.map((mod) => {
    let modCompleted = 0;
    let modPctSum = 0;
    let countedInMod = 0;
    const isInAssignedCourse =
      assignedCourseIds.length === 0 || (mod.courseId !== undefined && assignedCourseIds.includes(mod.courseId));

    const lessons = mod.lessons.map((lesson: any) => {
      const p = progressMap.get(lesson.id);
      const pct = p ? roundOneDecimal(Math.min(100, Math.max(0, p.watched_percentage))) : 0;
      const isCompleted = p ? p.is_completed === 1 : false;
      const lastAt = p ? p.last_watched_at : null;

      if (mod.isPublished && lesson.isPublished && isInAssignedCourse) {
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
      progressPercentage: countedInMod > 0 ? roundOneDecimal(modPctSum / countedInMod) : 0,
      lessons,
    };
  });

  const nowMs = Date.now();
  const sessionPresence = db
    .prepare(
      "SELECT MAX(last_seen_at) AS max_last_seen FROM sessions WHERE user_type = 'student' AND user_id = ? AND expires_at > ?"
    )
    .get(studentId, new Date(nowMs).toISOString()) as { max_last_seen: string | null } | undefined;
  const lastSeenAt = sessionPresence?.max_last_seen ?? null;
  const isOnlineNow = Boolean(lastSeenAt && nowMs - new Date(lastSeenAt).getTime() <= 120_000);

  return {
    student: mapStudentProfile(row),
    overallProgressPercentage: totalLessons > 0 ? roundOneDecimal(overallPctSum / totalLessons) : 0,
    completedLessons,
    totalLessons,
    pendingLessons: Math.max(0, totalLessons - completedLessons),
    lastWatchedLessonTitle,
    lastWatchedAt,
    hasOpenResetRequest: openResetRow.count > 0,
    isOnlineNow,
    lastSeenAt,
    assignedCourseIds,
    assignedCourseTitles,
    modules,
  };
}

export function getAdminStats(): AdminStats {
  const counts = db
    .prepare(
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
    )
    .get() as {
    total: number;
    approved: number | null;
    pending: number | null;
    rejected: number | null;
    active: number | null;
    inactive: number | null;
    basic_count: number | null;
    premium_count: number | null;
  };

  const modCounts = db
    .prepare(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN is_published = 1 THEN 1 ELSE 0 END) AS published FROM modules`
    )
    .get() as { total: number; published: number | null };

  const lessonCounts = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN l.is_published = 1 AND m.is_published = 1 THEN 1 ELSE 0 END) AS published
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id`
    )
    .get() as { total: number; published: number | null };

  const resetRow = db
    .prepare("SELECT COUNT(*) AS count FROM password_reset_requests WHERE status = 'open'")
    .get() as { count: number };

  const approvedStudentsList = getAdminStudentsList(undefined, 'approved');
  const avgProgress =
    approvedStudentsList.length > 0
      ? roundOneDecimal(
          approvedStudentsList.reduce((acc, s) => acc + s.overallProgressPercentage, 0) /
            approvedStudentsList.length
        )
      : 0;
  const totalCompleted = approvedStudentsList.filter(
    (s) => s.totalLessons > 0 && s.completedLessons === s.totalLessons
  ).length;

  const courseCounts = db
    .prepare(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN is_published = 1 THEN 1 ELSE 0 END) AS published FROM courses`
    )
    .get() as { total: number; published: number | null };

  const noticeRow = db.prepare('SELECT COUNT(*) AS count FROM notices').get() as { count: number };

  return {
    totalStudents: counts.total,
    approvedStudents: counts.approved ?? 0,
    pendingStudents: counts.pending ?? 0,
    rejectedStudents: counts.rejected ?? 0,
    activeStudents: counts.active ?? 0,
    inactiveStudents: counts.inactive ?? 0,
    basicStudents: counts.basic_count ?? 0,
    premiumStudents: counts.premium_count ?? 0,
    totalCourses: courseCounts.total,
    publishedCourses: courseCounts.published ?? 0,
    totalModules: modCounts.total,
    publishedModules: modCounts.published ?? 0,
    totalLessons: lessonCounts.total,
    publishedLessons: lessonCounts.published ?? 0,
    averageCourseProgress: avgProgress,
    totalCompletedEnrollments: totalCompleted,
    openResetRequests: resetRow.count,
    totalNotices: noticeRow.count,
  };
}

export function getNoticesForStudent(studentId: number): { notices: NoticeItem[]; unreadCount: number } {
  const rows = db
    .prepare(
      `SELECT n.id, n.title, n.message, n.is_important, n.created_at, n.updated_at,
              CASE WHEN nr.notice_id IS NOT NULL THEN 1 ELSE 0 END AS is_read
       FROM notices n
       LEFT JOIN notice_reads nr ON nr.notice_id = n.id AND nr.student_id = ?
       ORDER BY n.is_important DESC, n.created_at DESC, n.id DESC`
    )
    .all(studentId) as unknown as Array<{
    id: number;
    title: string;
    message: string;
    is_important: number;
    created_at: string;
    updated_at: string;
    is_read: number;
  }>;

  const notices: NoticeItem[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    message: r.message,
    isImportant: r.is_important === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    isRead: r.is_read === 1,
  }));

  const unreadCount = notices.filter((n) => !n.isRead).length;
  return { notices, unreadCount };
}

export function getAllNoticesAdmin(): NoticeItem[] {
  const rows = db
    .prepare(
      'SELECT id, title, message, is_important, created_at, updated_at FROM notices ORDER BY is_important DESC, created_at DESC, id DESC'
    )
    .all() as unknown as Array<{
    id: number;
    title: string;
    message: string;
    is_important: number;
    created_at: string;
    updated_at: string;
  }>;

  const totalApprovedRow = db
    .prepare("SELECT COUNT(*) AS count FROM students WHERE approval_status = 'approved'")
    .get() as { count: number };

  const readRows = db
    .prepare(
      `SELECT nr.notice_id, nr.student_id, nr.read_at, s.name, s.email
       FROM notice_reads nr
       INNER JOIN students s ON s.id = nr.student_id
       ORDER BY nr.read_at DESC`
    )
    .all() as unknown as Array<{
    notice_id: number;
    student_id: number;
    read_at: string;
    name: string;
    email: string;
  }>;

  const seenMap = new Map<
    number,
    Array<{ studentId: string; name: string; email: string; readAt: string }>
  >();
  for (const rr of readRows) {
    const arr = seenMap.get(rr.notice_id) ?? [];
    arr.push({
      studentId: String(rr.student_id),
      name: rr.name,
      email: rr.email,
      readAt: rr.read_at,
    });
    seenMap.set(rr.notice_id, arr);
  }

  return rows.map((r) => {
    const seenBy = seenMap.get(r.id) ?? [];
    return {
      id: r.id,
      title: r.title,
      message: r.message,
      isImportant: r.is_important === 1,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      seenCount: seenBy.length,
      totalApprovedStudents: totalApprovedRow.count,
      seenBy,
    };
  });
}

interface DbQuickLinkRow {
  id: number;
  title: string;
  description: string;
  url: string;
  image_url: string;
  badge: string;
  sort_order: number;
  is_published: number;
  created_at: string;
  updated_at: string;
}

function mapQuickLinkRow(r: DbQuickLinkRow): QuickLinkItem {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    url: r.url,
    imageUrl: r.image_url,
    badge: r.badge,
    sortOrder: r.sort_order,
    isPublished: r.is_published === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function getQuickLinksForStudent(): QuickLinkItem[] {
  const rows = db
    .prepare(
      `SELECT id, title, description, url, image_url, badge, sort_order, is_published, created_at, updated_at
       FROM quick_links
       WHERE is_published = 1
       ORDER BY sort_order ASC, id ASC`
    )
    .all() as unknown as DbQuickLinkRow[];
  return rows.map(mapQuickLinkRow);
}

export function getAllQuickLinksAdmin(): QuickLinkItem[] {
  const rows = db
    .prepare(
      `SELECT id, title, description, url, image_url, badge, sort_order, is_published, created_at, updated_at
       FROM quick_links
       ORDER BY sort_order ASC, id ASC`
    )
    .all() as unknown as DbQuickLinkRow[];
  return rows.map(mapQuickLinkRow);
}

interface DbSupportTicketRow {
  id: number;
  student_id: number;
  student_name: string;
  student_email: string;
  student_mobile: string;
  subject: string;
  reason: string;
  status: 'open' | 'replied' | 'resolved';
  admin_reply: string;
  replied_at: string | null;
  student_has_unread_reply: number;
  created_at: string;
  updated_at: string;
}

function mapSupportTicketRow(r: DbSupportTicketRow) {
  return {
    id: r.id,
    ownerId: r.student_id,
    studentName: r.student_name,
    studentEmail: r.student_email,
    studentMobile: r.student_mobile || '',
    subject: r.subject || 'Course Support Request',
    reason: r.reason,
    status: r.status,
    adminReply: r.admin_reply || '',
    repliedAt: r.replied_at ?? null,
    studentHasUnreadReply: r.student_has_unread_reply === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function getTicketsForStudent(studentId: number) {
  const rows = db
    .prepare(
      `SELECT id, student_id, student_name, student_email, student_mobile, subject, reason,
              status, admin_reply, replied_at, student_has_unread_reply, created_at, updated_at
       FROM support_tickets
       WHERE student_id = ?
       ORDER BY created_at DESC, id DESC`
    )
    .all(studentId) as unknown as DbSupportTicketRow[];
  return rows.map(mapSupportTicketRow);
}

export function getAllTicketsAdmin() {
  const rows = db
    .prepare(
      `SELECT id, student_id, student_name, student_email, student_mobile, subject, reason,
              status, admin_reply, replied_at, student_has_unread_reply, created_at, updated_at
       FROM support_tickets
       ORDER BY
         CASE WHEN status = 'open' THEN 0 WHEN status = 'replied' THEN 1 ELSE 2 END ASC,
         created_at DESC, id DESC`
    )
    .all() as unknown as DbSupportTicketRow[];
  return rows.map(mapSupportTicketRow);
}

interface DbUpgradeRequestRow {
  id: number;
  student_id: number;
  student_name: string;
  student_email: string;
  student_mobile: string;
  current_plan: string;
  amount_inr: number;
  wants_upgrade: number;
  note: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export function mapUpgradeRequestRow(r: DbUpgradeRequestRow) {
  return {
    id: r.id,
    studentId: r.student_id,
    studentName: r.student_name,
    studentEmail: r.student_email,
    studentMobile: r.student_mobile || '',
    currentPlan: r.current_plan === 'premium' ? 'premium' : 'basic',
    amountInr: Number(r.amount_inr) || 1000,
    wantsUpgrade: r.wants_upgrade === 1,
    note: r.note || '',
    status: r.status === 'approved' || r.status === 'declined' ? r.status : 'pending',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function getUpgradeRequestsForStudent(studentId: number) {
  const rows = db
    .prepare(
      `SELECT id, student_id, student_name, student_email, student_mobile, current_plan,
              amount_inr, wants_upgrade, note, status, created_at, updated_at
       FROM upgrade_requests
       WHERE student_id = ?
       ORDER BY created_at DESC, id DESC`
    )
    .all(studentId) as unknown as DbUpgradeRequestRow[];
  return rows.map(mapUpgradeRequestRow);
}

export function getAllUpgradeRequestsAdmin() {
  const rows = db
    .prepare(
      `SELECT id, student_id, student_name, student_email, student_mobile, current_plan,
              amount_inr, wants_upgrade, note, status, created_at, updated_at
       FROM upgrade_requests
       ORDER BY
         CASE WHEN status = 'pending' AND wants_upgrade = 1 THEN 0
              WHEN status = 'pending' THEN 1
              WHEN status = 'approved' THEN 2
              ELSE 3 END ASC,
         created_at DESC, id DESC`
    )
    .all() as unknown as DbUpgradeRequestRow[];
  return rows.map(mapUpgradeRequestRow);
}

export const TRADING_JOURNAL_URL = 'https://wealthonjournal.in/';

interface DbJournalClaimRow {
  id: number;
  student_id: number;
  student_name: string;
  student_email: string;
  student_mobile: string;
  plan_tier: string;
  months: number;
  note: string;
  journal_id?: string;
  journal_password?: string;
  is_confirmed: number;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

export function mapJournalClaimRow(r: DbJournalClaimRow) {
  return {
    id: r.id,
    studentId: r.student_id,
    studentName: r.student_name,
    studentEmail: r.student_email,
    studentMobile: r.student_mobile || '',
    planTier: r.plan_tier === 'basic' ? 'basic' : 'premium',
    months: Number(r.months) || 2,
    note: r.note || '',
    journalId: r.journal_id || '',
    journalPassword: r.journal_password || '',
    journalLink: TRADING_JOURNAL_URL,
    isConfirmed: r.is_confirmed === 1,
    confirmedAt: r.confirmed_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function ensureJournalClaimRowsForAllPremiumStudents(): void {
  const missingPremium = db
    .prepare(
      `SELECT s.id, s.name, s.email, s.mobile, s.created_at
       FROM students s
       WHERE s.approval_status = 'approved'
         AND s.plan_tier = 'premium'
         AND NOT EXISTS (
           SELECT 1 FROM journal_claims jc WHERE jc.student_id = s.id
         )`
    )
    .all() as unknown as Array<{
    id: number;
    name: string;
    email: string;
    mobile: string;
    created_at: string;
  }>;

  if (missingPremium.length === 0) return;

  const now = new Date().toISOString();
  const insertStmt = db.prepare(
    `INSERT INTO journal_claims
      (student_id, student_name, student_email, student_mobile, plan_tier, months, note, journal_id, journal_password, is_confirmed, confirmed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'premium', 2, '', '', '', 0, NULL, ?, ?)`
  );
  for (const s of missingPremium) {
    insertStmt.run(s.id, s.name, s.email, s.mobile || '', s.created_at || now, now);
  }
}

export function getJournalClaimsForStudent(studentId: number) {
  const student = db
    .prepare('SELECT id, name, email, mobile, plan_tier, approval_status FROM students WHERE id = ?')
    .get(studentId) as
    | { id: number; name: string; email: string; mobile: string; plan_tier: string; approval_status: string }
    | undefined;
  if (student && student.plan_tier === 'premium' && student.approval_status === 'approved') {
    ensureJournalClaimRowsForAllPremiumStudents();
  }
  const rows = db
    .prepare(
      `SELECT id, student_id, student_name, student_email, student_mobile, plan_tier,
              months, note, journal_id, journal_password, is_confirmed, confirmed_at, created_at, updated_at
       FROM journal_claims
       WHERE student_id = ?
       ORDER BY is_confirmed DESC, updated_at DESC, id DESC`
    )
    .all(studentId) as unknown as DbJournalClaimRow[];
  return rows.map(mapJournalClaimRow);
}

export function getAllJournalClaimsAdmin() {
  ensureJournalClaimRowsForAllPremiumStudents();
  // Keep student contact info synced for existing auto-provisioned rows
  const rows = db
    .prepare(
      `SELECT jc.id, jc.student_id,
              COALESCE(s.name, jc.student_name) AS student_name,
              COALESCE(s.email, jc.student_email) AS student_email,
              COALESCE(s.mobile, jc.student_mobile) AS student_mobile,
              COALESCE(s.plan_tier, jc.plan_tier) AS plan_tier,
              jc.months, jc.note, jc.journal_id, jc.journal_password, jc.is_confirmed, jc.confirmed_at, jc.created_at, jc.updated_at
       FROM journal_claims jc
       LEFT JOIN students s ON s.id = jc.student_id
       ORDER BY (CASE WHEN jc.is_confirmed = 1 AND TRIM(jc.journal_id) <> '' AND TRIM(jc.journal_password) <> '' THEN 1 ELSE 0 END) ASC,
                jc.created_at DESC, jc.id DESC`
    )
    .all() as unknown as DbJournalClaimRow[];
  return rows.map(mapJournalClaimRow);
}

export function buildAdminStudentPreviewDashboard(adminId: string): StudentDashboardSummary {
  const courseRows = db
    .prepare(
      `SELECT id, title, description, thumbnail_url, badge, sort_order, is_published, created_at, updated_at
       FROM courses WHERE is_published = 1 ORDER BY sort_order ASC, id ASC`
    )
    .all() as unknown as DbCourseRow[];
  const moduleRows = db
    .prepare(
      'SELECT id, course_id, title, description, sort_order, is_published, created_at, updated_at FROM modules WHERE is_published = 1 ORDER BY sort_order ASC, id ASC'
    )
    .all() as unknown as DbModuleRow[];
  const lessonRows = db
    .prepare(
      `SELECT l.id, l.module_id, l.title, l.description, l.youtube_url, l.youtube_video_id,
              l.thumbnail_url, l.duration_seconds, l.sort_order, l.is_published, l.created_at, l.updated_at
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id
       WHERE m.is_published = 1 AND l.is_published = 1
       ORDER BY l.sort_order ASC, l.id ASC`
    )
    .all() as unknown as DbLessonRow[];

  const lessonsByModule = new Map<number, DbLessonRow[]>();
  for (const lesson of lessonRows) {
    const arr = lessonsByModule.get(lesson.module_id) ?? [];
    arr.push(lesson);
    lessonsByModule.set(lesson.module_id, arr);
  }
  const modulesByCourse = new Map<number, DbModuleRow[]>();
  for (const mod of moduleRows) {
    const cid = mod.course_id ?? 0;
    const arr = modulesByCourse.get(cid) ?? [];
    arr.push(mod);
    modulesByCourse.set(cid, arr);
  }

  let totalLessons = 0;
  let firstLessonId: number | null = null;
  const allModules: StudentModule[] = [];

  const courses: StudentCourseSummary[] = courseRows.map((c) => {
    const cMods = modulesByCourse.get(c.id) ?? [];
    let courseTotalLessons = 0;
    let courseFirstLesson: number | null = null;
    const builtModules: StudentModule[] = cMods.map((mod) => {
      const mLessons = lessonsByModule.get(mod.id) ?? [];
      const lessons: StudentLesson[] = mLessons.map((lesson) => {
        if (courseFirstLesson === null) courseFirstLesson = lesson.id;
        if (firstLessonId === null) firstLessonId = lesson.id;
        courseTotalLessons += 1;
        totalLessons += 1;
        return {
          id: lesson.id,
          moduleId: lesson.module_id,
          courseId: c.id,
          title: lesson.title,
          description: lesson.description,
          youtubeUrl: '',
          youtubeVideoId: lesson.youtube_video_id,
          thumbnailUrl: lesson.thumbnail_url || defaultYouTubeThumbnail(lesson.youtube_video_id),
          durationSeconds: lesson.duration_seconds,
          sortOrder: lesson.sort_order,
          isPublished: true,
          progress: {
            lessonId: lesson.id,
            lastPositionSeconds: 0,
            watchedSecondsTotal: 0,
            videoDurationSeconds: lesson.duration_seconds,
            watchedPercentage: 0,
            isCompleted: false,
            lastWatchedAt: null,
          },
        };
      });
      const built: StudentModule = {
        id: mod.id,
        courseId: c.id,
        title: mod.title,
        description: mod.description,
        sortOrder: mod.sort_order,
        isPublished: true,
        totalLessons: mLessons.length,
        completedLessons: 0,
        progressPercentage: 0,
        lessons,
      };
      allModules.push(built);
      return built;
    });
    return {
      id: c.id,
      title: c.title,
      description: c.description,
      thumbnailUrl: c.thumbnail_url,
      badge: c.badge,
      sortOrder: c.sort_order,
      isPublished: true,
      isUnlocked: true,
      totalModules: builtModules.length,
      totalLessons: courseTotalLessons,
      completedLessons: 0,
      progressPercentage: 0,
      continueLessonId: courseFirstLesson,
      modules: builtModules,
    };
  });

  const academy = getAcademySettings();
  return {
    courseName: academy.courseName,
    totalModules: allModules.length,
    totalLessons,
    completedLessons: 0,
    pendingLessons: totalLessons,
    overallProgressPercentage: 0,
    courseCompleted: false,
    unreadNoticeCount: 0,
    lastWatchedLesson: null,
    continueLessonId: firstLessonId,
    courses,
    modules: allModules,
    student: {
      id: 0,
      name: adminId,
      email: academy.supportEmail || 'admin@wealthon',
      mobile: academy.supportPhone || '',
      approvalStatus: 'approved',
      planTier: 'premium',
      isActive: true,
      assignedCourseIds: courseRows.map((c) => c.id),
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
      termsAccepted: true,
      termsAcceptedAt: new Date().toISOString(),
    },
    academy,
  };
}

export interface DatabaseBackupPayload {
  version: number;
  exportedAt: string;
  data: {
    academy_settings: Array<{ key: string; value: string; updated_at: string }>;
    courses?: Array<{
      id: number;
      title: string;
      description: string;
      thumbnail_url: string;
      badge: string;
      sort_order: number;
      is_published: number;
      created_at: string;
      updated_at: string;
    }>;
    student_courses?: Array<{
      student_id: number;
      course_id: number;
      granted_at: string;
    }>;
    modules: Array<{
      id: number;
      course_id?: number | null;
      title: string;
      description: string;
      sort_order: number;
      is_published: number;
      created_at: string;
      updated_at: string;
    }>;
    lessons: Array<{
      id: number;
      module_id: number;
      title: string;
      description: string;
      youtube_url: string;
      youtube_video_id: string;
      thumbnail_url: string;
      duration_seconds: number;
      sort_order: number;
      is_published: number;
      created_at: string;
      updated_at: string;
    }>;
    students: Array<{
      id: number;
      name: string;
      email: string;
      mobile: string;
      password_hash: string;
      password_salt: string;
      approval_status: string;
      plan_tier: string;
      is_active: number;
      created_at: string;
      last_login_at: string | null;
      terms_accepted?: number;
      terms_accepted_at?: string | null;
    }>;
    lesson_progress: Array<{
      student_id: number;
      lesson_id: number;
      last_position_seconds: number;
      max_watched_seconds: number;
      watched_seconds_total: number;
      video_duration_seconds: number;
      watched_percentage: number;
      is_completed: number;
      last_watched_at: string | null;
    }>;
    watch_segments: Array<{
      student_id: number;
      lesson_id: number;
      segment_index: number;
    }>;
    notices: Array<{
      id: number;
      title: string;
      message: string;
      is_important: number;
      created_at: string;
      updated_at: string;
    }>;
    notice_reads: Array<{
      student_id: number;
      notice_id: number;
      read_at: string;
    }>;
    quick_links?: Array<{
      id: number;
      title: string;
      description: string;
      url: string;
      image_url: string;
      badge: string;
      sort_order: number;
      is_published: number;
      created_at: string;
      updated_at: string;
    }>;
    support_tickets?: Array<{
      id: number;
      student_id: number;
      student_name: string;
      student_email: string;
      student_mobile: string;
      subject: string;
      reason: string;
      status: string;
      admin_reply: string;
      replied_at: string | null;
      student_has_unread_reply: number;
      created_at: string;
      updated_at: string;
    }>;
    upgrade_requests?: Array<{
      id: number;
      student_id: number;
      student_name: string;
      student_email: string;
      student_mobile: string;
      current_plan: string;
      amount_inr: number;
      wants_upgrade: number;
      note: string;
      status: string;
      created_at: string;
      updated_at: string;
    }>;
    journal_claims?: Array<{
      id: number;
      student_id: number;
      student_name: string;
      student_email: string;
      student_mobile: string;
      plan_tier: string;
      months: number;
      note: string;
      journal_id?: string;
      journal_password?: string;
      is_confirmed: number;
      confirmed_at: string | null;
      created_at: string;
      updated_at: string;
    }>;
    chat_messages?: Array<{
      id: number;
      student_id: number;
      sender_role: string;
      message_type: string;
      body: string;
      audio_file_name: string;
      audio_mime_type: string;
      audio_duration_seconds: number;
      image_file_name?: string;
      image_mime_type?: string;
      is_read_by_admin: number;
      is_read_by_student: number;
      created_at: string;
    }>;
    quick_link_clicks?: Array<{
      id: number;
      quick_link_id: number;
      student_id: number;
      clicked_at: string;
    }>;
    ebooks?: Array<{
      id: number;
      title: string;
      category: string;
      description: string;
      file_name: string;
      original_name: string;
      file_size_bytes: number;
      page_count: number;
      visibility_mode: string;
      is_published: number;
      sort_order: number;
      created_at: string;
      updated_at: string;
    }>;
    ebook_students?: Array<{
      ebook_id: number;
      student_id: number;
      granted_at: string;
    }>;
    ebook_views?: Array<{
      id: number;
      ebook_id: number;
      student_id: number;
      action: 'view' | 'download';
      viewed_at: string;
    }>;
  };
}

export function exportDatabaseBackup(): DatabaseBackupPayload {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      academy_settings: db
        .prepare('SELECT key, value, updated_at FROM academy_settings ORDER BY key ASC')
        .all() as unknown as DatabaseBackupPayload['data']['academy_settings'],
      courses: db
        .prepare(
          'SELECT id, title, description, thumbnail_url, badge, sort_order, is_published, created_at, updated_at FROM courses ORDER BY sort_order ASC, id ASC'
        )
        .all() as unknown as NonNullable<DatabaseBackupPayload['data']['courses']>,
      student_courses: db
        .prepare(
          'SELECT student_id, course_id, granted_at FROM student_courses ORDER BY student_id ASC, course_id ASC'
        )
        .all() as unknown as NonNullable<DatabaseBackupPayload['data']['student_courses']>,
      modules: db
        .prepare(
          'SELECT id, course_id, title, description, sort_order, is_published, created_at, updated_at FROM modules ORDER BY id ASC'
        )
        .all() as unknown as DatabaseBackupPayload['data']['modules'],
      lessons: db
        .prepare(
          `SELECT id, module_id, title, description, youtube_url, youtube_video_id, thumbnail_url,
                  duration_seconds, sort_order, is_published, created_at, updated_at
           FROM lessons ORDER BY id ASC`
        )
        .all() as unknown as DatabaseBackupPayload['data']['lessons'],
      students: db
        .prepare(
          `SELECT id, name, email, mobile, password_hash, password_salt, approval_status, plan_tier,
                  is_active, created_at, last_login_at, terms_accepted, terms_accepted_at
           FROM students ORDER BY id ASC`
        )
        .all() as unknown as DatabaseBackupPayload['data']['students'],
      lesson_progress: db
        .prepare(
          `SELECT student_id, lesson_id, last_position_seconds, max_watched_seconds,
                  watched_seconds_total, video_duration_seconds, watched_percentage,
                  is_completed, last_watched_at
           FROM lesson_progress ORDER BY student_id ASC, lesson_id ASC`
        )
        .all() as unknown as DatabaseBackupPayload['data']['lesson_progress'],
      watch_segments: db
        .prepare(
          'SELECT student_id, lesson_id, segment_index FROM watch_segments ORDER BY student_id ASC, lesson_id ASC, segment_index ASC'
        )
        .all() as unknown as DatabaseBackupPayload['data']['watch_segments'],
      notices: db
        .prepare(
          'SELECT id, title, message, is_important, created_at, updated_at FROM notices ORDER BY id ASC'
        )
        .all() as unknown as DatabaseBackupPayload['data']['notices'],
      notice_reads: db
        .prepare(
          'SELECT student_id, notice_id, read_at FROM notice_reads ORDER BY student_id ASC, notice_id ASC'
        )
        .all() as unknown as DatabaseBackupPayload['data']['notice_reads'],
      quick_links: db
        .prepare(
          `SELECT id, title, description, url, image_url, badge, sort_order, is_published, created_at, updated_at
           FROM quick_links ORDER BY sort_order ASC, id ASC`
        )
        .all() as unknown as NonNullable<DatabaseBackupPayload['data']['quick_links']>,
      support_tickets: db
        .prepare(
          `SELECT id, student_id, student_name, student_email, student_mobile, subject, reason,
                  status, admin_reply, replied_at, student_has_unread_reply, created_at, updated_at
           FROM support_tickets ORDER BY id ASC`
        )
        .all() as unknown as NonNullable<DatabaseBackupPayload['data']['support_tickets']>,
      upgrade_requests: db
        .prepare(
          `SELECT id, student_id, student_name, student_email, student_mobile, current_plan,
                  amount_inr, wants_upgrade, note, status, created_at, updated_at
           FROM upgrade_requests ORDER BY id ASC`
        )
        .all() as unknown as NonNullable<DatabaseBackupPayload['data']['upgrade_requests']>,
      journal_claims: db
        .prepare(
          `SELECT id, student_id, student_name, student_email, student_mobile, plan_tier,
                  months, note, journal_id, journal_password, is_confirmed, confirmed_at, created_at, updated_at
           FROM journal_claims ORDER BY id ASC`
        )
        .all() as unknown as NonNullable<DatabaseBackupPayload['data']['journal_claims']>,
      chat_messages: db
        .prepare(
          `SELECT id, student_id, sender_role, message_type, body, audio_file_name,
                  audio_mime_type, audio_duration_seconds, image_file_name, image_mime_type,
                  is_read_by_admin, is_read_by_student, created_at
           FROM chat_messages ORDER BY id ASC`
        )
        .all() as unknown as NonNullable<DatabaseBackupPayload['data']['chat_messages']>,
      quick_link_clicks: db
        .prepare(
          `SELECT id, quick_link_id, student_id, clicked_at
           FROM quick_link_clicks ORDER BY id ASC`
        )
        .all() as unknown as NonNullable<DatabaseBackupPayload['data']['quick_link_clicks']>,
      ebooks: db
        .prepare(
          `SELECT id, title, category, description, file_name, original_name, file_size_bytes,
                  page_count, visibility_mode, is_published, sort_order, created_at, updated_at
           FROM ebooks ORDER BY sort_order ASC, id ASC`
        )
        .all() as unknown as NonNullable<DatabaseBackupPayload['data']['ebooks']>,
      ebook_students: db
        .prepare(
          `SELECT ebook_id, student_id, granted_at
           FROM ebook_students ORDER BY ebook_id ASC, student_id ASC`
        )
        .all() as unknown as NonNullable<DatabaseBackupPayload['data']['ebook_students']>,
      ebook_views: db
        .prepare(
          `SELECT id, ebook_id, student_id, action, viewed_at
           FROM ebook_views ORDER BY id ASC`
        )
        .all() as unknown as NonNullable<DatabaseBackupPayload['data']['ebook_views']>,
    },
  };
}

export function restoreDatabaseBackup(payload: unknown): {
  students: number;
  modules: number;
  lessons: number;
  notices: number;
} {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid backup file format.');
  }
  const obj = payload as Record<string, unknown>;
  const data = obj.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object') {
    throw new Error('Backup file is missing required data section.');
  }

  const requiredArrays = [
    'academy_settings',
    'modules',
    'lessons',
    'students',
    'lesson_progress',
    'watch_segments',
    'notices',
    'notice_reads',
  ] as const;

  for (const key of requiredArrays) {
    if (!Array.isArray(data[key])) {
      throw new Error(`Backup file is missing "${key}" records.`);
    }
  }

  const settings = data.academy_settings as Array<Record<string, unknown>>;
  const modules = data.modules as Array<Record<string, unknown>>;
  const lessons = data.lessons as Array<Record<string, unknown>>;
  const students = data.students as Array<Record<string, unknown>>;
  const progress = data.lesson_progress as Array<Record<string, unknown>>;
  const segments = data.watch_segments as Array<Record<string, unknown>>;
  const notices = data.notices as Array<Record<string, unknown>>;
  const noticeReads = data.notice_reads as Array<Record<string, unknown>>;

  const now = new Date().toISOString();

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec('DELETE FROM notice_reads;');
    db.exec('DELETE FROM watch_segments;');
    db.exec('DELETE FROM lesson_progress;');
    db.exec('DELETE FROM lessons;');
    db.exec('DELETE FROM modules;');
    db.exec('DELETE FROM notices;');
    db.exec('DELETE FROM students;');
    db.exec('DELETE FROM academy_settings;');

    const insSetting = db.prepare(
      'INSERT INTO academy_settings (key, value, updated_at) VALUES (?, ?, ?)'
    );
    for (const r of settings) {
      if (typeof r.key !== 'string' || typeof r.value !== 'string') continue;
      insSetting.run(r.key, r.value, typeof r.updated_at === 'string' ? r.updated_at : now);
    }
    // Always preserve one-time seed completion flags so deleted modules/courses never reappear
    const upsertFlag = db.prepare(
      'INSERT OR REPLACE INTO academy_settings (key, value, updated_at) VALUES (?, ?, ?)'
    );
    for (const flagKey of [
      'seeded_wealthon_drive_v1',
      'cleared_initial_demo_v1',
      'cleared_drive_fake_dur_v1',
      'assigned_custom_thumbs_v1',
      'assigned_logo_thumbs_v2',
      'added_m1_class4_yt_v1',
      'replaced_drive_with_youtube_v1',
      'seeded_quick_links_v1',
      'migrated_quick_links_dhan_hq_v1',
      'migrated_multi_courses_v1',
    ]) {
      upsertFlag.run(flagKey, '1', now);
    }

    if (Array.isArray(data.courses)) {
      db.exec('DELETE FROM student_courses;');
      db.exec('DELETE FROM courses;');
      const insCourse = db.prepare(
        `INSERT INTO courses (id, title, description, thumbnail_url, badge, sort_order, is_published, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of data.courses as Array<Record<string, unknown>>) {
        const id = Number(r.id);
        if (!Number.isInteger(id) || id <= 0 || typeof r.title !== 'string') continue;
        insCourse.run(
          id,
          r.title,
          typeof r.description === 'string' ? r.description : '',
          typeof r.thumbnail_url === 'string' ? r.thumbnail_url : '',
          typeof r.badge === 'string' ? r.badge : '',
          Number.isInteger(Number(r.sort_order)) ? Number(r.sort_order) : 1,
          r.is_published ? 1 : 0,
          typeof r.created_at === 'string' ? r.created_at : now,
          typeof r.updated_at === 'string' ? r.updated_at : now
        );
      }
    }

    const insModule = db.prepare(
      'INSERT INTO modules (id, course_id, title, description, sort_order, is_published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    let modCount = 0;
    for (const r of modules) {
      const id = Number(r.id);
      if (!Number.isInteger(id) || id <= 0 || typeof r.title !== 'string') continue;
      insModule.run(
        id,
        Number.isInteger(Number(r.course_id)) && Number(r.course_id) > 0 ? Number(r.course_id) : null,
        r.title,
        typeof r.description === 'string' ? r.description : '',
        Number.isInteger(Number(r.sort_order)) ? Number(r.sort_order) : 1,
        r.is_published ? 1 : 0,
        typeof r.created_at === 'string' ? r.created_at : now,
        typeof r.updated_at === 'string' ? r.updated_at : now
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
    const lessonDurationMap = new Map<number, number>();
    for (const r of lessons) {
      const id = Number(r.id);
      const moduleId = Number(r.module_id);
      if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(moduleId) || typeof r.title !== 'string') {
        continue;
      }
      const cleanDuration = Number.isFinite(Number(r.duration_seconds))
        ? Math.max(0, Math.round(Number(r.duration_seconds)))
        : 0;
      lessonDurationMap.set(id, cleanDuration);
      insLesson.run(
        id,
        moduleId,
        r.title,
        typeof r.description === 'string' ? r.description : '',
        typeof r.youtube_url === 'string' ? r.youtube_url : '',
        typeof r.youtube_video_id === 'string' ? r.youtube_video_id : '',
        typeof r.thumbnail_url === 'string' ? r.thumbnail_url : '',
        cleanDuration,
        Number.isInteger(Number(r.sort_order)) ? Number(r.sort_order) : 1,
        r.is_published ? 1 : 0,
        typeof r.created_at === 'string' ? r.created_at : now,
        typeof r.updated_at === 'string' ? r.updated_at : now
      );
      lessonCount += 1;
    }

    const insStudent = db.prepare(
      `INSERT INTO students
        (id, name, email, mobile, password_hash, password_salt, approval_status, plan_tier,
         is_active, created_at, last_login_at, terms_accepted, terms_accepted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    let studentCount = 0;
    for (const r of students) {
      const id = Number(r.id);
      if (
        !Number.isInteger(id) ||
        id <= 0 ||
        typeof r.name !== 'string' ||
        typeof r.email !== 'string' ||
        typeof r.password_hash !== 'string' ||
        typeof r.password_salt !== 'string'
      ) {
        continue;
      }
      const approval =
        r.approval_status === 'approved' || r.approval_status === 'rejected'
          ? r.approval_status
          : 'pending';
      const tier = r.plan_tier === 'premium' ? 'premium' : 'basic';
      insStudent.run(
        id,
        r.name,
        r.email,
        typeof r.mobile === 'string' ? r.mobile : '',
        r.password_hash,
        r.password_salt,
        approval,
        tier,
        r.is_active ? 1 : 0,
        typeof r.created_at === 'string' ? r.created_at : now,
        typeof r.last_login_at === 'string' ? r.last_login_at : null,
        r.terms_accepted ? 1 : 0,
        typeof r.terms_accepted_at === 'string' ? r.terms_accepted_at : null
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
      const watchedTotal = Number.isFinite(Number(r.watched_seconds_total))
        ? Math.max(0, Number(r.watched_seconds_total))
        : 0;
      const rawDuration = Number.isFinite(Number(r.video_duration_seconds))
        ? Math.max(0, Number(r.video_duration_seconds))
        : 0;
      const lessonDuration = lessonDurationMap.get(lid) ?? 0;
      const effectiveDuration = lessonDuration > 0 ? lessonDuration : rawDuration;
      const rawPct = Number.isFinite(Number(r.watched_percentage))
        ? Math.min(100, Math.max(0, Number(r.watched_percentage)))
        : 0;
      const wasCompleted = Boolean(r.is_completed);

      let effectivePct = rawPct;
      if (lessonDuration > 0 && rawDuration !== lessonDuration) {
        effectivePct = wasCompleted
          ? 100
          : Math.min(100, Math.round((watchedTotal / lessonDuration) * 1000) / 10);
      }
      const effectiveCompleted = wasCompleted || effectivePct >= 98 ? 1 : 0;
      if (effectiveCompleted) {
        effectivePct = 100;
      }

      insProgress.run(
        sid,
        lid,
        Number.isFinite(Number(r.last_position_seconds)) ? Math.max(0, Number(r.last_position_seconds)) : 0,
        Number.isFinite(Number(r.max_watched_seconds)) ? Math.max(0, Number(r.max_watched_seconds)) : 0,
        watchedTotal,
        effectiveDuration,
        effectivePct,
        effectiveCompleted,
        typeof r.last_watched_at === 'string' ? r.last_watched_at : null
      );
    }

    const insSeg = db.prepare(
      'INSERT OR IGNORE INTO watch_segments (student_id, lesson_id, segment_index) VALUES (?, ?, ?)'
    );
    for (const r of segments) {
      const sid = Number(r.student_id);
      const lid = Number(r.lesson_id);
      const idx = Number(r.segment_index);
      if (!Number.isInteger(sid) || !Number.isInteger(lid) || !Number.isInteger(idx) || idx < 0) continue;
      insSeg.run(sid, lid, idx);
    }

    const insNotice = db.prepare(
      'INSERT INTO notices (id, title, message, is_important, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    let noticeCount = 0;
    for (const r of notices) {
      const id = Number(r.id);
      if (!Number.isInteger(id) || id <= 0 || typeof r.title !== 'string' || typeof r.message !== 'string') {
        continue;
      }
      insNotice.run(
        id,
        r.title,
        r.message,
        r.is_important ? 1 : 0,
        typeof r.created_at === 'string' ? r.created_at : now,
        typeof r.updated_at === 'string' ? r.updated_at : now
      );
      noticeCount += 1;
    }

    const insNoticeRead = db.prepare(
      'INSERT OR IGNORE INTO notice_reads (student_id, notice_id, read_at) VALUES (?, ?, ?)'
    );
    for (const r of noticeReads) {
      const sid = Number(r.student_id);
      const nid = Number(r.notice_id);
      if (!Number.isInteger(sid) || !Number.isInteger(nid)) continue;
      insNoticeRead.run(sid, nid, typeof r.read_at === 'string' ? r.read_at : now);
    }

    if (Array.isArray(data.quick_links)) {
      db.exec('DELETE FROM quick_links;');
      const insQl = db.prepare(
        `INSERT INTO quick_links (id, title, description, url, image_url, badge, sort_order, is_published, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of data.quick_links as Array<Record<string, unknown>>) {
        const id = Number(r.id);
        if (!Number.isInteger(id) || id <= 0 || typeof r.title !== 'string' || typeof r.url !== 'string') {
          continue;
        }
        insQl.run(
          id,
          r.title,
          typeof r.description === 'string' ? r.description : '',
          r.url,
          typeof r.image_url === 'string' ? r.image_url : '',
          typeof r.badge === 'string' ? r.badge : '',
          Number.isInteger(Number(r.sort_order)) ? Number(r.sort_order) : 1,
          r.is_published ? 1 : 0,
          typeof r.created_at === 'string' ? r.created_at : now,
          typeof r.updated_at === 'string' ? r.updated_at : now
        );
      }
    }

    if (Array.isArray(data.student_courses)) {
      db.exec('DELETE FROM student_courses;');
      const insSc = db.prepare(
        'INSERT OR IGNORE INTO student_courses (student_id, course_id, granted_at) VALUES (?, ?, ?)'
      );
      for (const r of data.student_courses as Array<Record<string, unknown>>) {
        const sid = Number(r.student_id);
        const cid = Number(r.course_id);
        if (!Number.isInteger(sid) || !Number.isInteger(cid)) continue;
        insSc.run(sid, cid, typeof r.granted_at === 'string' ? r.granted_at : now);
      }
    }

    if (Array.isArray(data.support_tickets)) {
      db.exec('DELETE FROM support_tickets;');
      const insTicket = db.prepare(
        `INSERT INTO support_tickets
          (id, student_id, student_name, student_email, student_mobile, subject, reason,
           status, admin_reply, replied_at, student_has_unread_reply, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of data.support_tickets as Array<Record<string, unknown>>) {
        const id = Number(r.id);
        const sid = Number(r.student_id);
        if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(sid) || typeof r.reason !== 'string') {
          continue;
        }
        const st =
          r.status === 'replied' || r.status === 'resolved' ? r.status : 'open';
        insTicket.run(
          id,
          sid,
          typeof r.student_name === 'string' ? r.student_name : '',
          typeof r.student_email === 'string' ? r.student_email : '',
          typeof r.student_mobile === 'string' ? r.student_mobile : '',
          typeof r.subject === 'string' ? r.subject : 'Course Support Request',
          r.reason,
          st,
          typeof r.admin_reply === 'string' ? r.admin_reply : '',
          typeof r.replied_at === 'string' ? r.replied_at : null,
          r.student_has_unread_reply ? 1 : 0,
          typeof r.created_at === 'string' ? r.created_at : now,
          typeof r.updated_at === 'string' ? r.updated_at : now
        );
      }
    }

    if (Array.isArray(data.upgrade_requests)) {
      db.exec('DELETE FROM upgrade_requests;');
      const insReq = db.prepare(
        `INSERT INTO upgrade_requests
          (id, student_id, student_name, student_email, student_mobile, current_plan,
           amount_inr, wants_upgrade, note, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of data.upgrade_requests as Array<Record<string, unknown>>) {
        const id = Number(r.id);
        const sid = Number(r.student_id);
        if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(sid)) continue;
        const st =
          r.status === 'approved' || r.status === 'declined' ? r.status : 'pending';
        insReq.run(
          id,
          sid,
          typeof r.student_name === 'string' ? r.student_name : '',
          typeof r.student_email === 'string' ? r.student_email : '',
          typeof r.student_mobile === 'string' ? r.student_mobile : '',
          r.current_plan === 'premium' ? 'premium' : 'basic',
          Number.isFinite(Number(r.amount_inr)) ? Math.max(0, Math.round(Number(r.amount_inr))) : 1000,
          r.wants_upgrade ? 1 : 0,
          typeof r.note === 'string' ? r.note : '',
          st,
          typeof r.created_at === 'string' ? r.created_at : now,
          typeof r.updated_at === 'string' ? r.updated_at : now
        );
      }
    }

    if (Array.isArray(data.journal_claims)) {
      db.exec('DELETE FROM journal_claims;');
      const insClaim = db.prepare(
        `INSERT INTO journal_claims
          (id, student_id, student_name, student_email, student_mobile, plan_tier,
           months, note, journal_id, journal_password, is_confirmed, confirmed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of data.journal_claims as Array<Record<string, unknown>>) {
        const id = Number(r.id);
        const sid = Number(r.student_id);
        if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(sid)) continue;
        insClaim.run(
          id,
          sid,
          typeof r.student_name === 'string' ? r.student_name : '',
          typeof r.student_email === 'string' ? r.student_email : '',
          typeof r.student_mobile === 'string' ? r.student_mobile : '',
          r.plan_tier === 'basic' ? 'basic' : 'premium',
          Number.isFinite(Number(r.months)) ? Math.max(1, Math.round(Number(r.months))) : 2,
          typeof r.note === 'string' ? r.note : '',
          typeof r.journal_id === 'string' ? r.journal_id : '',
          typeof r.journal_password === 'string' ? r.journal_password : '',
          r.is_confirmed ? 1 : 0,
          typeof r.confirmed_at === 'string' ? r.confirmed_at : null,
          typeof r.created_at === 'string' ? r.created_at : now,
          typeof r.updated_at === 'string' ? r.updated_at : now
        );
      }
    } else {
      db.exec('DELETE FROM journal_claims WHERE student_id NOT IN (SELECT id FROM students);');
    }

    if (Array.isArray(data.chat_messages)) {
      db.exec('DELETE FROM chat_messages;');
      const insChat = db.prepare(
        `INSERT INTO chat_messages
          (id, student_id, sender_role, message_type, body, audio_file_name,
           audio_mime_type, audio_duration_seconds, image_file_name, image_mime_type,
           is_read_by_admin, is_read_by_student, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of data.chat_messages as Array<Record<string, unknown>>) {
        const id = Number(r.id);
        const sid = Number(r.student_id);
        if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(sid)) continue;
        const mType =
          r.message_type === 'image' ? 'image' : r.message_type === 'voice' ? 'voice' : 'text';
        insChat.run(
          id,
          sid,
          r.sender_role === 'admin' ? 'admin' : 'student',
          mType,
          typeof r.body === 'string' ? r.body : '',
          typeof r.audio_file_name === 'string' ? r.audio_file_name : '',
          typeof r.audio_mime_type === 'string' ? r.audio_mime_type : '',
          Number.isFinite(Number(r.audio_duration_seconds)) ? Math.max(0, Number(r.audio_duration_seconds)) : 0,
          typeof r.image_file_name === 'string' ? r.image_file_name : '',
          typeof r.image_mime_type === 'string' ? r.image_mime_type : '',
          r.is_read_by_admin ? 1 : 0,
          r.is_read_by_student ? 1 : 0,
          typeof r.created_at === 'string' ? r.created_at : now
        );
      }
    } else {
      db.exec('DELETE FROM chat_messages WHERE student_id NOT IN (SELECT id FROM students);');
    }

    if (Array.isArray(data.quick_link_clicks)) {
      db.exec('DELETE FROM quick_link_clicks;');
      const insClick = db.prepare(
        'INSERT INTO quick_link_clicks (id, quick_link_id, student_id, clicked_at) VALUES (?, ?, ?, ?)'
      );
      for (const r of data.quick_link_clicks as Array<Record<string, unknown>>) {
        const id = Number(r.id);
        const qlid = Number(r.quick_link_id);
        const sid = Number(r.student_id);
        if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(qlid) || !Number.isInteger(sid)) continue;
        insClick.run(id, qlid, sid, typeof r.clicked_at === 'string' ? r.clicked_at : now);
      }
    } else {
      db.exec('DELETE FROM quick_link_clicks WHERE student_id NOT IN (SELECT id FROM students) OR quick_link_id NOT IN (SELECT id FROM quick_links);');
    }

    if (Array.isArray(data.ebooks)) {
      db.exec('DELETE FROM ebook_students;');
      db.exec('DELETE FROM ebooks;');
      const insEbook = db.prepare(
        `INSERT INTO ebooks
          (id, title, category, description, file_name, original_name, file_size_bytes,
           page_count, visibility_mode, is_published, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of data.ebooks as Array<Record<string, unknown>>) {
        const id = Number(r.id);
        if (
          !Number.isInteger(id) ||
          id <= 0 ||
          typeof r.title !== 'string' ||
          typeof r.file_name !== 'string'
        ) {
          continue;
        }
        const vis = r.visibility_mode === 'selected' ? 'selected' : 'all';
        insEbook.run(
          id,
          r.title,
          typeof r.category === 'string' && r.category.trim() ? r.category.trim() : 'General',
          typeof r.description === 'string' ? r.description : '',
          r.file_name,
          typeof r.original_name === 'string' ? r.original_name : 'ebook.pdf',
          Number.isFinite(Number(r.file_size_bytes)) ? Math.max(0, Math.round(Number(r.file_size_bytes))) : 0,
          Number.isFinite(Number(r.page_count)) ? Math.max(0, Math.round(Number(r.page_count))) : 0,
          vis,
          r.is_published ? 1 : 0,
          Number.isInteger(Number(r.sort_order)) ? Number(r.sort_order) : 1,
          typeof r.created_at === 'string' ? r.created_at : now,
          typeof r.updated_at === 'string' ? r.updated_at : now
        );
      }
      if (Array.isArray(data.ebook_students)) {
        const insEs = db.prepare(
          'INSERT OR IGNORE INTO ebook_students (ebook_id, student_id, granted_at) VALUES (?, ?, ?)'
        );
        for (const r of data.ebook_students as Array<Record<string, unknown>>) {
          const eid = Number(r.ebook_id);
          const sid = Number(r.student_id);
          if (!Number.isInteger(eid) || !Number.isInteger(sid)) continue;
          insEs.run(eid, sid, typeof r.granted_at === 'string' ? r.granted_at : now);
        }
      }
    } else {
      db.exec('DELETE FROM ebook_students WHERE student_id NOT IN (SELECT id FROM students);');
    }

    if (Array.isArray(data.ebook_views)) {
      db.exec('DELETE FROM ebook_views;');
      const insEv = db.prepare(
        'INSERT INTO ebook_views (id, ebook_id, student_id, action, viewed_at) VALUES (?, ?, ?, ?, ?)'
      );
      for (const r of data.ebook_views as Array<Record<string, unknown>>) {
        const id = Number(r.id);
        const eid = Number(r.ebook_id);
        const sid = Number(r.student_id);
        if (!Number.isInteger(eid) || !Number.isInteger(sid)) continue;
        const action = r.action === 'download' ? 'download' : 'view';
        if (Number.isInteger(id) && id > 0) {
          insEv.run(id, eid, sid, action, typeof r.viewed_at === 'string' ? r.viewed_at : now);
        } else {
          db.prepare(
            'INSERT INTO ebook_views (ebook_id, student_id, action, viewed_at) VALUES (?, ?, ?, ?)'
          ).run(eid, sid, action, typeof r.viewed_at === 'string' ? r.viewed_at : now);
        }
      }
      db.exec('DELETE FROM ebook_views WHERE student_id NOT IN (SELECT id FROM students) OR ebook_id NOT IN (SELECT id FROM ebooks);');
    } else {
      db.exec('DELETE FROM ebook_views WHERE student_id NOT IN (SELECT id FROM students) OR ebook_id NOT IN (SELECT id FROM ebooks);');
    }

    if (!Array.isArray(data.support_tickets)) {
      db.exec('DELETE FROM support_tickets WHERE student_id NOT IN (SELECT id FROM students);');
    }
    if (!Array.isArray(data.upgrade_requests)) {
      db.exec('DELETE FROM upgrade_requests WHERE student_id NOT IN (SELECT id FROM students);');
    }
    db.exec('DELETE FROM password_reset_requests WHERE student_id NOT IN (SELECT id FROM students);');
    db.exec("DELETE FROM sessions WHERE user_type = 'student' AND user_id NOT IN (SELECT id FROM students);");

    db.exec('COMMIT;');
    db.exec('PRAGMA foreign_keys = ON;');
    checkpointDatabase();
    return {
      students: studentCount,
      modules: modCount,
      lessons: lessonCount,
      notices: noticeCount,
    };
  } catch (err) {
    db.exec('ROLLBACK;');
    db.exec('PRAGMA foreign_keys = ON;');
    throw err;
  }
}

export interface DbEbookRow {
  id: number;
  title: string;
  category: string;
  description: string;
  file_name: string;
  original_name: string;
  file_size_bytes: number;
  page_count: number;
  visibility_mode: 'all' | 'selected';
  is_published: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

function checkEbookFileExists(fileName: string): boolean {
  const safeBase = path.basename(String(fileName || ''));
  if (!safeBase) return false;
  const resolved = path.resolve(EBOOKS_DIR, safeBase);
  if (!resolved.startsWith(EBOOKS_DIR + path.sep)) return false;
  try {
    return fs.existsSync(resolved);
  } catch {
    return false;
  }
}

function mapEbookPublicRow(r: DbEbookRow) {
  return {
    id: r.id,
    title: r.title,
    category: r.category || 'General',
    description: r.description || '',
    originalName: r.original_name || 'ebook.pdf',
    fileSizeBytes: Number(r.file_size_bytes) || 0,
    pageCount: Number(r.page_count) || 0,
    visibilityMode: r.visibility_mode === 'selected' ? 'selected' : 'all',
    isPublished: r.is_published === 1,
    sortOrder: Number(r.sort_order) || 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    fileAvailable: checkEbookFileExists(r.file_name),
  };
}

export function getEbooksForStudent(studentId: number) {
  const rows = db
    .prepare(
      `SELECT DISTINCT e.id, e.title, e.category, e.description, e.file_name, e.original_name,
              e.file_size_bytes, e.page_count, e.visibility_mode, e.is_published,
              e.sort_order, e.created_at, e.updated_at
       FROM ebooks e
       LEFT JOIN ebook_students es ON es.ebook_id = e.id AND es.student_id = ?
       WHERE e.is_published = 1
         AND (e.visibility_mode = 'all' OR es.student_id IS NOT NULL)
       ORDER BY e.category ASC, e.sort_order ASC, e.id DESC`
    )
    .all(studentId) as unknown as DbEbookRow[];

  return rows.map((r) => ({
    ...mapEbookPublicRow(r),
  }));
}

export function getAllEbooksAdmin() {
  const rows = db
    .prepare(
      `SELECT id, title, category, description, file_name, original_name,
              file_size_bytes, page_count, visibility_mode, is_published,
              sort_order, created_at, updated_at
       FROM ebooks
       ORDER BY sort_order ASC, id DESC`
    )
    .all() as unknown as DbEbookRow[];

  const assignments = db
    .prepare(
      `SELECT es.ebook_id, s.id AS student_id, s.name AS student_name
       FROM ebook_students es
       INNER JOIN students s ON s.id = es.student_id
       ORDER BY s.name ASC`
    )
    .all() as unknown as Array<{ ebook_id: number; student_id: number; student_name: string }>;

  const idsByEbook = new Map<number, number[]>();
  const namesByEbook = new Map<number, string[]>();
  for (const a of assignments) {
    const ids = idsByEbook.get(a.ebook_id) ?? [];
    ids.push(a.student_id);
    idsByEbook.set(a.ebook_id, ids);
    const names = namesByEbook.get(a.ebook_id) ?? [];
    names.push(a.student_name);
    namesByEbook.set(a.ebook_id, names);
  }

  return rows.map((r) => ({
    ...mapEbookPublicRow(r),
    allowedStudentIds: idsByEbook.get(r.id) ?? [],
    allowedStudentNames: namesByEbook.get(r.id) ?? [],
  }));
}

export function getEbookFileRow(ebookId: number): DbEbookRow | undefined {
  return db
    .prepare(
      `SELECT id, title, category, description, file_name, original_name,
              file_size_bytes, page_count, visibility_mode, is_published,
              sort_order, created_at, updated_at
       FROM ebooks
       WHERE id = ?`
    )
    .get(ebookId) as DbEbookRow | undefined;
}

export function canStudentAccessEbook(studentId: number, ebookId: number): boolean {
  const row = db
    .prepare(
      `SELECT e.id, e.is_published, e.visibility_mode,
              (SELECT 1 FROM ebook_students es WHERE es.ebook_id = e.id AND es.student_id = ?) AS has_access
       FROM ebooks e
       WHERE e.id = ?`
    )
    .get(studentId, ebookId) as
    | { id: number; is_published: number; visibility_mode: string; has_access: number | null }
    | undefined;
  if (!row || row.is_published !== 1) return false;
  if (row.visibility_mode === 'all') return true;
  return row.has_access === 1;
}

export function setEbookAllowedStudents(ebookId: number, rawStudentIds: unknown[]): void {
  const now = new Date().toISOString();
  const validIds = Array.from(
    new Set(
      rawStudentIds
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  );
  db.prepare('DELETE FROM ebook_students WHERE ebook_id = ?').run(ebookId);
  if (validIds.length === 0) return;

  const existingStudents = db
    .prepare(`SELECT id FROM students WHERE id IN (${validIds.map(() => '?').join(',')})`)
    .all(...validIds) as unknown as Array<{ id: number }>;

  const insertStmt = db.prepare(
    'INSERT OR IGNORE INTO ebook_students (ebook_id, student_id, granted_at) VALUES (?, ?, ?)'
  );
  for (const s of existingStudents) {
    insertStmt.run(ebookId, s.id, now);
  }
}

export function recordEbookView(
  ebookId: number,
  studentId: number,
  action: 'view' | 'download'
): void {
  const now = new Date().toISOString();
  // Deduplicate rapid double-fetches for 'view' within 10 seconds
  if (action === 'view') {
    const recent = db
      .prepare(
        `SELECT viewed_at FROM ebook_views
         WHERE ebook_id = ? AND student_id = ? AND action = 'view'
         ORDER BY id DESC LIMIT 1`
      )
      .get(ebookId, studentId) as { viewed_at: string } | undefined;
    if (recent && recent.viewed_at) {
      const diffMs = Date.now() - Date.parse(recent.viewed_at);
      if (Number.isFinite(diffMs) && diffMs >= 0 && diffMs < 10_000) {
        return;
      }
    }
  }
  db.prepare(
    'INSERT INTO ebook_views (ebook_id, student_id, action, viewed_at) VALUES (?, ?, ?, ?)'
  ).run(ebookId, studentId, action, now);
}

export function getEbookViewSummariesAdmin() {
  const ebooks = db
    .prepare('SELECT id, title, category FROM ebooks ORDER BY sort_order ASC, id DESC')
    .all() as unknown as Array<{ id: number; title: string; category: string }>;

  const rows = db
    .prepare(
      `SELECT ev.id, ev.ebook_id, ev.student_id, ev.action, ev.viewed_at,
              s.name AS student_name, s.email AS student_email, s.mobile AS student_mobile, s.plan_tier
       FROM ebook_views ev
       INNER JOIN students s ON s.id = ev.student_id
       ORDER BY ev.viewed_at DESC, ev.id DESC`
    )
    .all() as unknown as Array<{
    id: number;
    ebook_id: number;
    student_id: number;
    action: 'view' | 'download';
    viewed_at: string;
    student_name: string;
    student_email: string;
    student_mobile: string;
    plan_tier: 'basic' | 'premium';
  }>;

  const grouped = new Map<
    number,
    {
      totalViews: number;
      totalDownloads: number;
      lastViewedAt: string | null;
      byStudent: Map<
        number,
        {
          studentId: string;
          studentName: string;
          studentEmail: string;
          studentMobile: string;
          planTier: 'basic' | 'premium';
          viewCount: number;
          downloadCount: number;
          lastViewedAt: string;
        }
      >;
      recentEvents: Array<{
        id: string;
        studentId: string;
        studentName: string;
        studentEmail: string;
        planTier: 'basic' | 'premium';
        action: 'view' | 'download';
        viewedAt: string;
      }>;
    }
  >();

  for (const r of rows) {
    let bucket = grouped.get(r.ebook_id);
    if (!bucket) {
      bucket = {
        totalViews: 0,
        totalDownloads: 0,
        lastViewedAt: null,
        byStudent: new Map(),
        recentEvents: [],
      };
      grouped.set(r.ebook_id, bucket);
    }
    if (r.action === 'download') {
      bucket.totalDownloads += 1;
    } else {
      bucket.totalViews += 1;
    }
    if (!bucket.lastViewedAt) bucket.lastViewedAt = r.viewed_at;

    let studentAgg = bucket.byStudent.get(r.student_id);
    if (!studentAgg) {
      studentAgg = {
        studentId: String(r.student_id),
        studentName: r.student_name,
        studentEmail: r.student_email,
        studentMobile: r.student_mobile || '',
        planTier: r.plan_tier === 'premium' ? 'premium' : 'basic',
        viewCount: 0,
        downloadCount: 0,
        lastViewedAt: r.viewed_at,
      };
      bucket.byStudent.set(r.student_id, studentAgg);
    }
    if (r.action === 'download') {
      studentAgg.downloadCount += 1;
    } else {
      studentAgg.viewCount += 1;
    }
    if (r.viewed_at > studentAgg.lastViewedAt) {
      studentAgg.lastViewedAt = r.viewed_at;
    }

    if (bucket.recentEvents.length < 150) {
      bucket.recentEvents.push({
        id: String(r.id),
        studentId: String(r.student_id),
        studentName: r.student_name,
        studentEmail: r.student_email,
        planTier: r.plan_tier === 'premium' ? 'premium' : 'basic',
        action: r.action === 'download' ? 'download' : 'view',
        viewedAt: r.viewed_at,
      });
    }
  }

  return ebooks.map((book) => {
    const b = grouped.get(book.id);
    const viewers = b
      ? Array.from(b.byStudent.values()).sort((a, c) =>
          c.lastViewedAt.localeCompare(a.lastViewedAt)
        )
      : [];
    return {
      ebookId: String(book.id),
      title: book.title,
      category: book.category || 'General',
      totalViews: b?.totalViews ?? 0,
      totalDownloads: b?.totalDownloads ?? 0,
      uniqueStudents: viewers.length,
      lastViewedAt: b?.lastViewedAt ?? null,
      viewers,
      recentEvents: b?.recentEvents ?? [],
    };
  });
}

// ==========================================
// PRIVATE 1-TO-1 CHAT HELPERS (Student <-> Admin "Chat Support")
// ==========================================

export interface DbChatMessageRow {
  id: number;
  student_id: number;
  sender_role: 'student' | 'admin';
  message_type: 'text' | 'image' | 'voice';
  body: string;
  audio_file_name: string;
  audio_mime_type: string;
  audio_duration_seconds: number;
  image_file_name: string;
  image_mime_type: string;
  is_read_by_admin: number;
  is_read_by_student: number;
  created_at: string;
}

export function mapChatMessageRow(r: DbChatMessageRow, studentDisplayName?: string) {
  return {
    id: r.id,
    studentId: r.student_id,
    senderRole: r.sender_role === 'admin' ? 'admin' : 'student',
    senderLabel: r.sender_role === 'admin' ? 'Chat Support' : (studentDisplayName || 'Student'),
    messageType: r.message_type === 'image' ? 'image' : r.message_type === 'voice' ? 'voice' : 'text',
    body: r.body || '',
    audioDurationSeconds: Number(r.audio_duration_seconds) || 0,
    audioMimeType: r.audio_mime_type || '',
    imageMimeType: r.image_mime_type || '',
    hasImage: Boolean(r.image_file_name),
    isReadByAdmin: r.is_read_by_admin === 1,
    isReadByStudent: r.is_read_by_student === 1,
    createdAt: r.created_at,
  };
}

export function getChatMessagesForStudent(studentId: number) {
  const student = db
    .prepare('SELECT name FROM students WHERE id = ?')
    .get(studentId) as { name: string } | undefined;
  const rows = db
    .prepare(
      `SELECT id, student_id, sender_role, message_type, body, audio_file_name,
              audio_mime_type, audio_duration_seconds, image_file_name, image_mime_type,
              is_read_by_admin, is_read_by_student, created_at
       FROM chat_messages
       WHERE student_id = ?
       ORDER BY created_at ASC, id ASC`
    )
    .all(studentId) as unknown as DbChatMessageRow[];
  return rows.map((r) => mapChatMessageRow(r, student?.name));
}

export function getChatMessageFileRow(messageId: number): DbChatMessageRow | undefined {
  return db
    .prepare(
      `SELECT id, student_id, sender_role, message_type, body, audio_file_name,
              audio_mime_type, audio_duration_seconds, image_file_name, image_mime_type,
              is_read_by_admin, is_read_by_student, created_at
       FROM chat_messages
       WHERE id = ?`
    )
    .get(messageId) as DbChatMessageRow | undefined;
}

export function getUnreadChatCountForStudent(studentId: number): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS count FROM chat_messages WHERE student_id = ? AND sender_role = 'admin' AND is_read_by_student = 0"
    )
    .get(studentId) as { count: number };
  return Number(row?.count) || 0;
}

export function getTotalUnreadChatCountForAdmin(): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS count FROM chat_messages WHERE sender_role = 'student' AND is_read_by_admin = 0"
    )
    .get() as { count: number };
  return Number(row?.count) || 0;
}

export function getAdminChatThreads() {
  const studentsList = getAdminStudentsList('', 'approved');
  const onlineByStudent = new Map<number, { progress: number; isOnline: boolean }>();
  for (const s of studentsList) {
    onlineByStudent.set(Number(s.id), {
      progress: Number(s.overallProgressPercentage) || 0,
      isOnline: Boolean(s.isOnlineNow),
    });
  }

  const allApprovedStudents = db
    .prepare(
      `SELECT id, name, email, mobile, plan_tier, created_at
       FROM students
       WHERE approval_status = 'approved'
       ORDER BY CASE WHEN plan_tier = 'premium' THEN 0 ELSE 1 END ASC, name ASC`
    )
    .all() as unknown as Array<{
    id: number;
    name: string;
    email: string;
    mobile: string;
    plan_tier: 'basic' | 'premium';
    created_at: string;
  }>;

  const statsRows = db
    .prepare(
      `SELECT student_id,
              COUNT(*) AS total_messages,
              SUM(CASE WHEN sender_role = 'student' AND is_read_by_admin = 0 THEN 1 ELSE 0 END) AS unread_count,
              MAX(id) AS last_msg_id
       FROM chat_messages
       GROUP BY student_id`
    )
    .all() as unknown as Array<{
    student_id: number;
    total_messages: number;
    unread_count: number;
    last_msg_id: number;
  }>;

  const statsMap = new Map<number, { total: number; unread: number; lastId: number }>();
  const lastIds: number[] = [];
  for (const r of statsRows) {
    statsMap.set(r.student_id, {
      total: Number(r.total_messages) || 0,
      unread: Number(r.unread_count) || 0,
      lastId: Number(r.last_msg_id) || 0,
    });
    if (r.last_msg_id) lastIds.push(Number(r.last_msg_id));
  }

  const lastMsgMap = new Map<number, DbChatMessageRow>();
  if (lastIds.length > 0) {
    const lastRows = db
      .prepare(
        `SELECT id, student_id, sender_role, message_type, body, audio_file_name,
                audio_mime_type, audio_duration_seconds, image_file_name, image_mime_type,
                is_read_by_admin, is_read_by_student, created_at
         FROM chat_messages
         WHERE id IN (${lastIds.map(() => '?').join(',')})`
      )
      .all(...lastIds) as unknown as DbChatMessageRow[];
    for (const lm of lastRows) {
      lastMsgMap.set(lm.student_id, lm);
    }
  }

  const threads = allApprovedStudents.map((s) => {
    const st = statsMap.get(s.id);
    const lm = lastMsgMap.get(s.id);
    const meta = onlineByStudent.get(s.id);
    let preview = '';
    if (lm) {
      preview =
        lm.message_type === 'image'
          ? (lm.body ? lm.body.slice(0, 100) : 'Photo')
          : lm.message_type === 'voice'
            ? 'Voice message'
            : (lm.body || '').slice(0, 120);
    }
    return {
      studentId: s.id,
      studentName: s.name,
      studentEmail: s.email,
      studentMobile: s.mobile || '',
      planTier: s.plan_tier === 'premium' ? 'premium' : 'basic',
      joinedAt: s.created_at,
      overallProgressPercentage: meta?.progress ?? 0,
      isOnlineNow: meta?.isOnline ?? false,
      lastMessageType: lm ? lm.message_type : null,
      lastMessagePreview: preview,
      lastMessageSenderRole: lm ? lm.sender_role : null,
      lastMessageAt: lm ? lm.created_at : null,
      unreadByAdminCount: st?.unread ?? 0,
      totalMessages: st?.total ?? 0,
    };
  });

  // Always keep Premium Plan students at the TOP, then unread first, then most recent message, then name
  threads.sort((a, b) => {
    if (a.planTier !== b.planTier) {
      return a.planTier === 'premium' ? -1 : 1;
    }
    if ((a.unreadByAdminCount > 0) !== (b.unreadByAdminCount > 0)) {
      return a.unreadByAdminCount > 0 ? -1 : 1;
    }
    if (a.lastMessageAt && b.lastMessageAt) {
      return b.lastMessageAt.localeCompare(a.lastMessageAt);
    }
    if (a.lastMessageAt) return -1;
    if (b.lastMessageAt) return 1;
    return a.studentName.localeCompare(b.studentName);
  });

  return threads;
}

// ==========================================
// QUICK LINK CLICK ANALYTICS (Admin-Only)
// ==========================================

export function getQuickLinkClickSummariesAdmin() {
  const links = db
    .prepare(
      `SELECT id, title, badge, url, sort_order
       FROM quick_links
       ORDER BY sort_order ASC, id ASC`
    )
    .all() as unknown as Array<{
    id: number;
    title: string;
    badge: string;
    url: string;
    sort_order: number;
  }>;

  const groupedRows = db
    .prepare(
      `SELECT c.quick_link_id,
              s.id AS student_id,
              s.name AS student_name,
              s.email AS student_email,
              s.mobile AS student_mobile,
              s.plan_tier AS plan_tier,
              COUNT(*) AS click_count,
              MAX(c.clicked_at) AS last_clicked_at
       FROM quick_link_clicks c
       INNER JOIN students s ON s.id = c.student_id
       GROUP BY c.quick_link_id, s.id
       ORDER BY click_count DESC, last_clicked_at DESC`
    )
    .all() as unknown as Array<{
    quick_link_id: number;
    student_id: number;
    student_name: string;
    student_email: string;
    student_mobile: string;
    plan_tier: 'basic' | 'premium';
    click_count: number;
    last_clicked_at: string;
  }>;

  const recentRows = db
    .prepare(
      `SELECT c.id,
              c.quick_link_id,
              s.id AS student_id,
              s.name AS student_name,
              s.email AS student_email,
              s.plan_tier AS plan_tier,
              c.clicked_at
       FROM quick_link_clicks c
       INNER JOIN students s ON s.id = c.student_id
       ORDER BY c.clicked_at DESC, c.id DESC
       LIMIT 500`
    )
    .all() as unknown as Array<{
    id: number;
    quick_link_id: number;
    student_id: number;
    student_name: string;
    student_email: string;
    plan_tier: 'basic' | 'premium';
    clicked_at: string;
  }>;

  const clickersByLink = new Map<number, typeof groupedRows>();
  for (const r of groupedRows) {
    const arr = clickersByLink.get(r.quick_link_id) ?? [];
    arr.push(r);
    clickersByLink.set(r.quick_link_id, arr);
  }

  const recentByLink = new Map<number, typeof recentRows>();
  for (const r of recentRows) {
    const arr = recentByLink.get(r.quick_link_id) ?? [];
    if (arr.length < 50) {
      arr.push(r);
      recentByLink.set(r.quick_link_id, arr);
    }
  }

  return links.map((link) => {
    const clickers = clickersByLink.get(link.id) ?? [];
    const recent = recentByLink.get(link.id) ?? [];
    const totalClicks = clickers.reduce((sum, c) => sum + (Number(c.click_count) || 0), 0);
    const lastClickedAt = clickers.reduce<string | null>((latest, c) => {
      if (!latest || (c.last_clicked_at && c.last_clicked_at > latest)) {
        return c.last_clicked_at;
      }
      return latest;
    }, null);

    return {
      quickLinkId: link.id,
      title: link.title,
      badge: link.badge || '',
      url: link.url,
      totalClicks,
      uniqueStudents: clickers.length,
      lastClickedAt,
      clickers: clickers.map((c) => ({
        studentId: c.student_id,
        studentName: c.student_name,
        studentEmail: c.student_email,
        studentMobile: c.student_mobile || '',
        planTier: c.plan_tier === 'premium' ? 'premium' : 'basic',
        clickCount: Number(c.click_count) || 0,
        lastClickedAt: c.last_clicked_at,
      })),
      recentClicks: recent.map((e) => ({
        id: e.id,
        studentId: e.student_id,
        studentName: e.student_name,
        studentEmail: e.student_email,
        planTier: e.plan_tier === 'premium' ? 'premium' : 'basic',
        clickedAt: e.clicked_at,
      })),
    };
  });
}
