import type { ReactNode } from "react";
import { useAccountCheck, useMe } from "@/api";
import { Button } from "@/components/ui/button";
import { ProblemState } from "@/examples/problem-state";
import { catalogue } from "@/messages/catalogue";
import { ContactLine } from "@/messages/contact";
import { words } from "@/messages/words";
import { retrySignIn, useSignInStalled } from "./sign-in";

// The page inside the shell renders only once /auth/me says who is signed in,
// so no /api call starts before the session is known (design/screens.md, Shell:
// Loading, Signed in, Sign-in stalled). A 401 is already on its way to sign-in
// (the rule in sign-in.ts); this shows the catalogue row meanwhile. With no
// organisation, the list is read once first, as Home and Profile make no call
// that would show the account is not set up (Shell: Account not set up).
export function SessionGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const stalled = useSignInStalled();
  const checking = useAccountCheck(me.data?.organisation === null);

  if (stalled) {
    const message = catalogue["sign-in-stalled"]!;
    return (
      <div role="alert" className="flex flex-col gap-2">
        <h2 className="font-medium">{message.title}</h2>
        <p>{message.body}</p>
        <ContactLine message={message} />
        <Button className="self-start" variant="outline" onClick={retrySignIn}>
          {words["action.sign-in-again"]}
        </Button>
      </div>
    );
  }
  if (me.isPending) return null;
  if (me.isError) {
    if (me.error.status === 401) {
      const message = catalogue["unauthenticated"]!;
      return (
        <div role="status" className="flex flex-col gap-2">
          <h2 className="font-medium">{message.title}</h2>
          <p>{message.body}</p>
        </div>
      );
    }
    return <ProblemState error={me.error} onRetry={() => void me.refetch()} />;
  }
  if (checking) return null;
  return children;
}
