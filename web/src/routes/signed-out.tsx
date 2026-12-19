import { words } from "@/messages/words";

// Signed out (screens.md), outside the shell. A plain link: signing in is a
// full-page navigation to the helper, which returns to / (site-map.md).
export function SignedOut() {
  return (
    <main className="p-4">
      <h1>{words["signed-out.heading"]}</h1>
      <a href="/auth/login">{words["action.sign-in-again"]}</a>
    </main>
  );
}
