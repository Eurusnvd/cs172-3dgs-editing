# Object-Level Repair in a 3D Gaussian Room

**CS172 Computer Vision I · Final Project**

We present a workflow for repairing individual objects in a 3D Gaussian Splatting scene reconstructed from one image. Smart Segment combines brush prompts, SAM masks and graph-based selection to isolate editable Gaussians. In a furnished room, we use saved selections for two armchairs and a table alongside previously completed image references and Tripo assets. A rule-based agent compares depth-based similarity alignment with a projective placement when needed, scores silhouettes and depth at three camera positions, and retains the original object if the fit is insufficient. After merging, the agent checks for newly exposed gaps and restores source Gaussians where coverage drops. We demonstrate how this feedback corrects a gap beneath the table and discuss residual artifacts at thin structures and contact boundaries.
