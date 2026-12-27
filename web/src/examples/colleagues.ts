import type { Person, Whole } from "@/api";

// Names for the Share dialog (design/share-by-name.md, "Rules for every state" and "Search and share"): what to
// call someone, and who a typed name finds.

export type Named = {
  id: string;
  /** What the dialog calls them: name, else email, else id. */
  label: string;
  /** The small line under the label that tells two people with one name apart. */
  under?: string | undefined;
  /** What search looks in, folded. */
  name: string;
  email: string;
};

/** The active colleagues by id; undefined until the names have loaded, and when they can't be. */
export type Colleagues = { byId: Map<string, Named>; more: boolean };

/** Case and accents don't matter when searching: "zoe" finds "Zoë". */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function toColleagues({ items, more }: Whole<Person>): Colleagues {
  const count = new Map<string, number>();
  for (const { name } of items) if (name) count.set(name, (count.get(name) ?? 0) + 1);
  const named = items.map(({ id, name, email }): Named => {
    const shared = name !== undefined && count.get(name)! > 1;
    return {
      id,
      label: name ? (shared ? `${name} (${email || id})` : name) : email || id,
      under: name ? email || (shared ? id : undefined) : undefined,
      name: fold(name ?? ""),
      email: fold(email ?? ""),
    };
  });
  return { byId: new Map(named.map((person) => [person.id, person])), more };
}

/** What to call someone, by id when their name isn't known. */
export const labelOf = (colleagues: Colleagues | undefined, id: string): string => colleagues?.byId.get(id)?.label ?? id;

/** Everyone whose name holds each typed word, or whose email starts with what was typed, in order of name. */
export function findColleagues({ byId }: Colleagues, query: string): Named[] {
  const typed = fold(query);
  const parts = typed.split(/\s+/);
  return [...byId.values()]
    .filter(({ name, email }) => parts.every((part) => name.includes(part)) || email.startsWith(typed))
    .sort((a, b) => a.label.localeCompare(b.label));
}
