// Navigation order and labels from design/site-map.md, "Navigation order".
export type NavEntry = { title: string; to: "/examples" } | { title: string; to?: undefined };

export const nav: NavEntry[] = [
  { title: "Examples", to: "/examples" },
  { title: "Floors" },
  { title: "Projects" },
  { title: "Library" },
];
