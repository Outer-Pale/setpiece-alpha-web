import { useEffect, useRef } from "react";
import { fill, words } from "@/messages/words";

// The path whose page heading last rendered. On first load focus stays where
// the browser puts it; after a route change the new page's heading takes it.
let shownPath: string | undefined;

/**
 * A page's h1 (OP-457; WCAG 2.4.2, 2.4.3). Its text names the document, and
 * after a route change it takes focus, so a keyboard or screen-reader user
 * starts on the new page, not at <body> (after Create, after Delete, after any
 * link). A heading that waits on a read takes focus when it appears.
 */
export function PageHeading({ children, className = "text-lg font-medium" }: { children: string; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = fill(words["page.title"], { page: children });
  }, [children]);
  // Checked when the heading mounts or its text changes (going from one
  // example to another keeps it mounted), never on a plain re-render: the
  // router pushes the new URL before it swaps the page, and the outgoing page
  // may re-render in between (Create's list refetch) and must not take focus.
  useEffect(() => {
    const path = window.location.pathname;
    if (shownPath !== undefined && shownPath !== path) ref.current?.focus();
    shownPath = path;
  }, [children]);
  return (
    <h1 ref={ref} tabIndex={-1} className={`${className} outline-none`}>
      {children}
    </h1>
  );
}
