import { Link } from "@tanstack/react-router";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useCancelInvite, useInvites, useMe, useMembers, useNotAdmin, useResendInvite, type Invite } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { findColleagues, toColleagues, type Named } from "@/examples/colleagues";
import { off, phase } from "@/lib/busy";
import { peopleWords } from "@/messages/people-words";
import { fill } from "@/messages/words";
import { PageHeading } from "@/shell/page-heading";
import { InviteDialog, InviteSent, useInvite } from "./invite-dialog";
import { Notice } from "./notice";
import { isForbidden, isTwoStepNeeded, Refused, TwoStepNeeded } from "./refused";

// Organisation settings, People (design/people-admin.md; the ids in the comments are its states): everyone in the
// organisation and everyone invited, for its admins. Each admin route checks for itself; this page only shows the answer.

/** Who a change to an invite was about. The list may have lost them by the time it ends. */
type About = { change: "resend" | "cancel"; id: string; label: string; email: string };

export function PeoplePage() {
  const people = useMembers();
  const invites = useInvites();
  const invite = useInvite();
  const resend = useResendInvite();
  const cancel = useCancelInvite();
  const [about, setAbout] = useState<About | null>(null);

  // O2, from the list or from a change made after the person stopped being an admin.
  const errors = [people.error, invites.error, invite.send.error, resend.error, cancel.error];
  const refused = errors.some(isForbidden);
  useNotAdmin(refused);
  if (refused) return <Refused />;
  if (errors.some(isTwoStepNeeded)) return <TwoStepNeeded />;

  const busy = invite.send.isPending || resend.isPending || cancel.isPending;
  /** One message at a time: starting a change clears the others'. */
  const clear = () => {
    setAbout(null);
    invite.send.reset();
    resend.reset();
    cancel.reset();
  };
  return (
    <div className="flex flex-col gap-4">
      <PageHeading>{peopleWords["org.heading"]}</PageHeading>
      <h2 className="font-medium">{peopleWords["people.heading"]}</h2>
      <InviteDialog invite={invite} busy={busy} onStart={clear} />
      <div>
        {/* It went after the dialog was closed. Always rendered, so a screen reader announces it (OP-444). */}
        <div role="status">{!invite.open && <InviteSent send={invite.send} />}</div>
        <InviteChange about={about} change={about?.change === "cancel" ? cancel : resend} />
      </div>
      <People
        people={people}
        invites={invites}
        busy={busy}
        changing={resend.isPending || cancel.isPending ? about : null}
        onChange={(next) => {
          if (busy) return;
          clear();
          setAbout(next);
          (next.change === "resend" ? resend : cancel).mutate({ id: next.id });
        }}
      />
    </div>
  );
}

/** How the last send again or cancel ended (P8 to P11), above the list. It takes the focus when it ends. */
function InviteChange({ about, change }: { about: About | null; change: ReturnType<typeof useResendInvite> }) {
  const { status, isPending, error, retry } = change;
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
  return (
    <div ref={box} tabIndex={-1} className="outline-none">
      {isPending && (
        // The row that would say so may be gone from the list, or filtered out by a search.
        <p role="status" className="sr-only">
          {peopleWords["ask.busy"]}
        </p>
      )}
      {about && status === "success" && (
        <p role="status" className="text-sm wrap-anywhere">
          {about.change === "resend"
            ? fill(peopleWords["resend.done"], { email: about.email })
            : fill(peopleWords["cancel.done"], { person: about.label })}
        </p>
      )}
      {about &&
        error &&
        (error.status === 404 ? (
          <Notice error={error} title={fill(peopleWords["invite.gone.title"], { person: about.label })} body={peopleWords["invite.gone.body"]} />
        ) : error.code === "email-not-sent" ? (
          <Notice
            error={error}
            title={peopleWords["email.failed.title"]}
            body={`${fill(peopleWords["email.failed.body"], { email: about.email })} ${peopleWords["email.failed.resend"]}`}
            contact
            onRetry={again}
          />
        ) : (
          <Notice error={error} title={peopleWords["change.failed.title"]} body={peopleWords["change.failed.body"]} contact onRetry={again} />
        ))}
    </div>
  );
}

/** P1 to P7: the list, and the search in it. */
function People({
  people,
  invites,
  busy,
  changing,
  onChange,
}: {
  people: ReturnType<typeof useMembers>;
  invites: ReturnType<typeof useInvites>;
  /** A change is in flight, so no other may start. */
  busy: boolean;
  changing: About | null;
  onChange: (about: About) => void;
}) {
  const me = useMe().data?.personId;
  const [text, setText] = useState("");
  /** The invite whose cancelling is being asked about (P7). */
  const [asking, setAsking] = useState<string | null>(null);
  /** The invite whose question, or whose Cancel button after Go back, takes the focus: once, not each time the list shows. */
  const focusNext = useRef<string | null>(null);
  const takeFocus = (button: HTMLButtonElement | null, id: string) => {
    if (!button || focusNext.current !== id) return;
    focusNext.current = null;
    button.focus();
  };
  const search = useRef<HTMLInputElement>(null);
  const ids = useId();

  const phases = [phase(people), phase(invites)];
  // A list cut short is not the whole organisation, so it is not shown as one.
  const failed = phases.includes("failed") || people.data?.more || invites.data?.more;
  const loaded = !failed && !phases.includes("loading");
  const everyone = useMemo(
    () => toColleagues({ items: [...(people.data?.items ?? []), ...(invites.data?.items ?? [])], more: false }),
    [people.data, invites.data],
  );
  const invited = useMemo(() => new Map(invites.data?.items.map((invite) => [invite.id, invite])), [invites.data]);
  const members = useMemo(() => new Map(people.data?.items.map((member) => [member.id, member])), [people.data]);
  const query = text.trim();
  const deactivated = ({ id }: Named) => members.get(id)?.status === "deactivated";
  // Nothing typed finds everyone. In order of name, but deactivated people last.
  const found = loaded ? findColleagues(everyone, query).sort((a, b) => Number(deactivated(a)) - Number(deactivated(b))) : [];

  return (
    <section aria-label={peopleWords["people.heading"]} className="flex flex-col gap-3">
      <div className="flex max-w-sm flex-col gap-2">
        <label htmlFor={`${ids}-search`} className="text-sm font-medium">
          {peopleWords["people.search"]}
        </label>
        <Input ref={search} id={`${ids}-search`} autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} />
      </div>
      {/* Always rendered, so a screen reader announces what appears in it (OP-444). */}
      <div role="status" className="text-sm">
        {!loaded && !failed && peopleWords["people.loading"]}
        {loaded && query && found.length > 0 && (
          <span className="sr-only">
            {found.length === 1 ? peopleWords["people.results.one"] : fill(peopleWords["people.results.many"], { count: found.length })}
          </span>
        )}
        {loaded && query && found.length === 0 && (
          <>
            <p className="font-medium wrap-anywhere">{fill(peopleWords["people.nobody.title"], { query })}</p>
            <p>{peopleWords["people.nobody.body"]}</p>
          </>
        )}
      </div>
      {failed && (
        <Notice
          error={people.error ?? invites.error}
          title={peopleWords["people.failed.title"]}
          body={peopleWords["people.failed.body"]}
          onRetry={() => {
            if (!people.data || people.isError || people.data.more) void people.refetch();
            if (!invites.data || invites.isError || invites.data.more) void invites.refetch();
            // The button goes with the message.
            search.current?.focus();
          }}
        />
      )}
      {found.length > 0 && (
        <ul className="flex flex-col divide-y">
          {found.map((person) => {
            const invite = invited.get(person.id);
            const member = members.get(person.id);
            const name = person.id === me ? fill(peopleWords["people.you"], { person: person.label }) : person.label;
            return (
              <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex min-w-0 flex-col wrap-anywhere">
                  <span className="text-sm font-medium">
                    {member ? (
                      <Link to="/organisation/people/$id" params={{ id: person.id }} className="underline underline-offset-4">
                        {name}
                      </Link>
                    ) : (
                      name
                    )}
                  </span>
                  {person.under && <span className="text-sm text-muted-foreground">{person.under}</span>}
                </span>
                {invite ? (
                  <InviteActions
                    person={person}
                    invite={invite}
                    busy={busy}
                    changing={changing?.id === invite.id ? changing.change : null}
                    asking={asking === invite.id}
                    setAsking={(ask) => {
                      focusNext.current = invite.id;
                      setAsking(ask ? invite.id : null);
                    }}
                    takeFocus={(button) => takeFocus(button, invite.id)}
                    onChange={(change) => {
                      setAsking(null);
                      onChange({ change, id: invite.id, label: person.label, email: invite.email });
                    }}
                  />
                ) : (
                  <span className="flex gap-3">
                    {member?.admin && <Status>{peopleWords["people.admin"]}</Status>}
                    <Status>{peopleWords[`status.${member?.status ?? "active"}`]}</Status>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {loaded && !query && everyone.byId.size === 1 && me !== undefined && everyone.byId.has(me) && <p>{peopleWords["people.none"]}</p>}
    </section>
  );
}

function Status({ children }: { children: string }) {
  return <span className="shrink-0 text-sm text-muted-foreground">{children}</span>;
}

/** What can be done with an invite, in its row: send it again, or cancel it after a question (P7). */
function InviteActions({
  person: { label },
  invite,
  busy,
  changing,
  asking,
  setAsking,
  takeFocus,
  onChange,
}: {
  person: Named;
  invite: Invite;
  busy: boolean;
  /** The change to this invite in flight. */
  changing: About["change"] | null;
  asking: boolean;
  setAsking: (ask: boolean) => void;
  takeFocus: (button: HTMLButtonElement | null) => void;
  onChange: (change: About["change"]) => void;
}) {
  const id = useId();
  const status = <Status>{peopleWords[invite.status === "expired" ? "status.expired" : "status.invited"]}</Status>;
  if (asking || changing === "cancel")
    return (
      <>
        {status}
        <div role="group" aria-labelledby={id} className="flex w-full flex-col gap-2 rounded-md bg-muted p-3 text-sm">
          <p id={id} className="font-medium wrap-anywhere">
            {fill(peopleWords["cancel.ask"], { person: label })}
          </p>
          <p>{peopleWords["cancel.body"]}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" ref={takeFocus} {...off(busy)} onClick={() => !busy && setAsking(false)}>
              {peopleWords["ask.keep"]}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              aria-busy={changing === "cancel" || undefined}
              {...off(busy)}
              onClick={() => !busy && onChange("cancel")}
            >
              {changing === "cancel" ? peopleWords["ask.busy"] : peopleWords["cancel.submit"]}
            </Button>
          </div>
        </div>
      </>
    );
  return (
    <span className="flex flex-wrap items-center gap-3">
      {status}
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={changing ? undefined : fill(peopleWords["resend.label"], { person: label })}
        aria-busy={changing === "resend" || undefined}
        {...off(busy)}
        onClick={() => !busy && onChange("resend")}
      >
        {changing === "resend" ? peopleWords["ask.busy"] : peopleWords["resend.submit"]}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        ref={takeFocus}
        aria-label={fill(peopleWords["cancel.label"], { person: label })}
        {...off(busy)}
        onClick={() => !busy && setAsking(true)}
      >
        {peopleWords["cancel.open"]}
      </Button>
    </span>
  );
}
