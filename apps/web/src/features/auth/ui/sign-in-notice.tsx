import { Message } from '@/shared/ui/message';
import { titleAndDetail } from '@/shared/utils/title-and-detail';

import { signInNotice } from '../utils/sign-in-reason';

/** Why the person is here, from a fixed list; an unknown value shows nothing and is never printed. */
export function SignInNotice({ reason }: Readonly<{ reason: unknown }>) {
  const notice = signInNotice(reason);
  if (notice === null) return null;
  return <Message tone="progress" {...titleAndDetail(notice)} live={{ role: 'status' }} />;
}
