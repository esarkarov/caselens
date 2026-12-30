import type { JsonObject } from '@caselens/contracts';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView, LATE_ORDER, NEVER_ANSWERS, SCANS, UNREADABLE } from '../../catalog-view';

const timelineOf = (datasetId: string, more: JsonObject = {}) => ({
  scans: {
    type: 'Timeline',
    props: {
      datasetId,
      caption: 'Scans of the parcel',
      timeField: 'at',
      titleField: 'status',
      detailField: 'place',
      ...more,
    },
  },
});

const meta = {
  component: CatalogView,
  args: { parts: timelineOf(SCANS) },
} satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TimeScale: Story = {};

/** The promise and the late period come from the order, counted by the server. */
export const TimeScaleWithLatePeriod: Story = {
  args: { parts: timelineOf(SCANS, { orderDatasetId: LATE_ORDER }) },
};

/** The scale waits for the last page; until then there are only rows. */
export const PageByPage: Story = { args: { parts: timelineOf(SCANS, { pageSize: 5 }) } };

export const Loading: Story = { args: { parts: timelineOf(NEVER_ANSWERS) } };

export const NotLoaded: Story = { args: { parts: timelineOf(UNREADABLE) } };
