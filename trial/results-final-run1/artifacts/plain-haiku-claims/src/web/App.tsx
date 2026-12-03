import type { ReactNode } from "react";
import { Alert } from "@mui/material";
import { motion } from "motion/react";
import { DetailPage, FormPage, ListPage } from "./pages.tsx";
import { byPath, resources } from "./resources.ts";
import { useLocation } from "./router.ts";
import { Shell } from "./ui.tsx";

function NotFound() {
  return (
    <Alert severity="warning" data-testid="app-alert">
      Nothing lives at this address.
    </Alert>
  );
}

/** /ui/<path>, /ui/<path>/new, /ui/<path>/<id>, /ui/<path>/<id>/edit */
export function matchRoute(pathname: string): ReactNode {
  const parts = pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter((p) => p !== "");
  if (parts.length === 0) return <ListPage def={resources[0]} />;
  const def = byPath(parts[0]);
  if (!def) return <NotFound />;
  if (parts.length === 1) return <ListPage def={def} />;
  if (parts.length === 2 && parts[1] === "new") return <FormPage def={def} />;
  if (parts.length === 2) return <DetailPage def={def} id={parts[1]} />;
  if (parts.length === 3 && parts[2] === "edit" && def.canEdit) {
    return <FormPage def={def} id={parts[1]} />;
  }
  return <NotFound />;
}

export function App() {
  const { pathname } = useLocation();
  return (
    <Shell>
      <motion.div
        key={pathname}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
      >
        {matchRoute(pathname)}
      </motion.div>
    </Shell>
  );
}
