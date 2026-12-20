import { SIGN_IN_MARKER } from "./sign-in";

// Form drafts in sessionStorage, so typed input survives a sign-in round trip
// (AF-02, A8). Written as the person types, so they are already stored when a
// 401 sends the browser away. Keys are `alpha.draft:<form>:<id>`; they hold only
// what the person typed, and the ETag it was typed against (A9 scans storage).
const PREFIX = "alpha.draft:";

export function readDraft<T>(key: string): T | undefined {
  const text = sessionStorage.getItem(PREFIX + key);
  if (text === null) return undefined;
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

export function writeDraft(key: string, value: unknown) {
  sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
}

export function clearDraft(key: string) {
  sessionStorage.removeItem(PREFIX + key);
}

/** On sign-out, so the next person at this tab does not see the last one's typing. */
export function clearAllDrafts() {
  for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  sessionStorage.removeItem(SIGN_IN_MARKER);
}
