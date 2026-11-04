import React from 'react';

interface CursorStylesProps {
  users: Array<{ name: string; color: string }>;
}

export default function CursorStyles({ users }: CursorStylesProps) {
  return (
    <style>{`
      .collaboration-cursor__caret {
        position: relative;
        margin-left: -1px;
        margin-right: -1px;
        border-left: 2px solid;
        border-right: 0;
        word-break: normal;
        pointer-events: none;
      }
      .collaboration-cursor__label {
        position: absolute;
        top: -1.4em;
        left: -1px;
        font-size: 12px;
        font-weight: 600;
        line-height: normal;
        white-space: nowrap;
        color: #fff;
        padding: 0.1rem 0.3rem;
        border-radius: 3px 3px 3px 0;
        user-select: none;
        pointer-events: none;
      }
    `}</style>
  );
}

