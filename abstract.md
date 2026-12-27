# Beyond the First View

**Object-Level Completion and Agent-Assisted Editing of 3D Gaussian Scenes**

CS172 Computer Vision I · Final Project

A single photo gives us a room we can look around. Move the camera, though, and gaps appear beside the furniture. Remove a shirt from the bed and the fabric underneath is missing. We built a workflow for completing and editing 3D Gaussian scenes while preserving the original view.

Starting from a SHARP reconstruction, Smart Segment maps image masks to editable groups of 3D Gaussians. We align Tripo models to the original objects using silhouettes and depth, check the fit against visible surfaces, and add compatible geometry behind them. We use RGB-D completion to fill exposed background regions.

In our dorm room experiment, a rule-based agent accepts four of five furniture candidates and keeps the original desk lamp after a poor match. We then remove clothing, repair the bedding and place four objects from a second photograph. A separate brush tool lets artists paint directly on scanned or generated surfaces. Our comparisons measure coverage and preservation of the original rendering. A single photograph cannot verify hidden geometry.

[Explore the dorm room](https://eurusnvd.github.io/cs172-3dgs-editing/) · [Inspect the execution record](https://eurusnvd.github.io/cs172-3dgs-editing/dorm/assets/report.json)
