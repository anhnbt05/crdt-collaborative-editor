import './avatar.css';

export default function Avatar({ name, small = false }: { name: string; small?: boolean }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] || '')
    .join('')
    .toLocaleUpperCase('vi');
  return (
    <span className={`avatar${small ? ' avatar--small' : ''}`} aria-hidden="true">
      {initials || '?'}
    </span>
  );
}
