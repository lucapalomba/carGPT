import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const readText = (relativePath: string) =>
  readFileSync(new URL(relativePath, import.meta.url), 'utf8');

const swagger = JSON.parse(readText('../../../swagger.json')) as {
  paths: Record<string, Record<string, unknown>>;
};
const apiSource = readText('../api.ts');
const apiDocs = readText('../../../../../docs/API.md');

/**
 * Extracts every `router.<method>('<path>')` registration from routes/api.ts.
 * The routes are registered with single-quoted literal paths, so this fails
 * loudly if a new route is added in a form the check cannot see.
 */
const routedEndpoints = () => {
  const endpoints: Array<{ method: string; path: string }> = [];
  const routePattern = /router\.(get|post|put|patch|delete)\(\s*'([^']+)'/g;
  let match: RegExpExecArray | null;
  while ((match = routePattern.exec(apiSource)) !== null) {
    endpoints.push({ method: match[1].toLowerCase(), path: `/api${match[2]}` });
  }
  return endpoints;
};

describe('API documentation sync (issue #243)', () => {
  const endpoints = routedEndpoints();

  it('detects the routed endpoints', () => {
    expect(endpoints.map((e) => `${e.method} ${e.path}`)).toEqual([
      'post /api/find-cars',
      'post /api/refine-search',
      'post /api/reset-conversation',
      'get /api/health',
    ]);
  });

  it('documents every routed endpoint in swagger.json', () => {
    for (const { method, path } of endpoints) {
      expect(swagger.paths[path], `${method} ${path} missing from swagger.json`).toBeDefined();
      expect(swagger.paths[path][method], `${method} ${path} missing from swagger.json`).toBeDefined();
    }
  });

  it('documents every routed endpoint in docs/API.md', () => {
    for (const { method, path } of endpoints) {
      expect(apiDocs).toContain(`${method.toUpperCase()} ${path}`);
    }
  });
});
