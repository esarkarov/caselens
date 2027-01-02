import { RequestsLoading } from './requests-loading';

/** The page before its address is read: the line of the tabs, then the Waiting tab as it loads. */
export const ApprovalsLoading = () => (
  <div className="flex flex-col gap-5">
    <div aria-hidden="true" className="h-11.25 border-b border-line" />
    <div>
      <RequestsLoading waiting />
    </div>
  </div>
);
