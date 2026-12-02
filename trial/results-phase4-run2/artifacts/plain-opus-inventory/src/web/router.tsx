import { createContext, useContext, useEffect, useState, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from "react";

type RouterValue = { path: string; search: string; navigate: (to: string) => void };

const RouterContext = createContext<RouterValue>({ path: "/", search: "", navigate: () => {} });

const BASE = "/ui";

/** The path inside /ui, always starting with "/". */
function currentPath() {
  let p = window.location.pathname;
  if (p.startsWith(BASE)) p = p.slice(BASE.length);
  if (!p.startsWith("/")) p = "/" + p;
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p;
}

export function Router({ children }: { children: ReactNode }) {
  const [loc, setLoc] = useState({ path: currentPath(), search: window.location.search });

  useEffect(() => {
    const onPop = () => setLoc({ path: currentPath(), search: window.location.search });
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = (to: string) => {
    window.history.pushState(null, "", BASE + to);
    setLoc({ path: currentPath(), search: window.location.search });
    window.scrollTo(0, 0);
  };

  return <RouterContext.Provider value={{ ...loc, navigate }}>{children}</RouterContext.Provider>;
}

export function useRouter() {
  return useContext(RouterContext);
}

/** A link inside the app: a real href, handled by the router. */
export function Link({ to, onClick, ...props }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const { navigate } = useRouter();
  return (
    <a
      {...props}
      href={BASE + to}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(to);
      }}
    />
  );
}
