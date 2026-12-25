/** Validate transport-independent vectors before they reach PostgreSQL. */
export function embeddingVector(payload: unknown): number[] {
  const values = (payload as { embedding?: { values?: unknown } })?.embedding?.values;
  if (!Array.isArray(values) || values.length !== 768 ||
      !values.every(value => typeof value === 'number' && Number.isFinite(value)))
    throw new Error('embedding_unavailable');
  const norm = Math.hypot(...values as number[]);
  if (!Number.isFinite(norm) || norm === 0) throw new Error('embedding_unavailable');
  return (values as number[]).map(value => value / norm);
}
