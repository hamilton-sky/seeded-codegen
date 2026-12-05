import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from "react";

// A small in-app router: pushState navigation with no full page loads.
function subscribe(callback: () => void): () => void {
  window.addEventListener("popstate", callback);
  window.addEventListener("app-navigate", callback);
  return () => {
    window.removeEventListener("popstate", callback);
    window.removeEventListener("app-navigate", callback);
  };
}

function snapshot(): string {
  return window.location.pathname + window.location.search;
}

// The current path and query, re-rendering when it changes.
export function usePath(): string {
  return useSyncExternalStore(subscribe, snapshot);
}

export function navigate(to: string): void {
  window.history.pushState(null, "", to);
  window.dispatchEvent(new Event("app-navigate"));
}

export function parseHref(href: string): { pathname: string; params: URLSearchParams } {
  const cut = href.indexOf("?");
  return {
    pathname: cut === -1 ? href : href.slice(0, cut),
    params: new URLSearchParams(cut === -1 ? "" : href.slice(cut + 1)),
  };
}

interface LinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
  children: ReactNode;
}

export function Link({ to, children, onClick, ...rest }: LinkProps) {
  function handle(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    navigate(to);
  }
  return (
    <a href={to} onClick={handle} {...rest}>
      {children}
    </a>
  );
}
