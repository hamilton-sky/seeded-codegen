// What the spec agent is sent when the finish gate found something its spec can fix (implementation-plan WP2.2): one
// plain-text message, grouped by page, each failure with its hint and the book chapter to read, and optionally the
// worst two screenshots as images. Only spec-owned failures are ever in it: the generator's bugs and a person's custom
// code are not the agent's to fix, and telling it to try only makes the spec worse.
import { existsSync, openSync, readSync, closeSync, statSync } from "node:fs";
import { specOwned, type Failure, type FinishReport } from "./report";

/** The API refuses an image over 8000 px on a side or 5 MB; a full-page shot of a long list can be both. Stay well under. */
export const MAX_IMAGE_BYTES = 3_500_000;
export const MAX_IMAGE_SIDE = 7_900;

/** A PNG's width and height from its header; null when it is not one. */
export function pngSize(file: string): { width: number; height: number } | null {
  let fd: number | null = null;
  try {
    fd = openSync(file, "r");
    const b = Buffer.alloc(24);
    if (readSync(fd, b, 0, 24, 0) < 24 || b.readUInt32BE(0) !== 0x89504e47) return null;
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

/** Whether a screenshot can go to the model as an image block. */
export function imageFits(file: string): boolean {
  if (!existsSync(file)) return false;
  const size = pngSize(file);
  return size !== null && size.width <= MAX_IMAGE_SIDE && size.height <= MAX_IMAGE_SIDE && statSync(file).size <= MAX_IMAGE_BYTES;
}

/** The screenshots of the (at most) `n` worst spec-owned failures, one per page, phone cells first, files that fit only. */
export function worstScreenshots(failures: readonly Failure[], n = 2): string[] {
  const phone = (f: Failure): number => Number(/\bphone\b/.test(f.cell ?? ""));
  const out: string[] = [];
  const pages = new Set<string>();
  for (const f of [...failures].sort((a, b) => phone(b) - phone(a))) {
    if (!f.screenshot || out.includes(f.screenshot) || pages.has(f.page ?? f.screenshot) || !imageFits(f.screenshot)) continue;
    pages.add(f.page ?? f.screenshot);
    out.push(f.screenshot);
    if (out.length >= n) break;
  }
  return out;
}

export interface AgentMessage {
  text: string;
  /** Absolute PNG paths to attach (empty unless asked for). */
  images: string[];
  /** The book chapters the failures point at, in order of appearance. */
  chapters: string[];
}

export interface MessageOptions {
  /** Attach the 2 worst screenshots (FINISH_IMAGES=1). */
  images?: boolean;
  /** The text of a book chapter, appended once per chapter; absent: the chapter is only named. */
  bookText?: (id: string) => string;
  /** Cut each chapter's text to this many characters. */
  chapterChars?: number;
}

/** The message for a report's spec-owned failures; null when there are none (nothing is sent). */
export function agentMessage(report: FinishReport, opts: MessageOptions = {}): AgentMessage | null {
  const mine = specOwned(report);
  if (!mine.length) return null;
  const byPage = new Map<string, Failure[]>();
  for (const f of mine) byPage.set(f.page ?? "(the app)", [...(byPage.get(f.page ?? "(the app)") ?? []), f]);
  const chapters = [...new Set(mine.map((f) => f.chapter).filter((c): c is string => !!c))];
  const body = [...byPage].map(([page, fs]) => {
    const items = fs.map((f) => {
      const lines = [`- ${f.message}${f.cell ? ` [${f.cell}]` : ""}`];
      if (f.hint) lines.push(`  Change: ${f.hint}${f.chapter ? ` (book chapter: ${f.chapter})` : ""}`);
      return lines.join("\n");
    });
    return `### ${page}\n${items.join("\n")}`;
  });
  const images = opts.images ? worstScreenshots(mine) : [];
  const book = opts.bookText
    ? chapters.map((c) => `### book ${c}\n\n${opts.bookText!(c).trim().slice(0, opts.chapterChars ?? 6000)}`).join("\n\n")
    : "";
  const text = `The generator built your spec and the finished app was checked in a browser (light and dark, desktop and phone, with ordinary and with very long sample data) and with its own stepper workflows. These problems are in the spec's hands:

${body.join("\n\n")}
${images.length ? `\n${images.length === 1 ? "A screenshot of the worst page is" : `Screenshots of the ${images.length} worst pages are`} attached.\n` : ""}
Change the spec only where a problem above needs it; keep everything that works. ${book ? "The book chapters named above follow.\n\n" + book + "\n\n" : ""}Return the ApiSpec, whole, as your structured output, changed or not.`;
  return { text, images, chapters };
}
