import { useEffect, useState, type MouseEvent } from "react";

/** Moves to another page inside the app, without a full page load. */
export function navigate(to: string): void {
  if (window.location.pathname + window.location.search !== to) {
    window.history.pushState({}, "", to);
  }
  window.dispatchEvent(new Event("pf-navigate"));
}

function readLocation(): { pathname: string; search: string } {
  return { pathname: window.location.pathname, search: window.location.search };
}

export function useLocation(): { pathname: string; search: string } {
  const [location, setLocation] = useState(readLocation);

  useEffect(() => {
    const sync = () => setLocation(readLocation());
    window.addEventListener("popstate", sync);
    window.addEventListener("pf-navigate", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("pf-navigate", sync);
    };
  }, []);

  return location;
}

/** Props for a link that the router handles itself (plain clicks only). */
export function navProps(to: string) {
  return {
    href: to,
    onClick: (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigate(to);
    },
  };
}
