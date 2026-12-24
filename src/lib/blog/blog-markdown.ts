// Subconjunto de Markdown aceito nos artigos do Blog. Gera apenas dados:
// o HTML é montado pelo React, então o texto do post nunca é injetado cru.

export type Inline =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "link"; href: string; children: Inline[] };

export type Block =
  | { type: "heading"; level: 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "quote"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; start: number; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "hr" };

type OpenBlock = {
  kind: "paragraph" | "quote" | "ul" | "ol" | "table";
  lines: string[];
  start: number;
};

export function parseBlocks(content: string): Block[] {
  const lines = content.split(/\r\n?|\n/);
  const blocks: Block[] = [];
  // A asserção impede o TypeScript de fixar o tipo em null: quem atribui são as funções internas.
  let open = null as OpenBlock | null;

  function close() {
    if (!open) return;
    const { kind, lines: items, start } = open;
    open = null;

    if (kind === "ul") {
      blocks.push({ type: "ul", items });
    } else if (kind === "ol") {
      blocks.push({ type: "ol", start, items });
    } else if (kind === "table" && isTable(items)) {
      blocks.push({
        type: "table",
        headers: parseTableRow(items[0]),
        rows: items.slice(2).map(parseTableRow),
      });
    } else {
      blocks.push({ type: kind === "quote" ? "quote" : "paragraph", text: items.join(" ").trim() });
    }
  }

  function add(kind: OpenBlock["kind"], line: string, start = 1) {
    if (open?.kind !== kind) {
      close();
      open = { kind, lines: [], start };
    }
    open!.lines.push(line);
  }

  for (const raw of lines) {
    const line = raw.trim();
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    const quote = line.match(/^>\s?(.*)$/);
    const bullet = line.match(/^[-*+]\s+(.+)$/);
    const numbered = line.match(/^(\d{1,9})\.\s+(.+)$/);

    if (!line) {
      close();
    } else if (heading) {
      close();
      // O título do artigo já é o h1 da página.
      blocks.push({ type: "heading", level: heading[1].length <= 2 ? 2 : 3, text: heading[2] });
    } else if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) {
      close();
      blocks.push({ type: "hr" });
    } else if (line.startsWith("|") && line.endsWith("|")) {
      add("table", line);
    } else if (quote) {
      if (quote[1]) add("quote", quote[1]);
      else close();
    } else if (bullet) {
      add("ul", bullet[1]);
    } else if (numbered && (open?.kind !== "paragraph" || numbered[1] === "1")) {
      add("ol", numbered[2], Number(numbered[1]));
    } else if ((open?.kind === "ul" || open?.kind === "ol") && /^\s/.test(raw)) {
      open.lines[open.lines.length - 1] += ` ${line}`;
    } else {
      add("paragraph", line);
    }
  }

  close();
  return blocks;
}

// Sem lookbehind: o Safari anterior ao 16.4 não abre a página se encontrar um.
const INLINE_PATTERN =
  /`([^`]+)`|\[([^\]]+)\]\(([^()\s]+)\)|\*\*(\S|\S.*?\S)\*\*(?!\*)|\*([^\s*]|[^\s*][^*]*?[^\s*])\*/g;

export function parseInline(value: string): Inline[] {
  const nodes: Inline[] = [];
  let plain = "";
  let last = 0;

  for (const match of value.matchAll(INLINE_PATTERN)) {
    const [whole, code, label, href, strong, em] = match;
    let node: Inline | null = null;

    if (code !== undefined) node = { type: "code", value: code };
    else if (label !== undefined && isSafeHref(href)) node = { type: "link", href, children: parseInline(label) };
    else if (strong !== undefined) node = { type: "strong", children: parseInline(strong) };
    else if (em !== undefined) node = { type: "em", children: parseInline(em) };

    plain += value.slice(last, match.index);
    last = match.index + whole.length;

    if (!node) {
      plain += whole;
      continue;
    }

    if (plain) nodes.push({ type: "text", value: plain });
    plain = "";
    nodes.push(node);
  }

  plain += value.slice(last);
  if (plain) nodes.push({ type: "text", value: plain });

  return nodes;
}

function isSafeHref(href: string) {
  return /^(?:https?:\/\/|mailto:|#|\/(?!\/))/i.test(href);
}

function isTable(lines: string[]) {
  if (lines.length < 2) return false;

  return parseTableRow(lines[1]).every((cell) => /^:?-{3,}:?$/.test(cell));
}

function parseTableRow(line: string) {
  return line
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}
