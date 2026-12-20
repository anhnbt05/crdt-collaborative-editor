import ky from 'ky';

export const httpClient = ky.create({
  credentials: 'same-origin',
  cache: 'no-store',
  retry: 0,
  timeout: 15_000,
  // Feature adapters interpret error bodies, including partially applied restores.
  throwHttpErrors: false,
  fetch: (...args) => globalThis.fetch(...args),
});
