import { Box, Link as MuiLink, Typography } from "@mui/material";
import type { ReactNode } from "react";

/** A small, safe Markdown renderer: builds React elements, never raw HTML. */

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*|__[^_]+__)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(\[[^\]]+\]\([^)\s]+\))/;

function safeHref(href: string): string | null {
  return /^(https?:\/\/|mailto:)/i.test(href) ? href : null;
}

function inline(text: string, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    if (m.index > 0) out.push(rest.slice(0, m.index));
    const token = m[0];
    const k = `${key}-${n++}`;
    if (m[1]) out.push(<code key={k}>{token.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={k}>{inline(token.slice(2, -2), k)}</strong>);
    else if (m[3]) out.push(<em key={k}>{inline(token.slice(1, -1), k)}</em>);
    else {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token)!;
      const href = safeHref(lm[2]);
      out.push(
        href ? (
          <MuiLink key={k} href={href} target="_blank" rel="noreferrer noopener">
            {inline(lm[1], k)}
          </MuiLink>
        ) : (
          lm[1]
        ),
      );
    }
    rest = rest.slice(m.index + token.length);
  }
  return out;
}

export function Markdown({ source }: { source: string | null | undefined }) {
  if (!source) return null;
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) code.push(lines[i++]);
      i++;
      blocks.push(
        <Box key={key++} component="pre" sx={{ p: 1.5, borderRadius: 1, bgcolor: "action.hover", overflowX: "auto", fontSize: 13 }}>
          <code>{code.join("\n")}</code>
        </Box>,
      );
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      blocks.push(
        <Typography key={key++} variant={level <= 2 ? "h6" : "subtitle1"} component={`h${Math.min(level + 2, 6)}` as "h3"} sx={{ mt: 1 }}>
          {inline(heading[2])}
        </Typography>,
      );
      i++;
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, ""));
        i++;
      }
      const Tag = ordered ? "ol" : "ul";
      blocks.push(
        <Box key={key++} component={Tag} sx={{ my: 0.5, pl: 3 }}>
          {items.map((item, j) => (
            <li key={j}>{inline(item)}</li>
          ))}
        </Box>,
      );
      continue;
    }
    if (line.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) quote.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push(
        <Box key={key++} component="blockquote" sx={{ m: 0, pl: 2, borderLeft: 3, borderColor: "divider", color: "text.secondary" }}>
          {inline(quote.join(" "))}
        </Box>,
      );
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s+)/.test(lines[i])
    ) {
      para.push(lines[i++]);
    }
    blocks.push(
      <Typography key={key++} variant="body2" component="p" sx={{ my: 0.5 }}>
        {inline(para.join(" "))}
      </Typography>,
    );
  }
  return <Box sx={{ "& > :first-of-type": { mt: 0 }, "& code": { fontFamily: "monospace" } }}>{blocks}</Box>;
}
