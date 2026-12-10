import { Mark, mergeAttributes } from '@tiptap/core';

export const MIN_FONT_SIZE = 12;
export const MAX_FONT_SIZE = 24;
export const DEFAULT_FONT_SIZE = 16;

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    fontSize: {
      setFontSize: (size: number) => ReturnType;
    };
  }
}

export const FontSize = Mark.create({
  name: 'fontSize',

  addAttributes() {
    return {
      size: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const size = Number.parseInt(element.style.fontSize, 10);
          return size >= MIN_FONT_SIZE && size <= MAX_FONT_SIZE ? size : null;
        },
        renderHTML: ({ size }: { size: number | null }) =>
          size === null ? {} : { style: `font-size: ${size}px` },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[style*="font-size"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), 0];
  },

  addCommands() {
    return {
      setFontSize: (size: number) => ({ commands }) =>
        size >= MIN_FONT_SIZE && size <= MAX_FONT_SIZE && commands.setMark(this.name, { size }),
    };
  },
});
