import type { ReactNode } from 'react';
import './empty-state.css';

export default function EmptyState({
  icon,
  title,
  children,
  className = '',
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`empty-state ${className}`}>
      {icon && (
        <span className="empty-state-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <h3>{title}</h3>
      {children && <div>{children}</div>}
    </div>
  );
}
