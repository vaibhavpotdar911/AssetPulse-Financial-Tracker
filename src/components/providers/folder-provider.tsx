'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export interface DepositFolder {
  id: string;
  userId: string;
  name: string;
  description?: string | null;
  color: string;
  icon: string;
  sortOrder: number;
  depositCount: number;
  activeCount: number;
  totalPrincipal: number;
  createdAt: string;
  updatedAt: string;
}

export interface UncategorizedStats {
  depositCount: number;
  activeCount: number;
  totalPrincipal: number;
}

interface FolderContextValue {
  folders: DepositFolder[];
  uncategorized: UncategorizedStats;
  activeFolderId: string; // folder UUID or 'uncategorized'
  activeFolder: DepositFolder | null; // null when 'uncategorized'
  loading: boolean;
  setActiveFolderId: (id: string) => void;
  refreshFolders: () => Promise<void>;
}

const STORAGE_KEY = 'assetpulse_active_folder_id';

const FolderContext = createContext<FolderContextValue>({
  folders: [],
  uncategorized: { depositCount: 0, activeCount: 0, totalPrincipal: 0 },
  activeFolderId: 'uncategorized',
  activeFolder: null,
  loading: true,
  setActiveFolderId: () => {},
  refreshFolders: async () => {},
});

export function FolderProvider({ children }: { children: React.ReactNode }) {
  const [folders, setFolders] = useState<DepositFolder[]>([]);
  const [uncategorized, setUncategorized] = useState<UncategorizedStats>({
    depositCount: 0,
    activeCount: 0,
    totalPrincipal: 0,
  });
  const [activeFolderId, setActiveFolderIdState] = useState<string>('uncategorized');
  const [ready, setReady] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  const setActiveFolderId = useCallback((id: string) => {
    setActiveFolderIdState(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const refreshFolders = useCallback(async () => {
    try {
      const res = await fetch('/api/folders');
      if (!res.ok) {
        // 401 on login/register pages is expected
        setLoading(false);
        return;
      }
      const data = await res.json();
      const loadedFolders: DepositFolder[] = Array.isArray(data.folders) ? data.folders : [];
      const loadedUncat: UncategorizedStats = data.uncategorized || {
        depositCount: 0,
        activeCount: 0,
        totalPrincipal: 0,
      };

      setFolders(loadedFolders);
      setUncategorized(loadedUncat);

      setActiveFolderIdState((current) => {
        let stored: string | null = null;
        try {
          stored = localStorage.getItem(STORAGE_KEY);
        } catch {
          stored = null;
        }

        const candidate = stored || current;
        if (candidate === 'uncategorized') {
          if (loadedFolders.length > 0 && loadedUncat.depositCount === 0 && !stored) {
            return loadedFolders[0].id;
          }
          return 'uncategorized';
        }
        if (loadedFolders.some((f) => f.id === candidate)) {
          return candidate;
        }
        if (loadedFolders.length > 0) {
          return loadedFolders[0].id;
        }
        return 'uncategorized';
      });
    } catch {
      // Offline / transient fallback
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Hydrate saved folder immediately on client mount so pages can fetch deposits
    // in parallel with /api/folders instead of waiting in a waterfall.
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        setActiveFolderIdState(stored);
        setReady(true);
      }
    } catch {
      // Ignore storage errors
    }
    refreshFolders().finally(() => setReady(true));
  }, [refreshFolders]);

  const activeFolder = folders.find((f) => f.id === activeFolderId) || null;

  return (
    <FolderContext.Provider
      value={{
        folders,
        uncategorized,
        activeFolderId,
        activeFolder,
        loading: !ready && loading,
        setActiveFolderId,
        refreshFolders,
      }}
    >
      {children}
    </FolderContext.Provider>
  );
}

export function useFolders() {
  return useContext(FolderContext);
}
