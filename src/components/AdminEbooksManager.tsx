import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Crown,
  Download,
  Eye,
  FileText,
  Globe,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  AdminStudentRow,
  EbookItem,
  EbookViewSummary,
  EbookVisibilityMode,
} from '../shared/types';
import { formatDate, formatDateTime } from '../lib/api';
import {
  deleteAdminEbook,
  downloadEbookPdf,
  saveAdminEbook,
  updateAdminEbookVisibility,
  uploadAdminEbookPdf,
} from '../lib/serverStore';
import { ConfirmModal } from './BrandUI';
import { EbookPortraitReader } from './EbookPortraitReader';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface AdminEbooksManagerProps {
  ebooks: EbookItem[];
  students: AdminStudentRow[];
  viewSummaries?: EbookViewSummary[];
  onRefreshViews?: () => void;
  onEbooksChange: (ebooks: EbookItem[]) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const DEFAULT_CATEGORIES = [
  'Basics',
  'Intraday',
  'Options',
  'Algo Trading',
  'Price Action',
  'Risk Management',
];

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface PendingDraftForm {
  editingId: string | null;
  title: string;
  category: string;
  description: string;
  uploadedFileName?: string;
  originalName?: string;
  fileSizeBytes?: number;
  pageCount?: number;
  initialVisibilityMode: EbookVisibilityMode;
  initialAllowedStudentIds: string[];
}

export function AdminEbooksManager({
  ebooks,
  students,
  viewSummaries = [],
  onRefreshViews,
  onEbooksChange,
  onNotify,
}: AdminEbooksManagerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');

  // Add/Edit form modal state
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingEbook, setEditingEbook] = useState<EbookItem | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Basics');
  const [description, setDescription] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [originalFileName, setOriginalFileName] = useState('');
  const [uploadedSizeBytes, setUploadedSizeBytes] = useState(0);
  const [detectedPageCount, setDetectedPageCount] = useState(0);
  const [uploadingPdf, setUploadingPdf] = useState(false);

  // Mandatory Audience Confirmation modal (shown BEFORE publishing)
  const [confirmTarget, setConfirmTarget] = useState<{
    mode: 'save-new-or-edit' | 'change-visibility';
    existingEbook?: EbookItem;
    draft?: PendingDraftForm;
  } | null>(null);
  const [visibilityMode, setVisibilityMode] = useState<EbookVisibilityMode>('all');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Preview, Who Viewed & delete modals
  const [previewEbook, setPreviewEbook] = useState<EbookItem | null>(null);
  const [viewModalEbookId, setViewModalEbookId] = useState<string | null>(null);
  const [viewModalTab, setViewModalTab] = useState<'students' | 'log'>('students');
  const [viewerSearch, setViewerSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<EbookItem | null>(null);

  const viewsByEbookId = useMemo(() => {
    const map = new Map<string, EbookViewSummary>();
    for (const s of viewSummaries) {
      map.set(s.ebookId, s);
    }
    return map;
  }, [viewSummaries]);

  const activeViewSummary = viewModalEbookId ? viewsByEbookId.get(viewModalEbookId) ?? null : null;
  const activeViewEbook = viewModalEbookId ? ebooks.find((b) => b.id === viewModalEbookId) ?? null : null;

  const existingCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const b of ebooks) {
      if (b.category && b.category.trim()) set.add(b.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [ebooks]);

  const filterCategories = useMemo(() => {
    const set = new Set<string>();
    for (const b of ebooks) {
      if (b.category && b.category.trim()) set.add(b.category.trim());
    }
    return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [ebooks]);

  const counts = useMemo(() => {
    const published = ebooks.filter((e) => e.isPublished);
    const forAll = published.filter((e) => e.visibilityMode === 'all').length;
    const forSelected = published.filter((e) => e.visibilityMode === 'selected').length;
    return {
      total: ebooks.length,
      published: published.length,
      forAll,
      forSelected,
    };
  }, [ebooks]);

  const filteredEbooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ebooks.filter((book) => {
      if (selectedCategory !== 'All' && book.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        book.title.toLowerCase().includes(q) ||
        book.category.toLowerCase().includes(q) ||
        book.description.toLowerCase().includes(q) ||
        (book.allowedStudentNames || []).some((n) => n.toLowerCase().includes(q))
      );
    });
  }, [ebooks, selectedCategory, searchQuery]);

  const sortedStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return [...students]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q) ||
          s.mobile.toLowerCase().includes(q)
        );
      });
  }, [students, studentSearch]);

  function openAddModal() {
    setEditingEbook(null);
    setTitle('');
    setCategory('Basics');
    setDescription('');
    setUploadedFileName('');
    setOriginalFileName('');
    setUploadedSizeBytes(0);
    setDetectedPageCount(0);
    setShowFormModal(true);
  }

  function openEditModal(book: EbookItem) {
    setEditingEbook(book);
    setTitle(book.title);
    setCategory(book.category || 'General');
    setDescription(book.description || '');
    setUploadedFileName('');
    setOriginalFileName(book.originalName || 'ebook.pdf');
    setUploadedSizeBytes(book.fileSizeBytes || 0);
    setDetectedPageCount(book.pageCount || 0);
    setShowFormModal(true);
  }

  function openVisibilityConfirm(book: EbookItem) {
    setVisibilityMode(book.visibilityMode);
    setSelectedStudentIds(book.allowedStudentIds ? [...book.allowedStudentIds] : []);
    setStudentSearch('');
    setConfirmTarget({ mode: 'change-visibility', existingEbook: book });
  }

  async function handlePdfFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      onNotify('error', 'Please select a valid PDF (.pdf) file.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      onNotify('error', 'PDF file must be 50 MB or smaller.');
      return;
    }

    setUploadingPdf(true);
    try {
      // Upload raw binary PDF to private server storage
      const uploaded = await uploadAdminEbookPdf(file);
      setUploadedFileName(uploaded.fileName);
      setOriginalFileName(file.name);
      setUploadedSizeBytes(uploaded.fileSizeBytes);

      // Auto-fill title if empty
      if (!title.trim()) {
        const cleanTitle = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
        setTitle(cleanTitle.slice(0, 140));
      }

      // Count pages in browser safely so students see page count on the card
      try {
        const buf = await file.arrayBuffer();
        const task = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
        const doc = await task.promise;
        setDetectedPageCount(doc.numPages);
        void task.destroy();
      } catch {
        setDetectedPageCount(0);
      }

      onNotify('success', `PDF uploaded (${formatFileSize(uploaded.fileSizeBytes)}).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to upload PDF file.');
    } finally {
      setUploadingPdf(false);
    }
  }

  function handleProceedToAudienceConfirm(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanCategory = category.trim() || 'General';

    if (cleanTitle.length < 2) {
      onNotify('error', 'Please enter an e-book title.');
      return;
    }
    if (!editingEbook && !uploadedFileName) {
      onNotify('error', 'Please upload a PDF file first.');
      return;
    }

    const initialMode: EbookVisibilityMode = editingEbook ? editingEbook.visibilityMode : 'all';
    const initialIds = editingEbook?.allowedStudentIds ? [...editingEbook.allowedStudentIds] : [];

    setShowFormModal(false);
    setVisibilityMode(initialMode);
    setSelectedStudentIds(initialIds);
    setStudentSearch('');
    setConfirmTarget({
      mode: 'save-new-or-edit',
      existingEbook: editingEbook || undefined,
      draft: {
        editingId: editingEbook ? editingEbook.id : null,
        title: cleanTitle,
        category: cleanCategory,
        description: description.trim(),
        uploadedFileName: uploadedFileName || undefined,
        originalName: originalFileName || 'ebook.pdf',
        fileSizeBytes: uploadedSizeBytes,
        pageCount: detectedPageCount,
        initialVisibilityMode: initialMode,
        initialAllowedStudentIds: initialIds,
      },
    });
  }

  async function handleConfirmSubmit(publishNow: boolean) {
    if (!confirmTarget) return;
    if (publishNow && visibilityMode === 'selected' && selectedStudentIds.length === 0) {
      onNotify('error', 'Please tick at least one student, or choose Option 1: All Students.');
      return;
    }

    setSubmitting(true);
    try {
      if (confirmTarget.mode === 'save-new-or-edit' && confirmTarget.draft) {
        const res = await saveAdminEbook(confirmTarget.draft.editingId, {
          title: confirmTarget.draft.title,
          category: confirmTarget.draft.category,
          description: confirmTarget.draft.description,
          fileName: confirmTarget.draft.uploadedFileName,
          originalName: confirmTarget.draft.originalName,
          pageCount: confirmTarget.draft.pageCount,
          visibilityMode,
          isPublished: publishNow,
          allowedStudentIds: visibilityMode === 'selected' ? selectedStudentIds : [],
        });
        onEbooksChange(res.ebooks);
        onNotify('success', res.message);
      } else if (confirmTarget.mode === 'change-visibility' && confirmTarget.existingEbook) {
        const res = await updateAdminEbookVisibility(confirmTarget.existingEbook.id, {
          visibilityMode,
          isPublished: publishNow,
          allowedStudentIds: visibilityMode === 'selected' ? selectedStudentIds : [],
        });
        onEbooksChange(res.ebooks);
        onNotify('success', res.message);
      }
      setConfirmTarget(null);
      setEditingEbook(null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save e-book settings.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      const updated = await deleteAdminEbook(deleteTarget.id);
      onEbooksChange(updated);
      onNotify('success', `"${deleteTarget.title}" deleted.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete e-book.');
    } finally {
      setDeleteTarget(null);
    }
  }

  function toggleStudent(id: string) {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#19122B]">E-Book Study</h1>
          <p className="text-sm text-[#5B5273] mt-1">
            Upload study PDFs by topic. Before publishing, confirm whether all students or only
            selected students can read and download the e-book. Track who viewed or downloaded each
            book below (Admin only).
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onRefreshViews && (
            <button
              type="button"
              onClick={() => {
                onRefreshViews();
                onNotify('info', 'E-book viewer stats refreshed.');
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD6FE] bg-[#F5F2FF] hover:bg-[#EDE9FE] px-3 py-2.5 text-xs font-semibold text-[#4C1D95] cursor-pointer transition"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh Views</span>
            </button>
          )}
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] px-4 py-2.5 text-sm font-semibold text-white cursor-pointer transition shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>Add E-Book</span>
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <p className="text-xs text-[#7C7394]">Total E-Books</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#19122B] mt-1">
            {counts.total}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <p className="text-xs text-[#047857] font-medium">Published</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#047857] mt-1">
            {counts.published}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <p className="text-xs text-[#6D28D9] font-medium">All Students</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#6D28D9] mt-1">
            {counts.forAll}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <p className="text-xs text-[#B45309] font-medium">Selected Only</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#B45309] mt-1">
            {counts.forSelected}
          </p>
        </div>
      </div>

      {/* Search & Category filter */}
      {ebooks.length > 0 && (
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 space-y-3">
          <div className="relative">
            <Search className="h-4 w-4 text-[#7C7394] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search e-books by title, topic, or assigned student..."
              className="w-full rounded-xl border border-[#E5E0F2] bg-[#FAF9FC] pl-10 pr-4 py-2 text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/30 focus:border-[#7C3AED]"
            />
          </div>
          {filterCategories.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {filterCategories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-[#7C3AED] text-white'
                        : 'bg-[#F5F2FB] text-[#5B5273] hover:bg-[#EBE5F8]'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* E-Book list */}
      {ebooks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5E0F2] px-6 py-14 text-center">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-[#F3EDFF] flex items-center justify-center mb-3">
            <BookOpen className="h-6 w-6 text-[#7C3AED]" />
          </div>
          <h2 className="text-base font-bold text-[#19122B]">No E-Books Uploaded Yet</h2>
          <p className="text-sm text-[#5B5273] mt-1 max-w-md mx-auto">
            Add your first study PDF and choose whether all students or selected students can read it.
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] px-4 py-2.5 text-xs font-semibold text-white cursor-pointer transition"
          >
            <Plus className="h-4 w-4" />
            <span>Upload First E-Book</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredEbooks.map((book) => {
            const assignedNames = book.allowedStudentNames || [];
            const viewStats = viewsByEbookId.get(book.id);
            const totalViews = viewStats?.totalViews ?? 0;
            const totalDownloads = viewStats?.totalDownloads ?? 0;
            const uniqueViewers = viewStats?.uniqueStudents ?? 0;
            return (
              <div
                key={book.id}
                className="bg-white rounded-2xl border border-[#E5E0F2] p-5 shadow-sm flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="h-11 w-11 rounded-xl bg-[#F3EDFF] border border-[#DDD6FE] flex items-center justify-center shrink-0">
                        <FileText className="h-5 w-5 text-[#7C3AED]" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-[#19122B] leading-snug">
                          {book.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="rounded-md bg-[#F5F2FB] border border-[#E5E0F2] px-2 py-0.5 text-[11px] font-semibold text-[#5B21B6]">
                            {book.category}
                          </span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              book.isPublished
                                ? 'bg-[#ECFDF5] text-[#047857]'
                                : 'bg-[#FEF3C7] text-[#B45309]'
                            }`}
                          >
                            {book.isPublished ? 'Published' : 'Draft (Hidden)'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {book.description && (
                    <p className="text-xs text-[#5B5273] leading-relaxed line-clamp-2">
                      {book.description}
                    </p>
                  )}

                  {book.fileAvailable === false && (
                    <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#991B1B]">
                      <div className="flex items-center gap-2 font-semibold">
                        <Upload className="h-3.5 w-3.5 shrink-0" />
                        <span>PDF file missing on server — re-upload to enable Read &amp; Download</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openEditModal(book)}
                        className="rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer transition shrink-0"
                      >
                        Re-upload PDF
                      </button>
                    </div>
                  )}

                  {/* Audience visibility pill */}
                  <div
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      book.visibilityMode === 'all'
                        ? 'bg-[#F5F1FF] border-[#DDD6FE] text-[#4C1D95]'
                        : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                    }`}
                  >
                    {book.visibilityMode === 'all' ? (
                      <div className="flex items-center gap-2 font-medium">
                        <Globe className="h-3.5 w-3.5 shrink-0" />
                        <span>Visible to All Approved Students</span>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 font-medium">
                          <UserCheck className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            Selected Students Only ({assignedNames.length})
                          </span>
                        </div>
                        {assignedNames.length > 0 && (
                          <p className="text-[11px] text-[#B45309] leading-relaxed">
                            {assignedNames.join(', ')}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7C7394]">
                    <span>
                      {book.pageCount > 0 ? `${book.pageCount} pages · ` : ''}
                      {formatFileSize(book.fileSizeBytes)}
                    </span>
                    <span>Added {formatDate(book.createdAt)}</span>
                  </div>

                  {/* Admin-only View & Download Tracking Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAF9FE] border border-[#E5E0F2] px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#5B5273]">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#4C1D95]">
                        <Eye className="h-3.5 w-3.5" />
                        <span className="font-mono tabular-nums">{totalViews}</span>
                        <span>{totalViews === 1 ? 'view' : 'views'}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#047857]">
                        <Download className="h-3.5 w-3.5" />
                        <span className="font-mono tabular-nums">{totalDownloads}</span>
                        <span>{totalDownloads === 1 ? 'download' : 'downloads'}</span>
                      </span>
                      <span className="text-[11px] text-[#7C7394]">
                        {uniqueViewers} {uniqueViewers === 1 ? 'student' : 'students'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setViewModalEbookId(book.id);
                        setViewModalTab('students');
                        setViewerSearch('');
                        onRefreshViews?.();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-white border border-[#DDD6FE] hover:bg-[#EDE9FE] px-2.5 py-1 text-[11px] font-semibold text-[#4C1D95] cursor-pointer transition"
                    >
                      <Users className="h-3 w-3" />
                      <span>Who Viewed</span>
                    </button>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#F0ECF9]">
                  <button
                    type="button"
                    onClick={() => setPreviewEbook(book)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F2FB] hover:bg-[#EBE5F8] px-3 py-2 text-xs font-semibold text-[#5B21B6] cursor-pointer transition"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Preview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openVisibilityConfirm(book)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] px-3 py-2 text-xs font-semibold text-white cursor-pointer transition"
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>{book.isPublished ? 'Who Can See' : 'Publish'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(book)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0F2] hover:bg-[#FAF9FC] px-3 py-2 text-xs font-semibold text-[#19122B] cursor-pointer transition"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(book)}
                    className="ml-auto inline-flex items-center gap-1 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] px-2.5 py-2 text-xs font-semibold text-[#DC2626] cursor-pointer transition"
                    title="Delete e-book"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit E-Book Modal */}
      {showFormModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleProceedToAudienceConfirm}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-[#E5E0F2] shadow-2xl"
          >
            <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 border-b border-[#E5E0F2] bg-white">
              <div>
                <h2 className="text-base font-bold text-[#19122B]">
                  {editingEbook ? 'Edit E-Book' : 'Add New E-Book'}
                </h2>
                <p className="text-xs text-[#7C7394] mt-0.5">
                  Next step asks you to confirm who can see this PDF.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="p-1.5 rounded-lg text-[#7C7394] hover:bg-[#F5F2FB] cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* PDF Upload Box */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#19122B]">
                  PDF File {editingEbook ? '(Optional — upload to replace)' : '*'}
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={handlePdfFileSelected}
                />
                <button
                  type="button"
                  disabled={uploadingPdf}
                  onClick={() => fileInputRef.current?.click()}
                  className={`w-full rounded-xl border-2 border-dashed px-4 py-5 flex flex-col items-center justify-center gap-2 text-center transition cursor-pointer ${
                    uploadedFileName
                      ? 'border-[#10B981] bg-[#ECFDF5]/60'
                      : 'border-[#C4B5FD] bg-[#F8F5FF] hover:bg-[#F1EBFF]'
                  }`}
                >
                  {uploadingPdf ? (
                    <>
                      <Loader2 className="h-6 w-6 text-[#7C3AED] animate-spin" />
                      <span className="text-xs font-semibold text-[#5B21B6]">Uploading PDF...</span>
                    </>
                  ) : uploadedFileName ? (
                    <>
                      <CheckCircle2 className="h-6 w-6 text-[#059669]" />
                      <span className="text-xs font-semibold text-[#065F46] break-all">
                        {originalFileName} ({formatFileSize(uploadedSizeBytes)}
                        {detectedPageCount > 0 ? ` · ${detectedPageCount} pages` : ''})
                      </span>
                      <span className="text-[11px] text-[#047857] underline">
                        Click to choose a different PDF
                      </span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-6 w-6 text-[#7C3AED]" />
                      <span className="text-xs font-semibold text-[#19122B]">
                        {editingEbook
                          ? editingEbook.fileAvailable === false
                            ? `PDF missing — upload "${editingEbook.originalName}" again`
                            : `Current file: ${editingEbook.originalName}`
                          : 'Click to upload study PDF (max 50 MB)'}
                      </span>
                      <span className="text-[11px] text-[#7C7394]">
                        Stored securely — allowed students can read online and download PDF
                      </span>
                    </>
                  )}
                </button>
              </div>

              {/* Title */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#19122B]">E-Book Title *</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Intraday Trading Complete Notes"
                  maxLength={160}
                  required
                  className="w-full rounded-xl border border-[#E5E0F2] px-3.5 py-2.5 text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/30 focus:border-[#7C3AED]"
                />
              </div>

              {/* Category / Topic */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#19122B]">Topic / Category *</label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="e.g., Basics, Options, Algo Trading"
                  maxLength={60}
                  required
                  list="ebook-category-suggestions"
                  className="w-full rounded-xl border border-[#E5E0F2] px-3.5 py-2.5 text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/30 focus:border-[#7C3AED]"
                />
                <datalist id="ebook-category-suggestions">
                  {existingCategories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {existingCategories.slice(0, 8).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer transition ${
                        category === cat
                          ? 'bg-[#7C3AED] text-white'
                          : 'bg-[#F5F2FB] text-[#5B5273] hover:bg-[#EBE5F8]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#19122B]">Description (Optional)</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short note explaining what students will learn in this e-book..."
                  rows={3}
                  maxLength={800}
                  className="w-full rounded-xl border border-[#E5E0F2] px-3.5 py-2.5 text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/30 focus:border-[#7C3AED]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 px-5 py-4 border-t border-[#E5E0F2] bg-[#FAF9FC]">
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="rounded-xl border border-[#E5E0F2] bg-white px-4 py-2 text-xs font-semibold text-[#5B5273] hover:bg-[#F5F2FB] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploadingPdf}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer transition shadow-sm"
              >
                <span>Save & Choose Who Can See</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mandatory Audience Confirmation Modal BEFORE publishing */}
      {confirmTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl bg-white border border-[#E5E0F2] shadow-2xl overflow-hidden">
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#E5E0F2]">
              <div>
                <h2 className="text-base font-bold text-[#19122B]">
                  Confirm Who Can See This E-Book
                </h2>
                <p className="text-xs text-[#5B5273] mt-0.5 truncate max-w-[360px]">
                  {confirmTarget.draft?.title || confirmTarget.existingEbook?.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                className="p-1.5 rounded-lg text-[#7C7394] hover:bg-[#F5F2FB] cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {/* Option 1: All Students */}
              <button
                type="button"
                onClick={() => setVisibilityMode('all')}
                className={`w-full text-left rounded-2xl border-2 p-4 transition cursor-pointer ${
                  visibilityMode === 'all'
                    ? 'border-[#7C3AED] bg-[#F5F1FF]'
                    : 'border-[#E5E0F2] hover:border-[#C4B5FD] bg-white'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      visibilityMode === 'all' ? 'border-[#7C3AED]' : 'border-[#C4B5FD]'
                    }`}
                  >
                    {visibilityMode === 'all' && (
                      <div className="h-2.5 w-2.5 rounded-full bg-[#7C3AED]" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 text-sm font-bold text-[#19122B]">
                      <Globe className="h-4 w-4 text-[#7C3AED]" />
                      <span>Option 1: All Students</span>
                    </div>
                    <p className="text-xs text-[#5B5273] mt-1">
                      Every approved student (Basic & Premium) will see and read this e-book in their portal.
                    </p>
                  </div>
                </div>
              </button>

              {/* Option 2: Selected Students Only */}
              <button
                type="button"
                onClick={() => setVisibilityMode('selected')}
                className={`w-full text-left rounded-2xl border-2 p-4 transition cursor-pointer ${
                  visibilityMode === 'selected'
                    ? 'border-[#7C3AED] bg-[#F5F1FF]'
                    : 'border-[#E5E0F2] hover:border-[#C4B5FD] bg-white'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      visibilityMode === 'selected' ? 'border-[#7C3AED]' : 'border-[#C4B5FD]'
                    }`}
                  >
                    {visibilityMode === 'selected' && (
                      <div className="h-2.5 w-2.5 rounded-full bg-[#7C3AED]" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 text-sm font-bold text-[#19122B]">
                      <UserCheck className="h-4 w-4 text-[#7C3AED]" />
                      <span>Option 2: Selected Students Only</span>
                    </div>
                    <p className="text-xs text-[#5B5273] mt-1">
                      Choose specific student name(s) below. Only the ticked students will see and open this PDF.
                    </p>
                  </div>
                </div>
              </button>

              {/* Student Picker (only when Option 2 chosen) */}
              {visibilityMode === 'selected' && (
                <div className="rounded-2xl border border-[#E5E0F2] bg-[#FAF9FC] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#19122B]">
                      Selected: <span className="text-[#7C3AED]">{selectedStudentIds.length}</span> student(s)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedStudentIds(students.map((s) => s.id))}
                        className="text-[11px] font-semibold text-[#6D28D9] hover:underline cursor-pointer"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedStudentIds([])}
                        className="text-[11px] font-semibold text-[#7C7394] hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-[#7C7394] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Search student name or email..."
                      className="w-full rounded-xl border border-[#E5E0F2] bg-white pl-9 pr-3 py-2 text-xs text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/30"
                    />
                  </div>

                  <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
                    {sortedStudents.length === 0 ? (
                      <p className="text-xs text-[#7C7394] text-center py-4">
                        No students found.
                      </p>
                    ) : (
                      sortedStudents.map((st) => {
                        const checked = selectedStudentIds.includes(st.id);
                        return (
                          <label
                            key={st.id}
                            className={`flex items-center gap-3 rounded-xl px-3 py-2 cursor-pointer transition border ${
                              checked
                                ? 'bg-white border-[#C4B5FD]'
                                : 'bg-transparent border-transparent hover:bg-white'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleStudent(st.id)}
                              className="h-4 w-4 accent-[#7C3AED] rounded"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-[#19122B] truncate">
                                {st.name}
                              </p>
                              <p className="text-[11px] text-[#7C7394] truncate">{st.email}</p>
                            </div>
                            <span
                              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                st.planTier === 'premium'
                                  ? 'bg-[#F3EDFF] text-[#6D28D9]'
                                  : 'bg-[#F3F4F6] text-[#4B5563]'
                              }`}
                            >
                              {st.planTier}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2 px-5 py-4 border-t border-[#E5E0F2] bg-[#FAF9FC]">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmSubmit(false)}
                className="rounded-xl border border-[#E5E0F2] bg-white hover:bg-[#F5F2FB] px-4 py-2.5 text-xs font-semibold text-[#5B5273] cursor-pointer disabled:opacity-50"
              >
                Save as Draft (Hidden)
              </button>
              <button
                type="button"
                disabled={
                  submitting ||
                  (visibilityMode === 'selected' && selectedStudentIds.length === 0)
                }
                onClick={() => void handleConfirmSubmit(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 px-5 py-2.5 text-xs font-semibold text-white cursor-pointer shadow-sm transition"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Confirm & Publish</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin-only Who Viewed / Downloaded Modal */}
      {viewModalEbookId && activeViewEbook && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setViewModalEbookId(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white border border-[#E5E0F2] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E5E0F2] flex items-start justify-between gap-3 bg-[#FAF9FE]">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#19122B] truncate">
                  Who Viewed: {activeViewEbook.title}
                </h2>
                <p className="text-xs text-[#5B5273] mt-0.5">
                  {activeViewSummary?.totalViews ?? 0} total views ·{' '}
                  {activeViewSummary?.totalDownloads ?? 0} downloads ·{' '}
                  {activeViewSummary?.uniqueStudents ?? 0} unique students
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewModalEbookId(null)}
                className="p-1.5 rounded-lg text-[#7C7394] hover:bg-[#EDE9FE] cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-5 pt-3.5 pb-2 border-b border-[#F0ECF9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-[#F2EFFA] rounded-xl">
                <button
                  type="button"
                  onClick={() => setViewModalTab('students')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
                    viewModalTab === 'students'
                      ? 'bg-white text-[#4C1D95] shadow-sm'
                      : 'text-[#5B5273]'
                  }`}
                >
                  Students ({activeViewSummary?.uniqueStudents ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setViewModalTab('log')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
                    viewModalTab === 'log'
                      ? 'bg-white text-[#4C1D95] shadow-sm'
                      : 'text-[#5B5273]'
                  }`}
                >
                  Recent Log ({activeViewSummary?.recentEvents.length ?? 0})
                </button>
              </div>

              <div className="relative flex-1 sm:max-w-[230px]">
                <Search className="h-3.5 w-3.5 text-[#7C7394] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={viewerSearch}
                  onChange={(e) => setViewerSearch(e.target.value)}
                  placeholder="Search student..."
                  className="w-full rounded-xl border border-[#E5E0F2] bg-[#FAF9FC] pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/25"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {(() => {
                const q = viewerSearch.trim().toLowerCase();
                if (viewModalTab === 'students') {
                  const list = (activeViewSummary?.viewers ?? []).filter(
                    (v) =>
                      !q ||
                      v.studentName.toLowerCase().includes(q) ||
                      v.studentEmail.toLowerCase().includes(q) ||
                      v.studentMobile.toLowerCase().includes(q)
                  );
                  if (list.length === 0) {
                    return (
                      <div className="py-12 text-center space-y-1.5">
                        <Eye className="h-7 w-7 text-[#C4B5FD] mx-auto" />
                        <p className="text-sm font-semibold text-[#19122B]">
                          No student views yet
                        </p>
                        <p className="text-xs text-[#7C7394]">
                          Student names, view counts, and downloads will appear here automatically.
                        </p>
                      </div>
                    );
                  }
                  return (
                    <div className="divide-y divide-[#EFEBF7] rounded-xl border border-[#E5E0F2] overflow-hidden">
                      {list.map((viewer) => (
                        <div
                          key={viewer.studentId}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#FAF9FE]"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold text-[#19122B]">
                                {viewer.studentName}
                              </span>
                              <span
                                className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                  viewer.planTier === 'premium'
                                    ? 'bg-[#FEF3C7] text-[#92400E]'
                                    : 'bg-[#F3F4F6] text-[#4B5563]'
                                }`}
                              >
                                {viewer.planTier === 'premium' && <Crown className="h-2.5 w-2.5" />}
                                {viewer.planTier}
                              </span>
                            </div>
                            <p className="text-xs text-[#7C7394] truncate">{viewer.studentEmail}</p>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
                            <span className="inline-flex items-center gap-1 font-semibold text-[#4C1D95] font-mono tabular-nums">
                              <Eye className="h-3.5 w-3.5" />
                              {viewer.viewCount}
                            </span>
                            <span className="inline-flex items-center gap-1 font-semibold text-[#047857] font-mono tabular-nums">
                              <Download className="h-3.5 w-3.5" />
                              {viewer.downloadCount}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#7C7394]">
                              <Clock className="h-3 w-3" />
                              {formatDateTime(viewer.lastViewedAt)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                }

                const events = (activeViewSummary?.recentEvents ?? []).filter(
                  (ev) =>
                    !q ||
                    ev.studentName.toLowerCase().includes(q) ||
                    ev.studentEmail.toLowerCase().includes(q)
                );
                if (events.length === 0) {
                  return (
                    <div className="py-12 text-center text-xs text-[#7C7394]">
                      No activity recorded yet.
                    </div>
                  );
                }
                return (
                  <div className="divide-y divide-[#EFEBF7] rounded-xl border border-[#E5E0F2] overflow-hidden">
                    {events.map((ev) => (
                      <div
                        key={ev.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-[#19122B]">{ev.studentName}</span>
                          <span className="text-[#7C7394] ml-1.5">{ev.studentEmail}</span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                              ev.action === 'download'
                                ? 'bg-[#ECFDF5] text-[#047857]'
                                : 'bg-[#F3EDFF] text-[#6D28D9]'
                            }`}
                          >
                            {ev.action === 'download' ? 'Downloaded' : 'Viewed'}
                          </span>
                          <span className="text-[11px] font-mono text-[#7C7394]">
                            {formatDateTime(ev.viewedAt)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Admin Preview in the clean portrait PDF reader */}
      {previewEbook && (
        <EbookPortraitReader
          title={previewEbook.title}
          category={previewEbook.category}
          fileUrl={`/api/admin/ebooks/${encodeURIComponent(previewEbook.id)}/file`}
          onDownload={() =>
            downloadEbookPdf(
              previewEbook.id,
              previewEbook.originalName || `${previewEbook.title}.pdf`,
              true
            ).catch((err) => {
              onNotify('error', err instanceof Error ? err.message : 'Unable to download PDF.');
            })
          }
          onClose={() => setPreviewEbook(null)}
        />
      )}

      {/* Delete confirmation */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete E-Book?"
        message={`"${deleteTarget?.title || ''}" and its PDF file will be permanently removed for all students.`}
        confirmLabel="Delete E-Book"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
