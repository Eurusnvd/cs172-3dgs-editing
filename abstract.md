# Beyond the First View

**Object-Level Completion and Agent-Assisted Editing of 3D Gaussian Scenes**

CS172 Computer Vision I · Final Project

A single photograph can produce a convincing 3D Gaussian scene from the original viewpoint. When the camera moves, missing surfaces become visible. We study whether we can repair individual objects and their surroundings while preserving the original view.

Smart Segment uses a brush stroke or a detection box to prompt image segmentation. We project Gaussian centers onto the mask and refine the selection with a 3D graph cut. For an armchair, we use a hand-cut reference, fill the occluded upholstery with GPT Image and align a Tripo model using silhouette and depth. In three additional rooms, we retain the source Gaussians and add compatible object surfaces and RGB-D background patches.

Across four additional virtual views, low-coverage pixel counts fell by 60.4% in the dorm, 19.9% in the sunroom and 18.5% in the bedroom. All three rooms still had gaps at larger angles. Verifying the hidden geometry would require independent observations.

[Compare repairs in three rooms](https://eurusnvd.github.io/cs172-3dgs-editing/repair.html) · [Explore the dorm](https://eurusnvd.github.io/cs172-3dgs-editing/#demo) · [Download the measurements](https://eurusnvd.github.io/cs172-3dgs-editing/assets/repair/measurements.json)
