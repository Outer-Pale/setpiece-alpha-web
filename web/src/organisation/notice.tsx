import type { ReactNode } from "react";
import type { ApiError } from "@/api";
import { Button } from "@/components/ui/button";
import { DetailsLine } from "@/examples/problem-state";
import type { Message } from "@/messages/catalogue";
import { ContactLine } from "@/messages/contact";
import { peopleWords } from "@/messages/people-words";

/**
 * A change that didn't work, in the flow's own words (design/people-admin.md). `contact` for the states that name the
 * contact line. `onRetry` shows Try again whatever the answer said, because every people action can be repeated.
 */
export function Notice({
  title,
  body,
  contact = false,
  error,
  onRetry,
}: {
  title?: string;
  body: ReactNode;
  contact?: boolean;
  error: ApiError | null;
  onRetry?: () => void;
}) {
  const message: Message = { title: "", body: "", action: contact ? "report" : "none" };
  return (
    <div role="alert" className="flex flex-col gap-2 text-sm">
      {title !== undefined && <p className="font-medium wrap-anywhere">{title}</p>}
      <p className="wrap-anywhere">{body}</p>
      <ContactLine message={message} />
      {error && <DetailsLine error={error} />}
      {onRetry && (
        <Button type="button" size="sm" variant="outline" className="self-start" onClick={onRetry}>
          {peopleWords["ask.retry"]}
        </Button>
      )}
    </div>
  );
}
