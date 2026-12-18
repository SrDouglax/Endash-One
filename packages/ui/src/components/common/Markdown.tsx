import { Fragment, memo, type ReactNode } from "react";

type Block =
  | { readonly kind: "heading"; readonly level: number; readonly text: string }
  | { readonly kind: "paragraph"; readonly lines: readonly string[] }
  | { readonly kind: "code"; readonly language: string; readonly text: string }
  | { readonly kind: "quote"; readonly lines: readonly string[] }
  | { readonly kind: "list"; readonly ordered: boolean; readonly start: number; readonly items: readonly string[] }
  | { readonly kind: "rule" };

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const BULLET = /^\s{0,3}[-*+]\s+(.*)$/;
const NUMBERED = /^\s{0,3}(\d{1,9})[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const INLINE = /(`+)([\s\S]*?[^`])\1(?!`)|\[([^\]]+)\]\(([^)\s]+)\)|(\*\*|(?<!\w)__)(?=\S)([\s\S]*?\S)\5(?!(?<=_)\w)|(\*|(?<!\w)_)(?=\S)([\s\S]*?\S)\7(?!(?<=_)\w)|~~(?=\S)([\s\S]*?\S)~~|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/;

export class MarkdownParser {
  static blocks(source: string): Block[] {
    const lines = source.replace(/\r\n?/g, "\n").split("\n");
    const blocks: Block[] = [];
    let index = 0;
    while (index < lines.length) {
      const line = lines[index] ?? "";
      const fence = FENCE.exec(line);
      if (fence) {
        const body: string[] = [];
        index += 1;
        const marker = fence[1] ?? "```";
        const close = (candidate: string) => {
          const bare = FENCE.exec(candidate);
          return Boolean(bare && !bare[2] && bare[1]?.[0] === marker[0] && (bare[1]?.length ?? 0) >= marker.length);
        };
        while (index < lines.length && !close(lines[index] ?? "")) {
          body.push(lines[index] ?? "");
          index += 1;
        }
        index += 1;
        blocks.push({ kind: "code", language: fence[2] ?? "", text: body.join("\n") });
        continue;
      }
      if (!line.trim()) {
        index += 1;
        continue;
      }
      const heading = HEADING.exec(line);
      if (heading) {
        blocks.push({ kind: "heading", level: (heading[1] ?? "#").length, text: heading[2] ?? "" });
        index += 1;
        continue;
      }
      if (RULE.test(line)) {
        blocks.push({ kind: "rule" });
        index += 1;
        continue;
      }
      if (QUOTE.test(line)) {
        const quoted: string[] = [];
        while (index < lines.length && QUOTE.test(lines[index] ?? "")) {
          quoted.push(QUOTE.exec(lines[index] ?? "")?.[1] ?? "");
          index += 1;
        }
        blocks.push({ kind: "quote", lines: quoted });
        continue;
      }
      const numbered = NUMBERED.exec(line);
      if (numbered || BULLET.test(line)) {
        const ordered = Boolean(numbered);
        const pattern = ordered ? NUMBERED : BULLET;
        const items: string[] = [];
        while (index < lines.length) {
          const current = lines[index] ?? "";
          const match = pattern.exec(current);
          if (match) {
            items.push((ordered ? match[2] : match[1]) ?? "");
          } else if (current.trim() && /^\s{2,}\S/.test(current) && items.length > 0) {
            items[items.length - 1] += "\n" + current.trim();
          } else break;
          index += 1;
        }
        blocks.push({ kind: "list", ordered, start: numbered ? Number(numbered[1]) : 1, items });
        continue;
      }
      const paragraph: string[] = [];
      while (index < lines.length) {
        const current = lines[index] ?? "";
        if (!current.trim() || FENCE.test(current) || HEADING.test(current) || QUOTE.test(current) || RULE.test(current) || BULLET.test(current) || NUMBERED.test(current)) break;
        paragraph.push(current.trim());
        index += 1;
      }
      blocks.push({ kind: "paragraph", lines: paragraph });
    }
    return blocks;
  }

  static inline(text: string, key = "i"): ReactNode[] {
    const nodes: ReactNode[] = [];
    let rest = text;
    let count = 0;
    while (rest) {
      const match = INLINE.exec(rest);
      if (!match) {
        nodes.push(rest);
        break;
      }
      if (match.index > 0) nodes.push(rest.slice(0, match.index));
      const id = `${key}-${count}`;
      count += 1;
      if (match[2] !== undefined) nodes.push(<code key={id}>{match[2].trim()}</code>);
      else if (match[3] !== undefined) nodes.push(MarkdownParser.link(match[4] ?? "", MarkdownParser.inline(match[3], id), id));
      else if (match[6] !== undefined) nodes.push(<strong key={id}>{MarkdownParser.inline(match[6], id)}</strong>);
      else if (match[8] !== undefined) nodes.push(<em key={id}>{MarkdownParser.inline(match[8], id)}</em>);
      else if (match[9] !== undefined) nodes.push(<s key={id}>{MarkdownParser.inline(match[9], id)}</s>);
      else if (match[10] !== undefined) nodes.push(MarkdownParser.link(match[10], match[10], id));
      rest = rest.slice(match.index + match[0].length);
    }
    return nodes;
  }

  private static link(href: string, children: ReactNode, key: string): ReactNode {
    if (!/^https?:\/\//i.test(href)) return <Fragment key={key}>{children}</Fragment>;
    return (
      <a key={key} href={href} target="_blank" rel="noreferrer noopener">
        {children}
      </a>
    );
  }

  private static lines(lines: readonly string[], key: string): ReactNode[] {
    return lines.flatMap((line, index) => [
      ...(index > 0 ? [<br key={`${key}-br-${index}`} />] : []),
      <Fragment key={`${key}-l-${index}`}>{MarkdownParser.inline(line, `${key}-${index}`)}</Fragment>,
    ]);
  }

  static render(block: Block, key: string): ReactNode {
    switch (block.kind) {
      case "heading": {
        const Tag = block.level <= 2 ? "h4" : block.level === 3 ? "h5" : "h6";
        return <Tag key={key}>{MarkdownParser.inline(block.text, key)}</Tag>;
      }
      case "paragraph":
        return <p key={key}>{MarkdownParser.lines(block.lines, key)}</p>;
      case "code":
        return (
          <pre key={key} data-language={block.language || undefined}>
            <code>{block.text}</code>
          </pre>
        );
      case "quote":
        return <blockquote key={key}>{MarkdownParser.lines(block.lines, key)}</blockquote>;
      case "list": {
        const items = block.items.map((item, index) => <li key={`${key}-${index}`}>{MarkdownParser.lines(item.split("\n"), `${key}-${index}`)}</li>);
        return block.ordered ? (
          <ol key={key} start={block.start === 1 ? undefined : block.start}>
            {items}
          </ol>
        ) : (
          <ul key={key}>{items}</ul>
        );
      }
      case "rule":
        return <hr key={key} />;
    }
  }
}

export const Markdown = memo(function Markdown({ text, className }: { readonly text: string; readonly className?: string }) {
  const blocks = MarkdownParser.blocks(text);
  return <div className={className ? `ed-md ${className}` : "ed-md"}>{blocks.map((block, index) => MarkdownParser.render(block, `b${index}`))}</div>;
});
