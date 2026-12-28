import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { ApiError } from "@/api";
import { Button } from "@/components/ui/button";
import { canRetry, messageFor } from "@/messages/catalogue";
import { ContactLine } from "@/messages/contact";
import { fill, words } from "@/messages/words";

// A failed read in place of the page's content: the catalogue row, the details
// line (code and instance, never `detail`), and Try again only when the answer
// allows it (design/message-catalogue.md, "How to read it"). A go-back row links
// back to the list (design/screens.md, System states: 403, 404), and Try again
// waits out a Retry-After (Kong's 429; OP-435).
export function ProblemState({ error, onRetry }: { error: ApiError; onRetry?: (() => void) | undefined }) {
  const message = messageFor(error);
  const waiting = useWaiting(error);
  return (
    <div role="alert" className="flex flex-col gap-2">
      <h2 className="font-medium">{message.title}</h2>
      <p>{message.body}</p>
      <ContactLine message={message} />
      <DetailsLine error={error} />
      {onRetry && canRetry(error) && (
        <Button className="self-start" variant="outline" disabled={waiting} onClick={onRetry}>
          {words["action.retry"]}
        </Button>
      )}
      {message.action === "go-back" && <Link to="/examples">{words["action.to-list"]}</Link>}
    </div>
  );
}

/** The code and `instance`, for bug reports. */
export function DetailsLine({ error }: { error: ApiError }) {
  const instance = error.problem?.instance;
  return (
    <p className="text-xs text-muted-foreground">
      <span>{fill(words["details.code"], { code: error.code })}</span>
      {instance && <span> · {fill(words["details.instance"], { instance })}</span>}
    </p>
  );
}

/** True until the error's Retry-After has passed. */
function useWaiting(error: ApiError): boolean {
  const [waited, setWaited] = useState<ApiError | null>(null);
  useEffect(() => {
    if (!error.retryAfter) return;
    // setTimeout fires at once past 2^31-1 ms (about 24.8 days), so cap the wait there.
    const timer = setTimeout(() => setWaited(error), Math.min(error.retryAfter * 1000, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [error]);
  return Boolean(error.retryAfter) && waited !== error;
}
