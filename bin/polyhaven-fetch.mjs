#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_OUT,
  RESOLUTIONS,
  fetchAll,
  plan,
  readManifest,
  search,
} from '../src/index.mjs';

const HELP = `
polyhaven-fetch — CC0 glTF models and PBR textures, no key, no deps.

Usage
  polyhaven-fetch <id...>                     download assets by id
  polyhaven-fetch --from assets.json          download a manifest
  polyhaven-fetch --search "aircon"           find ids first

Options
  --out <dir>          output directory (default: ${DEFAULT_OUT})
  --res <1k|2k|4k>     texture / model resolution (default: 1k)
  --type <t>           model | texture | auto (default: auto)
  --from <file.json>   {"models": [...], "textures": [...]} or ["id", ...]
  --search <query>     list matching ids and exit
  --dry-run            resolve and print the plan, download nothing
  --force              re-download files that already exist
  --json               machine-readable output
  --version
  --help

Examples
  polyhaven-fetch portable_generator exterior_aircon_unit
  polyhaven-fetch --search "fire extinguisher"
  polyhaven-fetch --from assets.json --out public/assets --res 2k
  polyhaven-fetch concrete_floor_02 --type texture --dry-run
`;

export function parseArgs(argv) {
  const opts = {
    ids: [],
    out: DEFAULT_OUT,
    res: '1k',
    type: 'auto',
    from: null,
    search: null,
    dryRun: false,
    force: false,
    json: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const takeValue = () => {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`${arg} needs a value`);
      i += 1;
      return value;
    };

    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--version' || arg === '-v') opts.version = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--force') opts.force = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--out') opts.out = takeValue();
    else if (arg === '--res') opts.res = takeValue();
    else if (arg === '--type') opts.type = takeValue();
    else if (arg === '--from') opts.from = takeValue();
    else if (arg === '--search') opts.search = takeValue();
    else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
    else opts.ids.push(arg);
  }

  if (!RESOLUTIONS.includes(opts.res)) {
    throw new Error(`--res must be one of ${RESOLUTIONS.join(', ')}`);
  }
  if (!['model', 'texture', 'auto'].includes(opts.type)) {
    throw new Error('--type must be model, texture or auto');
  }
  return opts;
}

function packageVersion() {
  try {
    const here = fileURLToPath(new URL('../package.json', import.meta.url));
    return JSON.parse(readFileSync(here, 'utf8')).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

async function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (error) {
    console.error(`error: ${error.message}\n`);
    console.error(HELP.trim());
    return 2;
  }

  if (opts.help) {
    console.log(HELP.trim());
    return 0;
  }
  if (opts.version) {
    console.log(packageVersion());
    return 0;
  }

  if (opts.search) {
    const hits = await search(opts.search, 20);
    if (opts.json) {
      console.log(JSON.stringify(hits, null, 2));
    } else if (hits.length === 0) {
      console.log(`No assets matching "${opts.search}".`);
    } else {
      for (const hit of hits) console.log(`${hit.id.padEnd(34)} ${hit.name}`);
    }
    return 0;
  }

  const fromFile = await readManifest(opts.from);
  const ids = [
    ...fromFile.map((item) => ({ id: item.id, type: item.type === 'auto' ? opts.type : item.type })),
    ...opts.ids.map((id) => ({ id, type: opts.type })),
  ];

  if (ids.length === 0) {
    console.error('error: no asset ids. Try --search <query> or --help.');
    return 2;
  }

  const planned = await plan(ids, { out: opts.out, resolution: opts.res });

  if (opts.dryRun) {
    if (opts.json) {
      console.log(JSON.stringify(planned, null, 2));
    } else {
      for (const item of planned) {
        console.log(`${item.type.padEnd(8)} ${item.id}  ->  ${item.entry}  (${item.downloads.length} files)`);
      }
      console.log(`\n${planned.length} assets, ${planned.reduce((n, i) => n + i.downloads.length, 0)} files -> ${opts.out}`);
    }
    return 0;
  }

  const { records, errors } = await fetchAll(planned, {
    out: opts.out,
    force: opts.force,
    onProgress: (record) => {
      if (!opts.json) console.log(`ok   ${record.type.padEnd(8)} ${record.id} (${record.files} files, ${record.kb} KB)`);
    },
  });

  for (const failure of errors) {
    console.error(`warn ${failure.id}: ${failure.error}`);
  }

  if (opts.json) {
    console.log(JSON.stringify({ out: opts.out, records, errors }, null, 2));
  } else {
    const kb = records.reduce((total, record) => total + record.kb, 0);
    console.log(`\n${records.length} assets, ${kb} KB -> ${opts.out}`);
    console.log(`wrote ${opts.out}/ASSETS_LICENSE.md`);
  }

  return errors.length > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(`error: ${error?.message ?? error}`);
      process.exit(1);
    },
  );
}

export { main };
