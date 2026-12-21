import type { SharedRole } from '../../../../../shared/access';
import { labels, roles } from '../model/presentation';

export default function RoleSelect({
  label,
  value,
  disabled,
  allowRemove,
  onChange,
}: {
  label: string;
  value: SharedRole;
  disabled?: boolean;
  allowRemove?: boolean;
  onChange: (value: SharedRole | null) => void;
}) {
  return (
    <select
      className="role-select"
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange((event.target.value || null) as SharedRole | null)}
    >
      {roles.map((role) => (
        <option key={role} value={role}>
          {labels[role]}
        </option>
      ))}
      {allowRemove && <option value="">Xóa quyền</option>}
    </select>
  );
}
