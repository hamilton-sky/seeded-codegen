import { useEffect, useState } from "react";

// Moves within the app without a full page load. Listeners hear the change through "app:navigate" or popstate.
export function navigate(to: string): void {
  if (window.location.pathname + window.location.search !== to) {
    window.history.pushState(null, "", to);
  }
  window.dispatchEvent(new Event("app:navigate"));
}

function readLocation(): string {
  return window.location.pathname + window.location.search;
}

export function useLocation(): string {
  const [location, setLocation] = useState(readLocation);
  useEffect(() => {
    const update = () => setLocation(readLocation());
    window.addEventListener("popstate", update);
    window.addEventListener("app:navigate", update);
    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener("app:navigate", update);
    };
  }, []);
  return location;
}
