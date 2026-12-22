# Repair and Paint 3D Gaussian Scenes

**CS172 Computer Vision I · Final Project**

We present a workflow for repairing and painting 3D Gaussian scenes. A room reconstructed from a single photo can look convincing from the input view, yet reveal missing surfaces and stretched colors when the camera moves. We use Smart Segment selections and Tripo assets to rebuild two armchairs and a table. A rule-based agent checks placement against silhouettes and depth across three views, then restores source Gaussians where replacement opens gaps. We extend the floor and wall using completed RGB-D views and approximate the distant landscape on a separate plane. In a second room, we examine how depth-guided completion fills gaps around a window. Finally, a surface brush places 3D Gaussian assets along a stroke. We demonstrate it on a scanned tree stump and let visitors paint on all three scenes, orbit the camera and compare edits from the same viewpoint.
