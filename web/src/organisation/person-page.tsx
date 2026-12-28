import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { useChangeMember, useMe, useMember, useMembers, useNotAdmin, type Member, type MemberChange } from "@/api";
import { Button } from "@/components/ui/button";
import { labelOf, toColleagues } from "@/examples/colleagues";
import { ProblemState } from "@/examples/problem-state";
import { off, phase } from "@/lib/busy";
import { peopleWords } from "@/messages/people-words";
import { personWords } from "@/messages/person-words";
import { fill } from "@/messages/words";
import { useSignOutAndLeave } from "@/session/sign-out";
import { PageHeading } from "@/shell/page-heading";
import { Notice } from "./notice";
import { Owned, useOwnership } from "./owned";
import { InPlace, isForbidden, isTwoStepNeeded, Refused, TwoStepNeeded } from "./refused";

// One person of the organisation, for its admins (design/people-admin.md, "Person page"; the ids in the comments are its
// states).

/** Where each change's words are. */
const WORDS = {
  "reset-password": "reset",
  "make-admin": "admin.make",
  "remove-admin": "admin.remove",
  deactivate: "deactivate",
  reactivate: "reactivate",
} as const;

export function PersonPage({ id }: { id: string }) {
  const me = useMe().data?.personId;
  const self = id === me;
  const member = useMember(id);
  // For what one person can't say: whether someone has the same name, and whether another admin is left.
  const members = useMembers();
  const signOut = useSignOutAndLeave();
  // Deactivating yourself ends your own session, so it signs out (the design's table of changes).
  const change = useChangeMember((input) => (self && input.change === "deactivate" ? signOut.mutateAsync() : undefined));
  const ownership = useOwnership(id);
  const { owned, transfer } = ownership;
  /** The change being asked about (D5). */
  const [asking, setAsking] = useState<MemberChange | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const stoppedBeingAdmin = self && change.status === "success" && change.input?.change === "remove-admin";
  const errors = [member.error, members.error, change.error, owned.error, transfer.error];
  const refused = stoppedBeingAdmin || errors.some(isForbidden);
  useNotAdmin(refused);
  if (refused) return <Refused />;
  if (errors.some(isTwoStepNeeded)) return <TwoStepNeeded />;

  const back = (
    <Link to="/organisation/people" className="self-start text-sm">
      {personWords["person.back"]}
    </Link>
  );
  if (change.error?.status === 404 || member.error?.status === 404 || member.error?.status === 400)
    return (
      <InPlace title={personWords["person.gone.title"]} body={personWords["person.gone.body"]}>
        {back}
      </InPlace>
    );

  // Without the list the page still works: the service refuses what it couldn't rule out (D8). So the page waits for its
  // first answer only, and reading a failed list again takes nothing away.
  const now = phase(member) === "loaded" && !members.isFetched ? "loading" : phase(member);
  const person = member.data;
  const others = members.data?.items.filter((one) => one.id !== id) ?? [];
  const label = person ? labelOf(toColleagues({ items: [person, ...others], more: false }), id) : id;
  const wholeList = phase(members) === "loaded" && members.data?.more === false;
  const onlyAdmin = wholeList && person?.admin === true && !others.some((one) => one.admin && one.status === "active");
  return (
    <div ref={box} tabIndex={-1} className="flex flex-col gap-4 outline-none">
      {back}
      {person && <PageHeading>{label}</PageHeading>}
      {person && <Outcome person={person} label={label} self={self} change={change} />}
      {/* Always rendered, so a screen reader announces it (OP-444). */}
      <p role="status" className="text-sm empty:hidden">
        {now === "loading" && personWords["person.loading"]}
      </p>
      {now === "failed" && member.error && !change.isPending && !retries(change.error) && (
        <ProblemState
          error={member.error}
          onRetry={() => {
            // The button goes with the message.
            box.current?.focus();
            void member.refetch();
            void members.refetch();
          }}
        />
      )}
      {now === "loaded" && person && (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {person.email && (
              <>
                <dt className="font-medium">{personWords["person.email"]}</dt>
                <dd className="wrap-anywhere">{person.email}</dd>
              </>
            )}
            <dt className="font-medium">{personWords["person.status"]}</dt>
            <dd>{peopleWords[`status.${person.status}`]}</dd>
          </dl>
          {person.admin && <p className="text-sm">{peopleWords["people.admin"]}</p>}
          <Changes
            person={person}
            label={label}
            self={self}
            onlyAdmin={onlyAdmin}
            blocked={transfer.isPending}
            running={change.isPending ? (change.input?.change ?? null) : null}
            asking={asking}
            setAsking={setAsking}
            onChange={(next) => {
              setAsking(null);
              transfer.reset();
              change.mutate({ id, change: next });
            }}
          />
        </>
      )}
      {/* A page that can't load again doesn't take a transfer away. */}
      {person && (now === "loaded" || ownership.open || transfer.status !== "idle") && (
        <Owned ownership={ownership} id={id} label={label} self={self} members={members} blocked={change.isPending} onStart={change.reset} />
      )}
    </div>
  );
}

type Change = ReturnType<typeof useChangeMember>;

/** Refused because the person or the organisation isn't as the page showed (D11), so nothing was done. */
const STALE = new Set(["member-deactivated", "no-email"]);
/** The failures that offer Try again (D9, D10). */
const retries = (error: Change["error"]) => error !== null && error.code !== "last-admin" && !STALE.has(error.code);

/** How the last change ended (D7 to D11), above what the page shows. It takes the focus when the change ends. */
function Outcome({ person, label, self, change }: { person: Member; label: string; self: boolean; change: Change }) {
  const { status, isPending, error, input, retry } = change;
  const box = useRef<HTMLDivElement>(null);
  const wasPending = useRef(isPending);
  useEffect(() => {
    if (wasPending.current && !isPending) box.current?.focus();
    wasPending.current = isPending;
  }, [isPending]);
  const again = () => {
    // The button goes with the message.
    box.current?.focus();
    retry();
  };
  // Your own ends on another page.
  const done = status === "success" && !(self && input?.change === "deactivate") ? input?.change : undefined;
  const values = { person: label, email: person.email ?? "" };
  return (
    <div ref={box} tabIndex={-1} className="outline-none">
      {/* Always rendered, so a screen reader announces it (OP-444). */}
      <div role="status" className="text-sm wrap-anywhere">
        {isPending && <p className="sr-only">{peopleWords["ask.busy"]}</p>}
        {done && <p>{fill(personWords[`${WORDS[done]}.done`], values)}</p>}
        {done === "make-admin" && !person.admin && <p>{personWords["admin.make.later"]}</p>}
      </div>
      {error &&
        (error.code === "last-admin" ? (
          <Notice error={error} title={personWords["last-admin.title"]} body={personWords["last-admin.note"]} />
        ) : STALE.has(error.code) ? (
          <Notice error={error} body={personWords["person.stale"]} />
        ) : error.code === "email-not-sent" ? (
          <Notice error={error} title={peopleWords["email.failed.title"]} body={fill(peopleWords["email.failed.body"], values)} contact onRetry={again} />
        ) : (
          <Notice error={error} title={peopleWords["change.failed.title"]} body={peopleWords["change.failed.body"]} contact onRetry={again} />
        ))}
    </div>
  );
}

/** What can be done to the person as they are now, each after a question in place (D4 to D6). */
function Changes({
  person: { status, admin, email },
  label,
  self,
  onlyAdmin,
  blocked,
  running,
  asking,
  setAsking,
  onChange,
}: {
  person: Member;
  label: string;
  self: boolean;
  onlyAdmin: boolean;
  /** A transfer is in flight. */
  blocked: boolean;
  /** The change in flight, so no other may start. */
  running: MemberChange | null;
  asking: MemberChange | null;
  setAsking: (change: MemberChange | null) => void;
  onChange: (change: MemberChange) => void;
}) {
  const id = useId();
  const busy = blocked || running !== null;
  /** Takes the focus when it shows: the question's Go back, or the button that asked once it is back. Once only. */
  const focusNext = useRef<MemberChange | "keep" | null>(null);
  const takeFocus = (which: MemberChange | "keep") => (button: HTMLButtonElement | null) => {
    if (!button || focusNext.current !== which) return;
    focusNext.current = null;
    button.focus();
  };

  const offers: MemberChange[] = [];
  if (status === "deactivated") offers.push("reactivate");
  else {
    if (!self && email) offers.push("reset-password");
    if (!admin) offers.push("make-admin");
    else if (!onlyAdmin) offers.push("remove-admin");
    if (!onlyAdmin) offers.push("deactivate");
  }
  // A change in flight keeps its question, whatever a reload says meanwhile.
  const question = running ?? (asking && offers.includes(asking) ? asking : null);

  const ask = (change: MemberChange) => {
    const words = WORDS[change];
    const values = { person: label, email: email ?? "" };
    const own = self && (words === "admin.remove" || words === "deactivate") ? words : undefined;
    const body = own
      ? [personWords[`${own}.body.self`]]
      : [
          fill(personWords[`${words}.body`], values),
          ...(change === "reset-password" && admin ? [personWords["reset.body.admin"]] : []),
          ...(change === "deactivate" ? [personWords["deactivate.body.owned"]] : []),
          ...(change === "deactivate" && admin ? [personWords["deactivate.body.admin"]] : []),
        ];
    return (
      <div key={change} role="group" aria-labelledby={id} className="flex max-w-prose flex-col gap-2 rounded-md bg-muted p-3 text-sm">
        <p id={id} className="font-medium wrap-anywhere">
          {own ? personWords[`${own}.ask.self`] : fill(personWords[`${words}.ask`], values)}
        </p>
        {body.map((text) => (
          <p key={text} className="wrap-anywhere">
            {text}
          </p>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            ref={takeFocus("keep")}
            {...off(busy)}
            onClick={() => {
              if (busy) return;
              focusNext.current = change;
              setAsking(null);
            }}
          >
            {peopleWords["ask.keep"]}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={change === "deactivate" || change === "remove-admin" ? "destructive" : "default"}
            aria-busy={running !== null || undefined}
            {...off(busy)}
            onClick={() => !busy && onChange(change)}
          >
            {running !== null ? peopleWords["ask.busy"] : personWords[`${words}.submit`]}
          </Button>
        </div>
      </div>
    );
  };
  return (
    <div className="flex flex-col items-start gap-3 text-sm">
      {status === "active" && !self && !email && <p>{personWords["reset.no-email"]}</p>}
      {status === "active" && onlyAdmin && <p>{personWords["last-admin.note"]}</p>}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {offers
          .filter((change) => change !== question)
          .map((change) => (
            <Button
              key={change}
              type="button"
              size="sm"
              variant="outline"
              ref={takeFocus(change)}
              {...off(busy)}
              onClick={() => {
                if (busy) return;
                focusNext.current = "keep";
                setAsking(change);
              }}
            >
              {personWords[`${WORDS[change]}.open`]}
            </Button>
          ))}
      </div>
      {question && ask(question)}
    </div>
  );
}
