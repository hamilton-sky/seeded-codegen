// Names the generated backend derives from the spec: they live in src/shared/naming.ts (the Python backend and the
// web layer use them too) and are re-exported here for this folder's renderers and tests.
export { columnOf, idColumnOf, idKindOf, kebab, snake, tableConst, tableNameOf, tableSqlName } from "../shared/naming";
