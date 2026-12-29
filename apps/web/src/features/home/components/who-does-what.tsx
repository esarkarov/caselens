import { AUTHOR_LINE } from '../constants/author-line';
import { PAGE_COLUMN, SECTION_TITLE } from '../constants/page-layout';

/** The server's own effects have the line of the record (design system section 6). */
const HANDS = [
  {
    line: AUTHOR_LINE.agent,
    does: 'The agent proposes.',
    main: 'It has no tool that refunds, sends or escalates anything. It can look things up and build the case view.',
    more: [
      'Rows from the records, policy text and the agent’s own reading each name their source.',
      'It cites policy by clause, and you read the clause itself beside the proposal.',
    ],
  },
  {
    line: AUTHOR_LINE.person,
    does: 'A human approves.',
    main: 'A proposal is not a decision. Nothing runs until a person decides.',
    more: [
      'A refund above your limit needs a colleague whose limit covers it. Nobody can approve their own request.',
      'Rejecting takes a reason, and the next run tells the agent what was rejected.',
    ],
  },
  {
    line: AUTHOR_LINE.record,
    does: 'The server executes.',
    main: 'Before an action runs, the server checks the person’s role, the refund limit and the order.',
    more: [
      'It refuses a request that differs from the proposal.',
      'Runs, decisions and results go into an audit log that the app can add to but not change.',
    ],
  },
] as const;

export function WhoDoesWhat() {
  return (
    <section
      id="who-does-what"
      tabIndex={-1}
      aria-labelledby="who-does-what-title"
      className="border-t border-line outline-none"
    >
      <div className={`${PAGE_COLUMN} py-20 max-lg:py-14`}>
        <h2 id="who-does-what-title" className={SECTION_TITLE}>
          Who does what
        </h2>
        <div className="mt-10 flex flex-col max-lg:mt-8 max-lg:gap-10">
          {HANDS.map(({ line, does, main, more }, at) => (
            <div key={does} className="grid gap-x-8 gap-y-3 lg:grid-cols-[17.5rem_minmax(0,1fr)]">
              <h3 className="text-case-title text-balance lg:-mt-1">{does}</h3>
              <div className={`${line} ${at < HANDS.length - 1 ? 'lg:pb-10' : ''}`}>
                <p className="max-w-[62ch] text-lead font-semibold text-ink">{main}</p>
                <ul className="mt-3 grid gap-x-10 gap-y-2 text-ink2 max-lg:max-w-[62ch] lg:grid-cols-2">
                  {more.map((sentence) => (
                    <li key={sentence}>{sentence}</li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-10 text-label text-muted">
          In this version, actions are simulated: no money is paid out and no message is sent.
        </p>
      </div>
    </section>
  );
}
