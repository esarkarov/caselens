import { render, screen } from '@testing-library/react';
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from 'next/constants';
import { afterEach, describe, expect, it, vi } from 'vitest';

// eslint-disable-next-line no-restricted-imports -- next.config.ts sits outside src/, where @/ cannot reach.
import { pageExtensionsFor } from '../../../../next.config';
import { GALLERY_SURFACE } from './fixture';
import { ComponentGallery } from './gallery';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('component gallery', () => {
  it('uses every catalog component in the fixture', () => {
    const types = new Set(Object.values(GALLERY_SURFACE.elements).map((element) => element.type));
    expect([...types].sort()).toEqual(
      [
        'ApprovalCard',
        'Badge',
        'Card',
        'Chart',
        'DataTable',
        'DraftEditor',
        'FilterBar',
        'Form',
        'Grid',
        'Heading',
        'KeyValueList',
        'Metric',
        'PolicyCitation',
        'Stack',
        'Tabs',
        'Text',
        'Timeline',
      ].sort(),
    );
  });

  it('renders the fixture with stub loaders and makes no network calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<ComponentGallery />);

    expect(
      screen.getByRole('heading', { name: 'Order 8f3a21 arrived 6 business days late' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Stoneware mug')).toBeInTheDocument();
    expect(await screen.findByText(/Refunds \$8\.50/)).toBeInTheDocument();
    expect(await screen.findByText('Label created')).toBeInTheDocument();
    expect(
      screen.getByText(/unsupported · unknown \(Chart@1\): unknown_component/),
    ).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('dev-only route', () => {
  it('registers the .dev.tsx page extension only for the development server', () => {
    expect(pageExtensionsFor(PHASE_DEVELOPMENT_SERVER)).toContain('dev.tsx');
    expect(pageExtensionsFor(PHASE_PRODUCTION_BUILD)).not.toContain('dev.tsx');
    expect(pageExtensionsFor(PHASE_PRODUCTION_SERVER)).not.toContain('dev.tsx');
  });
});
