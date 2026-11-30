// The UI's router: four URL shapes per resource under /ui, and the list page number in ?page=<n>.
// Copied as is into every --ui app (test/web-router.test.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { BASE, matchRoute, pageParam, routeUrl, type Route } from "../src/web/runtime/router.ts";

const PATHS = ["teams", "blog-posts"];

test("the base is /ui", () => {
  assert.equal(BASE, "/ui");
});

test("matchRoute: home, list, new, detail and edit", () => {
  assert.deepEqual(matchRoute("/ui", PATHS), { page: "home" });
  assert.deepEqual(matchRoute("/ui/", PATHS), { page: "home" });
  assert.deepEqual(matchRoute("/ui/teams", PATHS), { page: "list", path: "teams" });
  assert.deepEqual(matchRoute("/ui/teams/", PATHS), { page: "list", path: "teams" });
  assert.deepEqual(matchRoute("/ui/blog-posts/new", PATHS), { page: "new", path: "blog-posts" });
  assert.deepEqual(matchRoute("/ui/teams/5f0c", PATHS), { page: "detail", path: "teams", id: "5f0c" });
  assert.deepEqual(matchRoute("/ui/teams/5f0c/edit", PATHS), { page: "edit", path: "teams", id: "5f0c" });
});

test("matchRoute: anything else is no route", () => {
  for (const p of ["/", "/teams", "/uix/teams", "/ui/players", "/ui/teams/1/edit/more", "/ui/teams/1/delete", "/ui//new", "/ui/teams/%E0%A4%A"]) {
    assert.equal(matchRoute(p, PATHS), null, p);
  }
});

test("routeUrl builds what matchRoute reads, with the id encoded", () => {
  const routes: Route[] = [
    { page: "home" },
    { page: "list", path: "teams" },
    { page: "new", path: "teams" },
    { page: "detail", path: "teams", id: "a b/c" },
    { page: "edit", path: "blog-posts", id: "x?y" },
  ];
  for (const r of routes) assert.deepEqual(matchRoute(routeUrl(r), PATHS), r, JSON.stringify(r));
  assert.equal(routeUrl({ page: "home" }), "/ui/");
  assert.equal(routeUrl({ page: "list", path: "teams" }), "/ui/teams");
  assert.equal(routeUrl({ page: "detail", path: "teams", id: "a b/c" }), "/ui/teams/a%20b%2Fc");
  assert.equal(routeUrl({ page: "edit", path: "teams", id: "7" }), "/ui/teams/7/edit");
});

test("routeUrl puts the list page in ?page=<n>; page 1 is the bare URL", () => {
  assert.equal(routeUrl({ page: "list", path: "teams" }, 2), "/ui/teams?page=2");
  assert.equal(routeUrl({ page: "list", path: "teams" }, 1), "/ui/teams");
});

test("pageParam: a whole number from 1, else page 1", () => {
  assert.equal(pageParam(""), 1);
  assert.equal(pageParam("?page=2"), 2);
  assert.equal(pageParam("?x=1&page=12"), 12);
  for (const bad of ["?page=0", "?page=-1", "?page=1.5", "?page=abc", "?page=", "?page=2x", "?page=99999999999999999999"]) assert.equal(pageParam(bad), 1, bad);
});
