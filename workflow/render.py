"""CPU Gaussian rasterizer with no CUDA compiler or browser dependency."""
from pathlib import Path
import subprocess

import numpy as np
from scipy.spatial.transform import Rotation

from scene import QUAT, SCALE, colors, cols


def render(scene, cam):
    view = np.array(cam['world_to_camera'], np.float32)
    r = view[:3, :3]
    xyz = cols(scene) @ r.T + view[:3, 3]
    q = np.roll(cols(scene, QUAT), -1, axis=1)
    axes = r @ Rotation.from_quat(q).as_matrix().astype('f4')
    axes *= np.exp(cols(scene, SCALE).clip(-20, 10))[:, None, :]
    opacity = 1 / (1 + np.exp(-scene['opacity'].clip(-30, 30)))
    packed = np.column_stack([xyz, opacity, colors(scene), axes.reshape(-1, 9)])
    packed = packed[np.argsort(xyz[:, 2])].astype('<f4', copy=False)
    params = [str(cam[k]) for k in ('width', 'height', 'fx', 'fy', 'cx', 'cy')]
    buf = subprocess.run(['node', str(Path(__file__).with_suffix('.cjs')), *params],
                         input=packed.tobytes(), stdout=subprocess.PIPE, check=True).stdout
    raster = np.frombuffer(buf, '<f4').reshape(cam['height'], cam['width'], 5)
    alpha = raster[..., 3]
    rgb = np.clip(raster[..., :3] / np.maximum(alpha[..., None], .001), 0, 1)
    return np.rint(255*rgb).astype('u1'), alpha, raster[..., 4]
