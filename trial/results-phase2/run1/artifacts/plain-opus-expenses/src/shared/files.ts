export interface Upload {
  id: string;
  name: string;
  size: number;
  contentType: string;
}

const extensionTypes: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  svg: "image/svg+xml",
  avif: "image/avif",
  pdf: "application/pdf",
};

/** The content type of a file, falling back to its extension when the type is missing or generic. */
export function contentTypeOf(declared: string, name: string): string {
  const type = (declared || "").split(";")[0].trim().toLowerCase();
  if (type && type !== "application/octet-stream") return type;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return extensionTypes[ext] ?? (type || "application/octet-stream");
}

/** A receipt must be a photo (any image) or a PDF. */
export function isReceiptType(contentType: string): boolean {
  const t = contentType.toLowerCase();
  return t.startsWith("image/") || t === "application/pdf";
}
