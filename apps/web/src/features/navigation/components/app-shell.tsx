'use client';

import { Menu, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { useRef, useState, type ReactNode } from 'react';

import { PageReferenceContext } from '@/shared/hooks/use-page-reference';
import { cn } from '@/shared/ui/cn';
import { FOCUS_RING } from '@/shared/ui/focus-ring';

import { ShellPlaceContext, type ShellPlace } from '../hooks/use-shell-place';
import { useViewport, type Viewport } from '../hooks/use-viewport';
import { pageName } from '../utils/page-name';
import { sidebarCookie, type SidebarChoice } from '../utils/sidebar-choice';
import { CollapseControl } from './collapse-control';
import { OpenNavigationName } from './open-navigation-name';
import { SidebarContent } from './sidebar-content';

const TOP_BAR_BUTTON = `flex size-10 items-center justify-center rounded-control -ml-2 hover:bg-nav2 ${FOCUS_RING}`;

/** What CSS draws by width when the person made no choice; the stored choice wins from 1024 px. */
const shown = (choice: SidebarChoice | null, viewport: Viewport): SidebarChoice =>
  choice ?? (viewport === 'wide' ? 'expanded' : 'rail');

export interface AppShellProps {
  /** Read from `cl-sidebar` by the layout: only `expanded` or `rail` ever reaches the page. */
  readonly initialChoice: SidebarChoice | null;
  /** The account menu, drawn at the foot of the sidebar and of the drawer. */
  readonly account: ReactNode;
  readonly children: ReactNode;
}

/**
 * The signed-in frame: a sidebar from 1024 px, expanded or a rail, and below that a top bar with a
 * drawer. The page scrolls as a document; the sidebar stays in view and scrolls by itself.
 */
export function AppShell({ initialChoice, account, children }: AppShellProps) {
  const [choice, setChoice] = useState(initialChoice);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  const drawerButton = useRef<HTMLButtonElement>(null);
  const viewport = useViewport();
  const pathname = usePathname();

  if (drawerOpen && (viewport === 'desktop' || viewport === 'wide')) setDrawerOpen(false);

  const closeDrawer = () => {
    setDrawerOpen(false);
  };
  const toggle = () => {
    const next = shown(choice, viewport ?? 'wide') === 'expanded' ? 'rail' : 'expanded';
    document.cookie = sidebarCookie(next, location.protocol === 'https:');
    setChoice(next);
  };

  const rail = viewport !== null && viewport !== 'phone' && shown(choice, viewport) === 'rail';
  const sidebar: ShellPlace = { rail, inDrawer: false, closeDrawer, drawerButton };
  const drawer: ShellPlace = { rail: false, inDrawer: true, closeDrawer, drawerButton };

  return (
    <PageReferenceContext value={setReference}>
      <div
        data-shell=""
        data-sidebar={choice ?? undefined}
        className="lg:grid lg:grid-cols-[auto_minmax(0,1fr)]"
      >
        <div
          data-nav-surface=""
          className="sticky top-0 hidden h-dvh w-54 overflow-y-auto bg-nav text-navink lg:block rail:w-15"
        >
          <ShellPlaceContext value={sidebar}>
            <SidebarContent
              foot={
                <>
                  <CollapseControl onToggle={toggle} />
                  {account}
                </>
              }
            />
          </ShellPlaceContext>
        </div>
        <div className="min-w-0">
          <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
            <div
              data-top-bar=""
              data-nav-surface=""
              className="sticky top-0 z-20 flex min-h-14 items-center gap-3 bg-nav px-3.5 py-2 text-body font-bold text-navink lg:hidden"
            >
              <Dialog.Trigger ref={drawerButton} className={cn(TOP_BAR_BUTTON, 'relative')}>
                <Menu aria-hidden="true" className="size-5" strokeWidth={1.7} />
                <OpenNavigationName />
              </Dialog.Trigger>
              {reference === null ? (
                <span>{pageName(pathname)}</span>
              ) : (
                <span className="font-mono font-medium whitespace-nowrap">{reference}</span>
              )}
            </div>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-30 bg-nav/65 lg:hidden" />
              <Dialog.Content
                aria-describedby={undefined}
                data-nav-surface=""
                className="fixed inset-y-0 left-0 z-40 w-68 max-w-[calc(100vw-3rem)] overflow-y-auto bg-nav text-navink shadow-drawer motion-safe:data-[state=closed]:animate-drawer-out motion-safe:data-[state=open]:animate-drawer-in lg:hidden"
              >
                <div className="absolute top-2.5 right-3">
                  <Dialog.Title className="sr-only">Navigation</Dialog.Title>
                  <Dialog.Close className={cn(TOP_BAR_BUTTON, 'ml-0')}>
                    <X aria-hidden="true" className="size-5" strokeWidth={1.7} />
                    <span className="sr-only">Close navigation</span>
                  </Dialog.Close>
                </div>
                <ShellPlaceContext value={drawer}>
                  <SidebarContent foot={account} />
                </ShellPlaceContext>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          {children}
        </div>
      </div>
    </PageReferenceContext>
  );
}
