import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { QuickLinkItem } from '../shared/types';
import { ApiError, apiRequest } from '../lib/api';
import { ConfirmModal } from './BrandUI';

interface AdminQuickLinksManagerProps {
  links: QuickLinkItem[];
  onLinksChange: (links: QuickLinkItem[]) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AdminQuickLinksManager({
  links,
  onLinksChange,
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
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'Unable to upload image.');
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
      const res = editing
        ? await apiRequest<{ links: QuickLinkItem[]; message: string }>(
            `/api/admin/quick-links/${editing.id}`,
            { method: 'PUT', json: payload }
          )
        : await apiRequest<{ links: QuickLinkItem[]; message: string }>('/api/admin/quick-links', {
            method: 'POST',
            json: payload,
          });
      onLinksChange(res.links);
      setModalOpen(false);
      onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'Failed to save quick link.');
    } finally {
      setSaving(false);
    }
  }

  async function handleTogglePublish(link: QuickLinkItem) {
    try {
      const res = await apiRequest<{ links: QuickLinkItem[] }>(`/api/admin/quick-links/${link.id}`, {
        method: 'PUT',
        json: { isPublished: !link.isPublished },
      });
      onLinksChange(res.links);
      onNotify('info', link.isPublished ? 'Link hidden from students.' : 'Link visible to students.');
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'Could not update visibility.');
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
      await apiRequest(`/api/admin/quick-links/${current.id}`, {
        method: 'PUT',
        json: { sortOrder: orderB },
      });
      const res = await apiRequest<{ links: QuickLinkItem[] }>(
        `/api/admin/quick-links/${target.id}`,
        { method: 'PUT', json: { sortOrder: orderA } }
      );
      onLinksChange(res.links);
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'Could not reorder links.');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      const res = await apiRequest<{ links: QuickLinkItem[]; message: string }>(
        `/api/admin/quick-links/${deleteTarget.id}`,
        { method: 'DELETE' }
      );
      onLinksChange(res.links);
      onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'Could not delete quick link.');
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
            Manage broker accounts, trading tools, and community boxes shown to all students. You
            can update any link, description, or banner image anytime.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Quick Link</span>
        </button>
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
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {links.map((link, idx) => (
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

                <div className="pt-3 mt-2 border-t border-[#EFEBF7] flex items-center justify-between gap-2">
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
          ))}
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
