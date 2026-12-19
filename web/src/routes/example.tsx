import { getRouteApi } from "@tanstack/react-router";

const route = getRouteApi("/shell/examples/$id");

// Example detail (screens.md); built in T3-05 (OP-434). Reading the typed
// param here proves the route's param typing under tsc.
export function Example() {
  const { id } = route.useParams();
  return <h1 data-id={id}>Example detail</h1>;
}
