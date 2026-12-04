---
id: login
order: 85
title: Real sign-in (password and Google)
read_when: 'the request says "people sign in with their email", "log in with Google", "a sign-in page" or "sign out"'
keys: [providers, defaultRole]
triggers: [sign in with google, log in with google, google login, continue with google, email and password, password, sign up, create an account, sign-in page, sign out, log out, logout, real login, accounts]
related: [permissions, hooks, glossary]
tokens: 1500
---
# Real sign-in (password and Google)

## What it is

`auth.providers` turns the header-based caller of `permissions` into real people: the app gets a sign-in page (an email and password form, and a **Continue with Google** button, one per provider you list), a sign-out button and the signed-in user in the page's top bar. The session is a cookie. It feeds the same `identify`, so every rule (`user`, `owner`, a role name) works unchanged, and the `x-user-id` headers are **no longer read**. Without `providers` nothing changes.

## When to use

| The request says | Key |
|---|---|
| "people sign up with their email and a password" | `auth.providers: ["password"]` |
| "sign in with Google" | `auth.providers: ["google"]` |
| "either way" | `auth.providers: ["password", "google"]` |
| "new people are staff members" | `auth.defaultRole: "agent"` (one of `auth.roles`) |

Not with `auth.custom` (your own `identify`). Roles are not chosen by the person signing up: they get `defaultRole`, or none; give a role to someone by changing their `role` column.

## Spec example

```spec
{ "auth": { "roles": ["agent"], "providers": ["password", "google"], "defaultRole": "agent" },
  "resources": [ { "name": "Note", "path": "notes",
    "fields": [ { "name": "text", "type": "string" } ],
    "refs": [], "operations": ["create", "list", "get", "delete"], "filters": [], "counters": [],
    "owner": "authorId",
    "permissions": { "create": ["user"], "read": ["owner", "agent"], "delete": ["owner"] } } ] }
```

## What the person sets up (the app refuses to start without it)

| Variable | For |
|---|---|
| `AUTH_SECRET` | at least 32 random characters; required when `NODE_ENV=production` (without it, development uses a key that lasts until the app restarts) |
| `AUTH_BASE_URL` | where the app is reached, e.g. `https://notes.example.com`; required in production (development: `http://localhost:<PORT>`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | with `google`: create an OAuth client in Google Cloud Console (type Web application) and add `<AUTH_BASE_URL>/api/auth/callback/google` as its redirect URI |

Say this in your answer: the app owner creates the Google client, nobody else can.

## Testing

`AUTH_TEST_SIGNIN=1` adds `POST /api/auth/test/sign-in { id, role? }`, which signs in as that user without a password or Google: the generated tests and the stepper's `sign_in_as` action use it. The app **refuses to start** with it set while `NODE_ENV=production`. Never set it anywhere real.

## Sign-in routes

`POST /api/auth/sign-up/email`, `/sign-in/email`, `/sign-out`, `/sign-in/social` (Google), `GET /api/auth/get-session`, `GET /api/auth/app-config`.

## What it generates

Better Auth (TypeScript backend only: the Python backend refuses `auth`), four tables (`user`, `session`, `account`, `verification`: no resource may use those as its path), `src/server/login.ts`, the sign-in page in every UI kit and `test/login.test.ts`.
