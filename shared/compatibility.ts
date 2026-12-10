export interface CollaborationContract {
  protocolVersion: number;
  schemaVersion: number;
}

export const BASELINE_CONTRACT: Readonly<CollaborationContract> = { protocolVersion: 1, schemaVersion: 1 };
export const PREVIOUS_CONTRACT: Readonly<CollaborationContract> = { protocolVersion: 2, schemaVersion: 1 };
export const CURRENT_CONTRACT: Readonly<CollaborationContract> = { protocolVersion: 2, schemaVersion: 2 };
export const COMPATIBILITY_CLOSE_CODE = 4409;
export const RESTORE_CLOSE_CODE = 4410;

export function upgradeStoredContract(contract: CollaborationContract): CollaborationContract {
  // Schema 2 adds image nodes; every schema 1 tree is already a valid schema 2 tree.
  return sameContract(contract, BASELINE_CONTRACT) || sameContract(contract, PREVIOUS_CONTRACT) ? CURRENT_CONTRACT : contract;
}

export function readRestoreGeneration(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export class RestoreGenerationError extends Error {
  readonly code = RESTORE_CLOSE_CODE;
  constructor(readonly reason = 'restore-generation-mismatch') { super(reason); }
}

export function readContract(value: unknown): CollaborationContract | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { protocolVersion, schemaVersion } = value as Record<string, unknown>;
  if (typeof protocolVersion !== 'number' || !Number.isSafeInteger(protocolVersion) || protocolVersion < 1 ||
    typeof schemaVersion !== 'number' || !Number.isSafeInteger(schemaVersion) || schemaVersion < 1) return null;
  return { protocolVersion, schemaVersion };
}

export function sameContract(left: CollaborationContract, right: CollaborationContract): boolean {
  return left.protocolVersion === right.protocolVersion && left.schemaVersion === right.schemaVersion;
}

export function contractParameters(contract: CollaborationContract): Record<string, string> {
  return { protocolVersion: String(contract.protocolVersion), schemaVersion: String(contract.schemaVersion) };
}

export function readContractParameters(parameters: URLSearchParams): CollaborationContract | null {
  const protocol = parameters.get('protocolVersion') ?? '';
  const schema = parameters.get('schemaVersion') ?? '';
  if (!/^[1-9]\d*$/.test(protocol) || !/^[1-9]\d*$/.test(schema)) return null;
  return readContract({ protocolVersion: Number(protocol), schemaVersion: Number(schema) });
}

export class CompatibilityError extends Error {
  readonly code = COMPATIBILITY_CLOSE_CODE;
  constructor(readonly reason = 'incompatible-contract') {
    super(reason);
  }
}

export function requireContract(client: CollaborationContract | null, expected: CollaborationContract): void {
  if (!client) throw new CompatibilityError('missing-or-invalid-contract');
  if (!sameContract(client, expected)) throw new CompatibilityError();
}
