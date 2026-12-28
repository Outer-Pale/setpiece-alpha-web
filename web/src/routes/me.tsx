import { useState } from "react";
import { useMe } from "@/api";
import { Button } from "@/components/ui/button";
import { words } from "@/messages/words";
import { ChangePassword } from "@/profile/change-password";
import { useSignOutAndLeave } from "@/session/sign-out";
import { PageHeading } from "@/shell/page-heading";

// My profile (design/screens.md, AF-06): name and email when the helper has them,
// the person id exactly as given (what colleagues see when names can't load), a copy
// button for it, Change password (plan 3.10), and Sign out. Inside the shell, so /auth/me has answered.
export function Me() {
  const me = useMe().data;
  const signOut = useSignOutAndLeave();
  const [copy, setCopy] = useState<"copied" | "failed" | null>(null);
  if (!me) return null;
  // A browser with no clipboard API (not a secure context) counts as refused.
  const copyId = () =>
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(me.personId))
      .then(
        () => setCopy("copied"),
        () => setCopy("failed"),
      );
  return (
    <div className="flex flex-col gap-4">
      <PageHeading>{words["me.heading"]}</PageHeading>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        {me.name !== null && (
          <>
            <dt className="font-medium">{words["me.name"]}</dt>
            <dd>{me.name}</dd>
          </>
        )}
        {me.email !== null && (
          <>
            <dt className="font-medium">{words["me.email"]}</dt>
            <dd>{me.email}</dd>
          </>
        )}
        <dt className="font-medium">{words["me.person-id"]}</dt>
        <dd className="flex flex-col gap-1">
          <span className="flex items-center gap-2">
            <code data-testid="person-id">{me.personId}</code>
            <Button data-testid="copy-person-id" variant="outline" size="sm" onClick={() => void copyId()}>
              {words["action.copy"]}
            </Button>
            <span data-testid="copy-status" aria-live="polite">
              {copy === "copied" ? words["me.copied"] : copy === "failed" ? words["me.copy-failed"] : null}
            </span>
          </span>
          <span className="text-sm text-muted-foreground">{words["me.person-id.hint"]}</span>
        </dd>
      </dl>
      <ChangePassword />
      <Button className="self-start" variant="outline" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
        {words["action.sign-out"]}
      </Button>
    </div>
  );
}
