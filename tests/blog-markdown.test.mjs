import assert from "node:assert/strict";
import test from "node:test";

import { parseBlocks, parseInline } from "../src/lib/blog/blog-markdown.ts";

const text = (value) => ({ type: "text", value });
const types = (content) => parseBlocks(content).map((block) => block.type);

test("negrito, itálico, código e link viram formatação", () => {
  assert.deepEqual(parseInline("A **força** do *GEO* com `llms.txt` em [site](https://firmant.com.br)."), [
    text("A "),
    { type: "strong", children: [text("força")] },
    text(" do "),
    { type: "em", children: [text("GEO")] },
    text(" com "),
    { type: "code", value: "llms.txt" },
    text(" em "),
    { type: "link", href: "https://firmant.com.br", children: [text("site")] },
    text("."),
  ]);
});

test("link com protocolo inseguro continua como texto", () => {
  for (const value of ["[x](javascript:alert)", "[x](//outro.com)", "[x](data:text/html,oi)"]) {
    assert.deepEqual(parseInline(value), [text(value)]);
  }
});

test("asteriscos soltos e sublinhados não são alterados", () => {
  assert.deepEqual(parseInline("2 * 3 * 4 e meu_arquivo_final"), [text("2 * 3 * 4 e meu_arquivo_final")]);
});

test("título, lista e citação funcionam sem linha em branco entre eles", () => {
  assert.deepEqual(
    types("# Um\nTexto\n## Dois\nVeja:\n* a\n+ b\n> citação\n#### Três\n---"),
    ["heading", "paragraph", "heading", "paragraph", "ul", "quote", "heading", "hr"],
  );
  assert.deepEqual(parseBlocks("# Um")[0], { type: "heading", level: 2, text: "Um" });
  assert.deepEqual(parseBlocks("#### Três")[0], { type: "heading", level: 3, text: "Três" });
});

test("texto colado do Windows e hashtag no início não quebram", () => {
  assert.deepEqual(types("## A\r\n\r\n#marketing é assunto"), ["heading", "paragraph"]);
});

test("lista numerada mantém a numeração e número no meio do parágrafo não vira lista", () => {
  assert.deepEqual(parseBlocks("1. a\n\n2. b").map((block) => block.start), [1, 2]);
  assert.deepEqual(types("A Firmant nasceu em\n2024. Desde então"), ["paragraph"]);
});

test("item de lista quebrado em duas linhas continua no mesmo item", () => {
  assert.deepEqual(parseBlocks("- primeira\n  continuação")[0].items, ["primeira continuação"]);
});

test("tabela e citação com várias linhas", () => {
  assert.deepEqual(parseBlocks("| A | B |\n|---|---|\n| 1 | 2 |")[0], {
    type: "table", headers: ["A", "B"], rows: [["1", "2"]],
  });
  assert.deepEqual(parseBlocks("> IA acelera.\n> Curadoria humana.")[0], {
    type: "quote", text: "IA acelera. Curadoria humana.",
  });
});
