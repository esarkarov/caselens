import type { SessionState } from '@caselens/renderer';

const OUTCOMES = { running: 'running', ok: 'done', failed: 'failed' } as const;

export function RunActivity({ session }: Readonly<{ session: SessionState }>) {
  if (session.run === null) return null;
  return (
    <div className="flex flex-col gap-4 text-side-pane">
      <section aria-label="Phases">
        <h3 className="text-passage-heading">Phases</h3>
        <ol aria-label="Phase list" className="list-decimal pl-5 marker:normal-nums">
          {session.phases.map((phase) => (
            <li key={phase.seq} data-seq={phase.seq}>
              {phase.label}
            </li>
          ))}
        </ol>
      </section>
      <section aria-label="Lookups">
        <h3 className="text-passage-heading">Lookups</h3>
        <ul aria-label="Tool list" className="flex flex-col gap-1">
          {session.tools.map((tool) => (
            <li key={tool.seq} data-seq={tool.seq}>
              <span className="font-mono">{tool.tool}</span> · {OUTCOMES[tool.outcome]}
              {tool.summary === null ? null : <span> · {tool.summary}</span>}
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Agent notes">
        <h3 className="text-passage-heading">Agent notes</h3>
        <div aria-live="polite" className="flex flex-col gap-1">
          {session.texts.map((entry) => (
            <p key={entry.seq} data-seq={entry.seq}>
              {entry.text}
            </p>
          ))}
        </div>
      </section>
    </div>
  );
}
