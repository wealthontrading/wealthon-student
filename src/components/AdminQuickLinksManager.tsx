import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Clock,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  MousePointerClick,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { QuickLinkClickSummary, QuickLinkItem } from '../shared/types';
import { apiRequest, formatDateTime } from '../lib/api';
import { deleteAdminQuickLink, loadQuickLinks, saveAdminQuickLink } from '../lib/serverStore';
import { ConfirmModal } from './BrandUI';

interface AdminQuickLinksManagerProps {
  links: QuickLinkItem[];
  clickSummaries?: QuickLinkClickSummary[];
  onLinksChange: (links: QuickLinkItem[]) => void;
  onRefreshClicks?: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AdminQuickLinksManager({
  links,
  clickSummaries = [],
  onLinksChange,
  onRefreshClicks,
  onNotify,
}: AdminQuickLinksManagerProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<QuickLinkItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [url, setUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [badge, setBadge] = useState('');
  const [sortOrder, setSortOrder] = useState<number>(1);
  const [isPublished, setIsPublished] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<QuickLinkItem | null>(null);

  // Admin-only Click Analytics state
  const [viewMode, setViewMode] = useState<'cards' | 'report'>('cards');
  const [analyticsLinkId, setAnalyticsLinkId] = useState<string | null>(null);
  const [analyticsTab, setAnalyticsTab] = useState<'students' | 'recent'>('students');
  const [analyticsSearch, setAnalyticsSearch] = useState('');
  const [refreshingClicks, setRefreshingClicks] = useState(false);

  const summaryByLinkId = useMemo(() => {
    const map = new Map<string, QuickLinkClickSummary>();
    for (const s of clickSummaries) {
      map.set(s.quickLinkId, s);
    }
    return map;
  }, [clickSummaries]);

  const kpis = useMemo(() => {
    let totalClicks = 0;
    const uniqueStudentIds = new Set<string>();
    let topTitle = '—';
    let topClicks = 0;

    for (const s of clickSummaries) {
      totalClicks += s.totalClicks;
      for (const c of s.clickers) {
        uniqueStudentIds.add(c.studentId);
      }
      if (s.totalClicks > topClicks) {
        topClicks = s.totalClicks;
        topTitle = s.title;
      }
    }

    return {
      totalClicks,
      uniqueStudents: uniqueStudentIds.size,
      topTitle,
      topClicks,
    };
  }, [clickSummaries]);

  const activeAnalyticsSummary = useMemo(() => {
    if (!analyticsLinkId) return null;
    const fromServer = summaryByLinkId.get(analyticsLinkId);
    if (fromServer) return fromServer;
    const link = links.find((l) => l.id === analyticsLinkId);
    if (!link) return null;
    return {
      quickLinkId: link.id,
      title: link.title,
      badge: link.badge,
      url: link.url,
      totalClicks: 0,
      uniqueStudents: 0,
      lastClickedAt: null,
      clickers: [],
      recentClicks: [],
    } satisfies QuickLinkClickSummary;
  }, [analyticsLinkId, summaryByLinkId, links]);

  const filteredClickers = useMemo(() => {
    if (!activeAnalyticsSummary) return [];
    const q = analyticsSearch.trim().toLowerCase();
    if (!q) return activeAnalyticsSummary.clickers;
    return activeAnalyticsSummary.clickers.filter(
      (c) =>
        c.studentName.toLowerCase().includes(q) ||
        c.studentEmail.toLowerCase().includes(q) ||
        c.planTier.toLowerCase().includes(q)
    );
  }, [activeAnalyticsSummary, analyticsSearch]);

  const filteredRecent = useMemo(() => {
    if (!activeAnalyticsSummary) return [];
    const q = analyticsSearch.trim().toLowerCase();
    if (!q) return activeAnalyticsSummary.recentClicks;
    return activeAnalyticsSummary.recentClicks.filter(
      (e) =>
        e.studentName.toLowerCase().includes(q) ||
        e.studentEmail.toLowerCase().includes(q) ||
        e.planTier.toLowerCase().includes(q)
    );
  }, [activeAnalyticsSummary, analyticsSearch]);

  const handleRefreshClicks = async () => {
    if (!onRefreshClicks) return;
    setRefreshingClicks(true);
    try {
      await Promise.resolve(onRefreshClicks());
    } finally {
      window.setTimeout(() => setRefreshingClicks(false), 300);
    }
  };

  function openNewModal() {
    setEditing(null);
    setTitle('');
    setDescription('');
    setUrl('');
    setImageUrl('');
    setBadge('');
    setSortOrder(links.length + 1);
    setIsPublished(true);
    setModalOpen(true);
  }

  function openEditModal(link: QuickLinkItem) {
    setEditing(link);
    setTitle(link.title);
    setDescription(link.description);
    setUrl(link.url);
    setImageUrl(link.imageUrl);
    setBadge(link.badge);
    setSortOrder(link.sortOrder);
    setIsPublished(link.isPublished);
    setModalOpen(true);
  }

  function openAnalytics(linkId: string) {
    setAnalyticsLinkId(linkId);
    setAnalyticsTab('students');
    setAnalyticsSearch('');
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onNotify('error', 'Please choose a PNG, JPG, or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      onNotify('error', 'Image must be smaller than 2 MB.');
      return;
    }
    setUploadingImage(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const res = await apiRequest<{ url: string }>('/api/admin/upload-thumbnail', {
        method: 'POST',
        json: { dataUrl },
      });
      setImageUrl(res.url);
      onNotify('success', 'Image uploaded successfully.');
    } catch {
      onNotify(
        'info',
        'Direct upload is unavailable right now. Please paste an image URL instead.'
      );
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        url: url.trim(),
        imageUrl: imageUrl.trim(),
        badge: badge.trim(),
        sortOrder,
        isPublished,
      };
      await saveAdminQuickLink(editing ? editing.id : null, payload);
      const updated = await loadQuickLinks(true);
      onLinksChange(updated);
      onRefreshClicks?.();
      setModalOpen(false);
      onNotify('success', editing ? 'Quick link updated.' : 'Quick link added.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save quick link.');
    } finally {
      setSaving(false);
    }
  }

  async function handleTogglePublish(link: QuickLinkItem) {
    try {
      await saveAdminQuickLink(link.id, { isPublished: !link.isPublished });
      const updated = await loadQuickLinks(true);
      onLinksChange(updated);
      onNotify('info', link.isPublished ? 'Link hidden from students.' : 'Link visible to students.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update visibility.');
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const swapIndex = index + direction;
    if (swapIndex < 0 || swapIndex >= links.length) return;
    const current = links[index];
    const target = links[swapIndex];
    try {
      const orderA = current.sortOrder === target.sortOrder ? index + 1 : current.sortOrder;
      const orderB = current.sortOrder === target.sortOrder ? swapIndex + 1 : target.sortOrder;
      await Promise.all([
        saveAdminQuickLink(current.id, { sortOrder: orderB }),
        saveAdminQuickLink(target.id, { sortOrder: orderA }),
      ]);
      const updated = await loadQuickLinks(true);
      onLinksChange(updated);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not reorder links.');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      await deleteAdminQuickLink(deleteTarget.id);
      const updated = await loadQuickLinks(true);
      onLinksChange(updated);
      onRefreshClicks?.();
      onNotify('success', 'Quick link deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not delete quick link.');
    } finally {
      setDeleteTarget(null);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#19122B]">Quick Links</h1>
          <p className="text-sm text-[#5B5273] mt-1">
            Manage broker accounts, tools, and community boxes. Click tracking below is visible{' '}
            <span className="font-semibold text-[#4C1D95]">only to Admin</span>.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onRefreshClicks && (
            <button
              type="button"
              onClick={() => void handleRefreshClicks()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white hover:bg-[#F5F2FF] text-[#4C1D95] border border-[#DDD6FE] text-xs font-semibold rounded-lg transition-colors"
              title="Refresh click stats"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingClicks ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh Stats</span>
            </button>
          )}
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Quick Link</span>
          </button>
        </div>
      </div>

      {/* Admin-Only Click Tracking KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#EDE9FE] text-[#4C1D95] flex items-center justify-center shrink-0">
            <MousePointerClick className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-[#7C7394] font-medium">Total Link Clicks</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-[#19122B]">
              {kpis.totalClicks}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] text-[#059669] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-[#7C7394] font-medium">Unique Students Clicked</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-[#19122B]">
              {kpis.uniqueStudents}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#FEF3C7] text-[#D97706] flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-[#7C7394] font-medium">Most Clicked Link</p>
            <p className="text-sm font-bold text-[#19122B] truncate">{kpis.topTitle}</p>
            {kpis.topClicks > 0 && (
              <p className="text-[11px] font-semibold text-[#B45309] font-mono">
                {kpis.topClicks} clicks
              </p>
            )}
          </div>
        </div>
      </div>

      {/* View Switcher: Cards vs Separate Click Report Table */}
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#F2EFFA] rounded-xl">
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              viewMode === 'cards'
                ? 'bg-white text-[#4C1D95] shadow-sm'
                : 'text-[#5B5273] hover:text-[#19122B]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Cards</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('report')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              viewMode === 'report'
                ? 'bg-white text-[#4C1D95] shadow-sm'
                : 'text-[#5B5273] hover:text-[#19122B]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Click Report Table</span>
          </button>
        </div>

        <span className="text-[11px] font-medium text-[#7C7394]">
          Admin-only analytics · {links.length} links
        </span>
      </div>

      {links.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-12 text-center space-y-3">
          <p className="text-sm text-[#5B5273]">No quick links added yet.</p>
          <button
            type="button"
            onClick={openNewModal}
            className="px-4 py-2 bg-[#4C1D95] text-white text-sm font-semibold rounded-lg"
          >
            Add First Link
          </button>
        </div>
      ) : viewMode === 'report' ? (
        /* Separate Per-Link Click Data Comparison Table */
        <div className="bg-white rounded-2xl border border-[#E5E0F2] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF9FE] border-b border-[#E5E0F2] text-[11px] font-bold uppercase tracking-wider text-[#5B5273]">
                  <th className="px-4 py-3">Quick Link</th>
                  <th className="px-4 py-3 text-center">Total Clicks</th>
                  <th className="px-4 py-3 text-center">Unique Students</th>
                  <th className="px-4 py-3">Last Clicked</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEBF7] text-sm">
                {links.map((link) => {
                  const summary = summaryByLinkId.get(link.id);
                  const totalClicks = summary?.totalClicks ?? 0;
                  const uniqueStudents = summary?.uniqueStudents ?? 0;
                  const lastClickedAt = summary?.lastClickedAt ?? null;
                  return (
                    <tr key={link.id} className="hover:bg-[#FAF9FE] transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex flex-col">
                          <span className="font-bold text-[#19122B]">{link.title}</span>
                          <span className="text-xs text-[#7C7394] truncate max-w-[260px]">
                            {link.url}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold font-mono tabular-nums">
                          {totalClicks}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-full bg-[#ECFDF5] text-[#059669] text-xs font-bold font-mono tabular-nums">
                          {uniqueStudents}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#5B5273] whitespace-nowrap">
                        {lastClickedAt ? formatDateTime(lastClickedAt) : 'No clicks yet'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openAnalytics(link.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs font-semibold transition-colors"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>Who Clicked</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {links.map((link, idx) => {
            const summary = summaryByLinkId.get(link.id);
            const totalClicks = summary?.totalClicks ?? 0;
            const uniqueStudents = summary?.uniqueStudents ?? 0;

            return (
              <article
                key={link.id}
                className={`bg-white rounded-2xl border overflow-hidden flex flex-col ${
                  link.isPublished ? 'border-[#E5E0F2]' : 'border-dashed border-[#C4B5FD] opacity-80'
                }`}
              >
                <div className="relative aspect-video bg-[#19122B] overflow-hidden">
                  {link.imageUrl ? (
                    <img
                      src={link.imageUrl}
                      alt={link.title}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[#A78BFA]">
                      <ImageIcon className="w-10 h-10" />
                    </div>
                  )}
                  {link.badge && (
                    <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-[#250B52]/90 text-white text-[10px] font-bold tracking-wide uppercase">
                      {link.badge}
                    </span>
                  )}
                  {!link.isPublished && (
                    <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-[#FEF3C7] text-[#92400E] text-[10px] font-bold">
                      Hidden
                    </span>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col gap-2">
                  <h2 className="text-sm font-bold text-[#19122B] leading-snug">{link.title}</h2>
                  {link.description && (
                    <p className="text-xs text-[#5B5273] line-clamp-2 leading-relaxed">
                      {link.description}
                    </p>
                  )}
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] text-[#5B21B6] hover:underline truncate inline-flex items-center gap-1 mt-auto pt-1"
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span className="truncate">{link.url}</span>
                  </a>

                  {/* Admin-only per-card click stats chip & Who Clicked button */}
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-[#FAF9FE] border border-[#E5E0F2] px-3 py-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#4C1D95] min-w-0">
                      <MousePointerClick className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate font-mono">
                        {totalClicks} click{totalClicks === 1 ? '' : 's'} · {uniqueStudents} student
                        {uniqueStudents === 1 ? '' : 's'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openAnalytics(link.id)}
                      className="text-[11px] font-bold text-[#4C1D95] hover:underline shrink-0"
                    >
                      Who Clicked
                    </button>
                  </div>

                  <div className="pt-3 mt-1 border-t border-[#EFEBF7] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => void handleMove(idx, -1)}
                        aria-label="Move up"
                        className="p-1.5 rounded-lg border border-[#E5E0F2] text-[#5B5273] hover:text-[#4C1D95] disabled:opacity-35"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === links.length - 1}
                        onClick={() => void handleMove(idx, 1)}
                        aria-label="Move down"
                        className="p-1.5 rounded-lg border border-[#E5E0F2] text-[#5B5273] hover:text-[#4C1D95] disabled:opacity-35"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleTogglePublish(link)}
                        title={link.isPublished ? 'Hide from students' : 'Show to students'}
                        aria-label={link.isPublished ? 'Hide link' : 'Show link'}
                        className="p-1.5 rounded-lg border border-[#E5E0F2] text-[#5B5273] hover:text-[#4C1D95]"
                      >
                        {link.isPublished ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(link)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F5F2FF] hover:bg-[#EDE9FE] text-[#4C1D95] text-xs font-semibold"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(link)}
                        aria-label="Delete link"
                        className="p-1.5 rounded-lg border border-[#E5E0F2] text-[#5B5273] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Admin-Only "View Who Clicked" Analytics Modal */}
      {activeAnalyticsSummary && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#19122B]/55 sm:backdrop-blur-[2px] overflow-y-auto"
          onClick={() => setAnalyticsLinkId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl overflow-hidden my-6 flex flex-col max-h-[85vh] animate-fade-in"
          >
            <div className="px-5 py-4 border-b border-[#E5E0F2] bg-gradient-to-r from-[#250B52] via-[#3B0764] to-[#4C1D95] text-white flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#FCD34D] uppercase tracking-wider">
                  Click Details (Admin Only)
                </p>
                <h2 className="text-base sm:text-lg font-bold truncate mt-0.5">
                  {activeAnalyticsSummary.title}
                </h2>
                <p className="text-xs text-[#EDE9FE] mt-0.5 font-mono">
                  {activeAnalyticsSummary.totalClicks} total click
                  {activeAnalyticsSummary.totalClicks === 1 ? '' : 's'} ·{' '}
                  {activeAnalyticsSummary.uniqueStudents} unique student
                  {activeAnalyticsSummary.uniqueStudents === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAnalyticsLinkId(null)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white shrink-0"
                aria-label="Close click details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-[#EFEBF7] bg-[#FAF9FE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-[#EDE9FE] rounded-lg">
                <button
                  type="button"
                  onClick={() => setAnalyticsTab('students')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                    analyticsTab === 'students'
                      ? 'bg-white text-[#4C1D95] shadow-sm'
                      : 'text-[#5B5273] hover:text-[#19122B]'
                  }`}
                >
                  Students ({activeAnalyticsSummary.uniqueStudents})
                </button>
                <button
                  type="button"
                  onClick={() => setAnalyticsTab('recent')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                    analyticsTab === 'recent'
                      ? 'bg-white text-[#4C1D95] shadow-sm'
                      : 'text-[#5B5273] hover:text-[#19122B]'
                  }`}
                >
                  Recent Log ({activeAnalyticsSummary.recentClicks.length})
                </button>
              </div>

              <div className="relative flex-1 sm:max-w-[240px]">
                <Search className="w-3.5 h-3.5 text-[#7C7394] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={analyticsSearch}
                  onChange={(e) => setAnalyticsSearch(e.target.value)}
                  placeholder="Filter student..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#DCD5EC] bg-white text-xs focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {analyticsTab === 'students' ? (
                filteredClickers.length === 0 ? (
                  <div className="py-12 text-center space-y-1.5">
                    <MousePointerClick className="w-7 h-7 text-[#C4B5FD] mx-auto" />
                    <p className="text-sm font-semibold text-[#19122B]">No clicks recorded yet</p>
                    <p className="text-xs text-[#7C7394]">
                      Whenever a student clicks this link, their name and count will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#EFEBF7] border border-[#E5E0F2] rounded-xl overflow-hidden">
                    {filteredClickers.map((c) => (
                      <div
                        key={c.studentId}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-[#FAF9FE]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[#19122B]">
                              {c.studentName}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                c.planTier === 'premium'
                                  ? 'bg-[#FEF3C7] text-[#92400E]'
                                  : 'bg-[#F3EFFE] text-[#4C1D95]'
                              }`}
                            >
                              {c.planTier === 'premium' && <Crown className="w-2.5 h-2.5" />}
                              {c.planTier === 'premium' ? 'Premium' : 'Basic'}
                            </span>
                          </div>
                          <p className="text-xs text-[#5B5273] truncate">{c.studentEmail}</p>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold font-mono">
                            {c.clickCount} click{c.clickCount === 1 ? '' : 's'}
                          </span>
                          <p className="text-[11px] text-[#7C7394] mt-0.5 flex items-center justify-end gap-1">
                            <Clock className="w-3 h-3" />
                            <span>{formatDateTime(c.lastClickedAt)}</span>
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : filteredRecent.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#7C7394]">
                  No recent click events recorded.
                </div>
              ) : (
                <div className="divide-y divide-[#EFEBF7] border border-[#E5E0F2] rounded-xl overflow-hidden">
                  {filteredRecent.map((ev) => (
                    <div
                      key={ev.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 bg-white text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-[#19122B]">{ev.studentName}</span>
                        <span className="text-[#7C7394] ml-2">({ev.studentEmail})</span>
                      </div>
                      <span className="text-[#5B5273] whitespace-nowrap font-mono text-[11px]">
                        {formatDateTime(ev.clickedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Quick Link Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#19122B]/55 sm:backdrop-blur-[2px] overflow-y-auto"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl overflow-hidden my-6 animate-fade-in"
          >
            <div className="px-5 py-4 border-b border-[#E5E0F2] bg-[#FAF9FE] flex items-center justify-between gap-3">
              <h2 className="text-base font-bold text-[#19122B]">
                {editing ? 'Edit Quick Link' : 'Add Quick Link'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#5B5273] hover:text-[#19122B]"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-[#5B5273] mb-1">Title</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={140}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Dhan Broker & Trading Account"
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  maxLength={360}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short description shown on the student card"
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                  Website URL (opens original site)
                </label>
                <input
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                    Badge Label (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={badge}
                    onChange={(e) => setBadge(e.target.value)}
                    placeholder="e.g., Broker, Tool, Community"
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                    Display Order
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={sortOrder}
                    onChange={(e) => setSortOrder(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#5B5273]">Card Banner Image</label>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F5F2FF] hover:bg-[#EDE9FE] border border-[#DDD6FE] text-[#4C1D95] text-xs font-semibold cursor-pointer">
                    {uploadingImage ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{uploadingImage ? 'Uploading…' : 'Upload Image'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={uploadingImage}
                      onChange={(e) => void handleImageUpload(e)}
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="Or paste an image URL (/src/assets/... or https://...)"
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-xs"
                />
                {imageUrl && (
                  <div className="aspect-video w-full rounded-xl overflow-hidden border border-[#E5E0F2] bg-[#19122B]">
                    <img src={imageUrl} alt="Preview" className="w-full h-full object-cover" />
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                  className="w-4 h-4 accent-[#4C1D95]"
                />
                <span className="text-sm text-[#19122B]">Visible in Student Portal</span>
              </label>
            </div>

            <div className="px-5 py-3.5 border-t border-[#E5E0F2] bg-[#FAF9FE] flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-[#5B5273] border border-[#E5E0F2] bg-white rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || uploadingImage}
                className="px-5 py-2 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{editing ? 'Save Changes' : 'Add Link'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Quick Link?"
        message={`Remove "${deleteTarget?.title}" from the Student Portal Quick Links page?`}
        confirmLabel="Delete Link"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
