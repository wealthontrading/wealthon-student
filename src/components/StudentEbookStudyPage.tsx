import React, { useMemo, useState } from 'react';
import { BookOpen, Download, FileText, Loader2, Search, Sparkles } from 'lucide-react';
import type { EbookItem } from '../shared/types';
import { downloadEbookPdf } from '../lib/serverStore';
import { BullLoader } from './BrandUI';

interface StudentEbookStudyPageProps {
  ebooks: EbookItem[];
  loading: boolean;
  onOpenEbook: (ebook: EbookItem) => void;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return 'PDF';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function StudentEbookStudyPage({
  ebooks,
  loading,
  onOpenEbook,
  onNotify,
}: StudentEbookStudyPageProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  async function handleDownload(book: EbookItem) {
    if (downloadingId) return;
    setDownloadingId(book.id);
    try {
      await downloadEbookPdf(book.id, book.originalName || `${book.title}.pdf`, false);
      onNotify?.('success', `Downloading "${book.title}".`);
    } catch (err) {
      onNotify?.('error', err instanceof Error ? err.message : 'Unable to download this e-book.');
    } finally {
      setDownloadingId(null);
    }
  }

  const categories = useMemo(() => {
    const unique = new Set<string>();
    for (const book of ebooks) {
      if (book.category && book.category.trim()) {
        unique.add(book.category.trim());
      }
    }
    return ['All', ...Array.from(unique).sort((a, b) => a.localeCompare(b))];
  }, [ebooks]);

  const effectiveCategory = categories.includes(selectedCategory) ? selectedCategory : 'All';

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ebooks.filter((book) => {
      if (effectiveCategory !== 'All' && book.category !== effectiveCategory) return false;
      if (!q) return true;
      return (
        book.title.toLowerCase().includes(q) ||
        book.category.toLowerCase().includes(q) ||
        book.description.toLowerCase().includes(q)
      );
    });
  }, [ebooks, effectiveCategory, searchQuery]);

  if (loading) {
    return (
      <div className="min-h-[360px] flex items-center justify-center">
        <BullLoader size="md" label="Loading E-Book Study..." />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header banner */}
      <section className="rounded-2xl bg-gradient-to-br from-[#2B1754] via-[#4C1D95] to-[#6D28D9] text-white p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold tracking-wide text-[#EDE9FE]">
              <BookOpen className="h-3.5 w-3.5" />
              <span>E-Book Study Library</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold">Study E-Books by Topic</h1>
            <p className="text-xs sm:text-sm text-[#E9D5FF] max-w-2xl leading-relaxed">
              Tap any e-book to open it in full-screen portrait reading mode right inside the portal.
              Use the top Back button anytime to return.
            </p>
          </div>
          <div className="shrink-0 flex items-center gap-2 rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 text-xs text-[#F5F3FF]">
            <Download className="h-4 w-4 text-[#DDD6FE]" />
            <span>Read online or download PDF</span>
          </div>
        </div>
      </section>

      {ebooks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5E0F2] px-6 py-14 sm:py-16 text-center shadow-sm">
          <div className="mx-auto h-14 w-14 rounded-2xl bg-[#F3EDFF] border border-[#E5E0F2] flex items-center justify-center mb-4">
            <Sparkles className="h-7 w-7 text-[#7C3AED]" />
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-[#19122B]">
            E-Books Coming Soon
          </h2>
          <p className="text-sm sm:text-base text-[#5B5273] mt-2 max-w-lg mx-auto leading-relaxed">
            No e-books available yet. We are uploading them — please wait and stay tuned on the website. Thank you!
          </p>
        </div>
      ) : (
        <>
          {/* Category tabs + search */}
          <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 space-y-3">
            <div className="relative">
              <Search className="h-4 w-4 text-[#7C7394] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search e-books by title or topic..."
                className="w-full rounded-xl border border-[#E5E0F2] bg-[#FAF9FC] pl-10 pr-4 py-2.5 text-sm text-[#19122B] placeholder:text-[#9890AC] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/30 focus:border-[#7C3AED]"
              />
            </div>

            {categories.length > 1 && (
              <div className="flex flex-wrap items-center gap-2">
                {categories.map((cat) => {
                  const active = effectiveCategory === cat;
                  const count =
                    cat === 'All'
                      ? ebooks.length
                      : ebooks.filter((b) => b.category === cat).length;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-[#7C3AED] text-white shadow-sm'
                          : 'bg-[#F5F2FB] text-[#5B5273] hover:bg-[#EBE5F8] hover:text-[#19122B]'
                      }`}
                    >
                      <span>{cat}</span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-mono ${
                          active ? 'bg-white/20 text-white' : 'bg-white text-[#7C7394]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {filteredBooks.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E5E0F2] px-6 py-12 text-center">
              <p className="text-sm font-semibold text-[#19122B]">
                No e-books match your filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setSearchQuery('');
                }}
                className="mt-3 rounded-xl bg-[#F3EDFF] hover:bg-[#E7DCFF] px-4 py-2 text-xs font-semibold text-[#6D28D9] cursor-pointer transition"
              >
                Show All E-Books
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredBooks.map((book) => (
                <article
                  key={book.id}
                  className="group bg-white rounded-2xl border border-[#E5E0F2] hover:border-[#C4B5FD] shadow-sm hover:shadow-md transition overflow-hidden flex flex-col"
                >
                  <div className="bg-gradient-to-br from-[#F5F1FF] to-[#EDE9FE] px-5 py-5 flex items-center justify-between border-b border-[#E5E0F2]">
                    <div className="h-12 w-12 rounded-2xl bg-white border border-[#DDD6FE] shadow-sm flex items-center justify-center shrink-0">
                      <FileText className="h-6 w-6 text-[#7C3AED]" />
                    </div>
                    <span className="rounded-lg bg-white/90 border border-[#DDD6FE] px-2.5 py-1 text-[11px] font-semibold text-[#5B21B6] truncate max-w-[65%]">
                      {book.category}
                    </span>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <h3 className="text-base font-bold text-[#19122B] leading-snug line-clamp-2">
                        {book.title}
                      </h3>
                      {book.description && (
                        <p className="text-xs text-[#5B5273] leading-relaxed line-clamp-3">
                          {book.description}
                        </p>
                      )}
                    </div>

                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-[11px] text-[#7C7394] font-medium">
                        <span>
                          {book.pageCount > 0 ? `${book.pageCount} ${book.pageCount === 1 ? 'page' : 'pages'}` : 'PDF E-Book'}
                        </span>
                        <span className="font-mono">{formatFileSize(book.fileSizeBytes)}</span>
                      </div>
                      {book.fileAvailable === false ? (
                        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-center text-xs font-semibold text-[#92400E]">
                          PDF file is being uploaded — please check back soon.
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenEbook(book)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] active:scale-[0.99] px-3 py-2.5 text-xs sm:text-sm font-semibold text-white transition cursor-pointer shadow-sm"
                          >
                            <BookOpen className="h-4 w-4" />
                            <span>Read</span>
                          </button>
                          <button
                            type="button"
                            disabled={downloadingId === book.id}
                            onClick={() => void handleDownload(book)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD6FE] bg-[#F5F2FF] hover:bg-[#EDE9FE] disabled:opacity-60 px-3 py-2.5 text-xs sm:text-sm font-semibold text-[#4C1D95] transition cursor-pointer"
                          >
                            {downloadingId === book.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Download className="h-4 w-4" />
                            )}
                            <span>{downloadingId === book.id ? 'Saving…' : 'Download'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
