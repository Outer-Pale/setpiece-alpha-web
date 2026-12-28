import { getRouteApi } from "@tanstack/react-router";
import { PersonPage } from "@/organisation/person-page";

const route = getRouteApi("/shell/organisation/people/$id");

export function Person() {
  const { id } = route.useParams();
  // Keyed, so nothing one person's page remembers shows on the next.
  return <PersonPage key={id} id={id} />;
}
