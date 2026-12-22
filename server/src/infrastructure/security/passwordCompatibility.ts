import { scrypt, timingSafeEqual } from 'node:crypto';
import { hashPassword, verifyPassword } from 'better-auth/crypto';

export const hashNewPassword = async (password: string): Promise<string> => hashPassword(password);

/** Verify the existing stored format during migration; new passwords use the auth library. */
export async function verifyStoredPassword({
  password,
  hash,
}: {
  password: string;
  hash: string;
}): Promise<boolean> {
  if (!hash.startsWith('scrypt-v1:')) return verifyPassword({ password, hash });
  const match = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(hash);
  if (!match || password.length > 256) return false;
  const derived = await new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      match[1],
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
  return timingSafeEqual(derived, Buffer.from(match[2], 'hex'));
}
