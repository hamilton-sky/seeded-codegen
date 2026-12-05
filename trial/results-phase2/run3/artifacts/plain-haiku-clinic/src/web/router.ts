import { useEffect, useState } from 'react';

// Moves to a path inside the app without a full page load.
export function navigate(to: string): void {
  window.history.pushState(null, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function useLocation(): { pathname: string; search: string } {
  const [href, setHref] = useState(() => window.location.href);

  useEffect(() => {
    const onChange = () => setHref(window.location.href);
    window.addEventListener('popstate', onChange);
    return () => window.removeEventListener('popstate', onChange);
  }, []);

  const url = new URL(href);
  return { pathname: url.pathname, search: url.search };
}

interface ClickLike {
  preventDefault: () => void;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
}

// onClick handler for an <a href={to}>: keeps the click in the app.
export function linkTo(to: string) {
  return (event: ClickLike) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    navigate(to);
  };
}
