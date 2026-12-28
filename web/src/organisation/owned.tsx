import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  refusesNewOwner,
  useMe,
  type useMembers,
  useOwned,
  useTransfer,
  type ApiError,
  type OwnedItem,
  type TransferItem,
  type TransferRound,
} from "@/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { labelOf, toColleagues } from "@/examples/colleagues";
import { NOBODY, PersonSearch } from "@/examples/person-search";
import { DetailsLine } from "@/examples/problem-state";
import { off, phase } from "@/lib/busy";
import { ContactLine } from "@/messages/contact";
import { peopleWords } from "@/messages/people-words";
import { shareWords } from "@/messages/share-words";
import { transferWords } from "@/messages/transfer-words";
import { fill } from "@/messages/words";
import { Notice } from "./notice";
import { isForbidden } from "./refused";

// What one person owns, and transferring it (design/people-admin.md, "What they own" and "Transfer"; the ids in the
// comments are its states).

const TYPE = { example: "own.type.example" } as const;

const having = (round: TransferRound | undefined, ...outcomes: TransferItem["outcome"][]) =>
  round?.items.filter((item) => outcomes.includes(item.outcome)) ?? [];
/** T11, T12: what the service said about the new owner. */
const refusalOf = (round: TransferRound | undefined) => round?.items.find((item) => refusesNewOwner(item.error))?.error;

/** The section's state, held by the page: a transfer goes on when the dialog closes, and turns the page's other buttons off. */
export function useOwnership(id: string) {
  const owned = useOwned(id);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState(false);
  /** What the dialog was opened for. A reload doesn't change it. */
  const [items, setItems] = useState<OwnedItem[]>([]);
  const [field, setField] = useState(NOBODY);
  const transfer = useTransfer((round) => {
    if (refusalOf(round)) setField(NOBODY);
  });
  return { owned, ticked, setTicked, open, setOpen, items, setItems, field, setField, transfer };
}
export type Ownership = ReturnType<typeof useOwnership>;

type Props = {
  ownership: Ownership;
  id: string;
  label: string;
  self: boolean;
  /** The page's own read of everyone, so that this section doesn't start another. */
  members: ReturnType<typeof useMembers>;
  /** Clears the message of a change to the person: one at a time. */
  onStart: () => void;
};

export function Owned({ blocked, ...props }: Props & { /** A change to the person is in flight. */ blocked: boolean }) {
  const { ownership, label, self } = props;
  const { owned, ticked, setTicked, open, setOpen, setItems, setField, transfer } = ownership;
  const ids = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [none, setNone] = useState(false);
  const is = phase(owned);
  const list = is === "loaded" ? (owned.data ?? []) : [];
  // Something that has left the list can't be ticked.
  const chosen = list.filter((item) => ticked.has(item.id));

  const tick = (next: Iterable<string>) => {
    setTicked(new Set(next));
    setNone(false);
  };
  const openDialog = () => {
    if (blocked) return;
    // A transfer in flight shows as busy.
    if (!transfer.isPending) {
      if (chosen.length === 0) return setNone(true);
      transfer.reset();
      setItems(chosen);
      setField(NOBODY);
    }
    setOpen(true);
  };

  // A transfer that ends, or the list read again after one, can take what had the focus with it.
  const { isPending } = transfer;
  const shown = list.length > 0;
  const was = useRef({ isPending, shown });
  useEffect(() => {
    const took = (was.current.isPending && !isPending) || (was.current.shown && !shown);
    if (took && transfer.status !== "idle" && !open && document.activeElement === document.body) heading.current?.focus();
    was.current = { isPending, shown };
  }, [isPending, shown, open, transfer.status]);

  return (
    <section aria-labelledby={`${ids}-heading`} className="flex flex-col items-start gap-3 border-t pt-4 text-sm">
      <h2 ref={heading} id={`${ids}-heading`} tabIndex={-1} className="text-base font-medium outline-none">
        {transferWords[self ? "own.heading.self" : "own.heading"]}
      </h2>
      {/* Closed while it was in flight: what became of it must not go unseen. */}
      {!open && (
        <Result
          {...props}
          onRetry={() => {
            // The button goes with the message.
            heading.current?.focus();
            transfer.again();
          }}
        />
      )}
      {/* Always rendered, so a screen reader announces it (OP-444). */}
      <p role="status" className="empty:hidden">
        {is === "loading" && transferWords["own.loading"]}
        {is === "loaded" && list.length === 0 && transferWords[self ? "own.none.self" : "own.none"]}
      </p>
      {is === "failed" && (
        <Notice
          error={owned.error}
          title={transferWords["own.failed.title"]}
          body={transferWords["own.failed.body"]}
          onRetry={() => {
            heading.current?.focus();
            void owned.refetch();
          }}
        />
      )}
      {list.length > 0 && (
        <>
          <p className="max-w-prose">{transferWords[self ? "own.note.self" : "own.note"]}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={chosen.length === list.length}
                onChange={(event) => tick(event.target.checked ? list.map((item) => item.id) : [])}
              />
              {transferWords["own.all"]}
            </label>
            <Button ref={opener} type="button" size="sm" variant="outline" aria-describedby={`${ids}-none`} {...off(blocked)} onClick={openDialog}>
              {transferWords["transfer.open"]}
            </Button>
            {/* Always rendered and never hidden, so a screen reader announces it when it appears (OP-444). */}
            <p id={`${ids}-none`} aria-live="polite" className="text-destructive">
              {none && transferWords["own.choose"]}
            </p>
          </div>
          <ul aria-labelledby={`${ids}-heading`} className="flex w-full flex-col divide-y">
            {list.map((item) => (
              <li key={item.id}>
                <label className="flex items-center gap-2 py-2">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-primary"
                    checked={ticked.has(item.id)}
                    onChange={(event) =>
                      tick(event.target.checked ? [...chosen.map((one) => one.id), item.id] : chosen.map((one) => one.id).filter((one) => one !== item.id))
                    }
                  />
                  <span className="min-w-0 font-medium wrap-anywhere">{item.name}</span>
                  <span className="ms-auto shrink-0 text-muted-foreground">{transferWords[TYPE[item.type]]}</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!transfer.isPending) transfer.reset();
        }}
      >
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (opener.current ?? heading.current)?.focus();
          }}
        >
          <TransferForm {...props} label={label} />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {transferWords["transfer.close"]}
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** Everyone the page's list names, deactivated people too, so that two people with one name are always told apart. */
function useNames({ data }: Props["members"]) {
  // A list that can't be read again still says who is who.
  return useMemo(() => data && toColleagues(data), [data]);
}

function TransferForm(props: Props) {
  const { ownership, id, label, self, members, onStart } = props;
  const { items, field, setField, transfer } = ownership;
  const { round, sent, isPending } = transfer;
  const me = useMe().data?.personId;
  const colleagues = useNames(members);
  const active = useMemo(() => {
    if (!colleagues || members.isError) return undefined;
    const ids = new Set(members.data?.items.filter((one) => one.status === "active").map((one) => one.id));
    return { ...colleagues, byId: new Map([...colleagues.byId].filter(([one]) => ids.has(one))) };
  }, [colleagues, members.data, members.isError]);
  const [unchosen, setUnchosen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const message = useRef<HTMLDivElement>(null);

  // A transfer that ends moves the focus to what it says.
  const wasPending = useRef(isPending);
  useEffect(() => {
    if (wasPending.current && !isPending) message.current?.focus();
    wasPending.current = isPending;
  }, [isPending]);

  const left = having(round, "left");
  // While an item has no answer the new owner can't change; with nothing left there is nobody to choose.
  const choosing = !round || (left.length > 0 && having(round, "unknown").length === 0);
  /** The last round was for who is in the field, so its button sends what is left. */
  const same = round !== undefined && field.chosen === round.to;
  const start = () => {
    onStart();
    if (field.chosen !== null) transfer.start(id, field.chosen, round ? left : items);
  };
  const again = () => {
    // The button goes with the message.
    message.current?.focus();
    onStart();
    transfer.again();
  };
  // Before another new owner is asked for, only what is left.
  const count = round && choosing && !same ? left.length : ((sent ?? round)?.items.length ?? items.length);
  return (
    <>
      <DialogHeader>
        <DialogTitle className="wrap-anywhere">
          {fill(transferWords[count === 1 ? "transfer.heading.one" : "transfer.heading.many"], { person: label, count })}
        </DialogTitle>
      </DialogHeader>
      <div ref={message} tabIndex={-1} className="outline-none">
        {(!choosing || same || (field.chosen === null && refusalOf(round)) || isPending || transfer.error) && <Result {...props} onRetry={again} />}
      </div>
      {choosing && (
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (isPending) return;
            setUnchosen(field.chosen === null);
            if (same) again();
            else start();
          }}
        >
          <PersonSearch
            label={transferWords["transfer.search"]}
            field={field}
            setField={setField}
            nameOf={(user) => labelOf(colleagues, user)}
            input={input}
            colleagues={active}
            loading={phase(members) === "loading"}
            refuse={(user) => (user === id ? transferWords["transfer.results.owner"] : user === me ? transferWords["transfer.results.you"] : undefined)}
            unchosen={unchosen}
            setUnchosen={setUnchosen}
            readOnly={isPending}
          />
          {phase(members) === "failed" && (
            <Notice
              error={members.error}
              title={shareWords["share.names-failed.title"]}
              body={transferWords["transfer.names-failed.body"]}
              onRetry={() => {
                void members.refetch();
                input.current?.focus();
              }}
            />
          )}
          {field.chosen !== null && !same && (
            <p className="text-sm wrap-anywhere">
              {fill(transferWords[self ? "transfer.body.self" : "transfer.body"], { new: labelOf(colleagues, field.chosen), person: label })}
            </p>
          )}
          {!same && (
            <div>
              <Button type="submit" aria-busy={isPending || undefined} {...off(isPending)}>
                {isPending ? transferWords["transfer.busy"] : transferWords["transfer.submit"]}
              </Button>
            </div>
          )}
        </form>
      )}
    </>
  );
}

const CONTACT = { title: "", body: "", action: "report" } as const;

/** How the last transfer went (T6 to T12), in the dialog, or in the section once the dialog is closed. */
function Result({ ownership: { transfer, open }, label, self, members, onRetry }: Props & { onRetry: () => void }) {
  const { round, isPending, error } = transfer;
  const colleagues = useNames(members);
  const values = { person: label, new: labelOf(colleagues, round?.to ?? ""), done: having(round, "moved").length, count: round?.items.length ?? 0 };
  const say = (key: keyof typeof transferWords) => fill(transferWords[key], values);
  const unknown = having(round, "unknown");
  const left = having(round, "left");
  const gone = having(round, "gone");
  const refusal = refusalOf(round);
  const worked = unknown.length === 0 && left.length === 0 && values.done > 0;
  const failure = [...unknown, ...left, ...gone].find((item) => item.error)?.error;

  const retry = (word: string) => (
    <Button type="button" size="sm" variant="outline" className="self-start" onClick={onRetry}>
      {word}
    </Button>
  );
  return (
    <div className="flex flex-col gap-2 text-sm">
      {/* Always rendered, so a screen reader announces it (OP-444). */}
      <div role="status" className="flex flex-col gap-2 wrap-anywhere empty:hidden">
        {/* The dialog's button says so too. */}
        {isPending && <p className={open ? "sr-only" : undefined}>{transferWords["transfer.busy"]}</p>}
        {worked && (
          <>
            <p className="font-medium">{say(values.done === 1 ? "transfer.done.one" : "transfer.done.many")}</p>
            <p>{transferWords["transfer.tell"]}</p>
            <Names title={transferWords["transfer.gone"]} items={gone} />
          </>
        )}
      </div>
      {error && !isForbidden(error) && (
        <Notice error={error} title={peopleWords["change.failed.title"]} body={peopleWords["change.failed.body"]} contact onRetry={onRetry} />
      )}
      {round && !worked && (
        <div role="alert" className="flex flex-col gap-2 wrap-anywhere">
          {unknown.length > 0 ? (
            <>
              <p className="font-medium">{transferWords["transfer.unsure.title"]}</p>
              <Names title={say("transfer.unsure.body")} items={unknown} />
              {retry(peopleWords["ask.retry"])}
            </>
          ) : (
            <>
              {(values.done > 0 || !refusal) && <p className="font-medium">{say(values.done > 0 ? "transfer.partial.title" : "transfer.failed.title")}</p>}
              {(values.done > 0 || !refusal) && left.length > 0 && (
                <>
                  <Names title={transferWords["transfer.left"]} items={left} />
                  <p>{say(self ? "transfer.left.note.self" : "transfer.left.note")}</p>
                </>
              )}
              {refusal && <Refusal error={refusal} say={say} />}
              <Names title={transferWords["transfer.gone"]} items={gone} />
              {values.done === 0 && left.length > 0 && !refusal && <ContactLine message={CONTACT} />}
              {left.length > 0 && !refusal && retry(transferWords["transfer.retry"])}
            </>
          )}
          {failure && <DetailsLine error={failure} />}
        </div>
      )}
    </div>
  );
}

/** T11 and T12: someone else has to be chosen. */
function Refusal({ error, say }: { error: ApiError; say: (key: keyof typeof transferWords) => string }) {
  const words = error.code === "new-owner-is-you" ? "transfer.self" : "transfer.refused";
  return (
    <>
      <p className="font-medium">{say(`${words}.title`)}</p>
      <p>{say(`${words}.body`)}</p>
    </>
  );
}

function Names({ title, items }: { title: string; items: TransferItem[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p>{title}</p>
      <ul className="list-disc ps-5">
        {items.map((item) => (
          <li key={item.id}>{item.name}</li>
        ))}
      </ul>
    </div>
  );
}
