import { Fragment, useMemo, type ReactNode } from 'react';
import MarkdownIt from 'markdown-it';
import { defaultMarkdownParser, MarkdownParser } from '@tiptap/pm/markdown';
import { Schema, type Node } from '@tiptap/pm/model';
import { TOOLBAR_HEADING_LEVELS } from '../../../shared/document/formatting';

const base = defaultMarkdownParser.schema.spec;
const schema = new Schema({
  marks: base.marks,
  nodes: base.nodes.append({
    table: { group: 'block', content: 'thead tbody?' },
    thead: { content: 'tr+' },
    tbody: { content: 'tr*' },
    tr: { content: '(th | td)+' },
    th: { content: 'inline*', attrs: { align: { default: 'left' } } },
    td: { content: 'inline*', attrs: { align: { default: 'left' } } },
  }),
});
const parser = new MarkdownParser(schema, new MarkdownIt('commonmark', { html: false }).enable('table'), {
  ...defaultMarkdownParser.tokens,
  table: { block: 'table' },
  thead: { block: 'thead' },
  tbody: { block: 'tbody' },
  tr: { block: 'tr' },
  th: { block: 'th', getAttrs: token => ({ align: String(token.attrGet('style')).split(':')[1] }) },
  td: { block: 'td', getAttrs: token => ({ align: String(token.attrGet('style')).split(':')[1] }) },
});

function renderNode(node: Node, key: string): ReactNode {
  if (node.isText) {
    let text: ReactNode = node.text;
    for (const mark of node.marks) {
      if (mark.type.name === 'strong') text = <strong>{text}</strong>;
      if (mark.type.name === 'em') text = <em>{text}</em>;
    }
    return <Fragment key={key}>{text}</Fragment>;
  }

  const children: ReactNode[] = [];
  node.forEach((child, _offset, index) => children.push(renderNode(child, `${key}-${index}`)));
  switch (node.type.name) {
    case 'table':
      return <div key={key} className="ai-table"><table>{children}</table></div>;
    case 'thead':
    case 'tbody':
    case 'tr': {
      const Tag = node.type.name;
      return <Tag key={key}>{children}</Tag>;
    }
    case 'th':
    case 'td': {
      const Cell = node.type.name;
      const { align } = node.attrs;
      return <Cell key={key} style={{ textAlign: align === 'center' || align === 'right' ? align : 'left' }}>{children}</Cell>;
    }
    case 'heading': {
      const level = Math.min(Number(node.attrs.level), Math.max(...TOOLBAR_HEADING_LEVELS));
      const Heading = level === 1 ? 'h1' : 'h2';
      return <Heading key={key}>{children}</Heading>;
    }
    case 'paragraph':
    case 'code_block':
      return <p key={key}>{children}</p>;
    case 'bullet_list':
      return <ul key={key}>{children}</ul>;
    case 'ordered_list':
      return <ol key={key} start={Number(node.attrs.order) || 1}>{children}</ol>;
    case 'list_item':
      return <li key={key}>{children}</li>;
    case 'hard_break':
      return <br key={key} />;
    case 'image':
      return <Fragment key={key}>{String(node.attrs.alt ?? '')}</Fragment>;
    default:
      return <Fragment key={key}>{children}</Fragment>;
  }
}

/** Only allow known React elements, even while a table is still streaming. */
export default function FormattedText({ text }: { text: string }) {
  const document = useMemo(() => parser.parse(text), [text]);
  return <div className="ai-formatted-text">{renderNode(document, 'document')}</div>;
}
