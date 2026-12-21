import { useState, type ComponentProps } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import Button from './Button';
import FormField from './FormField';

export default function PasswordField(
  props: Omit<ComponentProps<typeof FormField>, 'type' | 'trailing'>,
) {
  const [visible, setVisible] = useState(false);
  return (
    <FormField
      {...props}
      type={visible ? 'text' : 'password'}
      trailing={
        <Button
          variant="unstyled"
          className="password-visibility"
          aria-label={`${visible ? 'Ẩn' : 'Hiện'} ${props.label.toLowerCase()}`}
          aria-pressed={visible}
          onClick={() => setVisible((value) => !value)}
        >
          {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        </Button>
      }
    />
  );
}
