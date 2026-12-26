import type { ApiError } from "@/api";
import { Button } from "@/components/ui/button";
import { DetailsLine } from "@/examples/problem-state";
import { catalogue } from "@/messages/catalogue";
import { ContactLine } from "@/messages/contact";
import { words } from "@/messages/words";
import { PageHeading } from "@/shell/page-heading";
import { SignOutError, useSignOutAndLeave } from "./sign-out";

// Account not set up (design/screens.md, Shell): the person signed in but is in
// no organisation, so nothing in the shell would work. Only Sign out is offered.
export function AccountNotSetUp({ error }: { error: ApiError }) {
  const message = catalogue["no-organization"]!;
  const signOut = useSignOutAndLeave();
  return (
    <main className="flex flex-col gap-2 p-4">
      <SignOutError />
      <div role="alert" className="flex flex-col gap-2">
        <PageHeading>{message.title}</PageHeading>
        <p>{message.body}</p>
        <ContactLine message={message} />
      </div>
      <DetailsLine error={error} />
      <Button className="self-start" variant="outline" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
        {words["action.sign-out"]}
      </Button>
    </main>
  );
}
