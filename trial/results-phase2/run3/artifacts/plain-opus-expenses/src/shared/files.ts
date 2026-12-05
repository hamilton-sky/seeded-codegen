import { z } from "zod";

export function isReceiptType(contentType: string): boolean {
  const t = contentType.toLowerCase().split(";")[0]!.trim();
  return t.startsWith("image/") || t === "application/pdf";
}

/** What an upload must be: a named file that is an image or a PDF. */
export const uploadSchema = z.object({
  name: z.string().min(1, "The file needs a name").max(255),
  size: z.number().int().min(0),
  contentType: z.string().refine(isReceiptType, "A receipt must be an image or a PDF"),
});

export type UploadedFile = {
  id: string;
  name: string;
  size: number;
  contentType: string;
};
