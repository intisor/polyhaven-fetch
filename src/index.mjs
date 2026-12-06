/**
 * polyhaven-fetch — pull CC0 glTF models and PBR textures into a project folder.
 *
 * Poly Haven's API needs no key and its assets are CC0, so this is just:
 * read the manifest, download the files it names, write an attribution file.
 * Node built-in fetch only — no Chromium, no npm dependencies.
 */

import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

export const API = 'https://api.polyhaven.com';
export const SITE = 'https://polyhaven.com';

export const DEFAULT_OUT = 'public/assets';
export const RESOLUTIONS = ['1k', '2k', '4k'];
export const USER_AGENT = 'polyhaven-fetch/0.1 (+https://github.com/intisor/polyhaven-fetch)';

/* ------------------------------------------------------------------ pure helpers */

/** Filename from a URL, without query strings. */
export function fileNameFromUrl(url) {
  const clean = String(url).split('?')[0].split('#')[0];
  return clean.slice(clean.lastIndexOf('/') + 1);
}

/**
 * Join a *remote-supplied* relative path onto a local root, refusing escapes.
 * The manifest decides these names, so `../../.ssh/id_rsa` must not win.
 */
export function safeJoin(root, relative) {
  const base = resolve(root);
  const target = resolve(base, relative);
  if (target !== base && !target.startsWith(base + sep)) {
    throw new Error(`Refusing path outside output directory: ${relative}`);
  }
  return target;
}

/** `{ models: [...] }` -> `[{ id, type }]`, tolerating a bare id list. */
export function normaliseManifest(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input.map((id) => ({ id: String(id), type: 'auto' }));
  const out = [];
  for (const [type, ids] of [
    ['model', input.models],
    ['texture', input.textures],
    ['auto', input.assets],
  ]) {
    if (!Array.isArray(ids)) continue;
    for (const id of ids) out.push({ id: String(id), type });
  }
  return out;
}

/** Guess the asset type from a Poly Haven `/files/{id}` payload. */
export function classify(files) {
  if (!files || typeof files !== 'object') return null;
  if (files.gltf) return 'model';
  if (files.Diffuse || files.Rough || files.Normal) return 'texture';
  if (files.blend || files.fbx) return 'model';
  return null;
}

/** Manifest entry for a model at a resolution, or a helpful error. */
export function pickModel(files, resolution) {
  const entry = files?.gltf?.[resolution]?.gltf;
  if (!entry?.url) {
    const available = files?.gltf ? Object.keys(files.gltf).join(', ') : 'none';
    throw new Error(`No ${resolution} glTF in manifest (available: ${available})`);
  }
  return entry;
}

const TEXTURE_MAPS = [
  ['Diffuse', 'diff'],
  ['Rough', 'rough'],
  ['Normal', 'nor'],
];

/** `[{ kind, url, name }]` for the texture maps that exist at this resolution. */
export function pickTextureMaps(files, resolution) {
  const out = [];
  for (const [key, prefix] of TEXTURE_MAPS) {
    const url = files?.[key]?.[resolution]?.jpg?.url;
    if (!url) continue;
    out.push({ kind: key, url, name: `${prefix}_${resolution}.jpg` });
  }
  if (out.length === 0) {
    throw new Error(`No ${resolution} JPG maps in texture manifest`);
  }
  return out;
}

/** The `ASSETS_LICENSE.md` body. Attribution is not required for CC0; this is a courtesy. */
export function renderLicense(records) {
  const models = records.filter((r) => r.type === 'model');
  const textures = records.filter((r) => r.type === 'texture');
  const line = (r) => `- \`${r.id}\` (${r.files} files, ${r.kb} KB) — ${SITE}/a/${r.id}`;

  return [
    '# CC0 assets',
    '',
    `Retrieved from [Poly Haven](${SITE}) under the **CC0 1.0 Universal** licence.`,
    'No attribution is required; this file exists so the provenance of the binaries is not a mystery.',
    '',
    `Generated ${new Date().toISOString().slice(0, 10)} by polyhaven-fetch.`,
    '',
    '## Models (glTF)',
    models.length ? models.map(line).join('\n') : '_none_',
    '',
    '## Textures (PBR JPG)',
    textures.length ? textures.map(line).join('\n') : '_none_',
    '',
  ].join('\n');
}

/* ------------------------------------------------------------------ network */

async function getJson(url, timeoutMs = 15000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function download(url, dest, { force }) {
  if (!force) {
    try {
      const info = await stat(dest);
      if (info.size > 0) return { bytes: 0, skipped: true };
    } catch {
      // not there yet
    }
  }
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, bytes);
  return { bytes: bytes.length, skipped: false };
}

export async function filesFor(id) {
  return getJson(`${API}/files/${id}`);
}

/** Resolve ids to concrete asset records without downloading anything. */
export async function plan(ids, { out = DEFAULT_OUT, resolution = '1k' } = {}) {
  const planned = [];
  for (const entry of ids) {
    const id = typeof entry === 'string' ? entry : entry.id;
    const hinted = typeof entry === 'string' ? 'auto' : entry.type;
    const files = await filesFor(id);
    const type = hinted === 'auto' ? classify(files) : hinted;
    if (!type) throw new Error(`Cannot tell whether "${id}" is a model or a texture; pass --type`);

    if (type === 'model') {
      const gltf = pickModel(files, resolution);
      const rel = `models/${id}/${fileNameFromUrl(gltf.url)}`;
      const downloads = [{ url: gltf.url, path: safeJoin(out, rel) }];
      for (const [relPath, info] of Object.entries(gltf.include ?? {})) {
        if (info?.url) downloads.push({ url: info.url, path: safeJoin(out, `models/${id}/${relPath}`) });
      }
      planned.push({ id, type, entry: rel, downloads });
    } else {
      const maps = pickTextureMaps(files, resolution);
      planned.push({
        id,
        type,
        entry: `textures/${id}/${maps[0].name}`,
        downloads: maps.map((map) => ({ url: map.url, path: safeJoin(out, `textures/${id}/${map.name}`) })),
      });
    }
  }
  return planned;
}

/** Download a plan and write the provenance file. */
export async function fetchAll(planned, { out = DEFAULT_OUT, force = false, onProgress = () => {} } = {}) {
  const records = [];
  const errors = [];

  for (const item of planned) {
    let bytes = 0;
    let files = 0;
    for (const download_ of item.downloads) {
      try {
        const result = await download(download_.url, download_.path, { force });
        bytes += result.bytes;
        files += 1;
      } catch (error) {
        errors.push({ id: item.id, url: download_.url, error: String(error?.message ?? error) });
      }
    }
    const record = { id: item.id, type: item.type, entry: item.entry, files, kb: Math.round(bytes / 1024) };
    records.push(record);
    onProgress(record, errors.length);
  }

  await mkdir(resolve(out), { recursive: true });
  await writeFile(resolve(out, 'ASSETS_LICENSE.md'), renderLicense(records), 'utf8');
  return { records, errors };
}

/** Search by name. Poly Haven returns `{ id: info }`. */
export async function search(query, limit = 10) {
  const res = await getJson(`${API}/assets?t=all`);
  const needle = query.toLowerCase();
  return Object.entries(res)
    .filter(([id, info]) => id.includes(needle) || String(info?.name ?? '').toLowerCase().includes(needle))
    .slice(0, limit)
    .map(([id, info]) => ({
      id,
      name: info?.name ?? id,
      categories: info?.categories ?? [],
      downloads: info?.download_count ?? 0,
    }));
}

/** Read a `--from` manifest file, or return an empty list. */
export async function readManifest(path) {
  if (!path) return [];
  const text = await readFile(path, 'utf8');
  return normaliseManifest(JSON.parse(text));
}
