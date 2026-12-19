import type { ApiError } from "@/api";
import { Button } from "@/components/ui/button";
import { canRetry, messageFor } from "@/messages/catalogue";
import { fill, words } from "@/messages/words";

// A failed read in place of the page's content: the catalogue row, the details
// line (code and instance, never `detail`), and Try again only when the answer
// allows it (design/message-catalogue.md, "How to read it").
export function ProblemState({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  const message = messageFor(error);
  const instance = error.problem?.instance;
  return (
    <div role="alert" className="flex flex-col gap-2">
      <h2 className="font-medium">{message.title}</h2>
      <p>{message.body}</p>
      <p className="text-xs text-muted-foreground">
        <span>{fill(words["details.code"], { code: error.code })}</span>
        {instance && <span> · {fill(words["details.instance"], { instance })}</span>}
      </p>
      {canRetry(error) && (
        <Button className="self-start" variant="outline" onClick={onRetry}>
          {words["action.retry"]}
        </Button>
      )}
    </div>
  );
}
