import { words } from "@/messages/words";
import { PageHeading } from "@/shell/page-heading";

// Signed out (screens.md), outside the shell. A plain link: signing in is a
// full-page navigation to the helper, which returns to / (site-map.md).
export function SignedOut() {
  return (
    <main className="p-4">
      <PageHeading className="">{words["signed-out.heading"]}</PageHeading>
      <a href="/auth/login">{words["action.sign-in-again"]}</a>
    </main>
  );
}
