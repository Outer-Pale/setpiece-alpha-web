import { Link } from "@tanstack/react-router";
import { nav } from "@/shell/nav";

// Home (screens.md): a link to Examples, and what the alpha can and cannot do.
// T4-03 (OP-425) supplies the welcome words; until then only site-map labels.
export function Home() {
  return (
    <>
      <h1>Home</h1>
      <ul>
        {nav.map((item) =>
          item.to ? (
            <li key={item.title}>
              <Link to={item.to}>{item.title}</Link>
            </li>
          ) : (
            <li key={item.title}>
              {item.title}: Coming later
            </li>
          ),
        )}
      </ul>
    </>
  );
}
