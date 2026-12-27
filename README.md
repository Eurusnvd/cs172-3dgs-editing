# Beyond the First View

**Object-Level Completion and Agent-Assisted Editing of 3D Gaussian Scenes**

CS172 Computer Vision I · Final Project

[Explore the dorm](https://eurusnvd.github.io/cs172-3dgs-editing/) · [Redesign with a reference](https://eurusnvd.github.io/cs172-3dgs-editing/?phase=edit#demo) · [Methods](https://eurusnvd.github.io/cs172-3dgs-editing/#methods) · [Abstract](abstract.md)

## One room, two experiments

1. Reconstruct the original room from a single photograph. Orbit the scene and use **Compare** to inspect the initial SHARP rendering and the restored room from the same camera.
2. Redesign the restored room. Remove clothing, reconstruct the exposed bedding, and place four decorations from a second photograph. **Compare** now uses the restored room as the baseline.

**Replay** walks through a recorded run. **Layers** toggles individual additions. The browser renders Gaussian data in WebGL 2. The rule-based agent and model inference ran offline. Fallback images show recorded stages where live 3D is unavailable.

The [execution record](dorm/assets/report.json) includes candidate fit checks and matched-camera coverage measurements. The side views guided completion, and unseen geometry remains an estimate.

## Supporting experiments

- [Smart Segment](https://eurusnvd.github.io/cs172-3dgs-editing/experiments.html#selection) demonstrates how a stroke becomes a selection of 3D Gaussians.
- [Furniture replacement](https://eurusnvd.github.io/cs172-3dgs-editing/experiments.html#room) compares object placements in a living room.
- [RGB-D completion](https://eurusnvd.github.io/cs172-3dgs-editing/experiments.html#window) fills gaps near a window.
- [Gaussian painting](https://eurusnvd.github.io/cs172-3dgs-editing/experiments.html#stump) places custom brushes on a scanned tree stump.

## Local preview

This repository contains the website, viewer code and recorded demo assets. Serve the repository over HTTP, for example with `python -m http.server 8000`, then visit [localhost](http://localhost:8000/). No model server or API key is required.
