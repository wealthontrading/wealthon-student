import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Maximize2,
  Minus,
  Plus,
  RefreshCw,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';
import { getAuthToken } from '../lib/api';
import { BullLoader } from './BrandUI';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface EbookPortraitReaderProps {
  title: string;
  category: string;
  fileUrl: string;
  viewerLabel: string;
  onClose: () => void;
}

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  watermarkLabel: string;
  onPageVisible: (pageNumber: number) => void;
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  targetWidth,
  watermarkLabel,
  onPageVisible,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const [renderedSize, setRenderedSize] = useState<{ width: number; height: number } | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.35) {
            onPageVisible(pageNumber);
          }
        }
      },
      { threshold: [0.35, 0.6] }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageNumber, onPageVisible]);

  useEffect(() => {
    let cancelled = false;
    setPageError(null);

    const drawPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const safeWidth = Math.max(260, Math.round(targetWidth));
        const scale = safeWidth / baseViewport.width;
        const cssViewport = page.getViewport({ scale });

        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const renderViewport = page.getViewport({ scale: scale * dpr });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const context = canvas.getContext('2d');
        if (!context) return;

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // Ignore cancelled task
          }
          renderTaskRef.current = null;
        }

        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = `${Math.floor(cssViewport.height)}px`;
        setRenderedSize({
          width: Math.floor(cssViewport.width),
          height: Math.floor(cssViewport.height),
        });

        const task = page.render({
          canvasContext: context,
          canvas,
          viewport: renderViewport,
        });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('Rendering cancelled') || (err as { name?: string })?.name === 'RenderingCancelledException') {
          return;
        }
        setPageError(`Unable to display page ${pageNumber}.`);
      }
    };

    void drawPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancelled task
        }
        renderTaskRef.current = null;
      }
    };
  }, [pdfDoc, pageNumber, targetWidth]);

  return (
    <div
      ref={wrapperRef}
      data-page={pageNumber}
      className="relative mx-auto overflow-hidden rounded-lg bg-white shadow-2xl shadow-black/40 border border-white/10"
      style={{
        width: renderedSize ? `${renderedSize.width}px` : `${Math.max(260, Math.round(targetWidth))}px`,
        minHeight: renderedSize ? `${renderedSize.height}px` : '380px',
      }}
    >
      <canvas
        ref={canvasRef}
        draggable={false}
        onDragStart={(e) => e.preventDefault()}
        className="block w-full h-auto pointer-events-none select-none"
      />

      {/* Subtle view-only ownership watermark */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 overflow-hidden flex flex-col items-center justify-around opacity-[0.06]"
      >
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="text-[#19122B] font-semibold tracking-wider text-xs sm:text-sm whitespace-nowrap -rotate-24"
          >
            {watermarkLabel} · WealthOn View Only
          </div>
        ))}
      </div>

      {/* Subtle page number tag */}
      <div className="pointer-events-none absolute bottom-2 right-2.5 rounded-full bg-[#19122B]/70 px-2 py-0.5 text-[10px] font-mono text-white/90">
        {pageNumber}
      </div>

      {pageError && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/95 p-4 text-center text-xs text-[#DC2626]">
          {pageError}
        </div>
      )}
    </div>
  );
}

export function EbookPortraitReader({
  title,
  category,
  fileUrl,
  viewerLabel,
  onClose,
}: EbookPortraitReaderProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(740);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Measure available portrait reading width so mobile opens edge-to-edge cleanly
  useEffect(() => {
    const updateWidth = () => {
      const container = scrollContainerRef.current;
      const vw = container ? container.clientWidth : window.innerWidth;
      const horizontalPadding = vw < 640 ? 16 : 48;
      const fitted = Math.min(780, Math.max(280, vw - horizontalPadding));
      setContainerWidth(fitted);
    };
    updateWidth();
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  // Lock background page scroll while reading
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Integrate Escape key and mobile back button cleanly
  useEffect(() => {
    const marker = { wealthonEbookReader: true, ts: Date.now() };
    window.history.pushState(marker, '');

    let closedByBack = false;
    const handlePopState = () => {
      closedByBack = true;
      onCloseRef.current();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        window.history.back();
        return;
      }
      // Block common save / print shortcuts while inside view-only reader
      if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'S', 'P'].includes(e.key)) {
        e.preventDefault();
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
      if (!closedByBack && window.history.state?.wealthonEbookReader) {
        window.history.back();
      }
    };
  }, []);

  // Fetch authenticated PDF bytes in memory and render via pdf.js (never creates downloadable blob URLs)
  useEffect(() => {
    let active = true;
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;
    const abortController = new AbortController();

    const loadPdf = async () => {
      setLoading(true);
      setError(null);
      setPdfDoc(null);
      setTotalPages(0);
      setCurrentPage(1);

      try {
        const headers: Record<string, string> = {
          'X-Requested-With': 'WealthOnPortal',
        };
        const token = getAuthToken();
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const res = await fetch(fileUrl, {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          headers,
          signal: abortController.signal,
        });

        if (!res.ok) {
          let message = 'Unable to open this e-book right now.';
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson?.error) message = errJson.error;
          } catch {
            // Keep fallback message
          }
          throw new Error(message);
        }

        const arrayBuffer = await res.arrayBuffer();
        if (!active) return;

        loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(arrayBuffer),
          disableFontFace: false,
          useSystemFonts: true,
        });
        const doc = await loadingTask.promise;
        if (!active) {
          void loadingTask.destroy();
          return;
        }
        setPdfDoc(doc);
        setTotalPages(doc.numPages);
      } catch (err) {
        if (!active || abortController.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load this e-book.');
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadPdf();

    return () => {
      active = false;
      abortController.abort();
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [fileUrl, reloadNonce]);

  const handlePageVisible = useCallback((pageNum: number) => {
    setCurrentPage(pageNum);
  }, []);

  const handleBackClick = () => {
    if (window.history.state?.wealthonEbookReader) {
      window.history.back();
    } else {
      onClose();
    }
  };

  const targetRenderWidth = Math.round(containerWidth * zoom);

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-[#110A1F] text-white select-none print:hidden"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Top reader bar — prominent Back button, title, page counter, zoom controls only (no download/print) */}
      <header className="shrink-0 bg-[#1B1130]/95 backdrop-blur-md border-b border-white/10 px-2.5 sm:px-5 h-14 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={handleBackClick}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] active:scale-[0.98] px-3 py-2 text-xs sm:text-sm font-semibold text-white transition cursor-pointer shadow-sm"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>

          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-white truncate">{title}</p>
            <div className="flex items-center gap-2 text-[10px] sm:text-xs text-[#C4B5FD]">
              <span className="truncate max-w-[140px] sm:max-w-[220px]">{category}</span>
              <span className="hidden sm:inline text-white/30">·</span>
              <span className="hidden sm:inline text-white/70">View-Only Mode</span>
            </div>
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-1.5 sm:gap-2">
          {totalPages > 0 && (
            <span className="rounded-lg bg-white/10 px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-mono tabular-nums text-white/95">
              {currentPage} / {totalPages}
            </span>
          )}

          <div className="flex items-center rounded-xl bg-white/10 p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.15) * 100) / 100))}
              className="p-1.5 rounded-lg text-white/85 hover:bg-white/15 disabled:opacity-35 cursor-pointer transition"
              disabled={zoom <= 0.75 || loading}
              title="Zoom out"
              aria-label="Zoom out"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white/90 hover:bg-white/15 rounded-lg cursor-pointer transition"
              disabled={loading}
              title="Fit to screen"
            >
              <Maximize2 className="h-3 w-3" />
              <span>Fit</span>
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.15) * 100) / 100))}
              className="p-1.5 rounded-lg text-white/85 hover:bg-white/15 disabled:opacity-35 cursor-pointer transition"
              disabled={zoom >= 2 || loading}
              title="Zoom in"
              aria-label="Zoom in"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Full portrait vertical scroll viewport */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overflow-x-auto overscroll-contain bg-[#110A1F]"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {loading && (
          <div className="min-h-full flex flex-col items-center justify-center p-8 text-center">
            <BullLoader size="md" label="Opening E-Book..." />
            <p className="text-xs text-[#C4B5FD] mt-3">
              Preparing full portrait reading view inside WealthOn.
            </p>
          </div>
        )}

        {!loading && error && (
          <div className="min-h-full flex items-center justify-center p-6">
            <div className="max-w-sm w-full rounded-2xl bg-[#1E1533] border border-white/10 p-6 text-center space-y-4">
              <div className="mx-auto h-12 w-12 rounded-2xl bg-[#EF4444]/15 flex items-center justify-center">
                <AlertCircle className="h-6 w-6 text-[#F87171]" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Could Not Open E-Book</h2>
                <p className="text-xs text-[#C4B5FD] mt-1.5 leading-relaxed">{error}</p>
              </div>
              <div className="flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleBackClick}
                  className="rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2 text-xs font-semibold text-white cursor-pointer transition"
                >
                  Go Back
                </button>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] px-4 py-2 text-xs font-semibold text-white cursor-pointer transition"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Try Again</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {!loading && !error && pdfDoc && totalPages > 0 && (
          <div className="min-w-full w-fit mx-auto px-2 sm:px-6 py-4 sm:py-6 space-y-3 sm:space-y-4">
            {Array.from({ length: totalPages }, (_, idx) => (
              <PdfPageCanvas
                key={idx + 1}
                pdfDoc={pdfDoc}
                pageNumber={idx + 1}
                targetWidth={targetRenderWidth}
                watermarkLabel={viewerLabel}
                onPageVisible={handlePageVisible}
              />
            ))}

            <div className="pt-4 pb-8 text-center">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-xs text-[#C4B5FD]">
                <BookOpen className="h-3.5 w-3.5" />
                <span>End of E-Book · {totalPages} {totalPages === 1 ? 'page' : 'pages'}</span>
              </div>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={handleBackClick}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] px-5 py-2.5 text-xs font-semibold text-white cursor-pointer transition"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to E-Book Study</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
