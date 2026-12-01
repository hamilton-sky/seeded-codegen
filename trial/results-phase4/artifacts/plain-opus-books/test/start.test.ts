import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const built = existsSync(new URL("../dist/web/index.html", import.meta.url));

test("npm start's entry point serves the API and the built UI", { skip: !built && "UI not built" }, async () => {
  const port = 40000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ["src/server/main.ts"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), PGLITE_DATA_DIR: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("server did not start")), 20000);
      child.stdout.on("data", (chunk: Buffer) => {
        if (chunk.toString().includes("Listening")) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.once("exit", (code) => reject(new Error(`server exited with ${code}`)));
    });
    const base = `http://127.0.0.1:${port}`;

    const root = await fetch(`${base}/`, { redirect: "manual" });
    assert.equal(root.status, 302);
    assert.equal(root.headers.get("location"), "/ui/");

    for (const path of ["/ui/", "/ui/books", "/ui/books/new", "/ui/books/abc/edit"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get("content-type") ?? "", /text\/html/);
      const html = await res.text();
      assert.match(html, /panel-frame-theme/);
      assert.match(html, /\/ui\/assets\//);
    }

    const missing = await fetch(`${base}/ui/missing.js`);
    assert.equal(missing.status, 404);
    assert.equal(typeof (await missing.json()).error, "string");

    const created = await fetch(`${base}/books`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "A", author: "B", isbn: "start-1", price: 2 }),
    });
    assert.equal(created.status, 201);
  } finally {
    child.kill();
  }
});
