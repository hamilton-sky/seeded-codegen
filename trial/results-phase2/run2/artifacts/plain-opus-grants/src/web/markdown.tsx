import type { ReactNode } from "react";
import { Box, Link, Typography } from "@mui/material";

const inlineRe =
  /(`([^`]+)`)|(\*\*([^*]+)\*\*)|(__([^_]+)__)|(\*([^*\s][^*]*)\*)|(\b_([^_\s][^_]*)_\b)|(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = new RegExp(inlineRe.source, "g");
  let last = 0;
  let i = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${keyBase}-${i++}`;
    if (m[2] !== undefined) out.push(<code key={k}>{m[2]}</code>);
    else if (m[4] !== undefined) out.push(<strong key={k}>{inline(m[4], k)}</strong>);
    else if (m[6] !== undefined) out.push(<strong key={k}>{inline(m[6], k)}</strong>);
    else if (m[8] !== undefined) out.push(<em key={k}>{inline(m[8], k)}</em>);
    else if (m[10] !== undefined) out.push(<em key={k}>{inline(m[10], k)}</em>);
    else if (m[12] !== undefined)
      out.push(
        <Link key={k} href={m[13]} target="_blank" rel="noopener noreferrer">
          {m[12]}
        </Link>,
      );
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const blockStart = /^(#{1,6}\s|\s*[-*+]\s|\s*\d+[.)]\s|>|```)/;

/** Renders the Markdown an applicant wrote, without ever injecting raw HTML. */
export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  const push = (node: ReactNode) => {
    if (blocks.length) blocks.push("\n");
    blocks.push(node);
  };
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const key = `b${k++}`;
    if (line.trim().startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) code.push(lines[i++]);
      i++;
      push(
        <Box key={key} component="pre" sx={{ p: 1.5, borderRadius: 1, bgcolor: "action.hover", overflowX: "auto" }}>
          <code>{code.join("\n")}</code>
        </Box>,
      );
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      push(
        <Typography key={key} component="h3" variant={level === 1 ? "h5" : level === 2 ? "h6" : "subtitle1"} sx={{ mt: 1.5, mb: 0.5, fontWeight: 700 }}>
          {inline(heading[2], key)}
        </Typography>,
      );
      i++;
      continue;
    }
    const isUl = /^\s*[-*+]\s+/.test(line);
    const isOl = /^\s*\d+[.)]\s+/.test(line);
    if (isUl || isOl) {
      const re = isUl ? /^\s*[-*+]\s+/ : /^\s*\d+[.)]\s+/;
      const items: ReactNode[] = [];
      let n = 0;
      while (i < lines.length && re.test(lines[i])) {
        if (items.length) items.push("\n");
        items.push(<li key={`${key}-${n}`}>{inline(lines[i].replace(re, ""), `${key}-${n}`)}</li>);
        n++;
        i++;
      }
      const style = { paddingLeft: 24, margin: "8px 0" };
      push(
        isUl ? (
          <ul key={key} style={style}>
            {items}
          </ul>
        ) : (
          <ol key={key} style={style}>
            {items}
          </ol>
        ),
      );
      continue;
    }
    if (line.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) quote.push(lines[i++].replace(/^>\s?/, ""));
      push(
        <Box key={key} component="blockquote" sx={{ borderLeft: 3, borderColor: "divider", pl: 2, ml: 0, color: "text.secondary" }}>
          {inline(quote.join("\n"), key)}
        </Box>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && (para.length === 0 || !blockStart.test(lines[i]))) para.push(lines[i++]);
    push(
      <Typography key={key} component="p" sx={{ my: 1, lineHeight: 1.65 }}>
        {inline(para.join("\n"), key)}
      </Typography>,
    );
  }
  return <Box sx={{ "& > :first-of-type": { mt: 0 }, wordBreak: "break-word" }}>{blocks}</Box>;
}
