import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { SERVER_ROOT, resolveServerPath, resolveServerRoot } from '../assetPaths.js';

describe('assetPaths', () => {
  it('resolves the package root from a source module directory', () => {
    const fromDir = path.resolve('/repo/apps/server/src/utils');
    expect(resolveServerRoot(fromDir)).toBe(path.resolve('/repo/apps/server'));
  });

  it('resolves the package root from a compiled dist module directory', () => {
    const fromDir = path.resolve('/repo/apps/server/dist/src/utils');
    expect(resolveServerRoot(fromDir)).toBe(path.resolve('/repo/apps/server'));
  });

  it('points SERVER_ROOT at the apps/server package', () => {
    expect(path.basename(SERVER_ROOT)).toBe('server');
    expect(path.basename(path.dirname(SERVER_ROOT))).toBe('apps');
  });

  it('resolves paths relative to the server root, not process.cwd()', () => {
    expect(resolveServerPath('prompt-templates', 'test.md')).toBe(
      path.resolve(SERVER_ROOT, 'prompt-templates', 'test.md')
    );
  });
});
