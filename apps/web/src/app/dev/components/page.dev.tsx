import type { Metadata } from 'next';

import { ThemeChoice } from '@/shared/ui/theme-choice';

import { ComponentGallery } from './gallery';
import { SharedComponents } from './shared-components';

export const metadata: Metadata = { title: 'Component gallery (development only)' };

export default function ComponentGalleryPage() {
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-page-title">Component gallery</h1>
        <p className="text-body text-ink2">
          Development only. A synthetic surface that uses all 16 catalog components plus the
          internal Unsupported fallback, rendered with in-memory stub loaders.
        </p>
        <ThemeChoice />
      </header>
      <ComponentGallery />
      <SharedComponents />
    </main>
  );
}
