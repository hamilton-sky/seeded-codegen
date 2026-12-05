import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from 'react';

// The UI lives under /ui. Navigation stays in the page (history API), never a full reload.
export const BASE = '/ui';

function currentUrl(): string {
  return window.location.pathname + window.location.search;
}

export function navigate(to: string): void {
  if (to === currentUrl()) return;
  window.history.pushState(null, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

export function useRoute(): { pathname: string; search: string } {
  const [url, setUrl] = useState(currentUrl);

  useEffect(() => {
    const update = () => setUrl(currentUrl());
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, []);

  const at = url.indexOf('?');
  return at < 0 ? { pathname: url, search: '' } : { pathname: url.slice(0, at), search: url.slice(at) };
}

// The current URL with some query parameters changed (null removes one).
export function withParams(changes: Record<string, string | null>): string {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === '') params.delete(key);
    else params.set(key, value);
  }
  const qs = params.toString();
  return window.location.pathname + (qs ? `?${qs}` : '');
}

export function Link({ to, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return <a href={to} {...rest} onClick={onClick} />;
}
