# 3D Model Anything

[![Watch the video: 3D Model Anything](docs/images/thumb-1.png)](https://www.youtube.com/watch?v=JGQCcCzuS88)

Capture a room on an iPhone, then use its geometry and photographs to build an editable Three.js scene with an AI coding agent.

[Open the office viewer](https://wesbos.github.io/3d-model-anything/) · [App support](https://wesbos.github.io/3d-model-anything/support.html)

This repository includes the **3D Model Anything iPhone app**, a **Three.js viewer**, the **scan-to-threejs agent skill**, and **Wes’s detailed office demo**.

The app records the evidence. The skill guides an agent through measurement, modeling and matched-camera visual comparisons. This is an iterative reconstruction workflow, not a one-click scan-to-perfect-model converter. The current workflow focuses on rooms and interiors.

## Run the viewer

Use Node.js 22.12+ (or a newer supported release).

```sh
npm ci
npm run dev
```

Open http://localhost:5188. Explore the office in dollhouse, walking, overhead, wireframe and knolling views. The playground is at `/play.html?room=office-v4&mode=fpv`.

```sh
npm run build
npm run preview
```

The demo includes the reconstructed office and selected textures. Original scans and photo collections are not distributed; Scan and Overlay are disabled for this example. Those modes remain available for your own rooms with reference assets.

## Import scans from other apps

Open **Import external scans** in the viewer sidebar (or visit `/import.html`). You can use a conventional phone camera and a third-party scanning app such as Scaniverse Classic instead of building the iOS capture app. No LiDAR sensor is required for importing.

- Import a textured **GLB**, an **OBJ** together with its MTL and referenced texture files, a standard mesh or point-cloud **PLY**, or a Gaussian splat **SPZ/PLY**. The file header determines how a PLY is rendered. SPZ is the preferred compact photorealistic format; GLB is the preferred mesh format.
- Import additional room scans and use **Top** view to place them together. Each scan has its own room name, translation (X east, Z south, Y height), rotation and uniform scale. Click **Place on plan** to move its center, or **Copy room alignment** only for exports that share a coordinate system.
- Add a PNG, JPG or WebP floor plan. Set its image width in metres, or enter a known measurement and click the ends of that line in Top view. This establishes a scale reference; registration of scans is manual, not automatic.
- Switch among **All layers**, **Geometry** and **Photorealistic** to compare the scan representations. In **Walk** mode, drag to look and use WASD/arrows or touch buttons, with Q/E to change height. The imported scan workspace is a free walkthrough, not a physics/collision model.
- Original files and placements are saved locally in the browser, without uploading scan data. Download the alignment JSON to back up placements (it does not contain the scans), and restore uniquely matching alignments after importing the original files. Export and keep your own scan files elsewhere, especially before clearing browser data or changing the viewer URL/origin.

This is a scan/reference workspace alongside the original editable Three.js reconstruction and `house-capture/5` pipeline. An imported mesh or splat is not automatically converted into individually editable walls and furniture; existing capture bundles continue to use the original workflow. Very large or compressed/unsupported assets can exceed browser memory or require conversion first. The importer limits individual scan files to 512 MB and each import to 1 GB. Use separate rooms for large spaces.

### Test imports

`npm run test:imports` checks the format classifier and validation. For end-to-end verification, install Chromium with `npx playwright install chromium` and run `npm run test:imports:browser`. Its fixtures are synthetic, not private house scans.

## Capture your own space

See [the iPhone app](apps/house-capture/README.md) for building with Xcode, device requirements, scanning and sharing. Scanning needs a LiDAR-equipped iPhone or iPad. Non-LiDAR devices can import and review scans.

The app is source-available here; an App Store release is a separate distribution step. Do not assume an App Store download is available yet.

For a free personal install from Windows, see [the AltStore Classic build guide](docs/ios-altstore.md).
The manual GitHub Actions workflow builds an unsigned IPA on a hosted Mac. AltStore signs it with your free Apple Account; signing must be refreshed every seven days.

Export a room or session through the system share sheet and extract it into an ignored `data/captures-in/<room>/` directory. Exports keep the existing `house-capture/5` contract; changing the app name does not change the files.

## Use the skill

The skill lives at `.agents/skills/scan-to-threejs/SKILL.md`. Open this repository in an agent that supports local skills and ask it to use **scan-to-threejs** with your extracted export. You can also copy that skill directory into your agent's skill directory; the companion viewer/runtime in this repo is still needed for its capture workflow.

Example request:

> Use scan-to-threejs to rebuild the room in data/captures-in/my-room. Inspect the measurements and photos, create an editable scene, and compare rendered views with the original photographs.

Start with [the format guide](.agents/skills/scan-to-threejs/references/house-capture.md) and [project layout](.agents/skills/scan-to-threejs/references/project-layout.md). Helpers need Python 3; photo comparisons need Pillow, and optional depth reconstruction needs NumPy, Open3D and Pillow. Capture scripts use the `agent-browser` CLI.

A new room goes in `demos/<id>/` and is registered in `demos/index.ts`. The office example retains its earlier reconstruction layers (`office-v2`, `office-latest`, `office-v4`) to preserve the final geometry.

## Privacy and licensing

Only the office example is distributed. No other rooms, connected-house layout, original scan bundles, or development Git history are included. Keep your captures private; inspect assets before publishing your own demo.

Reusable source code and the skill are MIT licensed. The supplied office images/textures have separate [asset terms](ASSETS-LICENSE.md). Third-party marks, artwork and depicted products are not licensed by the code license.

See [release status](docs/release-status.md) for validation and iPhone distribution steps.
