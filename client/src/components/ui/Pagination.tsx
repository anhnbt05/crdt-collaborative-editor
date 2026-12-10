import { ChevronLeft, ChevronRight } from 'lucide-react';
import Button from './Button';
import './pagination.css';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  busy?: boolean;
  label: string;
  onPageChange: (page: number) => void;
}

export default function Pagination({ page, pageSize, total, busy = false, label, onPageChange }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total > 0 ? (page - 1) * pageSize + 1 : 0;
  const last = Math.min(page * pageSize, total);

  return (
    <nav className="pagination" aria-label={label}>
      <span>{first}–{last} / {total}<span className="visually-hidden"> · Trang {page}/{pages}</span></span>
      <div className="pagination-buttons">
        <Button iconOnly aria-label="Trang trước" disabled={busy || page <= 1} onClick={() => onPageChange(page - 1)}>
          <ChevronLeft size={18} aria-hidden="true" />
        </Button>
        <Button iconOnly aria-label="Trang sau" disabled={busy || page >= pages} onClick={() => onPageChange(page + 1)}>
          <ChevronRight size={18} aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
