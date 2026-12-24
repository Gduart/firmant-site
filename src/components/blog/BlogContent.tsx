import { Fragment } from "react";

import { parseBlocks, parseInline, type Block, type Inline } from "@/lib/blog/blog-markdown";

export function BlogContent({ content }: { content: string }) {
  return (
    <div className="blog-article-content">
      {parseBlocks(content).map((block, index) => renderBlock(block, index))}
    </div>
  );
}

function renderBlock(block: Block, index: number) {
  switch (block.type) {
    case "heading": {
      const Heading = block.level === 2 ? "h2" : "h3";
      return <Heading key={index}>{renderText(block.text)}</Heading>;
    }
    case "hr":
      return <hr key={index} />;
    case "quote":
      return (
        <blockquote key={index}>
          <p>{renderText(block.text)}</p>
        </blockquote>
      );
    case "ul":
      return <ul key={index}>{renderItems(block.items)}</ul>;
    case "ol":
      return <ol key={index} start={block.start}>{renderItems(block.items)}</ol>;
    case "table":
      return renderTable(block.headers, block.rows, index);
    default:
      return <p key={index}>{renderText(block.text)}</p>;
  }
}

function renderItems(items: string[]) {
  return items.map((item, index) => <li key={index}>{renderText(item)}</li>);
}

function renderText(value: string) {
  return renderInline(parseInline(value));
}

function renderInline(nodes: Inline[]): React.ReactNode {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "strong":
        return <strong key={index}>{renderInline(node.children)}</strong>;
      case "em":
        return <em key={index}>{renderInline(node.children)}</em>;
      case "code":
        return <code key={index}>{node.value}</code>;
      case "link":
        return <a key={index} href={node.href}>{renderInline(node.children)}</a>;
      default:
        return <Fragment key={index}>{node.value}</Fragment>;
    }
  });
}

function renderTable(headers: string[], rows: string[][], index: number) {
  return (
    <div
      className="blog-article-table"
      key={index}
      role="region"
      aria-label="Tabela do artigo"
      tabIndex={0}
    >
      <table>
        <thead>
          <tr>
            {headers.map((header, columnIndex) => (
              <th key={columnIndex} scope="col">
                {renderText(header)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, columnIndex) => (
                <td key={columnIndex}>{renderText(cell)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
