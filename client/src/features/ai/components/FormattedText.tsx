import { Fragment, useMemo, type ReactNode } from 'react';
import { defaultMarkdownParser } from '@tiptap/pm/markdown';
import type { Node } from '@tiptap/pm/model';
import { TOOLBAR_HEADING_LEVELS } from '../../../shared/document/formatting';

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

/** Reuse Tiptap's CommonMark parser and render only the toolbar's text formatting. */
export default function FormattedText({ text }: { text: string }) {
  const document = useMemo(() => defaultMarkdownParser.parse(text), [text]);
  return <div className="ai-formatted-text">{renderNode(document, 'document')}</div>;
}
