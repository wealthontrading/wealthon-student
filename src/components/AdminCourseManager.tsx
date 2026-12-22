import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Eye,
  EyeOff,
  FolderOpen,
  Info,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { AdminCourse, AdminLesson, AdminModule } from '../shared/types';
import { ApiError, apiRequest, formatDuration, parseVideoSourceClient } from '../lib/api';
import {
  deleteAdminCourse,
  deleteAdminLesson,
  deleteAdminModule,
  reorderAdminLesson,
  saveAdminCourse,
  saveAdminLesson,
  saveAdminModule,
} from '../lib/firestoreStore';
import { ConfirmModal, SafeThumbnail } from './BrandUI';

interface AdminCourseManagerProps {
  courses: AdminCourse[];
  onCoursesChange: (courses: AdminCourse[]) => void;
  modules: AdminModule[];
  onModulesChange: (modules: AdminModule[]) => void;
  onRefreshStats: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AdminCourseManager({
  courses,
  onCoursesChange,
  modules,
  onModulesChange,
  onRefreshStats,
  onNotify,
}: AdminCourseManagerProps) {
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);

  // Course modal state
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<AdminCourse | null>(null);
  const [courseTitle, setCourseTitle] = useState('');
  const [courseDesc, setCourseDesc] = useState('');
  const [courseBadge, setCourseBadge] = useState('');
  const [courseThumbUrl, setCourseThumbUrl] = useState('');
  const [courseOrder, setCourseOrder] = useState<number>(1);
  const [coursePublished, setCoursePublished] = useState(true);
  const [savingCourse, setSavingCourse] = useState(false);
  const [uploadingCourseCover, setUploadingCourseCover] = useState(false);

  // Module modal state
  const [moduleModalOpen, setModuleModalOpen] = useState(false);
  const [editingModule, setEditingModule] = useState<AdminModule | null>(null);
  const [modCourseId, setModCourseId] = useState<string | null>(null);
  const [modTitle, setModTitle] = useState('');
  const [modDesc, setModDesc] = useState('');
  const [modOrder, setModOrder] = useState<number>(1);
  const [modPublished, setModPublished] = useState(true);
  const [savingModule, setSavingModule] = useState(false);

  // Lesson modal state
  const [lessonModalOpen, setLessonModalOpen] = useState(false);
  const [editingLesson, setEditingLesson] = useState<AdminLesson | null>(null);
  const [lessonModuleId, setLessonModuleId] = useState<string>('');
  const [lessonCourseId, setLessonCourseId] = useState<string>('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonDesc, setLessonDesc] = useState('');
  const [lessonYoutubeUrl, setLessonYoutubeUrl] = useState('');
  const [lessonThumbUrl, setLessonThumbUrl] = useState('');
  const [lessonDurationMin, setLessonDurationMin] = useState<number>(0);
  const [lessonDurationSec, setLessonDurationSec] = useState<number>(0);
  const [lessonPublished, setLessonPublished] = useState(true);
  const [savingLesson, setSavingLesson] = useState(false);
  const [uploadingThumb, setUploadingThumb] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<
    | { type: 'course'; id: string; title: string }
    | { type: 'module'; id: string; courseId: string; title: string }
    | { type: 'lesson'; id: string; courseId: string; moduleId: string; title: string }
    | null
  >(null);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? null,
    [courses, selectedCourseId]
  );

  const courseModules = useMemo(() => {
    if (!selectedCourse) return [];
    return modules.filter((m) => (m.courseId ?? courses[0]?.id ?? '') === selectedCourse.id);
  }, [modules, selectedCourse, courses]);

  function openNewCourseModal() {
    setEditingCourse(null);
    setCourseTitle('');
    setCourseDesc('');
    setCourseBadge('');
    setCourseThumbUrl('');
    setCourseOrder(courses.length + 1);
    setCoursePublished(true);
    setCourseModalOpen(true);
  }

  function openEditCourseModal(course: AdminCourse) {
    setEditingCourse(course);
    setCourseTitle(course.title);
    setCourseDesc(course.description);
    setCourseBadge(course.badge || '');
    setCourseThumbUrl(course.thumbnailUrl || '');
    setCourseOrder(course.sortOrder);
    setCoursePublished(course.isPublished);
    setCourseModalOpen(true);
  }

  async function handleCourseCoverChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      onNotify('error', 'Course cover image must be smaller than 2 MB.');
      return;
    }
    setUploadingCourseCover(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const res = await apiRequest<{ url: string }>('/api/admin/upload-thumbnail', {
        method: 'POST',
        json: { dataUrl },
      });
      setCourseThumbUrl(res.url);
      onNotify('success', 'Course cover uploaded.');
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'Failed to upload course cover.');
    } finally {
      setUploadingCourseCover(false);
      e.target.value = '';
    }
  }

  async function handleSaveCourse(e: React.FormEvent) {
    e.preventDefault();
    setSavingCourse(true);
    try {
      const res = await saveAdminCourse({
        id: editingCourse?.id,
        title: courseTitle,
        description: courseDesc,
        badge: courseBadge,
        thumbnailUrl: courseThumbUrl,
        sortOrder: courseOrder,
        isPublished: coursePublished,
      });
      onCoursesChange(res.courses);
      onModulesChange(res.modules);
      onRefreshStats();
      setCourseModalOpen(false);
      onNotify('success', editingCourse ? 'Course updated.' : 'New course created.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save course.');
    } finally {
      setSavingCourse(false);
    }
  }

  async function toggleCoursePublish(course: AdminCourse) {
    try {
      const res = await saveAdminCourse({
        id: course.id,
        title: course.title,
        isPublished: !course.isPublished,
      });
      onCoursesChange(res.courses);
      onModulesChange(res.modules);
      onRefreshStats();
      onNotify('info', course.isPublished ? 'Course hidden from students.' : 'Course published.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update course visibility.');
    }
  }

  function openNewModuleModal() {
    if (!selectedCourse) return;
    setEditingModule(null);
    setModCourseId(selectedCourse.id);
    setModTitle('');
    setModDesc('');
    setModOrder(courseModules.length + 1);
    setModPublished(true);
    setModuleModalOpen(true);
  }

  function openEditModuleModal(mod: AdminModule) {
    setEditingModule(mod);
    setModCourseId(mod.courseId ?? selectedCourse?.id ?? courses[0]?.id ?? null);
    setModTitle(mod.title);
    setModDesc(mod.description);
    setModOrder(mod.sortOrder);
    setModPublished(mod.isPublished);
    setModuleModalOpen(true);
  }

  async function handleSaveModule(e: React.FormEvent) {
    e.preventDefault();
    const targetCourseId = modCourseId ?? selectedCourse?.id ?? courses[0]?.id;
    if (!targetCourseId) {
      onNotify('error', 'Please select a course first.');
      return;
    }
    setSavingModule(true);
    try {
      const res = await saveAdminModule({
        id: editingModule?.id,
        courseId: targetCourseId,
        title: modTitle,
        description: modDesc,
        sortOrder: modOrder,
        isPublished: modPublished,
      });
      onCoursesChange(res.courses);
      onModulesChange(res.modules);
      onRefreshStats();
      setModuleModalOpen(false);
      onNotify('success', editingModule ? 'Module updated.' : 'New module created.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save module.');
    } finally {
      setSavingModule(false);
    }
  }

  async function toggleModulePublish(mod: AdminModule) {
    const cid = mod.courseId ?? selectedCourse?.id ?? courses[0]?.id;
    if (!cid) return;
    try {
      const res = await saveAdminModule({
        id: mod.id,
        courseId: cid,
        title: mod.title,
        isPublished: !mod.isPublished,
      });
      onCoursesChange(res.courses);
      onModulesChange(res.modules);
      onRefreshStats();
      onNotify('info', mod.isPublished ? 'Module hidden from students.' : 'Module published.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update module visibility.');
    }
  }

  function openNewLessonModal(courseId: string, moduleId: string) {
    setEditingLesson(null);
    setLessonCourseId(courseId);
    setLessonModuleId(moduleId);
    setLessonTitle('');
    setLessonDesc('');
    setLessonYoutubeUrl('');
    setLessonThumbUrl('');
    setLessonDurationMin(0);
    setLessonDurationSec(0);
    setLessonPublished(true);
    setLessonModalOpen(true);
  }

  function openEditLessonModal(lesson: AdminLesson, fallbackCourseId: string) {
    setEditingLesson(lesson);
    setLessonCourseId(lesson.courseId ?? fallbackCourseId);
    setLessonModuleId(lesson.moduleId);
    setLessonTitle(lesson.title);
    setLessonDesc(lesson.description);
    setLessonYoutubeUrl(lesson.youtubeUrl);
    setLessonThumbUrl(lesson.thumbnailUrl);
    setLessonDurationMin(Math.floor(Math.max(0, lesson.durationSeconds) / 60));
    setLessonDurationSec(Math.max(0, lesson.durationSeconds) % 60);
    setLessonPublished(lesson.isPublished);
    setLessonModalOpen(true);
  }

  async function handleThumbnailFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      onNotify('error', 'Thumbnail image must be smaller than 2 MB.');
      return;
    }
    setUploadingThumb(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const res = await apiRequest<{ url: string }>('/api/admin/upload-thumbnail', {
        method: 'POST',
        json: { dataUrl },
      });
      setLessonThumbUrl(res.url);
      onNotify('success', 'Thumbnail uploaded.');
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'Failed to upload thumbnail.');
    } finally {
      setUploadingThumb(false);
      e.target.value = '';
    }
  }

  async function handleSaveLesson(e: React.FormEvent) {
    e.preventDefault();
    const extracted = parseVideoSourceClient(lessonYoutubeUrl);
    if (!extracted) {
      onNotify('error', 'Please enter a valid YouTube video URL or Google Drive video share link.');
      return;
    }
    const targetCourseId = lessonCourseId || selectedCourse?.id || courses[0]?.id || '';
    if (!targetCourseId || !lessonModuleId) {
      onNotify('error', 'Please select a valid course and module.');
      return;
    }
    setSavingLesson(true);
    try {
      const res = await saveAdminLesson({
        id: editingLesson?.id,
        courseId: targetCourseId,
        moduleId: lessonModuleId,
        title: lessonTitle,
        description: lessonDesc,
        youtubeUrl: lessonYoutubeUrl,
        thumbnailUrl: lessonThumbUrl,
        durationSeconds: Math.max(0, Math.round(lessonDurationMin * 60 + lessonDurationSec)),
        isPublished: lessonPublished,
      });
      onCoursesChange(res.courses);
      onModulesChange(res.modules);
      onRefreshStats();
      setLessonModalOpen(false);
      onNotify('success', editingLesson ? 'Lesson updated.' : 'Lesson added to module.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save lesson.');
    } finally {
      setSavingLesson(false);
    }
  }

  async function handleReorderLesson(
    courseId: string,
    moduleId: string,
    lessonId: string,
    direction: 'up' | 'down'
  ) {
    try {
      const res = await reorderAdminLesson(courseId, moduleId, lessonId, direction);
      onCoursesChange(res.courses);
      onModulesChange(res.modules);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to reorder lesson.');
    }
  }

  async function toggleLessonPublish(lesson: AdminLesson, fallbackCourseId: string) {
    const cid = lesson.courseId ?? fallbackCourseId;
    try {
      const res = await saveAdminLesson({
        id: lesson.id,
        courseId: cid,
        moduleId: lesson.moduleId,
        title: lesson.title,
        isPublished: !lesson.isPublished,
      });
      onCoursesChange(res.courses);
      onModulesChange(res.modules);
      onRefreshStats();
      onNotify('info', lesson.isPublished ? 'Lesson hidden from students.' : 'Lesson published.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update lesson.');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      const res =
        deleteTarget.type === 'course'
          ? await deleteAdminCourse(deleteTarget.id)
          : deleteTarget.type === 'module'
            ? await deleteAdminModule(deleteTarget.courseId, deleteTarget.id)
            : await deleteAdminLesson(deleteTarget.courseId, deleteTarget.moduleId, deleteTarget.id);
      onCoursesChange(res.courses);
      onModulesChange(res.modules);
      if (deleteTarget.type === 'course' && selectedCourseId === deleteTarget.id) {
        setSelectedCourseId(null);
      }
      onRefreshStats();
      const label =
        deleteTarget.type === 'course'
          ? 'Course'
          : deleteTarget.type === 'module'
            ? 'Module'
            : 'Lesson';
      onNotify('success', `${label} deleted.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleteTarget(null);
    }
  }

  const previewSource = parseVideoSourceClient(lessonYoutubeUrl);
  const previewVideoId = previewSource?.kind === 'youtube' ? previewSource.id : null;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* ===== VIEW 1: ALL COURSES CATALOG ===== */}
      {!selectedCourse ? (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-[#19122B]">Courses Catalog</h1>
              <p className="text-sm text-[#5B5273] mt-1">
                Create and manage courses you sell. Click any course to add or edit its modules and
                video lessons.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewCourseModal}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Course</span>
            </button>
          </div>

          {courses.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E5E0F2] p-12 text-center space-y-4">
              <BookOpen className="w-8 h-8 text-[#C4B5FD] mx-auto" />
              <p className="text-sm text-[#5B5273]">No courses created yet.</p>
              <button
                type="button"
                onClick={openNewCourseModal}
                className="px-4 py-2 bg-[#4C1D95] text-white text-sm font-semibold rounded-lg"
              >
                Create First Course
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {courses.map((course) => (
                <article
                  key={course.id}
                  className="bg-white rounded-2xl border border-[#E5E0F2] hover:border-[#C4B5FD] overflow-hidden flex flex-col transition-all"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCourseId(course.id)}
                    className="relative aspect-video w-full bg-[#250B52] overflow-hidden text-left group"
                  >
                    {course.thumbnailUrl ? (
                      <img
                        src={course.thumbnailUrl}
                        alt={course.title}
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#DDD6FE]">
                        <BookOpen className="w-10 h-10" />
                      </div>
                    )}
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                          course.isPublished
                            ? 'bg-[#15803D] text-white'
                            : 'bg-[#B45309] text-white'
                        }`}
                      >
                        {course.isPublished ? 'Published' : 'Hidden'}
                      </span>
                      {course.badge && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide bg-[#250B52]/90 text-white">
                          {course.badge}
                        </span>
                      )}
                    </div>
                  </button>

                  <div className="p-4 sm:p-5 flex-1 flex flex-col gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-[#7C7394] font-mono tabular-nums">
                        <span>Order #{course.sortOrder}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {course.totalModules} {course.totalModules === 1 ? 'module' : 'modules'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {course.totalLessons} {course.totalLessons === 1 ? 'lesson' : 'lessons'}
                        </span>
                      </div>
                      <h2 className="text-base font-bold text-[#19122B] mt-1 leading-snug">
                        {course.title}
                      </h2>
                      {course.description && (
                        <p className="text-xs sm:text-sm text-[#5B5273] mt-1 line-clamp-2 leading-relaxed">
                          {course.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#4C1D95] mt-auto">
                      <Users className="w-3.5 h-3.5" />
                      <span>
                        {course.enrolledStudentsCount}{' '}
                        {course.enrolledStudentsCount === 1 ? 'student' : 'students'} enrolled
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-3 border-t border-[#EFEBF7]">
                      <button
                        type="button"
                        onClick={() => setSelectedCourseId(course.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] rounded-lg transition-colors whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Manage Modules &amp; Lessons</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleCoursePublish(course)}
                        className="p-2 text-[#5B5273] hover:text-[#4C1D95] bg-white border border-[#E5E0F2] rounded-lg"
                        title={course.isPublished ? 'Hide course' : 'Publish course'}
                        aria-label={course.isPublished ? 'Hide course' : 'Publish course'}
                      >
                        {course.isPublished ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditCourseModal(course)}
                        className="p-2 text-[#5B5273] hover:text-[#4C1D95] bg-white border border-[#E5E0F2] rounded-lg"
                        aria-label="Edit course"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({ type: 'course', id: course.id, title: course.title })
                        }
                        className="p-2 text-[#5B5273] hover:text-[#B91C1C] bg-white border border-[#E5E0F2] rounded-lg"
                        aria-label="Delete course"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        /* ===== VIEW 2: SELECTED COURSE MODULES & LESSONS ===== */
        <>
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setSelectedCourseId(null)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#4C1D95] hover:text-[#3B0764] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>All Courses</span>
            </button>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white rounded-2xl border border-[#E5E0F2] p-4 sm:p-5">
              <div className="flex items-start gap-4 min-w-0">
                {selectedCourse.thumbnailUrl && (
                  <SafeThumbnail
                    src={selectedCourse.thumbnailUrl}
                    alt={selectedCourse.title}
                    className="hidden sm:block w-28 aspect-video rounded-lg border border-[#E5E0F2] shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#7C7394]">
                    <span
                      className={`font-semibold ${
                        selectedCourse.isPublished ? 'text-[#15803D]' : 'text-[#B45309]'
                      }`}
                    >
                      {selectedCourse.isPublished ? 'Published' : 'Hidden'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {selectedCourse.enrolledStudentsCount}{' '}
                      {selectedCourse.enrolledStudentsCount === 1 ? 'student' : 'students'} enrolled
                    </span>
                  </div>
                  <h1 className="text-xl sm:text-2xl font-bold text-[#19122B] mt-0.5 leading-snug">
                    {selectedCourse.title}
                  </h1>
                  {selectedCourse.description && (
                    <p className="text-xs sm:text-sm text-[#5B5273] mt-1">
                      {selectedCourse.description}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditCourseModal(selectedCourse)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#19122B] border border-[#E5E0F2] hover:bg-[#F5F2FF] rounded-lg whitespace-nowrap shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Course</span>
                </button>
                <button
                  type="button"
                  onClick={openNewModuleModal}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Module</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-[#F3EFFE] border border-[#DDD6FE] text-xs sm:text-sm text-[#3B0764]">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#5B21B6]" />
            <p className="leading-relaxed">
              For seamless embedded playback inside the student portal, set your YouTube class
              videos to <strong>Unlisted</strong> with <em>Allow embedding</em> enabled. Only
              students assigned this course can open or watch these lessons.
            </p>
          </div>

          {courseModules.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E5E0F2] p-12 text-center space-y-4">
              <p className="text-sm text-[#5B5273]">
                No modules created inside &ldquo;{selectedCourse.title}&rdquo; yet.
              </p>
              <button
                type="button"
                onClick={openNewModuleModal}
                className="px-4 py-2 bg-[#4C1D95] text-white text-sm font-semibold rounded-lg"
              >
                Create First Module
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {courseModules.map((mod) => (
                <section
                  key={mod.id}
                  className="bg-white rounded-2xl border border-[#E5E0F2] overflow-hidden"
                >
                  <div className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 border-b border-[#EFEBF7] bg-[#FAF9FE]">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#5B5273]">
                        <span className="font-mono tabular-nums">Order {mod.sortOrder}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            mod.isPublished
                              ? 'text-[#15803D] font-semibold'
                              : 'text-[#B45309] font-semibold'
                          }
                        >
                          {mod.isPublished ? 'Published' : 'Hidden'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {mod.lessons.length} {mod.lessons.length === 1 ? 'lesson' : 'lessons'}
                        </span>
                      </div>
                      <h2 className="text-lg font-semibold text-[#19122B] mt-0.5">{mod.title}</h2>
                      {mod.description && (
                        <p className="text-xs sm:text-sm text-[#5B5273] mt-1">{mod.description}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openNewLessonModal(mod.courseId ?? selectedCourse.id, mod.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] rounded-lg whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Lesson</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleModulePublish(mod)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#19122B] bg-white border border-[#E5E0F2] hover:bg-[#F5F2FF] rounded-lg whitespace-nowrap shrink-0"
                      >
                        {mod.isPublished ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        <span>{mod.isPublished ? 'Hide' : 'Publish'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModuleModal(mod)}
                        className="p-1.5 text-[#5B5273] hover:text-[#4C1D95] bg-white border border-[#E5E0F2] rounded-lg"
                        aria-label="Edit module"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            type: 'module',
                            id: mod.id,
                            courseId: mod.courseId ?? selectedCourse.id,
                            title: mod.title,
                          })
                        }
                        className="p-1.5 text-[#5B5273] hover:text-[#B91C1C] bg-white border border-[#E5E0F2] rounded-lg"
                        aria-label="Delete module"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {mod.lessons.length === 0 ? (
                    <div className="p-4 sm:p-6 text-sm text-[#7C7394] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <span>No lessons inside this module yet.</span>
                      <button
                        type="button"
                        onClick={() => openNewLessonModal(mod.courseId ?? selectedCourse.id, mod.id)}
                        className="self-start sm:self-auto text-xs font-semibold text-[#5B21B6] hover:underline whitespace-nowrap"
                      >
                        Add first lesson
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#EFEBF7]">
                      {mod.lessons.map((lesson, idx) => (
                        <div
                          key={lesson.id}
                          className="p-4 flex flex-col sm:flex-row sm:items-center gap-4 hover:bg-[#FAF9FE] transition-colors"
                        >
                          <SafeThumbnail
                            src={lesson.thumbnailUrl}
                            alt={lesson.title}
                            className="w-full sm:w-32 aspect-video rounded-lg border border-[#E5E0F2] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#7C7394]">
                              <span className="font-mono tabular-nums">#{idx + 1}</span>
                              {lesson.durationSeconds > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">
                                    {formatDuration(lesson.durationSeconds)}
                                  </span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  lesson.isPublished
                                    ? 'text-[#15803D] font-semibold'
                                    : 'text-[#B45309] font-semibold'
                                }
                              >
                                {lesson.isPublished ? 'Published' : 'Hidden'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[11px]">
                                {lesson.youtubeVideoId.startsWith('gdrive:')
                                  ? 'Drive stream'
                                  : lesson.youtubeVideoId}
                              </span>
                            </div>
                            <h3 className="text-sm font-semibold text-[#19122B] mt-0.5 truncate">
                              {lesson.title}
                            </h3>
                            {lesson.description && (
                              <p className="text-xs text-[#5B5273] mt-0.5 line-clamp-1">
                                {lesson.description}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-[#F2EFFA] w-full sm:w-auto justify-end">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() =>
                                void handleReorderLesson(
                                  mod.courseId ?? selectedCourse.id,
                                  mod.id,
                                  lesson.id,
                                  'up'
                                )
                              }
                              className="p-1.5 text-[#5B5273] hover:text-[#4C1D95] disabled:opacity-30 rounded-lg border border-[#E5E0F2]"
                              aria-label="Move lesson up"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === mod.lessons.length - 1}
                              onClick={() =>
                                void handleReorderLesson(
                                  mod.courseId ?? selectedCourse.id,
                                  mod.id,
                                  lesson.id,
                                  'down'
                                )
                              }
                              className="p-1.5 text-[#5B5273] hover:text-[#4C1D95] disabled:opacity-30 rounded-lg border border-[#E5E0F2]"
                              aria-label="Move lesson down"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void toggleLessonPublish(lesson, mod.courseId ?? selectedCourse.id)
                              }
                              className="p-1.5 text-[#5B5273] hover:text-[#4C1D95] rounded-lg border border-[#E5E0F2]"
                              title={lesson.isPublished ? 'Hide lesson' : 'Publish lesson'}
                              aria-label={lesson.isPublished ? 'Hide lesson' : 'Publish lesson'}
                            >
                              {lesson.isPublished ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openEditLessonModal(lesson, mod.courseId ?? selectedCourse.id)
                              }
                              className="p-1.5 text-[#5B5273] hover:text-[#4C1D95] rounded-lg border border-[#E5E0F2]"
                              aria-label="Edit lesson"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  type: 'lesson',
                                  id: lesson.id,
                                  courseId: mod.courseId ?? selectedCourse.id,
                                  moduleId: mod.id,
                                  title: lesson.title,
                                })
                              }
                              className="p-1.5 text-[#5B5273] hover:text-[#B91C1C] rounded-lg border border-[#E5E0F2]"
                              aria-label="Delete lesson"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {/* Course Create/Edit Modal */}
      {courseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-[#19122B]/55 sm:backdrop-blur-[2px] overflow-y-auto">
          <form
            onSubmit={handleSaveCourse}
            className="w-full max-w-xl bg-white rounded-2xl border border-[#E5E0F2] shadow-xl p-4 sm:p-6 space-y-4 my-3 sm:my-8 max-h-[90svh] overflow-y-auto animate-fade-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#19122B]">
                {editingCourse ? 'Edit Course' : 'Add New Course'}
              </h3>
              <button
                type="button"
                onClick={() => setCourseModalOpen(false)}
                className="p-1 text-[#7C7394] hover:text-[#19122B]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#19122B] mb-1">Course Title</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={180}
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
                placeholder="e.g. Dhan Cloud for Algo Traders"
                className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#19122B] mb-1">
                Course Description
              </label>
              <textarea
                rows={3}
                value={courseDesc}
                onChange={(e) => setCourseDesc(e.target.value)}
                placeholder="Short overview shown on the course card..."
                className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[#19122B] mb-1">
                  Badge (Optional)
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={courseBadge}
                  onChange={(e) => setCourseBadge(e.target.value)}
                  placeholder="e.g. Flagship, New, SMC"
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#19122B] mb-1">Display Order</label>
                <input
                  type="number"
                  min={1}
                  value={courseOrder}
                  onChange={(e) => setCourseOrder(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD5EC] text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-[#19122B]">
                Course Cover Image (Upload or paste URL)
              </label>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={courseThumbUrl}
                  onChange={(e) => setCourseThumbUrl(e.target.value)}
                  placeholder="/assets/... or https://..."
                  className="flex-1 px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                />
                <label className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#4C1D95] bg-[#F3EFFE] hover:bg-[#EDE9FE] rounded-lg cursor-pointer whitespace-nowrap shrink-0">
                  {uploadingCourseCover ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>Upload Cover</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleCourseCoverChange(e)}
                  />
                </label>
              </div>
              {courseThumbUrl && (
                <div className="w-48">
                  <SafeThumbnail
                    src={courseThumbUrl}
                    alt="Course cover preview"
                    className="w-full aspect-video rounded-lg border border-[#E5E0F2]"
                  />
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-sm text-[#19122B] cursor-pointer">
              <input
                type="checkbox"
                checked={coursePublished}
                onChange={(e) => setCoursePublished(e.target.checked)}
                className="w-4 h-4 accent-[#4C1D95]"
              />
              <span>Published (visible in student course catalog)</span>
            </label>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCourseModalOpen(false)}
                className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-sm font-medium text-[#5B5273] border border-[#E5E0F2] rounded-lg hover:bg-[#F5F2FF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCourse}
                className="w-full sm:w-auto px-5 py-2.5 sm:py-2 text-sm font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 rounded-lg inline-flex items-center justify-center gap-2"
              >
                {savingCourse && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{editingCourse ? 'Save Course' : 'Create Course'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Module Create/Edit Modal */}
      {moduleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-[#19122B]/55 sm:backdrop-blur-[2px] overflow-y-auto">
          <form
            onSubmit={handleSaveModule}
            className="w-full max-w-lg bg-white rounded-2xl border border-[#E5E0F2] shadow-xl p-4 sm:p-6 space-y-4 my-3 sm:my-8 max-h-[90svh] overflow-y-auto animate-fade-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#19122B]">
                {editingModule ? 'Edit Module' : 'Create New Module'}
              </h3>
              <button
                type="button"
                onClick={() => setModuleModalOpen(false)}
                className="p-1 text-[#7C7394] hover:text-[#19122B]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#19122B] mb-1">Course</label>
              <select
                value={modCourseId ?? ''}
                disabled={Boolean(editingModule)}
                onChange={(e) => setModCourseId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm bg-white disabled:bg-[#F5F2FF] disabled:text-[#5B5273] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#19122B] mb-1">Module Title</label>
              <input
                type="text"
                required
                value={modTitle}
                onChange={(e) => setModTitle(e.target.value)}
                placeholder="e.g. Module 01 - Getting Started"
                className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#19122B] mb-1">Description</label>
              <textarea
                rows={3}
                value={modDesc}
                onChange={(e) => setModDesc(e.target.value)}
                placeholder="Short summary of what students will learn..."
                className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
              <div className="w-full sm:w-28">
                <label className="block text-sm font-medium text-[#19122B] mb-1">Order</label>
                <input
                  type="number"
                  min={1}
                  value={modOrder}
                  onChange={(e) => setModOrder(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD5EC] text-sm font-mono tabular-nums"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-[#19122B] cursor-pointer sm:mt-5">
                <input
                  type="checkbox"
                  checked={modPublished}
                  onChange={(e) => setModPublished(e.target.checked)}
                  className="w-4 h-4 accent-[#4C1D95] shrink-0"
                />
                <span>Published (visible to enrolled students)</span>
              </label>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => setModuleModalOpen(false)}
                className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-sm font-medium text-[#5B5273] border border-[#E5E0F2] rounded-lg hover:bg-[#F5F2FF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingModule}
                className="w-full sm:w-auto px-5 py-2.5 sm:py-2 text-sm font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 rounded-lg inline-flex items-center justify-center gap-2"
              >
                {savingModule && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{editingModule ? 'Save Module' : 'Create Module'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Lesson Create/Edit Modal */}
      {lessonModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-[#19122B]/55 sm:backdrop-blur-[2px] overflow-y-auto">
          <form
            onSubmit={handleSaveLesson}
            className="w-full max-w-2xl bg-white rounded-2xl border border-[#E5E0F2] shadow-xl p-4 sm:p-6 space-y-4 my-3 sm:my-8 max-h-[90svh] overflow-y-auto animate-fade-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#19122B]">
                {editingLesson ? 'Edit Lesson' : 'Add Video Lesson'}
              </h3>
              <button
                type="button"
                onClick={() => setLessonModalOpen(false)}
                className="p-1 text-[#7C7394] hover:text-[#19122B]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[#19122B] mb-1">Module</label>
                <select
                  value={lessonModuleId}
                  disabled={Boolean(editingLesson)}
                  onChange={(e) => setLessonModuleId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm bg-white disabled:bg-[#F5F2FF] disabled:text-[#5B5273] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                >
                  {(courseModules.length > 0 ? courseModules : modules).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-[#19122B] mb-1">
                  Exact Duration (Minutes : Seconds)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={600}
                    aria-label="Duration minutes"
                    value={lessonDurationMin}
                    onChange={(e) =>
                      setLessonDurationMin(Math.max(0, Math.min(600, Number(e.target.value) || 0)))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#DCD5EC] text-sm font-mono tabular-nums"
                  />
                  <span className="text-sm font-semibold text-[#7C7394]">:</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    aria-label="Duration seconds"
                    value={lessonDurationSec}
                    onChange={(e) =>
                      setLessonDurationSec(Math.max(0, Math.min(59, Number(e.target.value) || 0)))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#DCD5EC] text-sm font-mono tabular-nums"
                  />
                </div>
                <p className="text-[11px] text-[#7C7394] mt-1">
                  Leave 0 : 0 to auto-detect when played.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#19122B] mb-1">Lesson Title</label>
              <input
                type="text"
                required
                value={lessonTitle}
                onChange={(e) => setLessonTitle(e.target.value)}
                placeholder="e.g. Deploy & Run Strategies on Dhan Cloud"
                className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#19122B] mb-1">
                Lesson Description
              </label>
              <textarea
                rows={2}
                value={lessonDesc}
                onChange={(e) => setLessonDesc(e.target.value)}
                placeholder="Key topics covered in this recorded class..."
                className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#19122B] mb-1">
                Video URL (YouTube Unlisted or Google Drive Share Link)
              </label>
              <input
                type="text"
                required
                value={lessonYoutubeUrl}
                onChange={(e) => setLessonYoutubeUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              />
              {lessonYoutubeUrl.trim() && (
                <p
                  className={`text-xs mt-1 ${
                    previewSource ? 'text-[#15803D]' : 'text-[#B91C1C]'
                  }`}
                >
                  {previewSource
                    ? previewSource.kind === 'youtube'
                      ? `Detected YouTube video ID: ${previewSource.id}`
                      : `Detected Google Drive video ID: ${previewSource.id} (embed playback supported)`
                    : 'Enter a valid YouTube link or Google Drive file share link.'}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-[#19122B]">
                Lesson Thumbnail (Upload PNG/JPG/WebP or paste URL)
              </label>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={lessonThumbUrl}
                  onChange={(e) => setLessonThumbUrl(e.target.value)}
                  placeholder="Leave blank to use default YouTube thumbnail"
                  className="flex-1 px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                />
                <label className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#4C1D95] bg-[#F3EFFE] hover:bg-[#EDE9FE] rounded-lg cursor-pointer whitespace-nowrap shrink-0">
                  {uploadingThumb ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>Upload Image</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleThumbnailFileChange(e)}
                  />
                </label>
              </div>
              {(lessonThumbUrl || previewVideoId) && (
                <div className="w-48">
                  <SafeThumbnail
                    src={
                      lessonThumbUrl ||
                      (previewVideoId
                        ? `https://img.youtube.com/vi/${previewVideoId}/hqdefault.jpg`
                        : '')
                    }
                    alt="Thumbnail preview"
                    className="w-full aspect-video rounded-lg border border-[#E5E0F2]"
                  />
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-sm text-[#19122B] cursor-pointer">
              <input
                type="checkbox"
                checked={lessonPublished}
                onChange={(e) => setLessonPublished(e.target.checked)}
                className="w-4 h-4 accent-[#4C1D95]"
              />
              <span>Published (visible to enrolled students)</span>
            </label>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => setLessonModalOpen(false)}
                className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-sm font-medium text-[#5B5273] border border-[#E5E0F2] rounded-lg hover:bg-[#F5F2FF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingLesson}
                className="w-full sm:w-auto px-5 py-2.5 sm:py-2 text-sm font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 rounded-lg inline-flex items-center justify-center gap-2"
              >
                {savingLesson && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{editingLesson ? 'Save Lesson' : 'Add Lesson'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete ${
          deleteTarget?.type === 'course'
            ? 'Course'
            : deleteTarget?.type === 'module'
              ? 'Module'
              : 'Lesson'
        }?`}
        message={
          deleteTarget?.type === 'course'
            ? `Are you sure you want to delete "${deleteTarget.title}" along with all its modules, lessons, and student enrollments?`
            : deleteTarget?.type === 'module'
              ? `Are you sure you want to delete "${deleteTarget.title}" and all lessons inside it? Student progress for those lessons will also be removed.`
              : `Are you sure you want to delete "${deleteTarget?.title}"?`
        }
        confirmLabel="Delete"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
