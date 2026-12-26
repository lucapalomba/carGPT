#!/usr/bin/env node

/**
 * Download the raw sources used by the world car catalog.
 *
 * Files land in `data/catalog/raw/` (git-ignored). Every URL is pinned to a
 * revision in sources.mjs, so re-running produces the same inputs unless the
 * registry is updated.
 *
 * Usage:
 *   node scripts/catalog/fetch.mjs [--include-nc] [--force] [--only=us,uk]
 *                                  [--raw-dir=<path>]
 */

import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { MARKET_SOURCES, SPECS_SOURCE, TAXONOMY_SOURCE } from './sources.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * @param {string[]} argv
 * @returns {{includeNc: boolean, force: boolean, only: string[], rawDir: string}}
 */
export function parseArgs(argv) {
  const onlyArg = argv.find((a) => a.startsWith('--only='));
  const rawDirArg = argv.find((a) => a.startsWith('--raw-dir='));
  return {
    includeNc: argv.includes('--include-nc'),
    force: argv.includes('--force'),
    only: onlyArg ? onlyArg.slice('--only='.length).split(',').filter(Boolean) : [],
    rawDir: resolve(rawDirArg ? rawDirArg.slice('--raw-dir='.length) : join(ROOT, 'apps', 'server', 'data', 'catalog', 'raw')),
  };
}

/**
 * @param {{includeNc: boolean, only: string[]}} options
 */
export function selectFiles(options) {
  const all = [
    { ...TAXONOMY_SOURCE, group: 'taxonomy' },
    { ...SPECS_SOURCE, group: 'specs' },
    ...MARKET_SOURCES.filter((m) => options.includeNc || m.commercialUse).map((m) => ({ ...m, group: 'market' })),
  ];
  if (options.only.length === 0) return all;
  return all.filter((s) => options.only.includes(s.id) || options.only.includes(s.group));
}

/**
 * @param {string} url
 * @param {string} dest
 */
async function download(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': 'cargpt-catalog-builder' } });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${url}`);
  const part = `${dest}.part`;
  await pipeline(Readable.fromWeb(/** @type {any} */ (res.body)), createWriteStream(part));
  renameSync(part, dest);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  mkdirSync(options.rawDir, { recursive: true });
  const files = selectFiles(options);
  console.log(`Catalog fetch → ${options.rawDir} (${files.length} files, includeNc=${options.includeNc})`);

  for (const source of files) {
    const dest = join(options.rawDir, source.file);
    if (!options.force && existsSync(dest) && statSync(dest).size > 0) {
      const mb = (statSync(dest).size / 1e6).toFixed(1);
      console.log(`= ${source.file.padEnd(16)} cached (${mb} MB)`);
      continue;
    }
    try {
      const started = Date.now();
      await download(source.url, dest);
      const mb = (statSync(dest).size / 1e6).toFixed(1);
      console.log(`✓ ${source.file.padEnd(16)} ${mb} MB in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    } catch (error) {
      rmSync(`${dest}.part`, { force: true });
      console.error(`✗ ${source.file}: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await main();
}
