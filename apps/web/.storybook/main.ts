import type { StorybookConfig } from '@storybook/nextjs-vite';
import type { Channel } from 'storybook/internal/channels';
import { REQUEST_WHATS_NEW_DATA, RESULT_WHATS_NEW_DATA } from 'storybook/internal/core-events';

/**
 * `disableWhatsNewNotifications` only hides the news: the server still asks storybook.js.org for it
 * each time the page opens. Here the page gets its "no news" without that request.
 */
function withoutNews(channel: Channel): Channel {
  channel.removeAllListeners(REQUEST_WHATS_NEW_DATA);
  channel.on(REQUEST_WHATS_NEW_DATA, () => {
    channel.emit(RESULT_WHATS_NEW_DATA, { data: { status: 'ERROR' } });
  });
  return channel;
}

/** The scripts repeat the telemetry switch as an option, for a failure before this file is read. */
const config: StorybookConfig & { experimental_serverChannel: typeof withoutNews } = {
  framework: '@storybook/nextjs-vite',
  stories: ['./stories/**/*.stories.tsx', '../src/**/*.stories.tsx'],
  addons: ['@storybook/addon-a11y'],
  core: {
    disableTelemetry: true,
    disableWhatsNewNotifications: true,
    disableProjectJson: true,
  },
  features: { sidebarOnboardingChecklist: false },
  experimental_serverChannel: withoutNews,
};

export default config;
