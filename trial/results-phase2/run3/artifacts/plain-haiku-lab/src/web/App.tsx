import type { ReactNode } from "react";
import { HandlingDetail, HandlingForm, HandlingsList } from "./handlings";
import { useLocationUrl, Link } from "./router";
import { SampleDetail, SampleEdit, SampleForm, SamplesList } from "./samples";
import { AlertBox } from "./shared";

/** Picks the page for a URL under /ui/. */
function pageFor(pathname: string): ReactNode {
  const [head, id, action] = pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter((part) => part !== "");

  if (head === undefined || head === "samples") {
    if (id === undefined) return <SamplesList />;
    if (id === "new") return <SampleForm />;
    if (action === "edit") return <SampleEdit id={id} />;
    if (action === undefined) return <SampleDetail id={id} />;
  }
  if (head === "handlings") {
    if (id === undefined) return <HandlingsList />;
    if (id === "new") return <HandlingForm />;
    if (action === undefined) return <HandlingDetail id={id} />;
  }
  return <AlertBox testId="app-alert" error={new Error("Page not found")} />;
}

export function App() {
  const url = useLocationUrl();
  return (
    <>
      <header className="app-header">
        <strong>Sample register</strong>
        <nav>
          <Link data-testid="nav-samples" to="/ui/samples">
            Samples
          </Link>{" "}
          <Link data-testid="nav-handlings" to="/ui/handlings">
            Handlings
          </Link>
        </nav>
      </header>
      <main className="app-main">{pageFor(url.pathname)}</main>
    </>
  );
}
