import { PAGE_COLUMN, SECTION_TITLE } from '../constants/page-layout';

/**
 * The line of the flow: dotted while the agent works, green from where a person takes over. The
 * offsets make up for the 2 px between the two lines.
 */
const LINE = {
  agent: 'border-dotted border-ink2 max-lg:border-l-3 max-lg:pl-[34px] lg:border-t-3 lg:pt-[34px]',
  person:
    'border-solid border-accent max-lg:border-l-5 max-lg:pl-[32px] lg:border-t-5 lg:pt-[32px]',
} as const;

const NODE = {
  agent: 'border-ink2 bg-sheet text-ink max-lg:-left-[15px] lg:-top-[15px]',
  person: 'border-accent bg-accent text-onacc max-lg:-left-[17px] lg:-top-[17px]',
} as const;

const STEPS = [
  {
    by: 'agent',
    who: 'The agent',
    name: 'Investigate',
    text: 'You ask a question about the case. The agent looks up the case, the order, the shipment scans, the customer’s history and the policy.',
  },
  {
    by: 'person',
    who: 'You',
    name: 'Understand',
    text: 'You read one case view: the records, the policy text, how the agent reads them and what it proposes. If the agent wrote a warning, a link to it stands right above the buttons.',
  },
  {
    by: 'person',
    who: 'You',
    name: 'Decide',
    text: 'You approve a refund or an escalation, or reject it with a reason. A reply goes out only after you confirm it. A refund above your limit needs a colleague’s approval. After an approval, the server checks the action and runs it only if it is still allowed.',
  },
] as const;

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      tabIndex={-1}
      aria-labelledby="how-it-works-title"
      className="border-t border-line outline-none"
    >
      <div className={`${PAGE_COLUMN} py-20 max-lg:py-14`}>
        <h2 id="how-it-works-title" className={SECTION_TITLE}>
          From an open case to a decision
        </h2>
        <ol className="mt-12 grid max-lg:mt-8 max-lg:ml-3.5 lg:grid-cols-3">
          {STEPS.map(({ by, who, name, text }, at) => (
            <li key={name} className={`relative max-lg:pb-9 max-lg:last:pb-0 lg:pr-12 ${LINE[by]}`}>
              <span
                aria-hidden="true"
                className={`absolute flex size-7 items-center justify-center rounded-full border-[1.5px] text-label font-semibold max-lg:top-0 lg:left-0 ${NODE[by]}`}
              >
                {at + 1}
              </span>
              <p className="text-label font-semibold text-ink2">{who}</p>
              <h3 className="text-queue-subject">{name}</h3>
              <p className="mt-2 max-w-[62ch] text-ink2">{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
