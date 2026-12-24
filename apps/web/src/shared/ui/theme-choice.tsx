'use client';

import { useId } from 'react';

import type { ThemeChoice as Choice } from '@/shared/lib/theme';
import { useTheme } from '@/shared/lib/theme-provider';
import { FOCUS_RING } from '@/shared/ui/focus-ring';

const CHOICES: readonly { readonly value: Choice; readonly label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** System, Light or Dark; the page changes at once, without a reload. */
export function ThemeChoice() {
  const { choice, choose } = useTheme();
  const labelId = useId();
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-label"
    >
      <span id={labelId} className="font-medium">
        Theme
      </span>
      {CHOICES.map(({ value, label }) => (
        <label key={value} className="inline-flex items-center gap-1">
          <input
            type="radio"
            name={name}
            value={value}
            checked={choice === value}
            onChange={() => {
              choose(value);
            }}
            className={`size-4 accent-accent ${FOCUS_RING}`}
          />
          {label}
        </label>
      ))}
    </div>
  );
}
