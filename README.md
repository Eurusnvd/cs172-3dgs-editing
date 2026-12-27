# Beyond the First View

**Object Completion and Surface Painting in 3D Gaussian Scenes**

CS172 Computer Vision I · Final Project

[Open the project](https://eurusnvd.github.io/cs172-3dgs-editing/) · [Watch the editor walkthrough](https://eurusnvd.github.io/cs172-3dgs-editing/#walkthrough) · [Offline dorm demo](https://github.com/Eurusnvd/cs172-3dgs-editing/releases/latest/download/Beyond-the-First-View.zip) · [Read the abstract](abstract.md)

## From brush to bloom

[Try the brush](https://eurusnvd.github.io/cs172-3dgs-editing/experiments.html#paint). Drag across the cloth in Paint mode and switch to Orbit. In [Repair agent](https://eurusnvd.github.io/cs172-3dgs-editing/experiments.html#room), raise the minimum overlap from 70% to 75% to keep the original table while replacing both chairs.

The [38-second recording](assets/walkthrough/brush-workshop.mp4) follows a scripted pointer through SuperSplat and the web viewer. It uses a saved armchair reference and a cached TripoSplat model. We shortened the alignment wait. The [short film](https://eurusnvd.github.io/cs172-3dgs-editing/#film) adds sound and rendered scenes. Its gold particles mark 5,029 source Gaussians recovered in a separate three-object experiment.

- [Turn the armchair](https://eurusnvd.github.io/cs172-3dgs-editing/#chair-view) to compare the selected surface with the aligned model. A single photograph cannot confirm the hidden shape.
- [Inspect the chair base](https://eurusnvd.github.io/cs172-3dgs-editing/#chair-coverage) after replacement. The [six additional views](assets/walkthrough/chair-coverage.json) measure newly exposed gaps.
- [Replay the eight flowers](https://eurusnvd.github.io/cs172-3dgs-editing/experiments.html#paint) or draw your own stroke, then orbit the table.
- [Compare three rooms](https://eurusnvd.github.io/cs172-3dgs-editing/repair.html) to inspect whole-frame coverage at five camera angles.

The source includes the films and local web fonts. Run `python tools/package.py` from this checkout to build the complete offline edition. Font licenses are in [assets/fonts](assets/fonts/).

## Run on your own room photo

[English setup and API guide](workflow/README.md) · [中文快速上手](workflow/README.zh-CN.md) · [Download the workflow ZIP](https://github.com/Eurusnvd/cs172-3dgs-editing/releases/download/workflow-v1.0.0/Beyond-the-First-View-workflow.zip)

The [Python workflow](workflow/) accepts a new photo and produces a Gaussian PLY. It runs SHARP, ranks objects with a rule-based agent using Grounding DINO and SlimSAM, and calls our Smart Segment graph cut. Review the cutout locally before sending it to Tripo. The agent checks the candidate against the original silhouette and depth, then repairs gaps in side views with RGB-D completion.

After [installing the model environment](workflow/README.md#installation), run these commands from the `workflow` folder.

```sh
python run.py room.jpg --out runs/my-room --prepare-only
# Inspect runs/my-room/cutout.png and set TRIPO_API_KEY before continuing.
python run.py room.jpg --out runs/my-room --tripo api
```

The second command can spend Tripo credits. It writes `final.ply` and `report.json` under the run folder. The public path uses a textured GLB and local RGB-D repair. The [original services](workflow/README.md#research-services) remain optional for teams with access. The browser viewer never asks for API keys.

## Try the demo without installing software

Download **Beyond-the-First-View.zip** from [Releases](https://github.com/Eurusnvd/cs172-3dgs-editing/releases/latest), extract the entire folder and open **index.html** in desktop Chrome or Edge. You can disconnect from the internet. The release includes the three supporting scenes and both brush assets. GitHub’s automatic source archives need a local server.

1. Open **Dorm viewer** from Project notes. Turn the reconstructed dorm to +26°. Press **Compare** and drag the divider across the window. Both views use the same camera.
2. Choose **Redesign** and press **Replay**. Pause at **Repair the bedding** to inspect the surface before the cushions arrive. The comparison now starts from the restored dorm.
3. Open **Layers**, choose the objects you want and click **Export scene as PLY**. Share the exported scene or open it in a Gaussian splat editor. Allow up to 145 MB per export.
4. Open **experiments.html** and select **Tree stump**. Choose **Paint**, draw on the bark, then switch to **Orbit** to inspect the brush marks.

Each browser edits a local copy. Changes reset on reload. PLY export covers the dorm scene at the selected stage, with its enabled layers. Comparison dividers, temporary highlights and brush marks in other scenes are excluded.

## Run the website from source

With Node.js 18.3 or later, run the following in a terminal. No npm install, model server or API key is required.

```sh
git clone https://github.com/Eurusnvd/cs172-3dgs-editing.git
cd cs172-3dgs-editing
npm start
```

Open [127.0.0.1:8000](http://127.0.0.1:8000/). If that port is in use, run `node tools/preview.cjs 0` to select a free one. Press Ctrl+C to stop. Python users can also serve the source folder with `python -m http.server 8000 --bind 127.0.0.1`.

## Reassemble the dorm and test a different decision

The command line runs on CPU, including in the extracted offline release. It re-evaluates the object acceptance rules against the [recorded measurements](dorm/assets/report.json), combines the selected Gaussian layers, and optionally writes a binary PLY. Run each export with a fresh filename.

```sh
npm test
node tools/dorm.cjs --stage restored
node tools/dorm.cjs --stage restored --min-iou 0.80 --out stricter.ply
node tools/dorm.cjs --stage redesigned --omit panda --omit donut --out my-room.ply
```

At 0.60 the chair passes. At 0.80 its 0.681 silhouette IoU fails and 145,429 added splats drop out. The source chair stays. The background remains fixed in this comparison. The white desk lamp failed the original checks and has no extra geometry in the package.

| Stage | Contents | Default splat count |
| --- | --- | ---: |
| source | Initial SHARP room | 1,179,648 |
| objects | Source and four accepted object layers | 1,623,043 |
| restored | Objects with the completed background | 1,750,098 |
| removed | Restored dorm with clothing removed | 1,731,265 |
| repaired | Repaired bedding before placement | 1,778,938 |
| redesigned | Four added decorations | 2,524,366 |

Use `node tools/dorm.cjs --help` for layer names. The default tests check all six stages, candidate decisions, layer counts, finite PLY values and unit quaternions. The exporter decodes the public quantized data to degree-zero Gaussian PLY with DC color, opacity logits, log scales and normalized rotations. It preserves the scene coordinates and approximates the original values.

## What runs locally

- **Live** — WebGL 2 rendering, orbiting, comparisons, changing layers, brush placement, furniture threshold experiments and PLY assembly. The JavaScript worker sorts Gaussians as the camera moves.
- **Recorded in the viewer** — the dorm detections, Smart Segment results, Tripo candidates, alignment measurements, neural RGB-D repair and placement poses. Use the [separate CLI](workflow/) to run the reconstruction and object editing steps on new photos.
- **Evaluation** — the side views guided completion. Coverage and source-view appearance do not establish the true geometry of hidden surfaces.

## Supporting experiments

- [Smart Segment](https://eurusnvd.github.io/cs172-3dgs-editing/#methods) shows the stroke, image mask and resulting 3D selection.
- [Furniture replacement](https://eurusnvd.github.io/cs172-3dgs-editing/experiments.html#room) compares candidate placements.
- [RGB-D completion](https://eurusnvd.github.io/cs172-3dgs-editing/experiments.html#window) fills gaps near a window.
- [Gaussian painting](https://eurusnvd.github.io/cs172-3dgs-editing/experiments.html#stump) places custom brushes on a scanned tree stump.

## Contributing and rebuilding the release

Fork the repository, create a branch, and run `npm test` before submitting a pull request. For viewer changes, include the scene, browser and steps to reproduce. Keep personal photos, model weights, access keys, private service addresses and generated PLY files out of commits.

From a source checkout, run `python tools/package.py` with Python 3.9+ to create `dist/Beyond-the-First-View.zip`. The packer checks scene lengths and ZIP integrity. It wraps each compressed binary as a local script so a file-based browser session can load each scene on demand.

If the browser shows still frames, check WebGL 2, hardware acceleration and available memory. A managed browser may block local scripts. Use the loopback server or the published website in that case.


## References

- [3D Gaussian Splatting](https://repo-sam.inria.fr/fungraph/3d-gaussian-splatting/) and [Apple SHARP](https://machinelearning.apple.com/research/sharp-monocular-view) for view synthesis.
- [Segment Anything](https://github.com/facebookresearch/segment-anything) and [GaussianCut](https://arxiv.org/abs/2411.07555) for selection.
- [TripoSplat](https://www.tripo3d.ai/research/triposplat) generated the Gaussian chair used in the recorded example. The standalone workflow supports other backends.
- [SuperSplat](https://github.com/playcanvas/supersplat), [Splat Painting](https://splatpainting.github.io/), [CAST](https://arxiv.org/abs/2502.12894) and [Splagent](https://xuqianren.github.io/Splagent/) for editing and related work.
