// Words for Home, the list and the detail (design/screens.md, "Words for Home,
// the list and the detail"), copied word for word; test/messages.test.ts keeps
// the two equal.
export const words = {
  "home.heading": "Welcome to the Setpiece alpha",
  "home.examples-link": "Go to your examples",
  "home.can.heading": "What you can do",
  "home.can.1": "Create, open, rename and delete examples",
  "home.can.2": "Share an example with a colleague, and take that access away",
  "home.cannot.heading": "Not in the alpha",
  "home.cannot.1": "Floors, Projects and Library are coming later",
  "examples.heading": "Examples",
  "examples.loading": "Loading your examples",
  "examples.empty.title": "No examples yet",
  "examples.empty.body": "Examples you create, or that are shared with you, show here.",
  "examples.cap": "Only your latest 50 examples show.",
  "example.loading": "Loading the example",
  "example.version": "Version {version}",
  "access.owner": "Owner",
  "access.viewer": "Viewer",
  "action.retry": "Try again",
  "action.to-list": "Back to your examples",
  "details.code": "Code: {code}",
  "details.instance": "Reference: {instance}",
  "create.heading": "Create an example",
  "rename.heading": "Rename this example",
  "delete.heading": "Delete this example?",
  "delete.body": "\"{name}\" will be deleted, for you and anyone it is shared with. This can't be undone.",
  "field.name": "Name",
  "field.name.required": "Enter a name.",
  "field.name.too-long": "Use {max} characters or fewer.",
  "action.create": "Create",
  "action.rename": "Rename",
  "action.save": "Save",
  "action.delete": "Delete",
  "action.cancel": "Cancel",
  "action.busy": "Saving",
} as const;

/** Fills `{name}` placeholders. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
}
