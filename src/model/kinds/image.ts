// The image kind: a file field whose default `accept` is the raster pictures (png, jpeg, gif, webp), shown as a thumbnail.
import type { FieldKind } from "../kind-support";
import { makeFileKind } from "./file";

export const imageKind: FieldKind = makeFileKind("image");
