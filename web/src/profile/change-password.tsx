import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { passwordWords as words } from "@/messages/password-words";
import { navigation } from "@/session/sign-in";

/** What the helper adds to the address when Keycloak's page sends the person back. */
const STATUS = "kc_action_status";

// Change password (design/people-admin.md, My profile, M1 to M7): Keycloak's own
// page asks for the new password, and the helper brings the person back to /me
// with how it ended. The app never sees a password.
export function ChangePassword() {
  const [ended, setEnded] = useState(() => new URLSearchParams(location.search).get(STATUS));
  const [going, setGoing] = useState(false);
  const message = useRef<HTMLDivElement>(null);

  // The message is for this arrival only, so a reload or a bookmark doesn't repeat it.
  useEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has(STATUS)) return;
    message.current?.focus();
    url.searchParams.delete(STATUS);
    history.replaceState(history.state, "", url);
  }, []);

  // Back from Keycloak's page can restore this one as it was left, with the button still busy.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setGoing(false);
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  const change = () => {
    setEnded(null);
    setGoing(true);
    navigation.assign(`/auth/login?${new URLSearchParams({ return_to: "/me", kc_action: "UPDATE_PASSWORD" })}`);
  };

  return (
    <section aria-labelledby="password-heading" className="flex flex-col gap-2">
      <h2 id="password-heading" className="font-medium">
        {words["password.heading"]}
      </h2>
      {ended === "success" && (
        <div ref={message} tabIndex={-1} role="status" className="outline-none">
          {words["password.done"]}
        </div>
      )}
      {ended !== null && ended !== "success" && ended !== "cancelled" && (
        <div ref={message} tabIndex={-1} role="alert" className="flex flex-col gap-1 outline-none">
          <h3 className="font-medium">{words["password.failed.title"]}</h3>
          <p>{words["password.failed.body"]}</p>
        </div>
      )}
      <p>{words["password.body"]}</p>
      <Button className="self-start" variant="outline" disabled={going} onClick={change}>
        {going ? words["password.busy"] : words["password.submit"]}
      </Button>
    </section>
  );
}
