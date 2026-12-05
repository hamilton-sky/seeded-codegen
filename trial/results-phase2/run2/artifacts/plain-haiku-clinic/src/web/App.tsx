import { motion } from "motion/react";
import type { ReactNode } from "react";
import { DetailPage, FormPage, ListPage } from "./pages.tsx";
import { Layout } from "./Layout.tsx";
import { Notice } from "./ui.tsx";
import { resourceByPath, type ResourceDef } from "./resources.ts";
import { useLocation } from "./router.ts";

type Route =
  | { kind: "list"; def: ResourceDef }
  | { kind: "new"; def: ResourceDef }
  | { kind: "detail"; def: ResourceDef; id: string }
  | { kind: "edit"; def: ResourceDef; id: string }
  | { kind: "notfound" };

// /ui/ is the first resource's list; /ui/<path>, /<path>/new, /<path>/<id>, /<path>/<id>/edit.
export function parseRoute(pathname: string): Route {
  const parts = pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean);
  const def = resourceByPath(parts[0] ?? "practitioners");
  if (!def) return { kind: "notfound" };
  if (parts.length === 1) return { kind: "list", def };
  if (parts.length === 2 && parts[1] === "new") return { kind: "new", def };
  if (parts.length === 2) return { kind: "detail", def, id: parts[1] };
  if (parts.length === 3 && parts[2] === "edit") return { kind: "edit", def, id: parts[1] };
  return { kind: "notfound" };
}

export function App() {
  const { pathname } = useLocation();
  const route = parseRoute(pathname);

  let page: ReactNode;
  if (route.kind === "notfound") {
    page = <Notice testid="route-alert">Page not found</Notice>;
  } else if (route.kind === "list") {
    page = <ListPage key={route.def.path} def={route.def} />;
  } else if (route.kind === "new") {
    page = <FormPage key={`${route.def.path}-new`} def={route.def} />;
  } else if (route.kind === "detail") {
    page = <DetailPage key={route.id} def={route.def} id={route.id} />;
  } else {
    page = <FormPage key={`${route.id}-edit`} def={route.def} id={route.id} />;
  }

  return (
    <Layout>
      <motion.div
        key={pathname}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: "easeOut" }}
      >
        {page}
      </motion.div>
    </Layout>
  );
}
