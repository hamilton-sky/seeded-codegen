import { resourceByPath, type Resource } from './resources.ts';

export type Route = {
  kind: 'list' | 'new' | 'detail' | 'edit' | 'missing';
  resource: Resource | null;
  id: string | null;
  key: string;
};

const missing: Route = { kind: 'missing', resource: null, id: null, key: 'missing' };

/** Maps /ui/<path>, /ui/<path>/new, /ui/<path>/<id> and /ui/<path>/<id>/edit. */
export function parseRoute(pathname: string): Route {
  const parts = pathname
    .replace(/^\/ui\/?/, '')
    .split('/')
    .filter((p) => p !== '')
    .map((p) => decodeURIComponent(p));
  const resource = resourceByPath(parts[0] ?? 'policies');
  if (!resource) return missing;
  const path = resource.path;

  if (parts.length === 1) return { kind: 'list', resource, id: null, key: `list:${path}` };
  if (parts.length === 2 && parts[1] === 'new') return { kind: 'new', resource, id: null, key: `new:${path}` };
  if (parts.length === 2) return { kind: 'detail', resource, id: parts[1], key: `detail:${path}:${parts[1]}` };
  if (parts.length === 3 && parts[2] === 'edit' && resource.canEdit) {
    return { kind: 'edit', resource, id: parts[1], key: `edit:${path}:${parts[1]}` };
  }
  return missing;
}
