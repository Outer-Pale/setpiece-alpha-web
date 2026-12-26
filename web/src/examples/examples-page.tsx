import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useExamples } from "@/api";
import { Skeleton } from "@/components/ui/skeleton";
import { words } from "@/messages/words";
import { accessWord, isOwner } from "./access";
import { CreateDialog } from "./create-dialog";
import { ProblemState } from "./problem-state";
import { PageHeading } from "@/shell/page-heading";

// Examples list (design/screens.md), with Create on every state: rows in the API's order, which is newest
// first (ids are uuidv7), each with Owner or Viewer from its `access` (B5). The filter picks from the rows
// the API answered, so "Shared with me" can miss an older one once the list holds LIMIT rows.
const LIMIT = 50;
const FILTERS = ["all", "shared"] as const;

export function ExamplesPage() {
  const examples = useExamples();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const shared = filter === "shared";
  const rows = shared ? examples.data?.filter((example) => !isOwner(example.access)) : examples.data;
  const empty = !shared ? "examples.empty" : examples.data?.length === LIMIT ? "examples.shared.none-in-50" : "examples.shared.empty";
  return (
    <>
      <PageHeading>{words["examples.heading"]}</PageHeading>
      <CreateDialog />
      <fieldset className="my-2 flex gap-4">
        <legend className="sr-only">{words["examples.filter"]}</legend>
        {FILTERS.map((choice) => (
          <label key={choice} className="flex items-center gap-2 text-sm">
            <input type="radio" name="examples-filter" checked={filter === choice} onChange={() => setFilter(choice)} />
            {words[`examples.filter.${choice}`]}
          </label>
        ))}
      </fieldset>
      {examples.isPending ? (
        <div role="status" aria-label={words["examples.loading"]} className="flex flex-col gap-2">
          <Skeleton className="h-6" />
          <Skeleton className="h-6" />
          <Skeleton className="h-6" />
        </div>
      ) : examples.isError ? (
        <ProblemState error={examples.error} onRetry={() => void examples.refetch()} />
      ) : !rows?.length ? (
        <div>
          <h2 className="font-medium">{words[`${empty}.title`]}</h2>
          <p>{words[`${empty}.body`]}</p>
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-1">
            {rows.map((example) => (
              <li key={example.id}>
                <Link to="/examples/$id" params={{ id: example.id }}>
                  {example.name}
                </Link>{" "}
                <span className="text-sm text-muted-foreground">{accessWord(example.access)}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">{words[shared ? "examples.shared.cap" : "examples.cap"]}</p>
        </>
      )}
    </>
  );
}
