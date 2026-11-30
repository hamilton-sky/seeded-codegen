// Names the generated backend derives from the spec. kebab, snake and tableSqlName are one-to-one over the
// names the spec schema allows; tableConst is not (`a-1` and `a1`), so render-drizzle checks for clashes.

/** File names: `BlogPost` -> `blog-post`. A dash goes before every capital after the first letter. */
export const kebab = (name: string): string => name.replace(/(?!^)([A-Z])/g, "-$1").toLowerCase();

/** Column names: `authorId` -> `author_id`. */
export const snake = (name: string): string => name.replace(/([A-Z])/g, "_$1").toLowerCase();

/** The table's TypeScript const: the resource path in camel case, `blog-posts` -> `blogPosts`. */
export const tableConst = (path: string): string => path.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** The table's SQL name: `blog-posts` -> `blog_posts`. */
export const tableSqlName = (path: string): string => path.replace(/-/g, "_");
