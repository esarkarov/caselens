'use client';

import { useQuery } from '@tanstack/react-query';
import { Check, ChevronsUpDown, LogOut } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useRef } from 'react';

import { meQuery } from '@/entities/person';
import { RailTooltip, SIDEBAR_ITEM, useShellPlace } from '@/features/navigation';
import { ROLE_LABELS } from '@/shared/constants/role-labels';
import { cn } from '@/shared/ui/cn';
import { useTheme } from '@/shared/ui/theme-provider';
import type { ThemeChoice } from '@/shared/utils/theme';

import { useSignOutRequest } from './sign-out';

const THEMES: readonly { readonly value: ThemeChoice; readonly label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const isThemeChoice = (value: string): value is ThemeChoice =>
  THEMES.some((theme) => theme.value === value);

const ITEM =
  'flex min-h-9 cursor-default items-center gap-2 rounded-control px-2 text-body text-ink outline-none select-none data-[disabled]:text-muted data-[highlighted]:bg-pane data-[highlighted]:outline-2 data-[highlighted]:outline-focus';

/** The first character as a reader sees it, whatever the script. */
const initialOf = (words: string) =>
  Array.from(new Intl.Segmenter().segment(words))[0]?.segment.toUpperCase();

/**
 * Theme and sign-out, opened from the person's own name and role, or the role alone when `/me`
 * has no name. In the rail the button shows an initial and keeps its full name.
 */
export function AccountMenu() {
  const me = useQuery(meQuery()).data;
  const { choice, choose } = useTheme();
  const { pending, request } = useSignOutRequest();
  const { rail, inDrawer, closeDrawer, drawerButton } = useShellPlace();
  const trigger = useRef<HTMLButtonElement>(null);
  if (!me) return null;
  const role = ROLE_LABELS[me.principal.role];
  const person = me.name;
  const name = `Account: ${person === undefined ? role : `${person}, ${role}`}`;

  return (
    <DropdownMenu.Root modal={false}>
      <RailTooltip label={name}>
        <DropdownMenu.Trigger
          ref={trigger}
          aria-label={name}
          className={cn(SIDEBAR_ITEM, 'h-auto min-h-11 py-1.5')}
        >
          <span
            aria-hidden="true"
            className="hidden size-7 shrink-0 items-center justify-center rounded-full border border-navmut text-label font-bold text-navink rail:flex"
          >
            {initialOf(person ?? role)}
          </span>
          <span className="flex min-w-0 flex-col text-left rail:sr-only">
            {person === undefined ? null : (
              <span className="truncate text-side-pane font-bold text-navink">{person}</span>
            )}{' '}
            <span
              className={
                person === undefined
                  ? 'truncate text-side-pane font-bold text-navink'
                  : 'truncate text-label font-normal text-navmut'
              }
            >
              {role}
            </span>
          </span>
          <ChevronsUpDown
            aria-hidden="true"
            className="ml-auto size-4 shrink-0 rail:hidden"
            strokeWidth={1.7}
          />
        </DropdownMenu.Trigger>
      </RailTooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side={inDrawer ? 'top' : 'right'}
          align="end"
          sideOffset={inDrawer || rail ? 8 : 12}
          collisionPadding={12}
          className="z-50 flex min-w-52 flex-col gap-0.5 rounded-dialog border border-line bg-sheet p-1.5 text-ink shadow-dialog"
        >
          <DropdownMenu.Label className="px-2 pt-1 pb-0.5 text-label font-semibold text-muted">
            Theme
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup
            aria-label="Theme"
            value={choice}
            onValueChange={(value) => {
              if (isThemeChoice(value)) choose(value);
            }}
          >
            {THEMES.map(({ value, label }) => (
              <DropdownMenu.RadioItem key={value} value={value} className={ITEM}>
                <span className="flex size-4 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check aria-hidden="true" className="size-4" strokeWidth={1.7} />
                  </DropdownMenu.ItemIndicator>
                </span>
                {label}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Item
            className={ITEM}
            disabled={pending}
            onSelect={() => {
              if (inDrawer) closeDrawer();
              request(trigger.current, drawerButton.current);
            }}
          >
            <LogOut aria-hidden="true" className="size-4" strokeWidth={1.7} />
            {pending ? 'Signing out…' : 'Sign out'}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
