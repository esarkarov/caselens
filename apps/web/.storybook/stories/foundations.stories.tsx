import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { CSSProperties, ReactNode } from 'react';

import source from '../../src/app/globals.css?raw';

const tokens = (pattern: RegExp) => [
  ...new Set([...source.matchAll(pattern)].map((found) => found[1] ?? '')),
];
const COLOURS = tokens(/--color-([a-z][a-z0-9]*):/g);
const TEXT_SIZES = tokens(/--text-([a-z]+(?:-[a-z]+)*):/g);
const RADII = tokens(/--radius-([a-z]+):/g);

const [DARK = ''] = /:root\[data-theme='dark'\] \{[^}]*\}/.exec(source) ?? [];

/** The browser's value, or the style sheet's for a token that no class uses yet. */
function valueOf(name: string): string {
  const root = document.documentElement;
  const used = getComputedStyle(root).getPropertyValue(name).trim();
  if (used !== '') return used;
  const sheet = root.dataset['theme'] === 'dark' && DARK.includes(`${name}:`) ? DARK : source;
  return new RegExp(`${name}:\\s*([^;]+);`).exec(sheet)?.[1] ?? '';
}

/** Which colour stands on which, and the contrast that WCAG asks for. */
const PAIRS = [
  ['ink', 'sheet', 4.5],
  ['ink2', 'sheet', 4.5],
  ['muted', 'sheet', 4.5],
  ['muted', 'pane', 4.5],
  ['markink', 'mark', 4.5],
  ['onacc', 'accent', 4.5],
  ['accent', 'sheet', 4.5],
  ['navink', 'nav', 4.5],
  ['navmut', 'nav', 4.5],
  ['bad', 'sheet', 4.5],
  ['ok', 'sheet', 4.5],
  ['field', 'sheet', 3],
  ['focus', 'sheet', 3],
  ['markline', 'sheet', 3],
] as const;

function luminance(colour: string): number {
  const wide = colour.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3');
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
    const share = Number.parseInt(wide.slice(at, at + 2), 16) / 255;
    return share <= 0.040_45 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: string, other: string): number {
  const [darker = 0, lighter = 0] = [luminance(one), luminance(other)].toSorted((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}

const STEPS = [1, 2, 3, 4, 6, 8, 10];

const RULES = [
  'The margin says who is speaking, in words. The line only supports them.',
  'Yellow means that a person must look, and nothing else is yellow.',
  'One sheet, not a stack of cards: space and rules separate.',
  'Size follows consequence: the amount and the action are the largest text.',
  'The warning comes before the control that it bears on.',
  'Ready is not right: no word suggests that an action is already correct.',
  'No decoration: a line, colour or shape without a meaning goes.',
];

const Section = ({ title, children }: Readonly<{ title: string; children: ReactNode }>) => (
  <section className="flex flex-col gap-4">
    <h2 className="text-view-heading">{title}</h2>
    {children}
  </section>
);

const swatch = (name: string): CSSProperties => ({
  width: '3rem',
  height: '2rem',
  flexShrink: 0,
  background: valueOf(`--color-${name}`),
  border: '1px solid var(--color-field)',
});

const textStyle = (name: string): CSSProperties => ({
  fontSize: valueOf(`--text-${name}`),
  lineHeight: valueOf(`--text-${name}--line-height`),
  letterSpacing: valueOf(`--text-${name}--letter-spacing`) || undefined,
  fontWeight: valueOf(`--text-${name}--font-weight`) || undefined,
});

function Foundations() {
  return (
    <div className="flex flex-col gap-8 text-body text-ink">
      <h1 className="text-page-title">Foundations</h1>
      <Section title="Colours">
        <ul className="flex flex-wrap gap-4">
          {COLOURS.map((name) => (
            <li key={name} className="flex items-center gap-2" style={{ width: '12rem' }}>
              <span style={swatch(name)} />
              <span>
                {name}
                <span className="block text-label text-muted">{valueOf(`--color-${name}`)}</span>
              </span>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Contrast">
        <ul className="flex flex-col gap-2">
          {PAIRS.map(([front, back, needed]) => {
            const measured = contrast(valueOf(`--color-${front}`), valueOf(`--color-${back}`));
            return (
              <li key={`${front} ${back}`}>
                {front} on {back}: {measured.toFixed(1)}, needs {needed}
                {measured < needed ? '. Too low' : ''}
              </li>
            );
          })}
        </ul>
      </Section>
      <Section title="Type scale">
        <ul className="flex flex-col gap-4">
          {TEXT_SIZES.map((name) => (
            <li key={name} className="min-w-0">
              <span className="block text-label text-muted">
                {name}, {valueOf(`--text-${name}`)}
              </span>
              <span className="wrap-anywhere" style={textStyle(name)}>
                Refund 12.00 USD
              </span>
            </li>
          ))}
          <li>
            <span className="block text-label text-muted">mono, for ids only</span>
            <span className="font-mono font-medium">EX-1001</span>
          </li>
        </ul>
      </Section>
      <Section title="Spacing">
        <ul className="flex flex-col gap-2">
          {STEPS.map((step) => (
            <li key={step} className="flex items-center gap-2">
              <span
                style={{
                  width: `calc(${valueOf('--spacing')} * ${String(step)})`,
                  height: '1rem',
                  background: 'var(--color-ink2)',
                }}
              />
              {step} × {valueOf('--spacing')}
            </li>
          ))}
          {RADII.map((name) => (
            <li key={name}>
              Radius {name}: {valueOf(`--radius-${name}`)}
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Rules">
        <ol className="flex flex-col gap-2">
          {RULES.map((rule, at) => (
            <li key={rule}>
              {at + 1}. {rule}
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}

const meta = { render: () => <Foundations /> } satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** Names and values are read from the app's style sheet, so they can't drift from it. */
export const Tokens: Story = {};
