import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { AdminStudentRow, CertificateRecord } from '../shared/types';
import {
  deleteAdminCertificate,
  grantAdminEarlyCertificate,
  loadAdminCertificates,
  reviewAdminCertificate,
} from '../lib/serverStore';
import {
  buildCertificateVerifyUrl,
  downloadCertificatePng,
  drawCertificateToCanvas,
  formatCertificateDate,
} from '../lib/certificateRenderer';

interface AdminCertificatesManagerProps {
  students: AdminStudentRow[];
  defaultCourseName: string;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onCertificatesCountChange?: (pendingCount: number) => void;
}

export function AdminCertificatesManager({
  students,
  defaultCourseName,
  onNotify,
  onCertificatesCountChange,
}: AdminCertificatesManagerProps) {
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [search, setSearch] = useState('');

  // Early grant modal state
  const [showEarlyModal, setShowEarlyModal] = useState(false);
  const [earlyStudentId, setEarlyStudentId] = useState('');
  const [earlyName, setEarlyName] = useState('');
  const [earlyCourse, setEarlyCourse] = useState('');
  const [earlyJoinDate, setEarlyJoinDate] = useState('');
  const [earlyCompletionDate, setEarlyCompletionDate] = useState(
    () => new Date().toISOString().slice(0, 10)
  );
  const [earlyNote, setEarlyNote] = useState('');
  const [issuingEarly, setIssuingEarly] = useState(false);

  // Review / edit modal state
  const [reviewing, setReviewing] = useState<CertificateRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editCourse, setEditCourse] = useState('');
  const [editJoinDate, setEditJoinDate] = useState('');
  const [editCompletionDate, setEditCompletionDate] = useState('');
  const [editAdminNote, setEditAdminNote] = useState('');
  const [savingReview, setSavingReview] = useState(false);

  // Preview modal state
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    try {
      const list = await loadAdminCertificates();
      setCertificates(list);
      onCertificatesCountChange?.(list.filter((c) => c.status === 'pending').length);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not load certificates.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (!previewCert || !previewCanvasRef.current) return;
    void drawCertificateToCanvas(previewCanvasRef.current, {
      certificateCode: previewCert.certificateCode,
      recipientName: previewCert.recipientName,
      courseName: previewCert.courseName,
      joinDate: previewCert.joinDate,
      completionDate: previewCert.completionDate,
      progressPercentage: previewCert.progressPercentage,
      isEarlyGrant: previewCert.isEarlyGrant,
      approvedAt: previewCert.approvedAt,
    });
  }, [previewCert]);

  function openEarlyModal(preselectStudentId?: string) {
    const first =
      students.find((s) => s.id === preselectStudentId) ||
      students.find((s) => s.approvalStatus === 'approved') ||
      students[0];
    if (first) {
      applyEarlyStudentSelection(first.id);
    } else {
      setEarlyStudentId('');
      setEarlyName('');
      setEarlyCourse(defaultCourseName || 'Ready Made Algo Full Guidance & Basics of Indian Stock Market');
      setEarlyJoinDate(new Date().toISOString().slice(0, 10));
    }
    setEarlyCompletionDate(new Date().toISOString().slice(0, 10));
    setEarlyNote('');
    setShowEarlyModal(true);
  }

  function applyEarlyStudentSelection(studentId: string) {
    setEarlyStudentId(studentId);
    const s = students.find((row) => row.id === studentId);
    if (!s) return;
    setEarlyName(s.name);
    setEarlyCourse(
      s.assignedCourseTitles?.[0] ||
        defaultCourseName ||
        'Ready Made Algo Full Guidance & Basics of Indian Stock Market'
    );
    setEarlyJoinDate((s.createdAt || new Date().toISOString()).slice(0, 10));
  }

  function openReviewModal(cert: CertificateRecord) {
    setReviewing(cert);
    setEditName(cert.recipientName);
    setEditCourse(cert.courseName);
    setEditJoinDate(cert.joinDate);
    setEditCompletionDate(cert.completionDate);
    setEditAdminNote(cert.adminNote || '');
  }

  async function handleEarlyGrantSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!earlyStudentId) {
      onNotify('error', 'Please select a student.');
      return;
    }
    setIssuingEarly(true);
    try {
      const res = await grantAdminEarlyCertificate({
        studentId: earlyStudentId,
        recipientName: earlyName,
        courseName: earlyCourse,
        joinDate: earlyJoinDate,
        completionDate: earlyCompletionDate,
        adminNote: earlyNote,
      });
      setCertificates(res.certificates);
      onCertificatesCountChange?.(res.certificates.filter((c) => c.status === 'pending').length);
      setShowEarlyModal(false);
      setPreviewCert(res.certificate);
      onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to issue certificate.');
    } finally {
      setIssuingEarly(false);
    }
  }

  async function handleReviewAction(action: 'approve' | 'reject') {
    if (!reviewing) return;
    setSavingReview(true);
    try {
      const res = await reviewAdminCertificate(reviewing.id, {
        action,
        recipientName: editName,
        courseName: editCourse,
        joinDate: editJoinDate,
        completionDate: editCompletionDate,
        adminNote: editAdminNote,
      });
      setCertificates(res.certificates);
      onCertificatesCountChange?.(res.certificates.filter((c) => c.status === 'pending').length);
      setReviewing(null);
      if (action === 'approve') {
        setPreviewCert(res.certificate);
      }
      onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update certificate.');
    } finally {
      setSavingReview(false);
    }
  }

  async function handleDelete(certId: string) {
    try {
      const res = await deleteAdminCertificate(certId);
      setCertificates(res.certificates);
      onCertificatesCountChange?.(res.certificates.filter((c) => c.status === 'pending').length);
      setConfirmDeleteId(null);
      onNotify('success', 'Certificate record removed.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete certificate.');
    }
  }

  async function handleDownload(cert: CertificateRecord) {
    setDownloadingId(cert.id);
    try {
      await downloadCertificatePng({
        certificateCode: cert.certificateCode,
        recipientName: cert.recipientName,
        courseName: cert.courseName,
        joinDate: cert.joinDate,
        completionDate: cert.completionDate,
        progressPercentage: cert.progressPercentage,
        isEarlyGrant: cert.isEarlyGrant,
        approvedAt: cert.approvedAt,
      });
      onNotify('success', `Downloaded certificate for ${cert.recipientName}.`);
    } catch {
      onNotify('error', 'Failed to download certificate image.');
    } finally {
      setDownloadingId(null);
    }
  }

  const pendingCount = certificates.filter((c) => c.status === 'pending').length;
  const approvedCount = certificates.filter((c) => c.status === 'approved').length;
  const earlyCount = certificates.filter((c) => c.status === 'approved' && c.isEarlyGrant).length;
  const eligibleStudentsCount = students.filter((s) => s.overallProgressPercentage >= 95).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return certificates.filter((c) => {
      if (filter !== 'all' && c.status !== filter) return false;
      if (!q) return true;
      return (
        c.recipientName.toLowerCase().includes(q) ||
        c.studentEmail.toLowerCase().includes(q) ||
        c.courseName.toLowerCase().includes(q) ||
        (c.certificateCode || '').toLowerCase().includes(q)
      );
    });
  }, [certificates, filter, search]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#19122B]">
            Certificates Management
          </h1>
          <p className="text-sm text-[#5B5273] mt-0.5">
            Verify student certificate requests or grant an early certificate to any student.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-[#DCD5EC] bg-white hover:bg-[#F5F2FF] text-sm font-semibold text-[#4C1D95]"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => openEarlyModal()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Grant Early Certificate</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <p className="text-xs font-medium text-[#6B6280]">Pending Review</p>
          <p className="text-2xl font-bold text-[#B45309] mt-1 tabular-nums">{pendingCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <p className="text-xs font-medium text-[#6B6280]">Approved / Issued</p>
          <p className="text-2xl font-bold text-[#15803D] mt-1 tabular-nums">{approvedCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <p className="text-xs font-medium text-[#6B6280]">Early Granted</p>
          <p className="text-2xl font-bold text-[#4C1D95] mt-1 tabular-nums">{earlyCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <p className="text-xs font-medium text-[#6B6280]">Students ≥ 95%</p>
          <p className="text-2xl font-bold text-[#19122B] mt-1 tabular-nums">
            {eligibleStudentsCount}
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#7C7196] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student name, email, course, or certificate ID…"
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {(['all', 'pending', 'approved', 'rejected'] as const).map((statusKey) => (
            <button
              key={statusKey}
              type="button"
              onClick={() => setFilter(statusKey)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                filter === statusKey
                  ? 'bg-[#4C1D95] text-white'
                  : 'bg-[#F5F2FF] text-[#4C1D95] hover:bg-[#EDE9FE]'
              }`}
            >
              {statusKey}
            </button>
          ))}
        </div>
      </div>

      {/* Certificate List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-10 text-center text-sm text-[#5B5273]">
          Loading certificates…
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-10 text-center space-y-3">
          <Award className="w-8 h-8 text-[#A78BFA] mx-auto" />
          <p className="text-sm font-medium text-[#5B5273]">
            {certificates.length === 0
              ? 'No certificate requests yet. Students unlock this page at 95% video progress, or you can grant an early certificate anytime.'
              : 'No certificates match your current filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((cert) => {
            const pct = Math.round(cert.currentProgressPercentage ?? cert.progressPercentage);
            return (
              <div
                key={cert.id}
                className="bg-white rounded-2xl border border-[#E5E0F2] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-[#19122B] text-base">{cert.recipientName}</p>
                    {cert.status === 'pending' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FEF3C7] text-[#B45309] text-[11px] font-bold">
                        <Clock className="w-3 h-3" /> Pending Review
                      </span>
                    )}
                    {cert.status === 'approved' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#DCFCE7] text-[#166534] text-[11px] font-bold">
                        <CheckCircle2 className="w-3 h-3" /> Approved
                      </span>
                    )}
                    {cert.status === 'rejected' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FEE2E2] text-[#991B1B] text-[11px] font-bold">
                        <XCircle className="w-3 h-3" /> Returned
                      </span>
                    )}
                    {cert.isEarlyGrant && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EDE9FE] text-[#4C1D95] text-[11px] font-bold">
                        <Sparkles className="w-3 h-3" /> Early Grant
                      </span>
                    )}
                    {cert.certificateCode && (
                      <span className="font-mono text-[11px] font-semibold text-[#6B6280]">
                        {cert.certificateCode}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-medium text-[#3B0764] truncate">{cert.courseName}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6B6280]">
                    <span>{cert.studentEmail}</span>
                    <span>Joined: {formatCertificateDate(cert.joinDate)}</span>
                    <span>Completed: {formatCertificateDate(cert.completionDate)}</span>
                    <span>
                      Progress: <strong className="text-[#4C1D95]">{pct}%</strong>
                    </span>
                  </div>
                  {cert.studentNote && (
                    <p className="text-xs text-[#5B5273] bg-[#F8F7FC] rounded-lg px-2.5 py-1.5 inline-block">
                      <strong>Student note:</strong> {cert.studentNote}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreviewCert(cert)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCD5EC] text-[#4C1D95] hover:bg-[#F5F2FF] text-xs font-semibold"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview</span>
                  </button>

                  {cert.status === 'approved' && (
                    <button
                      type="button"
                      disabled={downloadingId === cert.id}
                      onClick={() => void handleDownload(cert)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#C49D27] text-[#1E0A42] text-xs font-bold disabled:opacity-60"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{downloadingId === cert.id ? 'Saving…' : 'PNG'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openReviewModal(cert)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold ${
                      cert.status === 'pending'
                        ? 'bg-[#4C1D95] hover:bg-[#3B0764] text-white'
                        : 'border border-[#DCD5EC] text-[#19122B] hover:bg-[#F8F7FC]'
                    }`}
                  >
                    <span>{cert.status === 'pending' ? 'Verify & Approve' : 'Edit'}</span>
                  </button>

                  {confirmDeleteId === cert.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDelete(cert.id)}
                        className="px-2.5 py-2 rounded-lg bg-[#DC2626] text-white text-xs font-semibold"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-2 rounded-lg border border-[#DCD5EC] text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(cert.id)}
                      title="Delete certificate"
                      className="p-2 rounded-lg text-[#991B1B] hover:bg-[#FEE2E2]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Grant Early Certificate Modal */}
      {showEarlyModal && (
        <div className="fixed inset-0 z-50 bg-[#19122B]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E5E0F2] w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#250B52] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#F3DA7B]" />
                <h2 className="font-bold text-base">Grant Early Certificate</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowEarlyModal(false)}
                className="p-1 rounded-lg hover:bg-white/15"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleEarlyGrantSubmit} className="p-5 space-y-4">
              <p className="text-xs text-[#5B5273]">
                Issue an approved certificate directly to any student — even before they reach 95%
                video completion. The student can download it immediately from Profile → Certificate.
              </p>

              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Select Student
                </label>
                <select
                  required
                  value={earlyStudentId}
                  onChange={(e) => applyEarlyStudentSelection(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#DCD5EC] bg-white text-sm"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({Math.round(s.overallProgressPercentage)}% •{' '}
                      {s.planTier === 'premium' ? 'Premium' : 'Basic'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Name on Certificate
                </label>
                <input
                  type="text"
                  required
                  value={earlyName}
                  onChange={(e) => setEarlyName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#DCD5EC] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Course Name
                </label>
                <input
                  type="text"
                  required
                  value={earlyCourse}
                  onChange={(e) => setEarlyCourse(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#DCD5EC] text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#19122B] mb-1">
                    Join Date
                  </label>
                  <input
                    type="date"
                    required
                    value={earlyJoinDate}
                    onChange={(e) => setEarlyJoinDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#DCD5EC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#19122B] mb-1">
                    Completion Date
                  </label>
                  <input
                    type="date"
                    required
                    value={earlyCompletionDate}
                    onChange={(e) => setEarlyCompletionDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#DCD5EC] text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Note for Student <span className="font-normal text-[#877CA0]">(optional)</span>
                </label>
                <input
                  type="text"
                  value={earlyNote}
                  onChange={(e) => setEarlyNote(e.target.value)}
                  placeholder="e.g., Issued on special approval from Technical Head"
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEarlyModal(false)}
                  className="px-4 py-2 rounded-lg border border-[#DCD5EC] text-sm font-semibold text-[#5B5273]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={issuingEarly}
                  className="px-5 py-2 rounded-lg bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold"
                >
                  {issuingEarly ? 'Issuing…' : 'Issue & Approve Now'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Verify / Review Certificate Modal */}
      {reviewing && (
        <div className="fixed inset-0 z-50 bg-[#19122B]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E5E0F2] w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#250B52] text-white flex items-center justify-between">
              <h2 className="font-bold text-base">Verify Certificate Details</h2>
              <button
                type="button"
                onClick={() => setReviewing(null)}
                className="p-1 rounded-lg hover:bg-white/15"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Recipient Name
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#DCD5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Course Name
                </label>
                <input
                  type="text"
                  value={editCourse}
                  onChange={(e) => setEditCourse(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#DCD5EC] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#19122B] mb-1">
                    Join Date
                  </label>
                  <input
                    type="date"
                    value={editJoinDate}
                    onChange={(e) => setEditJoinDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#DCD5EC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#19122B] mb-1">
                    Completion Date
                  </label>
                  <input
                    type="date"
                    value={editCompletionDate}
                    onChange={(e) => setEditCompletionDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#DCD5EC] text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">
                  Admin Remark (shown to student)
                </label>
                <textarea
                  rows={2}
                  value={editAdminNote}
                  onChange={(e) => setEditAdminNote(e.target.value)}
                  placeholder="Optional congratulations or correction note…"
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD5EC] text-sm resize-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingReview}
                  onClick={() => void handleReviewAction('reject')}
                  className="px-4 py-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] text-sm font-semibold disabled:opacity-60"
                >
                  Return / Reject
                </button>
                <button
                  type="button"
                  disabled={savingReview}
                  onClick={() => void handleReviewAction('approve')}
                  className="px-5 py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {savingReview ? 'Saving…' : 'Approve Certificate'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* High-Res Certificate Preview Modal */}
      {previewCert && (
        <div className="fixed inset-0 z-50 bg-[#19122B]/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
          <div className="bg-white rounded-2xl border border-[#E5E0F2] w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="px-5 py-3.5 bg-[#250B52] text-white flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h2 className="font-bold text-sm sm:text-base truncate">
                  Certificate Preview — {previewCert.recipientName}
                </h2>
                <p className="text-xs text-[#DDD6FE] font-mono">
                  {previewCert.certificateCode || 'PENDING VERIFICATION'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {previewCert.certificateCode && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          buildCertificateVerifyUrl(previewCert.certificateCode)
                        );
                        onNotify('success', 'Verification link copied!');
                      } catch {
                        onNotify('error', 'Could not copy verification link.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold border border-white/20"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Copy Link</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDownload(previewCert)}
                  disabled={downloadingId === previewCert.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#C49D27] text-[#1E0A42] text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewCert(null)}
                  className="p-1.5 rounded-lg hover:bg-white/15"
                  aria-label="Close preview"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="p-3 sm:p-5 overflow-auto bg-[#F8F7FC]">
              <canvas
                ref={previewCanvasRef}
                className="w-full h-auto block rounded-xl border border-[#E5D7AE] shadow-md bg-[#FAF4E6]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
