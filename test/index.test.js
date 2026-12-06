import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  classify,
  fileNameFromUrl,
  normaliseManifest,
  pickModel,
  pickTextureMaps,
  renderLicense,
  safeJoin,
} from '../src/index.mjs';
import { parseArgs } from '../bin/polyhaven-fetch.mjs';

describe('fileNameFromUrl', () => {
  it('strips directories and query strings', () => {
    assert.equal(fileNameFromUrl('https://dl.polyhaven.org/f/generator.gltf'), 'generator.gltf');
    assert.equal(fileNameFromUrl('https://dl.polyhaven.org/f/a.bin?token=1&x=2'), 'a.bin');
  });
});

describe('safeJoin', () => {
  it('keeps files inside the root', () => {
    const joined = safeJoin('public/assets', 'models/x/a.gltf');
    assert.match(joined, /models[\\/]x[\\/]a\.gltf$/);
  });

  it('refuses traversal from a remote manifest', () => {
    assert.throws(() => safeJoin('public/assets', '../../.ssh/id_rsa'), /outside output directory/);
    assert.throws(() => safeJoin('public/assets', '/etc/passwd'), /outside output directory/);
  });
});

describe('normaliseManifest', () => {
  it('accepts a bare list', () => {
    assert.deepEqual(normaliseManifest(['a', 'b']), [
      { id: 'a', type: 'auto' },
      { id: 'b', type: 'auto' },
    ]);
  });

  it('accepts models and textures', () => {
    assert.deepEqual(normaliseManifest({ models: ['m'], textures: ['t'] }), [
      { id: 'm', type: 'model' },
      { id: 't', type: 'texture' },
    ]);
  });

  it('tolerates junk', () => {
    assert.deepEqual(normaliseManifest(null), []);
    assert.deepEqual(normaliseManifest({ models: 'nope' }), []);
  });
});

describe('classify', () => {
  it('recognises models and textures', () => {
    assert.equal(classify({ gltf: { '1k': {} } }), 'model');
    assert.equal(classify({ Diffuse: { '1k': {} } }), 'texture');
    assert.equal(classify({ blend: {} }), 'model');
    assert.equal(classify({}), null);
    assert.equal(classify(null), null);
  });
});

describe('pickModel / pickTextureMaps', () => {
  const files = {
    gltf: {
      '1k': {
        gltf: {
          url: 'https://dl.polyhaven.org/f/generator.gltf',
          include: {
            'textures/generator_diff_1k.jpg': { url: 'https://dl.polyhaven.org/f/diff.jpg' },
            'generator.bin': { url: 'https://dl.polyhaven.org/f/generator.bin' },
          },
        },
      },
    },
  };

  it('returns the glTF entry and its includes', () => {
    const entry = pickModel(files, '1k');
    assert.equal(entry.url, 'https://dl.polyhaven.org/f/generator.gltf');
    assert.equal(Object.keys(entry.include).length, 2);
  });

  it('explains a missing resolution', () => {
    assert.throws(() => pickModel(files, '4k'), /No 4k glTF in manifest \(available: 1k\)/);
  });

  it('maps texture channels to stable names', () => {
    const texture = {
      Diffuse: { '1k': { jpg: { url: 'https://x/d.jpg' } } },
      Rough: { '1k': { jpg: { url: 'https://x/r.jpg' } } },
    };
    assert.deepEqual(
      pickTextureMaps(texture, '1k').map((map) => map.name),
      ['diff_1k.jpg', 'rough_1k.jpg'],
    );
  });

  it('fails loudly on an empty texture manifest', () => {
    assert.throws(() => pickTextureMaps({}, '1k'), /No 1k JPG maps/);
  });
});

describe('renderLicense', () => {
  it('groups models and textures with sizes', () => {
    const text = renderLicense([
      { id: 'generator', type: 'model', files: 3, kb: 512 },
      { id: 'concrete', type: 'texture', files: 2, kb: 900 },
    ]);
    assert.match(text, /CC0 1\.0 Universal/);
    assert.match(text, /- `generator` \(3 files, 512 KB\) — https:\/\/polyhaven\.com\/a\/generator/);
    assert.match(text, /- `concrete` \(2 files, 900 KB\)/);
    assert.match(text, /## Textures/);
  });

  it('says none when a section is empty', () => {
    assert.match(renderLicense([]), /_none_/);
  });
});

describe('CLI arguments', () => {
  it('parses ids and flags', () => {
    const opts = parseArgs(['generator', '--out', 'static/3d', '--res', '2k', '--dry-run']);
    assert.deepEqual(opts.ids, ['generator']);
    assert.equal(opts.out, 'static/3d');
    assert.equal(opts.res, '2k');
    assert.equal(opts.dryRun, true);
  });

  it('defaults sensibly', () => {
    const opts = parseArgs(['a']);
    assert.equal(opts.out, 'public/assets');
    assert.equal(opts.res, '1k');
    assert.equal(opts.type, 'auto');
    assert.equal(opts.force, false);
  });

  it('rejects bad values', () => {
    assert.throws(() => parseArgs(['--res', '8k']), /--res must be one of/);
    assert.throws(() => parseArgs(['--type', 'mesh']), /--type must be/);
    assert.throws(() => parseArgs(['--out']), /--out needs a value/);
    assert.throws(() => parseArgs(['--nope']), /Unknown option/);
  });
});
