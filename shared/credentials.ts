export const credentialPolicy = {
  username: { minLength: 3, maxLength: 30, pattern: /^[a-z0-9_.]+$/i },
  password: { minLength: 8, maxLength: 256 },
  email: { maxLength: 254, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  name: { maxLength: 80 },
} as const;

export function isUsername(value: string): boolean {
  const { minLength, maxLength, pattern } = credentialPolicy.username;
  return value.length >= minLength && value.length <= maxLength && pattern.test(value);
}
