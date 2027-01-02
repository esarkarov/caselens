import { RequestsLoading } from './requests-loading';

export function ApprovalsLoading() {
  return (
    <div className="flex flex-col gap-5">
      <div aria-hidden="true" className="h-11.25 border-b border-line" />
      <div>
        <RequestsLoading isWaitingTab />
      </div>
    </div>
  );
}
