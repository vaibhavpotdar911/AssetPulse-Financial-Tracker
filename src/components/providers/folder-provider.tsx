'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { usePathname } from 'next/navigation';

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
  resetFolders: () => void;
}

const STORAGE_KEY = 'assetpulse_active_folder_id';
const AUTH_PATHS = ['/login', '/register'];

const FolderContext = createContext<FolderContextValue>({
  folders: [],
  uncategorized: { depositCount: 0, activeCount: 0, totalPrincipal: 0 },
  activeFolderId: 'uncategorized',
  activeFolder: null,
  loading: true,
  setActiveFolderId: () => {},
  refreshFolders: async () => {},
  resetFolders: () => {},
});

export function FolderProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const prevPathRef = useRef<string | null>(null);
  const [folders, setFolders] = useState<DepositFolder[]>([]);
  const [uncategorized, setUncategorized] = useState<UncategorizedStats>({
    depositCount: 0,
    activeCount: 0,
    totalPrincipal: 0,
  });
  const [activeFolderId, setActiveFolderIdState] = useState<string>('uncategorized');
  const [ready, setReady] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  const resetFolders = useCallback(() => {
    setFolders([]);
    setUncategorized({ depositCount: 0, activeCount: 0, totalPrincipal: 0 });
    setActiveFolderIdState('uncategorized');
    setReady(false);
    setLoading(true);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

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
      const res = await fetch('/api/folders', { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 401) {
          resetFolders();
        }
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
  }, [resetFolders]);

  useEffect(() => {
    const isAuthRoute = AUTH_PATHS.some((p) => pathname === p || pathname?.startsWith(`${p}/`));
    const prevWasAuth =
      prevPathRef.current !== null &&
      AUTH_PATHS.some((p) => prevPathRef.current === p || prevPathRef.current?.startsWith(`${p}/`));
    const isInitialMount = prevPathRef.current === null;
    prevPathRef.current = pathname;

    if (isAuthRoute) {
      resetFolders();
      return;
    }

    if (isInitialMount || prevWasAuth) {
      // On fresh mount (already authenticated), hydrate stored folder for parallel fetch;
      // on transition from login/register, always fetch fresh folders for the new user.
      if (isInitialMount) {
        try {
          const stored = localStorage.getItem(STORAGE_KEY);
          if (stored) {
            setActiveFolderIdState(stored);
            setReady(true);
          }
        } catch {
          // Ignore storage errors
        }
      } else {
        setLoading(true);
        setReady(false);
      }
      refreshFolders().finally(() => setReady(true));
    }
  }, [pathname, refreshFolders, resetFolders]);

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
        resetFolders,
      }}
    >
      {children}
    </FolderContext.Provider>
  );
}

export function useFolders() {
  return useContext(FolderContext);
}
