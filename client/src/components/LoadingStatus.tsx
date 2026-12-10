import type { ReactNode } from 'react';

export default function LoadingStatus({ children }: { children: ReactNode }) {
  return <div className="editor-loading" role="status">{children}</div>;
}
