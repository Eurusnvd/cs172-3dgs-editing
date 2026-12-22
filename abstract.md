# Object-Level Repair in a 3D Gaussian Room

**CS172 Computer Vision I · Final Project**

We present a workflow for editing 3D Gaussian scenes reconstructed from a single image. SHARP can preserve the appearance of the input view while revealing stretched colors and missing surfaces as the camera moves. In one furnished room, we use Smart Segment selections and Tripo assets to rebuild two armchairs and a table. A rule-based agent evaluates candidate placements from three views, checks silhouette overlap and depth, and restores source Gaussians where replacement opens gaps. For the background, we sample completed RGB-D side views to extend the floor and wall. A separate plane approximates the distant view through the window. Our interactive viewer renders the original and repaired scenes from the same moving camera, so viewers can inspect both the recovered surfaces and the remaining artifacts.
