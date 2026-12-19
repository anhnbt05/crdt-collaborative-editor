import MarkdownIt, { type Token } from 'markdown-it';
import { defaultMarkdownParser, MarkdownParser } from '@tiptap/pm/markdown';
import { Schema } from '@tiptap/pm/model';

const base = defaultMarkdownParser.schema.spec;
const cell = { content: 'inline*', attrs: { align: { default: 'left' } } };
const schema = new Schema({
  marks: base.marks,
  nodes: base.nodes.append({
    table: { group: 'block', content: 'thead tbody?' },
    thead: { content: 'tr+' },
    tbody: { content: 'tr*' },
    tr: { content: '(th | td)+' },
    th: cell,
    td: cell,
  }),
});

function cellAttributes(token: Token) {
  const style = token.attrGet('style');
  if (style === 'text-align:center') return { align: 'center' };
  if (style === 'text-align:right') return { align: 'right' };
  return { align: 'left' };
}

const parser = new MarkdownParser(schema, new MarkdownIt('commonmark', { html: false }).enable('table'), {
  ...defaultMarkdownParser.tokens,
  table: { block: 'table' },
  thead: { block: 'thead' },
  tbody: { block: 'tbody' },
  tr: { block: 'tr' },
  th: { block: 'th', getAttrs: cellAttributes },
  td: { block: 'td', getAttrs: cellAttributes },
});

export function parseReply(text: string) {
  return parser.parse(text);
}
