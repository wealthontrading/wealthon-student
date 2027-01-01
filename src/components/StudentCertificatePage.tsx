import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  Download,
  Link2,
  Lock,
  Printer,
  RefreshCw,
  Send,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import type { StudentCertificateOverview } from '../shared/types';
import {
  loadStudentCertificate,
  submitStudentCertificate,
} from '../lib/serverStore';
import {
  buildCertificateVerifyUrl,
  downloadCertificatePng,
  drawCertificateToCanvas,
  formatCertificateDate,
  getCertificateDataUrl,
} from '../lib/certificateRenderer';

interface StudentCertificatePageProps {
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function StudentCertificatePage({ onNotify }: StudentCertificatePageProps) {
  const [overview, setOverview] = useState<StudentCertificateOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [recipientName, setRecipientName] = useState('');
  const [courseName, setCourseName] = useState('');
  const [joinDate, setJoinDate] = useState('');
  const [completionDate, setCompletionDate] = useState('');
  const [studentNote, setStudentNote] = useState('');

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  async function fetchOverview() {
    setLoading(true);
    setError(null);
    try {
      const data = await loadStudentCertificate();
      setOverview(data);
      const cert = data.certificate;
      setRecipientName(cert?.recipientName || data.suggestedName || '');
      setCourseName(cert?.courseName || data.suggestedCourseName || '');
      setJoinDate(cert?.joinDate || data.suggestedJoinDate || '');
      setCompletionDate(cert?.completionDate || data.suggestedCompletionDate || '');
      setStudentNote(cert?.studentNote || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load certificate details.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchOverview();
  }, []);

  // Draw live canvas preview whenever approved certificate exists
  useEffect(() => {
    const cert = overview?.certificate;
    if (!cert || cert.status !== 'approved' || !previewCanvasRef.current) return;
    void drawCertificateToCanvas(previewCanvasRef.current, {
      certificateCode: cert.certificateCode,
      recipientName: cert.recipientName,
      courseName: cert.courseName,
      joinDate: cert.joinDate,
      completionDate: cert.completionDate,
      progressPercentage: cert.progressPercentage,
      isEarlyGrant: cert.isEarlyGrant,
      approvedAt: cert.approvedAt,
    });
  }, [overview?.certificate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!recipientName.trim() || !courseName.trim() || !joinDate || !completionDate) {
      onNotify('error', 'Please fill in all required certificate details.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitStudentCertificate({
        recipientName,
        courseName,
        joinDate,
        completionDate,
        studentNote,
      });
      setOverview(res);
      onNotify('success', res.message || 'Certificate request submitted for admin verification.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not submit certificate request.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDownload() {
    const cert = overview?.certificate;
    if (!cert || cert.status !== 'approved') return;
    setDownloading(true);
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
      onNotify('success', 'Certificate downloaded successfully!');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Download failed. Please try again.');
    } finally {
      setDownloading(false);
    }
  }

  async function handlePrint() {
    const cert = overview?.certificate;
    if (!cert || cert.status !== 'approved') return;
    setPrinting(true);
    try {
      const dataUrl = await getCertificateDataUrl({
        certificateCode: cert.certificateCode,
        recipientName: cert.recipientName,
        courseName: cert.courseName,
        joinDate: cert.joinDate,
        completionDate: cert.completionDate,
        progressPercentage: cert.progressPercentage,
        isEarlyGrant: cert.isEarlyGrant,
        approvedAt: cert.approvedAt,
      });
      // Popup-free print via hidden iframe so it works inside sandboxed previews & mobile Safari
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(
          `<!doctype html><html><head><title>WealthOn Certificate</title><style>
            @page { size: A4 landscape; margin: 0; }
            html, body { margin: 0; padding: 0; background: #fff; display: flex; align-items: center; justify-content: center; height: 100%; }
            img { width: 100%; height: auto; max-height: 100vh; object-fit: contain; display: block; }
          </style></head><body><img src="${dataUrl}" /></body></html>`
        );
        doc.close();
        iframe.onload = () => {
          setTimeout(() => {
            try {
              iframe.contentWindow?.focus();
              iframe.contentWindow?.print();
            } finally {
              setTimeout(() => iframe.remove(), 1500);
            }
          }, 250);
        };
      } else {
        iframe.remove();
        await handleDownload();
      }
    } catch {
      onNotify('error', 'Unable to open print preview. Try downloading the PNG instead.');
    } finally {
      setPrinting(false);
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-[#E5E0F2] p-10 text-center space-y-3">
        <RefreshCw className="w-6 h-6 text-[#4C1D95] animate-spin mx-auto" />
        <p className="text-sm text-[#5B5273]">Checking your certificate eligibility…</p>
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="bg-white rounded-2xl border border-[#FECACA] p-8 text-center space-y-3">
        <AlertCircle className="w-7 h-7 text-[#DC2626] mx-auto" />
        <p className="text-sm font-medium text-[#991B1B]">{error || 'Unable to load certificate.'}</p>
        <button
          type="button"
          onClick={() => void fetchOverview()}
          className="px-4 py-2 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg"
        >
          Retry
        </button>
      </div>
    );
  }

  const cert = overview.certificate;
  const pct = Math.min(100, Math.max(0, overview.progressPercentage));
  const reqPct = overview.requiredPercentage || 95;
  const remainingPct = Math.max(0, reqPct - pct);

  // 1. APPROVED — Show live luxury preview + Download & Print
  if (cert?.status === 'approved') {
    return (
      <div className="space-y-5 animate-fade-in">
        <div className="bg-gradient-to-r from-[#250B52] via-[#3B0764] to-[#4C1D95] rounded-2xl p-5 sm:p-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider uppercase text-[#F3DA7B]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{cert.isEarlyGrant && cert.progressPercentage < 95 ? 'Early Certificate Issued' : 'Verified & Approved'}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold">
              Congratulations, {cert.recipientName}!
            </h2>
            <p className="text-sm text-[#DDD6FE]">
              Certificate ID:{' '}
              <span className="font-mono font-semibold text-[#F7E396]">
                {cert.certificateCode || 'VERIFIED'}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={downloading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#D4AF37] hover:bg-[#C49D27] disabled:opacity-60 text-[#1E0A42] text-sm font-bold rounded-xl transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>{downloading ? 'Preparing…' : 'Download PNG'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePrint()}
              disabled={printing}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white/15 hover:bg-white/25 disabled:opacity-60 text-white text-sm font-semibold rounded-xl border border-white/25 transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>{printing ? 'Opening…' : 'Print / PDF'}</span>
            </button>
            {cert.certificateCode && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(buildCertificateVerifyUrl(cert.certificateCode));
                    onNotify('success', 'Verification link copied! Anyone can scan the QR or open this link.');
                  } catch {
                    onNotify('error', 'Could not copy verification link.');
                  }
                }}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-white/10 hover:bg-white/20 text-white text-sm font-semibold rounded-xl border border-white/20 transition-colors"
              >
                <Link2 className="w-4 h-4" />
                <span>Copy Verify Link</span>
              </button>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-3 sm:p-5">
          <div className="w-full overflow-hidden rounded-xl border border-[#E5D7AE] bg-[#FAF4E6] shadow-lg">
            <canvas
              ref={previewCanvasRef}
              className="w-full h-auto block"
              aria-label={`WealthOn Certificate for ${cert.recipientName}`}
            />
          </div>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-[#F8F7FC] border border-[#E5E0F2] p-3">
              <p className="text-[#6B6280] font-medium">Recipient</p>
              <p className="text-[#19122B] font-semibold mt-0.5 truncate">{cert.recipientName}</p>
            </div>
            <div className="rounded-xl bg-[#F8F7FC] border border-[#E5E0F2] p-3">
              <p className="text-[#6B6280] font-medium">Joined Date</p>
              <p className="text-[#19122B] font-semibold mt-0.5">{formatCertificateDate(cert.joinDate)}</p>
            </div>
            <div className="rounded-xl bg-[#F8F7FC] border border-[#E5E0F2] p-3">
              <p className="text-[#6B6280] font-medium">Completion Date</p>
              <p className="text-[#19122B] font-semibold mt-0.5">{formatCertificateDate(cert.completionDate)}</p>
            </div>
            <div className="rounded-xl bg-[#F8F7FC] border border-[#E5E0F2] p-3">
              <p className="text-[#6B6280] font-medium">Signed By</p>
              <p className="text-[#19122B] font-semibold mt-0.5 truncate">Akshay &amp; Anson</p>
            </div>
          </div>
          {cert.adminNote && (
            <div className="mt-3 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] px-4 py-3 text-xs text-[#166534]">
              <strong>Academy Note:</strong> {cert.adminNote}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 2. LOCKED — Progress < 95% and not early-granted
  if (!overview.canSubmit) {
    return (
      <div className="bg-white rounded-2xl border border-[#E5E0F2] p-6 sm:p-10 text-center space-y-5 animate-fade-in">
        <div className="w-16 h-16 rounded-2xl bg-[#F5F2FF] border border-[#DDD6FE] flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7 text-[#4C1D95]" />
        </div>
        <div className="max-w-lg mx-auto space-y-2">
          <h2 className="text-xl sm:text-2xl font-bold text-[#19122B]">
            Certificate Generation Locked
          </h2>
          <p className="text-sm text-[#5B5273] leading-relaxed">
            Complete at least <strong className="text-[#4C1D95]">{reqPct}%</strong> of your course
            videos to unlock your official WealthOn Trading Academy certificate request. Once you
            reach {reqPct}%, your name, course, join date, and completion date will be filled
            automatically for submission.
          </p>
        </div>

        <div className="max-w-md mx-auto bg-[#F8F7FC] rounded-2xl border border-[#E5E0F2] p-5 space-y-3 text-left">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold text-[#19122B]">Your Video Progress</span>
            <span className="font-bold text-[#4C1D95] tabular-nums">
              {pct.toFixed(1)}% / {reqPct}%
            </span>
          </div>
          <div className="relative h-3 rounded-full bg-[#E5E0F2] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#4C1D95] to-[#7C3AED] transition-all duration-500"
              style={{ width: `${Math.min(100, pct)}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-[#D4AF37]"
              style={{ left: `${reqPct}%` }}
              title={`${reqPct}% required`}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-[#6B6280]">
            <span>
              {overview.completedLessons} of {overview.totalLessons} lessons completed
            </span>
            <span className="font-medium text-[#4C1D95]">
              {remainingPct.toFixed(1)}% more to unlock
            </span>
          </div>
        </div>

        <p className="text-xs text-[#6B6280] max-w-md mx-auto">
          Need your certificate early? Please contact the WealthOn Trading Academy admin — admins
          can also issue approved certificates directly.
        </p>
      </div>
    );
  }

  // 3. PENDING — Submitted and awaiting Admin verification
  if (cert?.status === 'pending') {
    return (
      <div className="bg-white rounded-2xl border border-[#FDE68A] p-6 sm:p-8 space-y-5 animate-fade-in">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#FEF3C7] text-[#B45309] flex items-center justify-center shrink-0">
            <Clock className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <span className="inline-flex items-center text-xs font-semibold uppercase tracking-wide text-[#B45309]">
              Pending Admin Verification
            </span>
            <h2 className="text-xl font-bold text-[#19122B]">
              Your Certificate Request is Under Review
            </h2>
            <p className="text-sm text-[#5B5273]">
              We received your request! Once the admin verifies your details and approves it, your
              official certificate download button will appear right here.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          <div className="rounded-xl bg-[#F8F7FC] border border-[#E5E0F2] p-3.5">
            <p className="text-xs text-[#6B6280]">Name on Certificate</p>
            <p className="text-sm font-semibold text-[#19122B] mt-0.5">{cert.recipientName}</p>
          </div>
          <div className="rounded-xl bg-[#F8F7FC] border border-[#E5E0F2] p-3.5">
            <p className="text-xs text-[#6B6280]">Course</p>
            <p className="text-sm font-semibold text-[#19122B] mt-0.5">{cert.courseName}</p>
          </div>
          <div className="rounded-xl bg-[#F8F7FC] border border-[#E5E0F2] p-3.5">
            <p className="text-xs text-[#6B6280]">Join Date</p>
            <p className="text-sm font-semibold text-[#19122B] mt-0.5">
              {formatCertificateDate(cert.joinDate)}
            </p>
          </div>
          <div className="rounded-xl bg-[#F8F7FC] border border-[#E5E0F2] p-3.5">
            <p className="text-xs text-[#6B6280]">Completion Date</p>
            <p className="text-sm font-semibold text-[#19122B] mt-0.5">
              {formatCertificateDate(cert.completionDate)}
            </p>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void fetchOverview()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#DCD5EC] text-sm font-semibold text-[#4C1D95] hover:bg-[#F5F2FF]"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Check Status</span>
          </button>
        </div>
      </div>
    );
  }

  // 4. ELIGIBLE (>= 95%) — Auto-fetched form (also used for resubmitting rejected requests)
  return (
    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-6 sm:p-7 space-y-5 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EFEAF8]">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#F5F2FF] border border-[#DDD6FE] flex items-center justify-center shrink-0">
            <Award className="w-6 h-6 text-[#4C1D95]" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-[#19122B]">Apply for Your Certificate</h2>
            <p className="text-sm text-[#5B5273] mt-0.5">
              Your details are auto-filled below. Verify them carefully and submit for admin
              approval.
            </p>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs font-bold text-[#166534] shrink-0 self-start">
          <CheckCircle2 className="w-4 h-4" />
          <span>{pct.toFixed(0)}% Completed</span>
        </div>
      </div>

      {cert?.status === 'rejected' && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
          <div className="text-sm text-[#991B1B]">
            <p className="font-semibold">Your previous request needs an update</p>
            {cert.adminNote ? (
              <p className="mt-0.5 text-xs">Admin remark: {cert.adminNote}</p>
            ) : (
              <p className="mt-0.5 text-xs">Please double-check your details and submit again.</p>
            )}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="cert-name" className="block text-sm font-semibold text-[#19122B] mb-1">
              Full Name (Printed on Certificate)
            </label>
            <input
              id="cert-name"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              placeholder="Enter your full name"
            />
          </div>

          <div>
            <label htmlFor="cert-course" className="block text-sm font-semibold text-[#19122B] mb-1">
              Course Name
            </label>
            <input
              id="cert-course"
              type="text"
              required
              minLength={2}
              maxLength={160}
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              placeholder="Course completed"
            />
          </div>

          <div>
            <label htmlFor="cert-join" className="block text-sm font-semibold text-[#19122B] mb-1">
              Join Date
            </label>
            <input
              id="cert-join"
              type="date"
              required
              value={joinDate}
              onChange={(e) => setJoinDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
            />
          </div>

          <div>
            <label htmlFor="cert-complete" className="block text-sm font-semibold text-[#19122B] mb-1">
              Completion Date
            </label>
            <input
              id="cert-complete"
              type="date"
              required
              value={completionDate}
              onChange={(e) => setCompletionDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="cert-note" className="block text-sm font-semibold text-[#19122B] mb-1">
            Note for Admin <span className="text-xs font-normal text-[#6B6280]">(optional)</span>
          </label>
          <textarea
            id="cert-note"
            rows={2}
            maxLength={400}
            value={studentNote}
            onChange={(e) => setStudentNote(e.target.value)}
            placeholder="Any spelling request or note for verification…"
            className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6] resize-none"
          />
        </div>

        <div className="rounded-xl bg-[#FAF7EE] border border-[#E6D6A6] p-3.5 text-xs text-[#6B5416]">
          Your official certificate will carry the WealthOn Trading Academy seal, a scannable QR
          verification code, and authorized signatures of{' '}
          <strong>Akshay M Soman (Managing Director)</strong> and{' '}
          <strong>Anson Mathukutty (Technical Head)</strong> once approved by Admin.
        </div>

        <div className="flex items-center justify-end gap-3 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors"
          >
            <Send className="w-4 h-4" />
            <span>{submitting ? 'Submitting…' : cert?.status === 'rejected' ? 'Resubmit for Approval' : 'Submit for Verification'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
