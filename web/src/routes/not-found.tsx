import { ShellLayout } from "@/shell/shell-layout";

// Page not found, in the shell (site-map.md, "any other path").
export function NotFound() {
  return (
    <ShellLayout>
      <h1>Page not found</h1>
    </ShellLayout>
  );
}
