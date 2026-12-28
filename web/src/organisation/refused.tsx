import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ApiError } from "@/api";
import { Button } from "@/components/ui/button";
import { ContactLine } from "@/messages/contact";
import { peopleWords } from "@/messages/people-words";
import { words } from "@/messages/words";
import { navigation } from "@/session/sign-in";
import { PageHeading } from "@/shell/page-heading";

export const isForbidden = (error: ApiError | null) => error?.status === 403 && error.code === "forbidden";
export const isTwoStepNeeded = (error: ApiError | null) => error?.status === 403 && error.code === "two-step-needed";

/** What a page of Organisation settings says in place of itself. */
export function InPlace({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // What had the focus went with the page.
  useEffect(() => {
    if (document.activeElement === document.body) box.current?.focus();
  }, []);
  return (
    <div ref={box} tabIndex={-1} role="alert" className="flex flex-col gap-2 outline-none">
      <PageHeading>{title}</PageHeading>
      <p>{body}</p>
      {children}
    </div>
  );
}

/** O2 (design/people-admin.md). */
export function Refused() {
  return (
    <InPlace title={peopleWords["org.refused.title"]} body={peopleWords["org.refused.body"]}>
      <Link to="/examples">{words["action.to-list"]}</Link>
    </InPlace>
  );
}

/** At the end of the address a two-step sign-in comes back to. Going back from Keycloak's page doesn't have it. */
const SIGNED_IN = "#two-step";

/** O3: an admin whose session has no second step. O4 when they have just signed in for it, so the page never sends them itself. */
export function TwoStepNeeded() {
  const [stalled] = useState(() => location.hash === SIGNED_IN);
  const signIn = () => {
    const back = location.pathname + location.search + SIGNED_IN;
    navigation.assign(`/auth/login?${new URLSearchParams({ return_to: back, two_step: "1" })}`);
  };
  const state = stalled ? "two-step.stalled" : "two-step";
  return (
    <InPlace title={peopleWords[`${state}.title`]} body={peopleWords[`${state}.body`]}>
      {stalled && <ContactLine message={{ title: "", body: "", action: "report" }} />}
      <Button className="self-start" onClick={signIn}>
        {peopleWords["two-step.submit"]}
      </Button>
    </InPlace>
  );
}
