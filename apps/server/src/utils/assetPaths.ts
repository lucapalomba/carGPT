import path from 'node:path';
import { fileURLToPath } from 'node:url';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolves the server package root (`apps/server`) from a module directory two
 * levels below it (`src/utils` or any similar source folder). When those two
 * levels land on the `dist` directory (compiled layout `dist/src/utils`), the
 * parent package root is returned instead.
 * @param {string} fromDir Directory containing the calling module.
 * @returns {string} Absolute path to the server package root.
 */
export const resolveServerRoot = (fromDir: string): string => {
  const candidate = path.resolve(fromDir, '../..');
  return path.basename(candidate) === 'dist' ? path.resolve(candidate, '..') : candidate;
};

/** Absolute path to the server package root (`apps/server`), independent of `process.cwd()`. */
export const SERVER_ROOT = resolveServerRoot(moduleDir);

/**
 * Resolves a path inside the server package independently of `process.cwd()`.
 * @param {...string} segments Path segments relative to `apps/server`.
 * @returns {string} Absolute path.
 */
export const resolveServerPath = (...segments: string[]): string =>
  path.resolve(SERVER_ROOT, ...segments);
