/**
 * Unit tests for the world car catalog pipeline (scripts/catalog).
 * Run with: node --test scripts/catalog/
 */

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { attachSpecs, loadTaxonomy, parseArgs as parseBuildArgs, SPEC_RANGES } from './build.mjs';
import { parseArgs as parseFetchArgs, selectFiles } from './fetch.mjs';
import {
  buildTaxonomyIndex,
  canonicalBody,
  canonicalFuel,
  canonicalMake,
  canonicalTransmission,
  matchListingModel,
  normalize,
  parseCsv,
  parseCsvRows,
  quantile,
  round,
  slugify,
  stripLeadingMake,
  stripTrailingPowertrain,
  summarize,
  toNumber,
  topShares,
} from './lib.mjs';

test('normalize folds diacritics, punctuation and case', () => {
  assert.equal(normalize('Škoda Octavia'), 'skodaoctavia');
  assert.equal(normalize('Citroën C5'), 'citroenc5');
  assert.equal(normalize('Mercedes-Benz C 220 d'), 'mercedesbenzc220d');
  assert.equal(normalize('Straße'), 'strasse');
  assert.equal(normalize('3-Series'), '3series');
  assert.equal(normalize(null), '');
  assert.equal(normalize(undefined), '');
});

test('slugify keeps readable identifiers', () => {
  assert.equal(slugify('Mercedes-Benz'), 'mercedes-benz');
  assert.equal(slugify('Model Y'), 'model-y');
  assert.equal(slugify('Alfa Romeo 4C Spider'), 'alfa-romeo-4c-spider');
  assert.equal(slugify('  F-150  '), 'f-150');
});

test('toNumber handles bigint, strings and junk', () => {
  assert.equal(toNumber(42), 42);
  assert.equal(toNumber(42n), 42);
  assert.equal(toNumber(' 17.5 '), 17.5);
  assert.equal(toNumber('abc'), null);
  assert.equal(toNumber(''), null);
  assert.equal(toNumber(Number.NaN), null);
  assert.equal(toNumber(null), null);
});

test('parseCsvRows handles quotes, escaped quotes and line endings', () => {
  const rows = parseCsvRows('a,b\r\n"x, y","say ""hi"""\r\n"line\nbreak",z\n');
  assert.deepEqual(rows, [
    ['a', 'b'],
    ['x, y', 'say "hi"'],
    ['line\nbreak', 'z'],
  ]);
});

test('parseCsv maps header columns and tolerates a BOM', () => {
  const records = parseCsv('\ufeffkind,make_name,model_name\ncar,Volkswagen,Golf\n');
  assert.equal(records.length, 1);
  assert.equal(records[0].make_name, 'Volkswagen');
  assert.equal(records[0].model_name, 'Golf');
});

test('quantile and summarize interpolate linearly', () => {
  const sorted = [1, 2, 3, 4];
  assert.equal(quantile(sorted, 0), 1);
  assert.equal(quantile(sorted, 0.5), 2.5);
  assert.equal(quantile(sorted, 1), 4);
  assert.equal(quantile([7], 0.5), 7);

  const summary = summarize([4, 1, 3, 2, Number.NaN]);
  assert.deepEqual(summary, { min: 1, p25: 1.75, median: 2.5, p75: 3.25, max: 4 });
  assert.equal(summarize([]), null);
});

test('round trims to the requested precision and passes through nullish', () => {
  assert.equal(round(2.345, 2), 2.35);
  assert.equal(round(1234.6, 0), 1235);
  assert.equal(round(null, 2), null);
  assert.equal(round(undefined, 2), null);
  assert.equal(round(Number.POSITIVE_INFINITY, 2), null);
});

test('stripTrailingPowertrain removes powertrain tokens and parentheses', () => {
  assert.equal(stripTrailingPowertrain('Golf 1.6 TDI (EU)'), 'golf 1 6');
  assert.equal(stripTrailingPowertrain('Corolla Hybrid'), 'corolla');
  assert.equal(stripTrailingPowertrain('Puma ST-Line X PHEV'), 'puma st line x');
  assert.equal(stripTrailingPowertrain(''), '');
});

test('stripLeadingMake removes a leading make name only', () => {
  assert.equal(stripLeadingMake('MG', 'MG HS'), ' hs');
  assert.equal(stripLeadingMake('MG', 'ZS'), null);
  assert.equal(stripLeadingMake('', 'MG HS'), null);
});

test('canonicalMake folds marketplace make spellings', () => {
  assert.equal(canonicalMake('VW'), 'volkswagen');
  assert.equal(canonicalMake('Chevy'), 'chevrolet');
  assert.equal(canonicalMake('Ford Usa'), 'ford');
  assert.equal(canonicalMake('KGM-SsangYong'), 'ssangyong');
  assert.equal(canonicalMake('Škoda'), 'skoda');
});

test('canonicalFuel folds localised fuel labels', () => {
  assert.equal(canonicalFuel('Gasoline'), 'Petrol');
  assert.equal(canonicalFuel('Regular gasoline'), 'Petrol');
  assert.equal(canonicalFuel('Benzin'), 'Petrol');
  assert.equal(canonicalFuel('Elektro/Benzin'), 'Hybrid');
  assert.equal(canonicalFuel('Elektro'), 'Electric');
  assert.equal(canonicalFuel('Hybrid (Benzin/Elektro), Plug-in-Hybrid'), 'Plug-in Hybrid');
  assert.equal(canonicalFuel('Mild Hybrid Diesel'), 'Mild Hybrid');
  assert.equal(canonicalFuel('Autogas (LPG)'), 'LPG');
  assert.equal(canonicalFuel('E85 Flex Fuel'), 'E85');
  assert.equal(canonicalFuel('Natural gas'), 'CNG');
  assert.equal(canonicalFuel(''), null);
  assert.equal(canonicalFuel('null'), null);
  assert.equal(canonicalFuel('Unobtainium'), 'Unobtainium');
});

test('canonicalTransmission folds to three buckets', () => {
  assert.equal(canonicalTransmission('10-Speed Automatic'), 'Automatic');
  assert.equal(canonicalTransmission('Automatic CVT'), 'Automatic');
  assert.equal(canonicalTransmission('Schaltgetriebe'), 'Manual');
  assert.equal(canonicalTransmission('Halbautomatik'), 'Semi-automatic');
  assert.equal(canonicalTransmission('Unlisted'), null);
});

test('canonicalBody folds body labels onto English types', () => {
  assert.equal(canonicalBody('Limousine'), 'Sedan');
  assert.equal(canonicalBody('Kombi'), 'Wagon');
  assert.equal(canonicalBody('SUV/Fuoristrada/Pick-up'), 'SUV');
  assert.equal(canonicalBody('Truck'), 'Pickup');
  assert.equal(canonicalBody(''), null);
  assert.equal(canonicalBody('Liftback'), 'Liftback');
});

/**
 * Build a tiny taxonomy index mirroring the shape produced by loadTaxonomy.
 */
function testIndex() {
  return buildTaxonomyIndex([
    { id: 'volkswagen/golf', make: 'Volkswagen', model: 'Golf', aliases: ['Rabbit', 'Golf Variant'] },
    { id: 'bmw/3-series', make: 'BMW', model: '3 Series', aliases: ['3er'] },
    { id: 'mercedes-benz/c-class', make: 'Mercedes-Benz', model: 'C-Class', aliases: [] },
    { id: 'mercedes-benz/glc', make: 'Mercedes-Benz', model: 'GLC', aliases: [] },
    { id: 'fiat/panda', make: 'Fiat', model: 'Panda', aliases: [] },
    { id: 'bmw/5-series', make: 'BMW', model: '5 Series', aliases: [] },
    { id: 'mercedes-benz/e-class', make: 'Mercedes-Benz', model: 'E-Class', aliases: [] },
    { id: 'citroen/c5', make: 'Citroën', model: 'C5', aliases: [] },
    { id: 'hyundai/ix35', make: 'Hyundai', model: 'ix35', aliases: ['Tucson'] },
  ]);
}

test('matchListingModel: exact and alias matches', () => {
  const index = testIndex();
  assert.deepEqual(matchListingModel(index, 'Volkswagen', 'Golf'), { id: 'volkswagen/golf', rule: 'exact' });
  assert.deepEqual(matchListingModel(index, 'VW', 'Golf Variant'), { id: 'volkswagen/golf', rule: 'exact' });
  assert.equal(matchListingModel(index, 'Volkswagen', 'Rabbit')?.id, 'volkswagen/golf');
});

test('matchListingModel: BMW numeric series', () => {
  const index = testIndex();
  assert.deepEqual(matchListingModel(index, 'BMW', '530'), { id: 'bmw/5-series', rule: 'bmw_series' });
  assert.deepEqual(matchListingModel(index, 'BMW', '3-sarja'), { id: 'bmw/3-series', rule: 'bmw_series' });
  assert.equal(matchListingModel(index, 'BMW', 'X5')?.id ?? null, null);
});

test('matchListingModel: Mercedes letter codes', () => {
  const index = testIndex();
  assert.deepEqual(matchListingModel(index, 'Mercedes-Benz', 'GLC 300 d'), { id: 'mercedes-benz/glc', rule: 'prefix' });
  assert.deepEqual(matchListingModel(index, 'Mercedes-Benz', 'E 300'), { id: 'mercedes-benz/e-class', rule: 'mb_letters' });
  assert.deepEqual(matchListingModel(index, 'Mercedes-Benz', 'C 220 d Mild hybrid'), { id: 'mercedes-benz/c-class', rule: 'mb_letters' });
});

test('matchListingModel: prefix containment needs a safe remainder', () => {
  const index = testIndex();
  assert.equal(matchListingModel(index, 'Volkswagen', 'Golf Plus')?.id, 'volkswagen/golf');
  assert.equal(matchListingModel(index, 'Fiat', 'Panda 4x4')?.id, 'fiat/panda');
  // "lass" is not a whitelisted remainder: must not map "SL-Class" to a made-up model.
  assert.equal(matchListingModel(index, 'Mercedes-Benz', 'SL-Class'), null);
  // A model from another make is never matched by prefix.
  assert.equal(matchListingModel(index, 'Volkswagen', 'Panda 4x4'), null);
});

test('matchListingModel: autoevolution labels (Klasse, predecessors, slash lists, make prefix)', () => {
  const index = testIndex();
  assert.equal(matchListingModel(index, 'Mercedes-Benz', 'MERCEDES BENZ E-Klasse and predecessors')?.id, 'mercedes-benz/e-class');
  assert.equal(matchListingModel(index, 'Citroën', 'CITROEN C5')?.id, 'citroen/c5');
  assert.equal(matchListingModel(index, 'Hyundai', 'ix35 / Tucson')?.id, 'hyundai/ix35');
});

test('matchListingModel: unknown make or empty model returns null', () => {
  const index = testIndex();
  assert.equal(matchListingModel(index, 'Tesla', 'Model 3'), null);
  assert.equal(matchListingModel(index, 'Volkswagen', ''), null);
  assert.equal(matchListingModel(index, 'Volkswagen', null), null);
});

test('topShares sorts counts and rounds shares', () => {
  const counts = new Map([
    ['Petrol', 7],
    ['Diesel', 2],
    ['Electric', 1],
  ]);
  assert.deepEqual(topShares(counts, 2), [
    { value: 'Petrol', share: 0.7 },
    { value: 'Diesel', share: 0.2 },
  ]);
  assert.deepEqual(topShares(new Map(), 3), []);
});

test('fetch argument parsing and NC filtering', () => {
  const defaults = parseFetchArgs([]);
  assert.equal(defaults.includeNc, false);
  assert.equal(defaults.force, false);
  assert.deepEqual(defaults.only, []);

  const custom = parseFetchArgs(['--include-nc', '--force', '--only=us,uk', '--raw-dir=/tmp/x']);
  assert.equal(custom.includeNc, true);
  assert.equal(custom.force, true);
  assert.deepEqual(custom.only, ['us', 'uk']);

  const commercial = selectFiles({ includeNc: false, only: [] });
  assert.equal(commercial.some((f) => f.id === 'eu'), false);
  assert.equal(commercial.some((f) => f.id === 'us'), true);

  const all = selectFiles({ includeNc: true, only: [] });
  assert.equal(all.some((f) => f.id === 'eu'), true);
  assert.deepEqual(
    selectFiles({ includeNc: false, only: ['uk'] }).map((f) => f.id),
    ['uk'],
  );
});

test('build argument parsing', () => {
  const defaults = parseBuildArgs([]);
  assert.equal(defaults.includeNc, false);
  const custom = parseBuildArgs(['--include-nc', '--raw-dir=/tmp/raw', '--out-dir=/tmp/out']);
  assert.equal(custom.includeNc, true);
  assert.ok(custom.rawDir.endsWith('raw'));
  assert.ok(custom.outDir.endsWith('out'));
});

test('SPEC_RANGES are ordered pairs', () => {
  for (const [column, range] of Object.entries(SPEC_RANGES)) {
    assert.equal(range.length, 2, column);
    assert.ok(range[0] < range[1], column);
  }
});

test('loadTaxonomy + attachSpecs build a model with specs from tiny fixtures', () => {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-'));
  try {
    writeFileSync(
      join(dir, 'vehiclesdb.csv'),
      [
        'kind,make_slug,make_name,model_slug,model_name,body_types,countries,regions,global_popularity_decile,aliases,former_ids,mass_popularity_decile,lifecycle_status,year_start,year_end,year_start_planned,year_end_planned',
        'car,volkswagen,Volkswagen,golf,Golf,hatchback|wagon,de|it,eu,2,Rabbit,,2,in_production,1974,,,',
        'motorcycle,honda,Honda,cb500,CB500,,,,,,,,,,,',
      ].join('\n'),
    );
    writeFileSync(
      join(dir, 'engines.csv'),
      [
        'make_group,make,model,generation,gen_year_start,gen_year_end,body_type,engine_label,fuel_type,cylinders,displacement_cc,power_hp,torque_nm,transmission,drivetrain,zero_to_100_s,top_speed_kmh,fuel_economy_combined_l100,length_mm,width_mm,height_mm,wheelbase_mm,curb_weight_kg',
        'volkswagen,Volkswagen,Golf,Golf (2019),2019,2024,,1.5 TSI,Petrol,4,1498,150,250,7-Speed automatic (DSG),Front Wheel Drive,8.5,210,6.2,4284,1789,1456,2631,1300',
        'volkswagen,Volkswagen,Golf,Golf (2019),2019,2024,,1.5 TSI,Petrol,4,1498,150,250,7-Speed automatic DSG,Front Wheel Drive,0,210,0.3,4284,1789,1456,2631,1300',
        'volkswagen,Volkswagen,Golf,Golf (1990),1990,1992,,1.8,Petrol,4,1781,90,145,5-Speed manual,Front Wheel Drive,12,180,8,3987,1665,1421,2470,950',
        'unknown,Unknown,Nonexistent,None (2020),2020,,,1.0,Petrol,3,999,60,90,5-speed manual,Front Wheel Drive,15,150,5,3500,1600,1500,2400,800',
      ].join('\n'),
    );

    const tax = loadTaxonomy(dir);
    assert.equal(tax.models.size, 1);
    assert.equal(tax.skipped, 1);
    const golf = tax.models.get('volkswagen/golf');
    assert.deepEqual(golf.bodyTypes, ['hatchback', 'wagon']);
    assert.deepEqual(golf.countries, ['de', 'it']);
    assert.deepEqual(golf.production, { start: 1974, end: null, status: 'in_production' });

    const index = buildTaxonomyIndex([...tax.models.values()]);
    const stats = attachSpecs(dir, index, tax.models);
    assert.equal(stats.rows, 4);
    assert.equal(stats.matched, 3);
    assert.equal(stats.unmatched, 1);

    const specs = golf.specs;
    assert.equal(specs.variants, 3);
    // Outliers 0 s and 0.3 L/100km are rejected by SPEC_RANGES.
    assert.deepEqual(specs.zeroTo100S, { min: 8.5 });
    assert.deepEqual(specs.fuelEconomyL100, { min: 6.2, max: 8 });
    assert.deepEqual(specs.powerHp, { min: 90, median: 150, max: 150 });
    // Case and parentheses variants of the gearbox collapse into one label.
    assert.deepEqual(specs.transmissions, ['5-speed manual', '7-speed automatic', '7-speed automatic dsg']);
    assert.deepEqual(specs.fuelTypes, ['Petrol']);
    assert.equal(specs.generations.length, 2);
    assert.deepEqual(specs.generations[0], { name: 'Golf (2019)', start: 2019, end: 2024 });
    assert.equal(specs.dimensions.lengthMm, 4284);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
