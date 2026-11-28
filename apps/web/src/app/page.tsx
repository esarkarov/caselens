import { PACKAGE_NAME as CONTRACTS_PACKAGE } from '@caselens/contracts';
import { PACKAGE_NAME as RENDERER_PACKAGE } from '@caselens/renderer';

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 px-6 py-16">
      <p className="text-sm font-medium tracking-widest text-teal-800 uppercase">CaseLens</p>
      <h1 className="text-4xl font-semibold tracking-tight">
        Agentic case resolution for support teams
      </h1>
      <p className="text-lg text-slate-700">
        The agent proposes. A human approves. The server executes.
      </p>
      <p className="text-sm text-slate-600">Foundation build: no product features yet.</p>
      <footer className="border-t border-slate-200 pt-4 text-xs text-slate-600">
        Linked workspace packages: <code>{CONTRACTS_PACKAGE}</code>, <code>{RENDERER_PACKAGE}</code>
      </footer>
    </main>
  );
}
