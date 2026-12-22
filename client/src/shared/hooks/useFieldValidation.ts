import { useEffect, useState } from 'react';

export function useFieldValidation<Field extends string>(
  errors: Partial<Record<Field, string>>,
  scope: string,
) {
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  useEffect(() => {
    setTouched({});
    setSubmitted(false);
  }, [scope]);
  const touch = (field: Field) =>
    setTouched((previous) => (previous[field] ? previous : { ...previous, [field]: true }));
  return {
    touch,
    field: (name: Field) => ({
      name,
      error: touched[name] || submitted ? errors[name] : undefined,
      onBlur: () => touch(name),
    }),
    validate: (form: HTMLFormElement) => {
      setSubmitted(true);
      const first = (Object.keys(errors) as Field[]).find((field) => errors[field]);
      if (first) {
        const input = form.elements.namedItem(first);
        if (input instanceof HTMLElement) input.focus();
      }
      return !first;
    },
  };
}
