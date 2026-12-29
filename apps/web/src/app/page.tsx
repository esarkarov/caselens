import type { Metadata } from 'next';

import { Hero, HomeFooter, HomeHeader, HowItWorks, WayIn, WhoDoesWhat } from '@/features/home';

export const metadata: Metadata = {
  description:
    'A case workspace for support teams. An AI agent investigates a case and proposes an action, a person decides, and the server executes.',
};

export default function HomePage() {
  return (
    <>
      <HomeHeader />
      <main id="content" tabIndex={-1} className="text-pretty outline-none">
        <Hero />
        <HowItWorks />
        <WhoDoesWhat />
        <WayIn />
      </main>
      <HomeFooter />
    </>
  );
}
