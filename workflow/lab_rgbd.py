"""Optional adapter for operators of our original research environment."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys


def main(folder, dst):
    root = Path(os.environ['LAB_RGBD_ROOT']).resolve()
    sys.path[:0] = [str(root / 'experiments'), str(root / 'scripts')]
    import local_neural_completion as neural

    config_path = Path(os.getenv('LAB_RGBD_CONFIG', root / 'configs' / 'repair_ply_views.json'))
    config = json.loads(config_path.read_text(encoding='utf-8-sig'))
    cam = json.loads((folder / 'camera.json').read_text(encoding='utf8'))
    key = hashlib.sha256()
    for name in ('input_rgb.png', 'continuous_alpha.npy', 'depth.npy', 'camera.json'):
        key.update((folder / name).read_bytes())
    job = 'room-' + key.hexdigest()[:24]
    neural.pipeline.remote_inference(folder, dst, config, job, progress=print)
    neural.sharp_geometry(dst / 'geometry', dst, cam, config, job)
    shutil.copyfile(dst / 'geometry' / 'raw.ply', dst / 'camera.ply')


if __name__ == '__main__':
    main(*(Path(p) for p in sys.argv[1:]))
