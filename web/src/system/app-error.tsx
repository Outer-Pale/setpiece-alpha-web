import { ApiError } from "@/api";
import { catalogue, messageFor } from "@/messages/catalogue";
import { ContactLine } from "@/messages/contact";
import { fill, words } from "@/messages/words";
import { PageHeading } from "@/shell/page-heading";

/**
 * The top-level error boundary's screen (design/screens.md, System states: App
 * error; OP-435), the root route's error component. A failed call shows its
 * catalogue row; anything else is the app's own fault, `app-error`. The
 * bug-report block holds the build stamp, the code and the Problem `instance`,
 * never the error's own text.
 */
export function AppError({ error }: { error: unknown }) {
  const failedCall = error instanceof ApiError ? error : undefined;
  const message = failedCall ? messageFor(failedCall) : catalogue["app-error"]!;
  const code = failedCall?.code ?? "app-error";
  const instance = failedCall?.problem?.instance;
  return (
    <main className="flex flex-col gap-2 p-4">
      <div role="alert" className="flex flex-col gap-2">
        <PageHeading>{message.title}</PageHeading>
        <p>{message.body}</p>
        <ContactLine message={message} />
      </div>
      <pre data-testid="bug-report" className="text-xs whitespace-pre-wrap text-muted-foreground">
        {[
          fill(words["details.build"], { build: `v${__BUILD_VERSION__} · ${__BUILD_COMMIT__}` }),
          fill(words["details.code"], { code }),
          ...(instance ? [fill(words["details.instance"], { instance })] : []),
        ].join("\n")}
      </pre>
    </main>
  );
}
