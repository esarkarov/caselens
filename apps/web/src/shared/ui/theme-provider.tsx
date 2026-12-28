'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';

import { themeCookie, type ExplicitTheme, type ThemeChoice } from '@/shared/utils/theme';

interface ThemeState {
  readonly choice: ThemeChoice;
  readonly choose: (next: ThemeChoice) => void;
}

const ThemeContext = createContext<ThemeState | null>(null);

/** Starts from what the root layout read in the cookie, so the server and the browser agree. */
export function ThemeProvider({
  initial,
  children,
}: Readonly<{ initial: ExplicitTheme | null; children: ReactNode }>) {
  const [choice, setChoice] = useState<ThemeChoice>(initial ?? 'system');
  const choose = (next: ThemeChoice) => {
    const root = document.documentElement;
    if (next === 'system') delete root.dataset.theme;
    else root.dataset.theme = next;
    document.cookie = themeCookie(next, location.protocol === 'https:');
    setChoice(next);
  };
  return <ThemeContext value={{ choice, choose }}>{children}</ThemeContext>;
}

export function useTheme(): ThemeState {
  const state = useContext(ThemeContext);
  if (state === null) throw new Error('useTheme needs a ThemeProvider');
  return state;
}
