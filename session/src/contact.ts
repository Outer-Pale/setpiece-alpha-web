/** Text made safe in HTML, inside an element or a double-quoted attribute. */
const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** The operator's contact on the app's page, where the app reads it (web/src/messages/contact.tsx). */
export const contactMeta = (contact: string) => `<meta name="support-contact" content="${escapeHtml(contact)}">`;

/** The contact line of the helper's own pages, or nothing when none is set. Words from design/screens.md, `contact.help`. */
export const contactLine = (contact: string) => (contact === "" ? "" : `<p>Need help? Contact ${escapeHtml(contact)}.</p>`);
