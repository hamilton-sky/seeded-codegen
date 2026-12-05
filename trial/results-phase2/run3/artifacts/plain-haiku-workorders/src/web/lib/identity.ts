// Who the UI acts as. Kept in the browser; the server only sees it through the x-user-id and x-user-role headers.
export const ID_KEY = 'codegen-user-id';
export const ROLE_KEY = 'codegen-user-role';

export interface Identity {
  id: string;
  role: string;
}

export function readIdentity(): Identity {
  try {
    return { id: localStorage.getItem(ID_KEY) ?? '', role: localStorage.getItem(ROLE_KEY) ?? '' };
  } catch {
    return { id: '', role: '' };
  }
}

export function writeIdentity(next: Identity): void {
  try {
    if (next.id) localStorage.setItem(ID_KEY, next.id);
    else localStorage.removeItem(ID_KEY);
    if (next.role) localStorage.setItem(ROLE_KEY, next.role);
    else localStorage.removeItem(ROLE_KEY);
  } catch {
    // storage unavailable: nobody is signed in
  }
}
