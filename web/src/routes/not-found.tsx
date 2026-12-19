import { Link } from "@tanstack/react-router";
import { catalogue } from "@/messages/catalogue";
import { words } from "@/messages/words";
import { ShellLayout } from "@/shell/shell-layout";

// Page not found, in the shell (site-map.md, "any other path"): the catalogue's
// `not-found` row and the way back (design/screens.md, System states: 404).
export function NotFound() {
  const message = catalogue["not-found"]!;
  return (
    <ShellLayout>
      <h1 className="text-lg font-medium">{message.title}</h1>
      <p>{message.body}</p>
      <Link to="/examples">{words["action.to-list"]}</Link>
    </ShellLayout>
  );
}
