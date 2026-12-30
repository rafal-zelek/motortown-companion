/**
 * The catalog's Markdown subset: paragraphs, **bold**, *italic*, `code`,
 * "-" and "1." lists. Everything else (headings, links, images, HTML) stays
 * literal text. The result is data; rendering it only ever creates text nodes.
 */
export type Inline =
  | { type: "text" | "code"; text: string }
  | { type: "strong" | "em"; children: Inline[] };
export type Block =
  { type: "p"; children: Inline[] } | { type: "ul" | "ol"; items: Inline[][] };

// Control and text-direction characters can disguise what an author wrote.
const unsafe =
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const token =
  /`([^`]+)`|\*\*(?=\S)(.+?)(?<=\S)\*\*(?!\*)|\*(?=[^\s*])([^*]+)(?<=\S)\*/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  const plain = (end: number) => {
    if (end > last) out.push({ type: "text", text: text.slice(last, end) });
  };
  for (const match of text.matchAll(token)) {
    plain(match.index);
    const [all, code, strong, em] = match;
    if (code !== undefined) out.push({ type: "code", text: code });
    else
      out.push({
        type: strong !== undefined ? "strong" : "em",
        children: parseInline(strong ?? em),
      });
    last = match.index + all.length;
  }
  plain(text.length);
  return out;
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { type: "ul" | "ol"; items: string[] } | undefined;
  const flush = () => {
    if (paragraph.length)
      blocks.push({ type: "p", children: parseInline(paragraph.join(" ")) });
    if (list)
      blocks.push({ type: list.type, items: list.items.map(parseInline) });
    paragraph = [];
    list = undefined;
  };
  for (const line of source
    .replace(/\r\n?/g, "\n")
    .replace(unsafe, "")
    .split("\n")) {
    const item = line.match(/^ {0,3}(?:(-)|\d{1,3}\.)\s+(.*)$/);
    if (item) {
      const type = item[1] ? "ul" : "ol";
      if (paragraph.length || (list && list.type !== type)) flush();
      (list ??= { type, items: [] }).items.push(item[2].trim());
    } else if (!line.trim()) flush();
    else if (list && /^\s/.test(line))
      list.items[list.items.length - 1] += " " + line.trim();
    else {
      if (list) flush();
      paragraph.push(line.trim());
    }
  }
  flush();
  return blocks;
}
