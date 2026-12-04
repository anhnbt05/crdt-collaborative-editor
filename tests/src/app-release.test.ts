import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { appRelease } from '../../client/vite/appRelease';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn(() => 'abc123def456\n') }));
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('app release metadata', () => {
  it('uses the CI build ID without reading Git and distinguishes development', () => {
    vi.stubEnv('APP_BUILD_ID', ' release-build-2 ');
    expect(appRelease('development')).toMatchObject({ buildId: 'release-build-2', development: true });
    expect(execFileSync).not.toHaveBeenCalled();
  });

  it('uses a stable commit ID for production builds without a CI override', () => {
    vi.stubEnv('APP_BUILD_ID', '');
    vi.mocked(execFileSync).mockReturnValueOnce('abc123def456\n').mockReturnValueOnce('');
    expect(appRelease('production')).toMatchObject({ buildId: 'abc123def456', development: false });
  });

  it('identifies a source tree with uncommitted changes instead of presenting it as the clean commit', () => {
    vi.stubEnv('APP_BUILD_ID', '');
    vi.mocked(execFileSync).mockReturnValueOnce('abc123def456\n').mockReturnValueOnce(' M client/src/App.tsx');
    expect(appRelease('production').buildId).toBe('abc123def456-dirty');
  });

  it('leaves unavailable metadata empty instead of inventing a release identity', () => {
    vi.stubEnv('APP_BUILD_ID', '');
    vi.mocked(execFileSync).mockImplementationOnce(() => { throw new Error('Git unavailable'); });
    expect(appRelease('production').buildId).toBe('');
  });
});
