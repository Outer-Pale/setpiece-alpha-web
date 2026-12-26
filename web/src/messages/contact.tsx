import { catalogue, type Message } from "./catalogue";
import { fill, words } from "./words";

// Rows that show the contact although their action isn't retry, report or
// sign-out (design/message-catalogue.md, "How to read it", Contact line).
const ALSO = ["sign-in-stalled", "sign-in-failed", "logout-failed", "deadline-exceeded"].map((key) => catalogue[key]);

/**
 * Who to ask for help, under the body of a catalogue row that offers it. The
 * helper puts the operator's contact in the page (session/src/static.ts); with
 * none set, nothing shows.
 */
export function ContactLine({ message }: { message: Message }) {
  const contact = document.querySelector<HTMLMetaElement>('meta[name="support-contact"]')?.content;
  if (!contact) return null;
  if (!["retry", "report", "sign-out"].includes(message.action) && !ALSO.includes(message)) return null;
  return <p className="wrap-anywhere">{fill(words["contact.help"], { contact })}</p>;
}
