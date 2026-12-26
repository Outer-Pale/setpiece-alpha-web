import { useMutationState } from "@tanstack/react-query";
import { signOutKey, useSignOut, type ApiError } from "@/api";
import { messageFor } from "@/messages/catalogue";
import { ContactLine } from "@/messages/contact";
import { clearAllDrafts } from "./drafts";
import { navigation } from "./sign-in";

/** Sign out (AF-03): end the session, forget this tab's drafts, land on /signed-out. */
export const useSignOutAndLeave = () =>
  useSignOut(() => {
    clearAllDrafts();
    navigation.assign("/signed-out");
  });

/**
 * A failed sign-out, from the menu or Profile, shown once in the shell: the
 * catalogue row (`logout-failed` when Keycloak refused, else by status).
 */
export function SignOutError() {
  const errors = useMutationState({ filters: { mutationKey: signOutKey, status: "error" }, select: (m) => m.state.error as ApiError });
  const error = errors.at(-1);
  if (!error) return null;
  const message = messageFor(error);
  return (
    <div role="alert" className="mb-4 flex flex-col gap-1">
      <h2 className="font-medium">{message.title}</h2>
      <p>{message.body}</p>
      <ContactLine message={message} />
    </div>
  );
}
