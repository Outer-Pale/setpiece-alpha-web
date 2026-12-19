import { useEffect, type ReactNode } from "react";
import { useMe } from "@/api";
import { Button } from "@/components/ui/button";
import { ProblemState } from "@/examples/problem-state";
import { catalogue } from "@/messages/catalogue";
import { words } from "@/messages/words";
import { retrySignIn, signedIn, useSignInStalled } from "./sign-in";

// The page inside the shell renders only once /auth/me says who is signed in,
// so no /api call starts before the session is known (design/screens.md, Shell:
// Loading, Signed in, Sign-in stalled). A 401 is already on its way to sign-in
// (the rule in sign-in.ts); this shows the catalogue row meanwhile.
export function SessionGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const stalled = useSignInStalled();
  useEffect(() => {
    if (me.data) signedIn();
  }, [me.data]);

  if (stalled) {
    const message = catalogue["sign-in-stalled"]!;
    return (
      <div role="alert" className="flex flex-col gap-2">
        <h2 className="font-medium">{message.title}</h2>
        <p>{message.body}</p>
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
  return children;
}
