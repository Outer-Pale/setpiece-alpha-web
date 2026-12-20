import { Link } from "@tanstack/react-router";
import { useExamples } from "@/api";
import { Skeleton } from "@/components/ui/skeleton";
import { words } from "@/messages/words";
import { accessWord } from "./access";
import { CreateDialog } from "./create-dialog";
import { ProblemState } from "./problem-state";

// Examples list (design/screens.md), with Create on every state: rows in the API's order, which is newest
// first (ids are uuidv7), each with Owner or Viewer from its `access` (B5).
export function ExamplesPage() {
  const examples = useExamples();
  return (
    <>
      <h1 className="text-lg font-medium">{words["examples.heading"]}</h1>
      <CreateDialog />
      {examples.isPending ? (
        <div role="status" aria-label={words["examples.loading"]} className="flex flex-col gap-2">
          <Skeleton className="h-6" />
          <Skeleton className="h-6" />
          <Skeleton className="h-6" />
        </div>
      ) : examples.isError ? (
        <ProblemState error={examples.error} onRetry={() => void examples.refetch()} />
      ) : examples.data.length === 0 ? (
        <div>
          <h2 className="font-medium">{words["examples.empty.title"]}</h2>
          <p>{words["examples.empty.body"]}</p>
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-1">
            {examples.data.map((example) => (
              <li key={example.id}>
                <Link to="/examples/$id" params={{ id: example.id }}>
                  {example.name}
                </Link>{" "}
                <span className="text-sm text-muted-foreground">{accessWord(example.access)}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">{words["examples.cap"]}</p>
        </>
      )}
    </>
  );
}
