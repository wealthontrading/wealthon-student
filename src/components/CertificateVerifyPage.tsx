import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Loader2,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { formatCertificateDate } from '../lib/certificateRenderer';

interface PublicVerifiedResult {
  valid: true;
  certificateCode: string;
  recipientName: string;
  courseName: string;
  joinDate: string;
  completionDate: string;
  approvedAt: string | null;
  progressPercentage: number;
  isEarlyGrant: boolean;
  academyName: string;
  signatories: Array<{ name: string; title: string }>;
}

interface CertificateVerifyPageProps {
  initialCode: string;
  onExit: () => void;
}

export function CertificateVerifyPage({ initialCode, onExit }: CertificateVerifyPageProps) {
  const [query, setQuery] = useState(initialCode.trim().toUpperCase());
  const [loading, setLoading] = useState(Boolean(initialCode.trim()));
  const [result, setResult] = useState<PublicVerifiedResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchedCode, setSearchedCode] = useState(initialCode.trim().toUpperCase());

  async function verifyCode(codeToCheck: string) {
    const clean = codeToCheck.trim().toUpperCase();
    setSearchedCode(clean);
    if (!clean) {
      setResult(null);
      setErrorMsg('Please enter a Certificate ID (for example, WO-2027-0001).');
      setLoading(false);
      return;
    }

    setLoading(true);
    setResult(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/public/verify-certificate/${encodeURIComponent(clean)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data?.valid) {
        setErrorMsg(
          data?.error || 'No approved WealthOn Trading Academy certificate matches this ID.'
        );
      } else {
        setResult(data as PublicVerifiedResult);
      }
    } catch {
      setErrorMsg('Unable to verify right now. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialCode.trim()) {
      void verifyCode(initialCode);
    }
  }, [initialCode]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    void verifyCode(query);
  }

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-[#1A073D] via-[#2A0E5C] to-[#160532] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-2xl space-y-5">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/wealthon_bull_hd.png"
              alt="WealthOn Trading Academy"
              className="h-10 w-auto object-contain bg-white rounded-lg p-1.5"
            />
            <div>
              <p className="text-sm font-bold tracking-wide text-white uppercase">
                WealthOn Trading Academy
              </p>
              <p className="text-[11px] font-medium text-[#F3DA7B] tracking-widest uppercase">
                Official Credential Verification
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Portal</span>
          </button>
        </div>

        {/* Lookup card */}
        <div className="bg-white rounded-2xl shadow-2xl border border-[#E5D7AE] overflow-hidden">
          <form
            onSubmit={handleSearchSubmit}
            className="p-4 sm:p-5 bg-[#FAF7EE] border-b border-[#E5D7AE] flex flex-col sm:flex-row gap-2.5"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#7C7196] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value.toUpperCase())}
                placeholder="Enter Certificate ID (e.g. WO-2027-0001)"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#D9C897] bg-white text-sm font-mono uppercase text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/40 focus:border-[#B0821B]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 rounded-xl bg-[#250B52] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold transition-colors shrink-0"
            >
              Verify ID
            </button>
          </form>

          <div className="p-6 sm:p-8">
            {loading && (
              <div className="py-10 text-center space-y-3">
                <Loader2 className="w-8 h-8 text-[#4C1D95] animate-spin mx-auto" />
                <p className="text-sm font-medium text-[#5B5273]">
                  Checking credential <span className="font-mono font-bold">{searchedCode}</span>…
                </p>
              </div>
            )}

            {!loading && errorMsg && (
              <div className="py-6 text-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-8 h-8 text-[#DC2626]" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="text-xl font-bold text-[#991B1B]">
                    Certificate Not Verified
                  </h1>
                  <p className="text-sm text-[#5B5273] max-w-md mx-auto">{errorMsg}</p>
                  {searchedCode && (
                    <p className="text-xs font-mono text-[#7C7196] pt-1">
                      Checked ID: {searchedCode}
                    </p>
                  )}
                </div>
              </div>
            )}

            {!loading && result && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-5 border-b border-[#EFEAF8]">
                  <div className="w-14 h-14 rounded-2xl bg-[#DCFCE7] border border-[#86EFAC] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-8 h-8 text-[#15803D]" />
                  </div>
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#15803D]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Authentic &amp; Verified Credential</span>
                    </div>
                    <h1 className="text-2xl font-bold text-[#1E0A42] mt-0.5 truncate">
                      {result.recipientName}
                    </h1>
                    <p className="text-xs font-mono text-[#6B6280] mt-0.5">
                      Certificate ID: <strong className="text-[#250B52]">{result.certificateCode}</strong>
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-[#FAF7EE] border border-[#E5D7AE] p-4 flex items-start gap-3">
                  <Award className="w-5 h-5 text-[#9A6F1C] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#9A6F1C]">
                      Completed Course
                    </p>
                    <p className="text-base font-bold text-[#250B52] mt-0.5">
                      {result.courseName}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                  <div className="rounded-xl bg-[#F8F7FC] border border-[#E5E0F2] p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7C7196]">
                      Join Date
                    </p>
                    <p className="font-bold text-[#19122B] mt-1">
                      {formatCertificateDate(result.joinDate)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#F8F7FC] border border-[#E5E0F2] p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7C7196]">
                      Completion Date
                    </p>
                    <p className="font-bold text-[#19122B] mt-1">
                      {formatCertificateDate(result.completionDate)}
                    </p>
                  </div>
                  <div className="col-span-2 sm:col-span-1 rounded-xl bg-[#F8F7FC] border border-[#E5E0F2] p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7C7196]">
                      Issued On
                    </p>
                    <p className="font-bold text-[#19122B] mt-1">
                      {formatCertificateDate(result.approvedAt || result.completionDate)}
                    </p>
                  </div>
                </div>

                <div className="pt-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#7C7196] mb-2.5">
                    Authorized Signatories
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {result.signatories.map((sig) => (
                      <div
                        key={sig.name}
                        className="rounded-xl border border-[#E5E0F2] bg-white p-3.5"
                      >
                        <p className="font-bold text-[#1E0A42] text-sm">{sig.name}</p>
                        <p className="text-xs font-semibold uppercase tracking-wide text-[#9A6F1C] mt-0.5">
                          {sig.title}
                        </p>
                        <p className="text-[11px] text-[#7C7196] mt-0.5">{result.academyName}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <p className="text-center text-xs text-[#DDD6FE]/80">
          Issued by WealthOn Trading Academy • Official digital verification portal
        </p>
      </div>
    </div>
  );
}
