# Third-party and test assets

Only small assets with a verified licence are committed, all under `test-assets/`.
Large production or demo models are never committed. Tests that need them read the
`LEGACY_ASSETS_DIR` environment variable and are skipped when it is unset (see `.env.example`).

| Path                                                                | Source                                                                                   | Licence                                                                                            | Attribution                                                                                                        |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `test-assets/models/box-animated/BoxAnimated.glb`                   | https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/BoxAnimated          | CC-BY-4.0 (see bundled `LICENSE.md`)                                                               | © 2017 Cesium                                                                                                      |
| `test-assets/models/fox/Fox.glb`                                    | https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox                  | Model CC0-1.0; rigging & animation CC-BY-4.0; glTF conversion CC-BY-4.0 (see bundled `LICENSE.md`) | Model: PixelMannen (CC0). Rigging & animation: © 2014 tomkranis. glTF conversion: © 2017 @AsoboStudio and @scurest |
| `test-assets/hdri/studio_small_09_1k.hdr`                           | https://polyhaven.com/a/studio_small_09 (1k HDR, md5 `d5d7eb9d26d341d6aa4d11c1a54fd97c`) | CC0-1.0 (https://polyhaven.com/license)                                                            | Sergej Majboroda / Poly Haven (attribution not required)                                                           |
| `test-assets/models/two-boxes-obj/two-boxes.{obj,mtl}`              | Authored for this project                                                                | CC0-1.0                                                                                            | —                                                                                                                  |
| `test-assets/models/quad-fbx/` (`quad.fbx`, `textures/checker.png`) | Authored for this project (hand-written ASCII FBX 7.3, generated 64×64 PNG)              | CC0-1.0                                                                                            | —                                                                                                                  |

Licences were checked on 2026-12-07 against each asset's `README.md` / `LICENSE.md` in the source repository
or the Poly Haven API.

Not used: `flying-bee` from the legacy asset folder has no licence information.
