import { OctagonAlert } from 'lucide-react';

/** What is wrong with one field, below it. The field names `id` in its `aria-describedby`. */
export const FieldProblem = ({ id, children }: Readonly<{ id: string; children: string }>) => (
  <p id={id} role="alert" className="flex items-start gap-1.5 font-medium text-bad">
    <OctagonAlert aria-hidden="true" className="mt-0.75 size-4 shrink-0" strokeWidth={1.7} />
    {children}
  </p>
);
