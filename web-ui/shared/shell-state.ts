// The Shell's state, shared by every kit: whether the side panel is collapsed to a rail (kept in localStorage
// "codegen-nav-collapsed"), whether the window is a phone, and the modal behaviour of the phone drawer (Escape closes,
// Tab stays inside, focus returns to the menu button). Copied as is beside every kit's adapter
// (src/web/ui/shell-state.ts); the layout rules are web-ui/contract.ts's "Shell" paragraph.
import { useCallback, useEffect, useState, useSyncExternalStore, type RefObject } from "react";

export const NAV_COLLAPSED_KEY = "codegen-nav-collapsed";

/** The one phone breakpoint, in every kit and in every stylesheet: narrower than 768px. */
export const PHONE_QUERY = "(max-width: 767.98px)";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(NAV_COLLAPSED_KEY) === "true";
  } catch {
    return false;
  }
}

/** Whether the side panel is a rail, and a setter that keeps the choice in localStorage. Expanded when nothing is stored. */
export function useNavCollapsed(): [boolean, (collapsed: boolean) => void] {
  const [collapsed, setState] = useState<boolean>(() => (typeof window === "undefined" ? false : readCollapsed()));
  const set = useCallback((next: boolean) => {
    try {
      localStorage.setItem(NAV_COLLAPSED_KEY, String(next));
    } catch {
      // Storage blocked: the choice lasts until the page is left.
    }
    setState(next);
  }, []);
  return [collapsed, set];
}

function subscribePhone(listener: () => void): () => void {
  if (typeof matchMedia !== "function") return () => undefined;
  const query = matchMedia(PHONE_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** Whether the window is narrower than 768px (false on the server). */
export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => typeof matchMedia === "function" && matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

/** Up to two letters standing for a nav item with no icon: "Blog posts" is BP, "Teams" is TE. */
export function navInitial(label: string): string {
  const words = label.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase();
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * While `open`: Escape calls `close`, Tab and Shift+Tab stay inside `drawer`, the page behind (`behind`) is inert and
 * does not scroll, and the first link takes focus. On close, focus goes back to `opener`.
 */
export function useModalDrawer(open: boolean, close: () => void, drawer: RefObject<HTMLElement | null>, behind: RefObject<HTMLElement | null>, opener: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!open) return undefined;
    const root = drawer.current;
    const page = behind.current;
    const button = opener.current;
    const focusable = (): HTMLElement[] => Array.from(root?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (page) page.inert = true;
    const first = root?.querySelector<HTMLElement>("a[aria-current='page']") ?? focusable()[0];
    (first ?? root)?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      const head = items[0];
      const tail = items[items.length - 1];
      if (!head || !tail) {
        event.preventDefault();
        return;
      }
      const active = document.activeElement;
      if (!root?.contains(active)) {
        event.preventDefault();
        head.focus();
      } else if (event.shiftKey && active === head) {
        event.preventDefault();
        tail.focus();
      } else if (!event.shiftKey && active === tail) {
        event.preventDefault();
        head.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (page) page.inert = false;
      button?.focus();
    };
  }, [open, close, drawer, behind, opener]);
}
