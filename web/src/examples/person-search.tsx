import { useId, type ReactNode, type RefObject } from "react";
import { Input } from "@/components/ui/input";
import { shareWords } from "@/messages/share-words";
import { fill } from "@/messages/words";
import { findColleagues, type Colleagues } from "./colleagues";

// Finding one person by name (design/share-by-name.md, N1 to N6, N8 and N9), for the Share and Transfer dialogs.

/** The search field: what was typed, or the person chosen, whose name it then shows. */
export type Field = { text: string; chosen: string | null };
export const NOBODY: Field = { text: "", chosen: null };

/** Rows shown for one search; more matches than this ask for more of the name (N4). */
const MAX_RESULTS = 6;

export function PersonSearch({
  label,
  field,
  setField,
  nameOf,
  input,
  colleagues,
  loading,
  refuse,
  unchosen,
  setUnchosen,
  readOnly,
  children,
}: {
  label: string;
  field: Field;
  setField: (field: Field) => void;
  /** What to call the person chosen, who may no longer be among those who can be found. */
  nameOf: (user: string) => string;
  input: RefObject<HTMLInputElement | null>;
  /** Who can be found; undefined until the names have loaded, and when they can't be. */
  colleagues: Colleagues | undefined;
  loading: boolean;
  /** Why someone found can't be chosen (N6). */
  refuse: (user: string) => string | undefined;
  /** N9. */
  unchosen: boolean;
  setUnchosen: (unchosen: boolean) => void;
  readOnly?: boolean;
  /** The button beside the field. */
  children?: ReactNode;
}) {
  const ids = useId();
  const query = field.chosen === null ? field.text.trim() : "";
  const found = colleagues && query ? findColleagues(colleagues, query) : [];
  return (
    <>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${ids}-search`} className="text-sm font-medium">
          {label}
        </label>
        <div className="flex gap-2">
          <Input
            ref={input}
            id={`${ids}-search`}
            autoComplete="off"
            value={field.chosen === null ? field.text : nameOf(field.chosen)}
            readOnly={readOnly}
            aria-invalid={unchosen || undefined}
            aria-describedby={`${ids}-hint ${ids}-error`}
            onChange={(event) => {
              setField({ text: event.target.value, chosen: null });
              setUnchosen(false);
            }}
          />
          {children}
        </div>
        <p id={`${ids}-hint`} className="text-sm text-muted-foreground">
          {shareWords["share.search.hint"]}
        </p>
        {/* Always rendered and never hidden, so a screen reader announces it when it appears (OP-444). */}
        <p id={`${ids}-error`} aria-live="polite" className="text-sm text-destructive">
          {unchosen ? shareWords["share.choose"] : null}
        </p>
      </div>

      <div role="status" className="text-sm">
        {query && loading && shareWords["share.search.loading"]}
        {found.length > 0 && (
          <span className="sr-only">
            {found.length === 1 ? shareWords["share.results.one"] : fill(shareWords["share.results.many"], { count: found.length })}
          </span>
        )}
        {query && colleagues && found.length === 0 && (
          // With the names cut short, not finding someone doesn't mean they aren't there.
          colleagues.more ? (
            shareWords["share.results.more"]
          ) : (
            <>
              <p className="font-medium">{fill(shareWords["share.none.title"], { query })}</p>
              <p>{shareWords["share.none.body"]}</p>
            </>
          )
        )}
      </div>
      {found.length > 0 && (
        <ul className="flex flex-col rounded-md border">
          {found.slice(0, MAX_RESULTS).map((person) => {
            const why = refuse(person.id);
            return (
              <li key={person.id} className="border-b last:border-b-0">
                {why !== undefined ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-2">
                    <Name label={person.label} under={person.under} />
                    <span className="shrink-0 text-sm text-muted-foreground">{why}</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="w-full px-3 py-2 text-start outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    onClick={() => {
                      setField({ text: "", chosen: person.id });
                      setUnchosen(false);
                      input.current?.focus();
                    }}
                  >
                    <Name label={person.label} under={person.under} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {found.length > MAX_RESULTS && <p className="text-sm">{shareWords["share.results.more"]}</p>}
    </>
  );
}

export function Name({ label, under }: { label: string; under?: string | undefined }) {
  return (
    <span className="flex min-w-0 flex-col wrap-anywhere">
      <span className="text-sm font-medium">{label}</span>
      {under && <span className="text-sm text-muted-foreground">{under}</span>}
    </span>
  );
}
