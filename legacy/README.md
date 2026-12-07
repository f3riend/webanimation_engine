# Legacy snapshot (reference only)

Read-only reference for the TypeScript rewrite. **Not part of any production build.**

| File | Source | Notes |
| --- | --- | --- |
| `main3.js` | `documents/js/main3_clean.js` (6089 lines), byte-identical copy | The original `main3.js` (6057 lines) plus a storage adapter layer (`LocalStorageAdapter` / `FetchAdapter`) that was added later. Behaviour is otherwise identical; line numbers are shifted by ~32. |
| `index.html` | `documents/index.html`, byte-identical copy | Originally served as `index.php`. The `tweakpane` script tag is unused. It references `css/style.css` and `css/draggable.css`, which no longer exist. |

Not imported:

- `style.css`, `draggable.css`: missing from the source folder.
- `gsap.min.js`, `ScrollTrigger.min.js`, `ScrollSmoother.min.js` (GSAP 3.12.7): third-party. The vendored
  `ScrollSmoother` build carries the old Club GSAP licence header, so it is not redistributed here. The test
  harness loads GSAP (including ScrollSmoother, free since 3.13) from npm instead.
- Backend PHP files (`database3d.php`, ...): out of scope; never copied.
- 3D models and HDR files: large, mostly unlicensed; never committed. See `ASSETS.md`.

Known encoding issue: parts of `main3.js` contain mojibake (UTF-8 decoded as Windows-1252, e.g. `devre dÄ±ÅŸÄ±`).
This is left as is.
