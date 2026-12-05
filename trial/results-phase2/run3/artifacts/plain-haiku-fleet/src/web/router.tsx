import { useEffect, useState, type MouseEvent } from "react";

// A small router over the History API. Links and buttons navigate in the page, never with a full reload.

export function navigate(to: string): void {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function readLocation(): { pathname: string; search: string } {
  return { pathname: window.location.pathname, search: window.location.search };
}

export function useLocation(): { pathname: string; search: string } {
  const [location, setLocation] = useState(readLocation);
  useEffect(() => {
    const sync = () => setLocation(readLocation());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  return location;
}

/** `href` for the browser, plus an onClick that keeps the navigation in the page. */
export function linkProps(to: string) {
  return {
    href: to,
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      navigate(to);
    },
  };
}

export type Route =
  | { name: "vans" }
  | { name: "vanNew" }
  | { name: "vanDetail"; id: string }
  | { name: "vanEdit"; id: string }
  | { name: "readings" }
  | { name: "readingNew" }
  | { name: "readingDetail"; id: string }
  | { name: "readingEdit"; id: string }
  | { name: "missing" };

export function matchRoute(pathname: string): Route {
  const parts = pathname
    .replace(/^\/ui(?=\/|$)/, "")
    .split("/")
    .filter((part) => part !== "");
  const [head, id, action] = parts;
  if (head === undefined || head === "vans") {
    if (id === undefined) return { name: "vans" };
    if (id === "new") return { name: "vanNew" };
    if (action === undefined) return { name: "vanDetail", id };
    if (action === "edit") return { name: "vanEdit", id };
    return { name: "missing" };
  }
  if (head === "readings") {
    if (id === undefined) return { name: "readings" };
    if (id === "new") return { name: "readingNew" };
    if (action === undefined) return { name: "readingDetail", id };
    if (action === "edit") return { name: "readingEdit", id };
    return { name: "missing" };
  }
  return { name: "missing" };
}
