# polyhaven-fetch

<p>
  <a href="https://github.com/intisor/polyhaven-fetch/actions/workflows/test.yml"><img alt="tests" src="https://github.com/intisor/polyhaven-fetch/actions/workflows/test.yml/badge.svg"></a>
  <img alt="node" src="https://img.shields.io/badge/node-%E2%89%A518-339933?style=flat-square&labelColor=111">
  <img alt="dependencies" src="https://img.shields.io/badge/dependencies-0-2ea44f?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-16_passing-2ea44f?style=flat-square">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-blue?style=flat-square">
</p>

**CC0 glTF models and PBR textures, straight into your project.** No API key, no Chromium,
no dependencies.

> Agents and editors: [`llms.txt`](llms.txt) is the machine-readable spec — manifest shape,
> the path-traversal guard, and the file layout the glTF expects.

```bash
npx polyhaven-fetch portable_generator exterior_aircon_unit
```

```
ok   model    portable_generator       (6 files, 1483 KB)
ok   model    exterior_aircon_unit     (4 files, 967 KB)
wrote public/assets/ASSETS_LICENSE.md
```

```
public/assets/
├── models/
│   └── portable_generator/
│       ├── portable_generator_1k.gltf
│       ├── portable_generator.bin
│       └── textures/…
└── ASSETS_LICENSE.md
```

## Why

Every "add a 3D model" tutorial ends with *"download it from the site and drag it into your
project"*. That is fine once. It is not fine when the model is on six machines, when a
teammate clones the repo, or when CI needs the asset to build the scene. This makes asset
fetching a command you can put in `postinstall`.

Poly Haven assets are CC0, so there is nothing to license-manage — the generated
`ASSETS_LICENSE.md` is provenance, not obligation.

## Usage

```bash
# find ids first
polyhaven-fetch --search "aircon"

# download, choosing resolution and destination
polyhaven-fetch concrete_floor_02 --res 2k --out static/assets

# a texture, explicitly
polyhaven-fetch corrugated_iron_02 --type texture

# check the plan without downloading
polyhaven-fetch generator --dry-run

# re-download everything (default skips files that already exist)
polyhaven-fetch --from assets.json --force
```

`assets.json` keeps the set reviewable in git:

```json
{
  "models": ["portable_generator", "exterior_aircon_unit"],
  "textures": ["concrete_floor_02"]
}
```

## Options

| Flag | Default | |
| :--- | :--- | :--- |
| `--out <dir>` | `public/assets` | where files land |
| `--res <1k\|2k\|4k>` | `1k` | resolution for models and maps |
| `--type <model\|texture\|auto>` | `auto` | auto reads the manifest |
| `--from <file>` | — | JSON manifest of ids |
| `--search <query>` | — | list matching ids and exit |
| `--dry-run` | off | resolve and print, download nothing |
| `--force` | off | overwrite existing files |
| `--json` | off | machine-readable output |

## Behaviour worth knowing

- **Existing files are skipped.** `--force` to override. A second run is nearly free.
- **Paths from the manifest are sandboxed.** Poly Haven's response names the files it
  includes; `safeJoin` refuses anything that resolves outside `--out`, so a hostile or
  broken manifest cannot write to `~/.ssh`.
- **`ASSETS_LICENSE.md` is rewritten every run** from what actually succeeded, so the file
  never claims an asset you do not have.
- **A failed file does not abort the run.** Other assets still land, the error is printed,
  and the exit code is `1` so CI notices.
- **1k is the default on purpose.** glTF+1k is usually under 2 MB per prop — fine for a web
  scene, and indistinguishable at normal viewing distance.

## Test

```bash
npm test    # node --test, 16 assertions, no network
```

Covers argument parsing, manifest normalisation, the traversal guard, map naming and the
licence writer. The network path is exercised by `--dry-run`.

## License

MIT © 2026 Abdulawwal Intisor. Assets fetched are CC0 1.0; this tool is not affiliated with
Poly Haven.

---

<sub>Built by **[INTItech.dev](https://intitech.dev)** — Intisor Abdulawwal</sub>
