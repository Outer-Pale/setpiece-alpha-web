import { Link } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";
import type { ApiError } from "@/api";
import { peopleWords } from "@/messages/people-words";
import { words } from "@/messages/words";
import { PageHeading } from "@/shell/page-heading";

export const isForbidden = (error: ApiError | null) => error?.status === 403 && error.code === "forbidden";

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
