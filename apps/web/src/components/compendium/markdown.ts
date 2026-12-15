// A deliberately small Markdown subset parser for compendium text. It never
// produces HTML strings - RichText.ts turns the result into VNodes - so rules
// text can't inject markup. Supported: paragraphs, `#` headings, `-`/`*` and
// `1.` lists, pipe tables (with an optional preceding "Table: Caption" line),
// `>` blockquotes, and inline **bold**, *italic*, _italic_ and their
// combinations. It also repairs two quirks of the imported SRD text: leftover
// "Name|XPHB|Display" cross-reference tags, and tables flattened onto one line.

export type Inline = { t: "text" | "b" | "i" | "bi"; s: string };
export type Block =
  | { kind: "p"; inline: Inline[] }
  | { kind: "h"; level: number; inline: Inline[] }
  | { kind: "ul" | "ol"; items: Inline[][] }
  | { kind: "table"; caption: string | null; head: Inline[][]; rows: Inline[][][] }
  | { kind: "quote"; blocks: Block[] };

const INLINE_RE =
  /(\*\*\*([^*]+?)\*\*\*|\*\*_([^_]+?)_\*\*|_\*\*([^*]+?)\*\*_|\*\*([^*]+?)\*\*|\*([^*\s][^*]*?)\*|(?<![A-Za-z0-9])_([^_\s][^_]*?)_(?![A-Za-z0-9]))/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ t: "text", s: text.slice(last, at) });
    if (m[2] ?? m[3] ?? m[4]) out.push({ t: "bi", s: (m[2] ?? m[3] ?? m[4])! });
    else if (m[5] !== undefined) {
      // Bold may itself contain *italic* spans; flatten them to bold-italic.
      for (const part of parseInline(m[5])) out.push({ t: part.t === "text" ? "b" : "bi", s: part.s });
    } else out.push({ t: "i", s: (m[6] ?? m[7])! });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ t: "text", s: text.slice(last) });
  return out;
}

const splitRow = (line: string) =>
  line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => parseInline(cell.trim()));
const isDivider = (line: string) => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line.trim());

// "Sphere [Area of Effect]|XPHB|Sphere" -> "Sphere"; "Cover|XPHB|Total Cover" -> "Total Cover".
const stripSourceTags = (text: string) => text.replace(/\b[A-Z][\w-]*(?: \[[^\]]+\])?\|X?[A-Z]{2,4}\|/g, "");

// "Intro. Table: Omens | Omen | Result | |---|---| | Weal | Good | Outro." -> separate lines.
const FLATTENED_TABLE = /\|\s*\|\s*:?-{3,}/;
function unflatten(line: string): string {
  const out: string[] = [];
  for (const piece of line.split(/(?=Table: )/)) {
    let rest = piece;
    const cap = /^Table: ([^|]+?)\s*(?=\|)/.exec(rest);
    if (cap) {
      out.push(`Table: ${cap[1]}`);
      rest = rest.slice(cap[0].length);
    }
    const first = rest.indexOf("|");
    const last = rest.lastIndexOf("|");
    if (first === -1 || first === last) {
      out.push(rest.trim());
      continue;
    }
    if (rest.slice(0, first).trim()) out.push(rest.slice(0, first).trim());
    out.push(...rest.slice(first, last + 1).split(/\|\s+\|/).map((row, i, rows) =>
      `${i === 0 ? "" : "|"}${row.trim()}${i === rows.length - 1 ? "" : "|"}`));
    if (rest.slice(last + 1).trim()) out.push(rest.slice(last + 1).trim());
  }
  return out.filter(Boolean).join("\n");
}

export function parseMarkdown(text: string | null | undefined): Block[] {
  if (!text) return [];
  const lines = stripSourceTags(text)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => (FLATTENED_TABLE.test(l) && !l.trim().startsWith("|") ? unflatten(l) : l))
    .join("\n")
    .split("\n");
  const blocks: Block[] = [];
  let caption: string | null = null;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) { i++; continue; }

    const cap = /^Table:\s*(.+)$/.exec(line);
    if (cap && lines.slice(i + 1).find((l) => l.trim())?.trim().startsWith("|")) {
      caption = cap[1];
      i++;
      continue;
    }

    if (line.startsWith("|")) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(lines[i++].trim());
      const hasHead = rows.length > 1 && isDivider(rows[1]);
      const body = rows.filter((r, idx) => !(hasHead && idx === 1) && !isDivider(r));
      const head = hasHead ? splitRow(body.shift()!) : [];
      blocks.push({ kind: "table", caption, head, rows: body.map(splitRow) });
      caption = null;
      continue;
    }
    caption = null;

    if (line.startsWith(">")) {
      const inner: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) inner.push(lines[i++].trim().replace(/^>\s?/, ""));
      blocks.push({ kind: "quote", blocks: parseMarkdown(inner.join("\n")) });
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ kind: "h", level: heading[1].length, inline: parseInline(heading[2]) });
      i++;
      continue;
    }

    const listKind = /^[-*•]\s+/.test(line) ? "ul" : /^\d+[.)]\s+/.test(line) ? "ol" : null;
    if (listKind) {
      const re = listKind === "ul" ? /^[-*•]\s+/ : /^\d+[.)]\s+/;
      const items: Inline[][] = [];
      while (i < lines.length) {
        const l = lines[i].trim();
        if (re.test(l)) items.push(parseInline(l.replace(re, "")));
        else if (!l && i + 1 < lines.length && re.test(lines[i + 1].trim())) { /* blank line between items */ }
        else break;
        i++;
      }
      blocks.push({ kind: listKind, items });
      continue;
    }

    blocks.push({ kind: "p", inline: parseInline(line) });
    i++;
  }
  return blocks;
}
