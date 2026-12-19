import { getRouteApi } from "@tanstack/react-router";
import { ExamplePage } from "@/examples/example-page";

const route = getRouteApi("/shell/examples/$id");

// Example detail (screens.md), T3-05 (OP-434).
export function Example() {
  const { id } = route.useParams();
  return <ExamplePage id={id} />;
}
