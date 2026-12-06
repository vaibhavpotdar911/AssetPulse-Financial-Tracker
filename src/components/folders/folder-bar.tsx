'use client';

import React, { useState } from 'react';
import { useFolders, DepositFolder } from '@/components/providers/folder-provider';
import { useCurrency } from '@/components/providers/currency-provider';
import {
  FolderModal,
  getFolderIconComponent,
  getFolderColorClasses,
} from '@/components/folders/folder-modal';
import { FolderPlus, FolderOpen, Edit2, Trash2, Inbox, AlertTriangle } from 'lucide-react';

export function FolderBar() {
  const {
    folders,
    uncategorized,
    activeFolderId,
    setActiveFolderId,
    refreshFolders,
  } = useFolders();
  const { formatAmount } = useCurrency();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<DepositFolder | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<DepositFolder | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleOpenCreate = () => {
    setEditingFolder(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (e: React.MouseEvent, folder: DepositFolder) => {
    e.stopPropagation();
    setEditingFolder(folder);
    setIsModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deletingFolder) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/folders/${deletingFolder.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (activeFolderId === deletingFolder.id) {
          setActiveFolderId('uncategorized');
        }
        await refreshFolders();
        setDeletingFolder(null);
      } else {
        setDeleteError(data.error || 'Failed to delete folder.');
      }
    } catch {
      setDeleteError('Network error while deleting folder.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleModalSuccess = async (saved?: DepositFolder) => {
    await refreshFolders();
    if (!editingFolder && saved?.id) {
      setActiveFolderId(saved.id);
    }
  };

  return (
    <section className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <FolderOpen className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Deposit Folders
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
            — Open a folder to view its isolated deposits & totals
          </span>
        </div>
        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors"
        >
          <FolderPlus className="h-3.5 w-3.5" />
          <span>New Folder</span>
        </button>
      </div>

      <div className="flex items-stretch gap-3 overflow-x-auto pb-2">
        {folders.map((folder) => {
          const isActive = activeFolderId === folder.id;
          const Icon = getFolderIconComponent(folder.icon);
          const colorCls = getFolderColorClasses(folder.color);

          return (
            <div
              key={folder.id}
              role="button"
              tabIndex={0}
              onClick={() => setActiveFolderId(folder.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveFolderId(folder.id);
                }
              }}
              className={`group relative min-w-[200px] max-w-[260px] shrink-0 rounded-xl border p-3.5 cursor-pointer transition-all ${
                isActive
                  ? 'border-emerald-500 bg-emerald-500/5 dark:bg-emerald-500/10 ring-1 ring-emerald-500/40 shadow-sm'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className={`p-1.5 rounded-lg border ${colorCls.badge}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    title="Edit Folder"
                    onClick={(e) => handleOpenEdit(e, folder)}
                    className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={folder.depositCount > 0}
                    title={
                      folder.depositCount > 0
                        ? `Cannot delete: folder has ${folder.depositCount} deposit(s)`
                        : 'Delete Folder'
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      if (folder.depositCount > 0) return;
                      setDeleteError(null);
                      setDeletingFolder(folder);
                    }}
                    className={`p-1 rounded-md ${
                      folder.depositCount > 0
                        ? 'text-slate-300 dark:text-slate-700 cursor-not-allowed'
                        : 'text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                {folder.name}
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {folder.activeCount} active · {folder.depositCount} total
                </span>
              </div>
              <div className="mt-1 text-xs font-mono font-semibold text-slate-800 dark:text-slate-200">
                {formatAmount(folder.totalPrincipal)}
              </div>
            </div>
          );
        })}

        {/* Uncategorized System Bucket */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setActiveFolderId('uncategorized')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveFolderId('uncategorized');
            }
          }}
          className={`min-w-[200px] max-w-[260px] shrink-0 rounded-xl border p-3.5 cursor-pointer transition-all ${
            activeFolderId === 'uncategorized'
              ? 'border-emerald-500 bg-emerald-500/5 dark:bg-emerald-500/10 ring-1 ring-emerald-500/40 shadow-sm'
              : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 hover:border-slate-400 dark:hover:border-slate-600'
          }`}
        >
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              <Inbox className="h-4 w-4" />
            </div>
            <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
              System
            </span>
          </div>

          <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">
            Uncategorized
          </div>
          <div className="mt-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>
              {uncategorized.activeCount} active · {uncategorized.depositCount} total
            </span>
          </div>
          <div className="mt-1 text-xs font-mono font-semibold text-slate-800 dark:text-slate-200">
            {formatAmount(uncategorized.totalPrincipal)}
          </div>
        </div>
      </div>

      {/* Create / Edit Folder Modal */}
      <FolderModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={handleModalSuccess}
        folder={editingFolder}
      />

      {/* Delete Folder Confirmation Modal */}
      {deletingFolder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Delete folder &ldquo;{deletingFolder.name}&rdquo;?
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                  This empty folder will be permanently removed.
                </p>
                {deleteError && (
                  <p className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {deleteError}
                  </p>
                )}
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeletingFolder(null)}
                disabled={deleteBusy}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleteBusy}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
              >
                {deleteBusy ? 'Deleting...' : 'Delete Folder'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
