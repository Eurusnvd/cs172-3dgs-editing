# Beyond the First View

**Object completion and surface painting in 3D Gaussian scenes**

CS172 Computer Vision I · Final Project

A chair reconstructed from one photograph can look convincing from the front while missing most of its back. We use a brush stroke to identify the chair in a 3D Gaussian scene. Three points prompt the Segment Anything Model. Depth and a 3D graph cut turn the image mask into an editable group of Gaussians. For this chair, GPT Image completes a hand-cut reference and TripoSplat generates a replacement. We fit a 3D similarity transform to depth correspondences. The fitted silhouette reaches 87.9% IoU in the fitting view, with the book left in place. A surface brush also lets artists attach 3D assets to cloth or bark. The unseen geometry still requires independent verification.

[Try the surface brush](https://eurusnvd.github.io/cs172-3dgs-editing/experiments.html#paint) · [Inspect the chair](https://eurusnvd.github.io/cs172-3dgs-editing/#chair-view)
