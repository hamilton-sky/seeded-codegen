import type { ReactNode } from "react";
import { BASE, matchRoute, splitLocation, useLocationString } from "./router.tsx";
import { RESOURCES, type ResourceDef } from "./resources.ts";
import { Shell } from "./Shell.tsx";
import { Home } from "./Home.tsx";
import { ListPage } from "./ListPage.tsx";
import { DetailPage } from "./DetailPage.tsx";
import { FormPage } from "./FormPage.tsx";

type Render = (params: Record<string, string>) => ReactNode;

// Order matters: "/x/new" is listed before "/x/:id".
function routesFor(def: ResourceDef): [string, Render][] {
  const out: [string, Render][] = [
    [`/${def.path}`, () => <ListPage def={def} />],
    [`/${def.path}/new`, () => <FormPage def={def} />],
    [`/${def.path}/:id`, (p) => <DetailPage def={def} id={p.id} />],
  ];
  if (def.editable) out.push([`/${def.path}/:id/edit`, (p) => <FormPage def={def} id={p.id} />]);
  return out;
}

const ROUTES: [string, Render][] = [
  ["/", () => <Home />],
  ...routesFor(RESOURCES.volunteers),
  ...routesFor(RESOURCES.shifts),
  ...routesFor(RESOURCES.signups),
];

export function App() {
  const [pathname] = splitLocation(useLocationString());
  const rel = pathname.startsWith(BASE) ? pathname.slice(BASE.length) || "/" : "/";
  let page: ReactNode = <p>Page not found.</p>;
  for (const [pattern, render] of ROUTES) {
    const params = matchRoute(pattern, rel);
    if (params) {
      page = render(params);
      break;
    }
  }
  return <Shell>{page}</Shell>;
}
