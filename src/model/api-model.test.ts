// The model module: buildApiModel lives here, src/http/generate.ts re-exports the same function, and the model no
// longer carries the v2-only `store` name.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as generate from "../http/generate";
import type { ApiSpec } from "../http/spec";
import { buildApiModel } from "./api-model";

const root = join(__dirname, "..", "..");
const read = (path: string): ApiSpec => JSON.parse(readFileSync(join(root, path), "utf8")) as ApiSpec;

test("buildApiModel from src/http/generate is the same function as from src/model/api-model", () => {
  assert.equal(generate.buildApiModel, buildApiModel);
});

for (const path of ["examples/http/blog.spec.json", "examples/business/helpdesk.spec.json", "targets/orders/spec.json"]) {
  test(`${path}: a built model's resources have no store`, () => {
    const model = buildApiModel(read(path));
    assert.ok(model.resources.length > 0);
    for (const r of model.resources) assert.equal(Object.hasOwn(r, "store"), false, r.name);
  });
}

test("the v2 renderer still names each resource's rows itself", () => {
  const files = generate.renderApi(buildApiModel(read("examples/http/blog.spec.json")));
  assert.match(files.get("server.ts")!, /^const \w+Rows = new Map</m);
});
