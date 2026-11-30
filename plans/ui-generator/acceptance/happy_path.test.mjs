// Happy path (spec.md § Happy path), steps 1-4; step 5 (`npm run accept:ui`) is goal_and_the_bar.test.mjs.
// Needs network (the CLI runs `npm install`) and the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BLOG_SPEC, LONG, PFU_NAME, browse, startApp, uiApp } from './helpers.mjs';

const blogApp = () => uiApp(BLOG_SPEC, 'blog');

// 1. Developer runs `node dist/backend/build.js examples/http/blog.spec.json out/blog --ui blog` → the CLI
//    writes the backend, `src/web/`, `vendor/panel-frame-ui-0.2.5-e7c7820.tgz`, `ui-pages.json` and
//    `stepper-site/`, then gates it → prints `ok: 2 resources, ... -> out/blog`.
test('step 1: --ui blog writes the backend, src/web/, the vendored tarball, ui-pages.json and stepper-site/, and prints the ok line', LONG, async () => {
  const g = await blogApp();
  for (const f of ['src/server/app.ts', 'src/web', `vendor/${PFU_NAME}`, 'ui-pages.json', 'stepper-site']) {
    assert.ok(existsSync(join(g.dir, f)), `the app should hold ${f}`);
  }
  const ok = g.stdout.split('\n').find((l) => l.startsWith('ok: 2 resources,'));
  assert.ok(ok, `stdout should hold "ok: 2 resources, ..."; got:\n${g.stdout}`);
  assert.ok(ok.endsWith(`-> ${g.dir}`), `the ok line should end with "-> ${g.dir}"; got ${ok}`);
});

// 2. `cd out/blog && PORT=3000 npm start` → one process serves `/ui/` and `/authors`, `/posts`.
test('step 2: one npm start process serves /ui/ and /authors, /posts', LONG, async () => {
  const { dir } = await blogApp();
  const app = await startApp(dir);
  try {
    const ui = await app.call('GET', '/ui/');
    assert.equal(ui.status, 200);
    assert.match(ui.text, /<html/i);
    for (const p of ['/authors', '/posts']) {
      const r = await app.call('GET', p);
      assert.equal(r.status, 200, `GET ${p} should answer 200`);
      assert.deepEqual(r.body, []);
    }
  } finally { app.stop(); }
});

// 3. A person opens `http://127.0.0.1:3000/` → redirected to `/ui/` → the Authors list (empty state) with
//    navigation to Posts and a theme control.
// 4. They add an author, then a post choosing that author in the Author select → the post's detail page;
//    the author's detail page lists the post; deleting the author shows the refusal (409) in an alert.
test('steps 3-4: from / to the Authors list, add an author and a post, see the post on the author, and the refused delete', LONG, async () => {
  const { dir } = await blogApp();
  const app = await startApp(dir);
  try {
    await browse(app.base, `
      go('/')
      expect(page).to_have_url(re.compile(r'/ui/(authors/?)?$'))
      expect(tid('authors-empty')).to_be_visible()
      expect(tid('nav-posts')).to_be_visible()
      expect(tid('nav-authors')).to_be_visible()
      expect(tid('theme')).to_be_visible()

      tid('authors-new').click()
      expect(page).to_have_url(re.compile(r'/ui/authors/new$'))
      tid('authors-field-name').fill('Ada')
      tid('authors-submit').click()
      page.wait_for_url(re.compile(r'/ui/authors/(?!new)[^/?#]+$'))
      author_id = page.url.rstrip('/').split('/')[-1]

      tid('nav-posts').click()
      tid('posts-new').click()
      expect(page).to_have_url(re.compile(r'/ui/posts/new$'))
      tid('posts-field-title').fill('Hello')
      tid('posts-field-body').fill('First post')
      expect(page.get_by_label('Author', exact=True)).to_have_attribute('data-testid', 'posts-field-authorId')
      page.get_by_label('Author', exact=True).select_option(label='Ada')
      tid('posts-submit').click()
      page.wait_for_url(re.compile(r'/ui/posts/(?!new)[^/?#]+$'))
      expect(tid('posts-detail')).to_contain_text('Hello')

      go('/ui/authors/' + author_id)
      expect(page.locator('table', has_text='Hello')).to_have_count(1)
      tid('authors-delete').click()
      tid('authors-confirm-delete').click()
      st, refusal = api('DELETE', '/authors/' + author_id)
      if st != 409:
          fail('deleting an author with posts should be refused with 409; got %r' % st)
      else:
          expect(page.get_by_role('alert')).to_contain_text(refusal['error'])
      data['author_id'] = author_id
    `);
    const authors = await app.call('GET', '/authors');
    assert.equal(authors.body.length, 1, 'the author should still be there');
    const posts = await app.call('GET', '/posts');
    assert.equal(posts.body.length, 1);
    assert.equal(posts.body[0].title, 'Hello');
    assert.equal(posts.body[0].authorId, authors.body[0].id);
  } finally { app.stop(); }
});
