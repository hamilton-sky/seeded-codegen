// Names the generators derive from the spec, shared by the TypeScript and Python backends and the web layer.
// kebab, snake and tableSqlName are one-to-one over the names the spec schema allows; tableConst is not (`a-1` and
// `a1`), so render-drizzle checks for clashes.

/** File names: `BlogPost` -> `blog-post`. A dash goes before every capital after the first letter. */
export const kebab = (name: string): string => name.replace(/(?!^)([A-Z])/g, "-$1").toLowerCase();

/** Column names: `authorId` -> `author_id`. */
export const snake = (name: string): string => name.replace(/([A-Z])/g, "_$1").toLowerCase();

/** The table's TypeScript const: the resource path in camel case, `blog-posts` -> `blogPosts`. */
export const tableConst = (path: string): string => path.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** The table's SQL name: `blog-posts` -> `blog_posts`. */
export const tableSqlName = (path: string): string => path.replace(/-/g, "_");

/** The table's name in the database: the spec's `table`, else the path's (`blog-posts` -> `blog_posts`). */
export const tableNameOf = (r: { path: string; table?: string }): string => r.table ?? tableSqlName(r.path);

/** A field's (or ref's) column in the database: the spec's `column`, else the name in snake case. */
export const columnOf = (f: { name: string; column?: string }): string => f.column ?? snake(f.name);

/** What a resource's primary key is in the database (`id` text unless the spec says otherwise). */
export type IdKind = "text" | "uuid" | "integer";
export const idKindOf = (r: { id?: { type: IdKind } }): IdKind => r.id?.type ?? "text";
export const idColumnOf = (r: { id?: { column?: string } }): string => r.id?.column ?? "id";

/** JavaScript's reserved words (and the ones strict mode reserves): no generated identifier may be one. */
export const JS_RESERVED_WORDS: readonly string[] = [
  "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do", "else", "enum",
  "export", "extends", "false", "finally", "for", "function", "if", "import", "in", "instanceof", "new", "null",
  "return", "super", "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while", "with", "yield",
  "let", "static", "implements", "interface", "package", "private", "protected", "public", "await", "arguments", "eval",
];

/**
 * Words an exported function cannot be named: the reserved words, the hook names (src/http/spec.ts HOOK_NAMES) and
 * auth's `identify`.
 */
const RESERVED = new Set([...JS_RESERVED_WORDS, "beforeCreate", "afterCreate", "beforeUpdate", "afterUpdate", "beforeDelete", "identify"]);

/**
 * `mark-paid` -> `markPaid`: the custom file's export for a transition effect, an action or a custom job. A name
 * whose camel case is a reserved word or a hook name (`return`, `delete`, `before-create`) gets `suffix` instead of
 * being refused: `return` -> `returnAction`, a job `delete` -> `deleteJob`. Two names can still meet on one export
 * (`return` and `return-action`); the validators report that.
 */
export const exportName = (name: string, suffix: "Action" | "Job" = "Action"): string => {
  const camel = name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
  return RESERVED.has(camel) ? camel + suffix : camel;
};

/** `fullName` -> `Full name`, `BlogPost` -> `Blog post`, `bump-up` -> `Bump up`. */
export function label(name: string): string {
  const words = name
    .replace(/-/g, " ")
    .replace(/(?!^)([A-Z])/g, " $1")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
