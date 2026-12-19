import { Link } from "@tanstack/react-router";
import { words } from "@/messages/words";

// Home (screens.md): a welcome, a link to Examples, and what the alpha can and
// cannot do. Words from screens.md, "Words for Home, the list and the detail".
export function Home() {
  return (
    <>
      <h1 className="text-lg font-medium">{words["home.heading"]}</h1>
      <p>
        <Link to="/examples">{words["home.examples-link"]}</Link>
      </p>
      <h2 className="font-medium">{words["home.can.heading"]}</h2>
      <ul className="list-disc pl-5">
        <li>{words["home.can.1"]}</li>
        <li>{words["home.can.2"]}</li>
      </ul>
      <h2 className="font-medium">{words["home.cannot.heading"]}</h2>
      <ul className="list-disc pl-5">
        <li>{words["home.cannot.1"]}</li>
      </ul>
    </>
  );
}
