import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemeMode = 'dark' | 'light' | 'system';

interface AppState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  activeWorkspaceId: string | null;
  setActiveWorkspaceId: (id: string | null) => void;
  activeKbId: string | null;
  setActiveKbId: (id: string | null) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  globalSearch: string;
  setGlobalSearch: (q: string) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      theme: 'dark',
      setTheme: (theme) => set({ theme }),
      activeWorkspaceId: null,
      setActiveWorkspaceId: (activeWorkspaceId) => set({ activeWorkspaceId }),
      activeKbId: null,
      setActiveKbId: (activeKbId) => set({ activeKbId }),
      sidebarCollapsed: false,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      globalSearch: '',
      setGlobalSearch: (globalSearch) => set({ globalSearch }),
    }),
    {
      name: 'universal-rag-app-state',
      partialize: (state) => ({
        theme: state.theme,
        activeWorkspaceId: state.activeWorkspaceId,
        activeKbId: state.activeKbId,
        sidebarCollapsed: state.sidebarCollapsed,
      }),
    }
  )
);
