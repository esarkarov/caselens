import type { Preview } from '@storybook/nextjs-vite';

// Vite reads the `@/` alias from tsconfig.json for `src/` only, not for this folder.
import { mono, sans } from '../src/app/fonts';
import { explicitTheme } from '../src/shared/utils/theme';
import '../src/app/globals.css';

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Theme',
      toolbar: {
        title: 'Theme',
        icon: 'contrast',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'light' },
  parameters: {
    layout: 'padded',
    nextjs: { appDirectory: true },
    options: { storySort: { order: ['foundations', 'marked-file', 'catalog', 'fallbacks'] } },
  },
  decorators: [
    (Story, { globals }) => {
      // As the root layout: the font variables and `data-theme` on <html>.
      const root = document.documentElement;
      root.lang = 'en';
      root.classList.add(sans.variable, mono.variable, 'antialiased');
      root.dataset.theme = explicitTheme(globals['theme']) ?? 'light';
      return <Story />;
    },
  ],
};

export default preview;
