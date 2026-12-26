import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ApiError } from "@/api";
import { Button } from "@/components/ui/button";
import { catalogue } from "@/messages/catalogue";
import { ContactLine } from "@/messages/contact";
import { words } from "@/messages/words";

type Outcome = { type: string; error?: unknown };

/**
 * The shell's offline indicator (design/screens.md, Shell: Offline; OP-435):
 * the `no-connection` row while the browser says it is offline or the last
 * call got no answer. The page keeps what it showed, and forms keep their
 * input. Try again asks the active reads again and resumes paused changes;
 * the next answer of any kind hides it.
 */
export function OfflineIndicator() {
  const queryClient = useQueryClient();
  const [browserOffline, setBrowserOffline] = useState(() => !navigator.onLine);
  const [noAnswer, setNoAnswer] = useState(false);

  useEffect(() => {
    const update = () => setBrowserOffline(!navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    // Every answer, and every failed attempt (before the retry policy's
    // retries end), says whether the helper answered.
    const seen = (action: Outcome) => {
      if (action.type === "success") setNoAnswer(false);
      if (action.type === "error" || action.type === "failed")
        setNoAnswer(action.error instanceof ApiError && action.error.kind === "unreachable");
    };
    const stopQueries = queryClient.getQueryCache().subscribe((event) => event.type === "updated" && seen(event.action));
    const stopMutations = queryClient.getMutationCache().subscribe((event) => event?.type === "updated" && seen(event.action));
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      stopQueries();
      stopMutations();
    };
  }, [queryClient]);

  if (!browserOffline && !noAnswer) return null;
  const message = catalogue["no-connection"]!;
  return (
    <div role="status" aria-label={message.title} className="flex items-center gap-2 text-sm">
      <div className="flex min-w-0 flex-col">
        <span className="font-medium">{message.title}</span>
        <span>{message.body}</span>
        <ContactLine message={message} />
      </div>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          void queryClient.refetchQueries({ type: "active" });
          void queryClient.resumePausedMutations();
        }}
      >
        {words["action.retry"]}
      </Button>
    </div>
  );
}
