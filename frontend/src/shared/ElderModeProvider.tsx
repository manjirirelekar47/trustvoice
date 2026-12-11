import React, { createContext, useContext, useEffect, useState } from 'react';

interface ElderModeContextValue {
  elderMode: boolean;
  setElderMode: (enabled: boolean) => void;
  toggleElderMode: () => void;
}

const ElderModeContext = createContext<ElderModeContextValue | null>(null);
const STORAGE_KEY = 'trustvoice.elderMode';

/**
 * Frozen ElderModeProvider: toggles `.elder-mode` on `<html>` and `<body>`
 * so base typography scales to 20px+, contrast strengthens, and touch targets reach 52px+.
 */
export function ElderModeProvider({ children }: { children: React.ReactNode }) {
  const [elderMode, setElderMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('elder-mode', elderMode);
    root.dataset.elderMode = elderMode ? 'on' : 'off';
    document.body.classList.toggle('elder-mode', elderMode);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(elderMode));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [elderMode]);

  const toggleElderMode = () => setElderMode((prev) => !prev);

  return (
    <ElderModeContext.Provider value={{ elderMode, setElderMode, toggleElderMode }}>
      {children}
    </ElderModeContext.Provider>
  );
}

export function useElderMode(): ElderModeContextValue {
  const ctx = useContext(ElderModeContext);
  if (!ctx) {
    throw new Error('useElderMode must be used inside ElderModeProvider');
  }
  return ctx;
}
