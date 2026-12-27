# Beyond the First View | Your own room

[中文快速上手](README.zh-CN.md) · [Download just the workflow](https://github.com/Eurusnvd/cs172-3dgs-editing/releases/download/workflow-v1.0.0/Beyond-the-First-View-workflow.zip) · [Recorded dorm demo](https://eurusnvd.github.io/cs172-3dgs-editing/)

Give the CLI a room photograph. It reconstructs the room, chooses **one object per run**, creates a 3D selection and optionally sends the isolated object to Tripo. You get an editable Gaussian `final.ply`, two side-view comparisons and a machine-readable decision report. No dorm assets, running editor, SSH account or lab network are needed for the public path.

| Step | Public path | Original research setup |
| --- | --- | --- |
| Room | Apple SHARP, run locally | SHARP |
| Agent | Grounding DINO ranks detections from a configurable vocabulary. SlimSAM predicts a mask from the selected box. | Same model family, room-specific prompts and placement rules |
| Selection | The project's Smart Segment projection and graph cut in Node.js, then a depth filter | Editor's Smart Segment core |
| Object | Tripo API v3, textured GLB sampled into DC Gaussians | Compatible self-hosted Tripo service returning native Gaussian PLY |
| Registration | Pose search, silhouette score and depth correspondences for a similarity transform | Local adaptation of the research fit and acceptance checks |
| Background | Side-view RGB and inverse-depth inpainting, then back-projection or a depth-guided SHARP pass | Private FLUX and LDCM checkpoints, then depth-guided SHARP |

The agent uses rules and vision models. It requires no LLM key. The CLI supports restoration and in-place replacement. The multi-object redesign choreography and painting tools remain separate parts of the project demo.

## Installation

Use 64-bit Python 3.10 or 3.11, Git and Node.js 18.3 or newer. Start with a CUDA-capable NVIDIA GPU. The tested machine had 8 GB of VRAM. CPU inference can be requested with `--device cpu` and can be very slow. Allow several GB of free storage for weights and intermediates. First use downloads model weights. Review the upstream terms for [SHARP](https://github.com/apple/ml-sharp), [Grounding DINO](https://huggingface.co/IDEA-Research/grounding-dino-tiny), [SlimSAM](https://huggingface.co/Zigeng/SlimSAM-uniform-77) and [Tripo](https://github.com/Tripo-Developer/tripo-python-sdk).

Extract the workflow ZIP and open a terminal in the folder containing `run.py`. Alternatively, clone the site and enter `workflow`.

```sh
git clone https://github.com/Eurusnvd/cs172-3dgs-editing.git
cd cs172-3dgs-editing/workflow
```

Create an isolated environment.

```sh
python -m venv .venv
```

Activate it with `.\.venv\Scripts\Activate.ps1` in PowerShell or `source .venv/bin/activate` in Bash. Install PyTorch and torchvision together using the [PyTorch installation selector](https://pytorch.org/get-started/locally/) for your driver. The example below uses CUDA 13.0, matching the test machine. Choose a compatible wheel index if your driver differs. Git is also needed when installing SHARP from the ZIP distribution.

```sh
python -m pip install --upgrade pip
python -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu130
python -m pip install -r requirements.txt
node --version
python -c "import torch, sharp, transformers, tripo3d, cv2, trimesh; print(torch.__version__, torch.cuda.is_available())"
python -m unittest -v test_workflow
```

The tests use synthetic data, the shipped Smart Segment implementation and mocked Tripo transport. They require no key, model downloads or credits. Node needs no npm install. The pinned SHARP source imports gsplat, but our side-view renderer runs on the CPU.

## First run

Place a photo in `inputs/room.jpg` or substitute any readable photo path. For best results, use an unobstructed object with a visible outline. Photo orientation and focal length are read by SHARP. Missing camera metadata introduces scale uncertainty.

```sh
python run.py inputs/room.jpg --out runs/my-room --prepare-only
```

Open `runs/my-room/detections.jpg`, `support.png` and `cutout.png`. The last image is the exact file submitted to Tripo. No image is sent during preparation. To change the chosen object, use another output folder and repeat the same options when resuming.

```sh
python run.py inputs/room.jpg --objects "stool,chair" --target 0 --out runs/seat --prepare-only
```

Set your own **Tripo API key** in this terminal. In PowerShell 7 use a masked prompt.

```powershell
$env:TRIPO_API_KEY = Read-Host 'Tripo API key' -MaskInput
```

In Bash use the following.

```bash
read -rsp 'Tripo API key: ' TRIPO_API_KEY
export TRIPO_API_KEY
echo
```

Now submit the reviewed cutout and finish the first run. **Tripo may charge credits.** Only the isolated PNG goes to Tripo. Check for stray background pixels before submitting. Never put keys in the website or a commit.

```sh
python run.py inputs/room.jpg --out runs/my-room --tripo api
```

This same command works from an empty run folder if you want a single uninterrupted run. It can submit the automatically selected cutout without a review. The default endpoint is global. Set `TRIPO_REGION=cn` for the China endpoint. This CLI reads process environment variables, without a dotenv loader.

## Review and edit

- **Restore** is the default. It retains all source splats and only adds supported candidate surfaces behind the observed front. The original image can still change because splats have finite extent and opacity.
- **Replace** removes the filtered selection only when the candidate passes. It keeps the part of the aligned candidate supported by the projected mask. It also checks the front view for gaps.
- **Reject** preserves the original object. A low silhouette score, poor depth agreement, flat geometry or too little supported surface can cause rejection. RGB-D still runs independently. Read `fit.json` before attributing any improvement to Tripo.

```sh
# Reuse the same generated candidate and compare replacement.
python run.py inputs/room.jpg --out runs/my-room --tripo api --mode replace
# Reuse that candidate with an additional depth-guided SHARP pass.
python run.py inputs/room.jpg --out runs/my-room --tripo api --rgbd sharp --angle 20
# Skip Tripo entirely if you already have a compatible object.
python run.py inputs/room.jpg --out runs/local --asset chair.glb --objects chair
```

Each run directory belongs to one photo, vocabulary, target index and candidate source. The program caches the base room, selection and generated asset. Export files at the run root describe the **latest** successful invocation. Copy `final.ply`, `report.json` and `fit.json` before changing settings if you need both exports. The source photo is never modified.

| Output inside the run folder | What to check |
| --- | --- |
| `source.ply`, `camera.json` | Original reconstruction and intrinsics. Positive camera z, x right, y down. |
| `proposals.json`, `detections.jpg` | Ranked zero-based proposals. The score penalizes clipping and object size extremes. |
| `mask.png`, `support.png`, `object-ids.bin`, `selection.ply` | SAM mask, depth-filtered 3D selection projected to the photo, little-endian uint32 IDs and Gaussian subset. |
| `cutout.png`, `candidate.ply`, `aligned.ply` | Tripo input, candidate and aligned candidate. An aligned file can still be rejected. |
| `fit.png`, `fit.json` | White overlap, red candidate-only and cyan target-only. IoU is measured on a 128×128 crop using projected samples. |
| `restore/local/left/`, `restore/local/right/` | `before.png`, `holes.png`, `after.png`, camera, depth and coverage. Folder names follow mode and RGB-D backend. |
| `final.ply`, `report.json` | Merged scene and the decisions that produced it. Import the PLY into a Gaussian viewer such as [SuperSplat](https://github.com/playcanvas/supersplat). |

## Controls and recovery

| Setting | Effect |
| --- | --- |
| `--objects "chair,lamp,backpack"`, `--target 0` | Choose the English categories and zero-based rank. The default list is in `prepare.py`. |
| `--min-iou 0.60`, `--angle 16` | Minimum silhouette IoU and orbit angle in degrees, 3–35. Increasing the angle can expose content the photo never saw. |
| `--rgbd local` | Render continuous alpha, straight RGB and strongest-contribution z. Inpaint RGB with Telea and inverse depth with Navier–Stokes. Add points only in low-coverage pixels within 24 pixels of observed support. |
| `--rgbd sharp` | Use the same local fills and repeat completed depth across SHARP's depth layers with a temporary inference hook. Filter the resulting camera-space Gaussians by depth, coverage and source visibility. Experimental and slower. |
| `SHARP_CHECKPOINT`, `DINO_MODEL`, `SAM_MODEL` | Optional local SHARP state dict and Hugging Face model directories or IDs. Defaults use the official SHARP weights, `IDEA-Research/grounding-dino-tiny` and `Zigeng/SlimSAM-uniform-77`. |

**Interrupted generation.** Re-run with the same arguments to resume a task with a saved ID. If `task.json` has a null ID, the program refuses to submit again. Check your Tripo account. If the task exists, enter its matching task ID in the `id` field and retry. Only start a fresh submission after confirming the earlier one was never accepted or after deciding to pay for another task. Keep run folders and task IDs private.

**No detection or a poor crop.** Try a different category or rank in a new folder. The foreground filter can miss thin or reflective parts. A single photo cannot establish true hidden geometry. Reduced low-alpha coverage measures how many rendered pixels are covered, not whether their colors or depths are correct.

## Research services

The public setup above is self-contained apart from downloading weights and using a personal Tripo account. The following are optional integrations.

- `--tripo server` uses `TRIPO_SERVER_URL` and optionally `TRIPO_SERVER_TOKEN`. The service must accept a base64 PNG at `POST /v1/agent/generate`, provide `job.job_id`, expose `GET /v1/jobs/{id}` and return a Gaussian PLY under `job.result.outputs[].url_path` on success. See `generate.py`. Use a trusted server with HTTPS.
- `--rgbd external` invokes a trusted Python file named by `RGBD_SCRIPT` as `python script.py INPUT_DIR OUTPUT_DIR`. It can transmit **entire room views**. Input files are `input_rgb.png` (straight RGB), `continuous_alpha.npy`, `depth.npy` (camera z in scene units) and `camera.json`. Write same-size `rgb.png` and positive finite `depth.npy`. Optional outputs are `camera.ply` in the view's camera coordinates and `uncertainty_log_depth.npy`. The fusion step stays local.
- `lab_rgbd.py` is an adapter for operators who already have the research checkout, private checkpoints, configured inference services and access permissions. Set `RGBD_SCRIPT` to its absolute path and `LAB_RGBD_ROOT` to that checkout. Override `LAB_RGBD_CONFIG` if needed. The lab software, credentials, FLUX/LDCM weights and source photos are excluded.

## Validation and source

On a separate room photo, SHARP produced 1,179,648 splats. With `--objects stool`, Smart Segment plus the depth filter kept 18,654 splats. The research Tripo service returned 262,144 splats. The candidate passed with 0.806 cropped silhouette IoU. Restore added 176,359 candidate splats. At ±16°, low-coverage pixels fell from 1,626 and 774 to 0 and 0 using local back-projection, or 4 and 0 using the additional SHARP pass. These are one example's measurements.

Development checks used Windows, Python 3.10, PyTorch 2.12.1 with CUDA 13.0, locally cached model weights and the pinned upstream SHARP code. The public Tripo adapter was checked with the actual Python SDK, mocked network responses and a textured GLB. A billable public API submission and a fresh machine installation were not verified. The original neural service requires separate access.

The checked-in `smart-segment/segment.cjs` runs directly. Its TypeScript sources and the PlayCanvas license notice are included. To rebuild it from the `smart-segment` directory, run `npx --yes esbuild@0.28.1 scripts/cs172_replica_segment.ts --platform=node --bundle --outfile=segment.cjs`.
