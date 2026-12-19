import Table, { TableView } from '@tiptap/extension-table';

export const DocumentTable = Table.extend({
  addNodeView() {
    return ({ node }) => new TableView(node, this.options.cellMinWidth);
  },
}).configure({ renderWrapper: true, cellMinWidth: 72 });
