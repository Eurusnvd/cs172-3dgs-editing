"""Run the workflow on your own room photograph."""
from argparse import ArgumentParser
import os
from pathlib import Path
import shutil
import sys

from generate import digest, generate
from prepare import prepare, QUERIES
from scene import read, write


def arguments():
    p = ArgumentParser(description=__doc__)
    p.add_argument('photo', type=Path)
    p.add_argument('--out', type=Path, required=True, help='Dedicated run folder. Re-use it to resume.')
    p.add_argument('--device', choices=['cpu', 'cuda'], default='cuda')
    p.add_argument('--objects', default=QUERIES, help='Comma-separated English detection categories')
    p.add_argument('--target', type=int, default=0, help='Zero-based proposal rank')
    group = p.add_mutually_exclusive_group()
    group.add_argument('--tripo', choices=['api', 'server'], help='Send the cutout. May incur charges.')
    group.add_argument('--asset', type=Path, help='Use an existing GLB or Gaussian PLY')
    group.add_argument('--prepare-only', action='store_true', help='Stop after local selection (default)')
    p.add_argument('--mode', choices=['restore', 'replace'], default='restore')
    p.add_argument('--min-iou', type=float, default=.60)
    p.add_argument('--angle', type=float, default=16, help='Orbit by this many degrees in both directions')
    p.add_argument('--rgbd', choices=['local', 'sharp', 'external'], default='local')
    args = p.parse_args()
    if not 0 < args.min_iou <= 1 or not 3 <= args.angle <= 35:
        p.error('Use 0 < min-iou <= 1 and 3 <= angle <= 35.')
    if not args.photo.is_file() or (args.asset and not args.asset.is_file()):
        p.error('Input photo or asset does not exist.')
    if args.rgbd == 'external' and not Path(os.getenv('RGBD_SCRIPT', '')).is_file():
        p.error('Set RGBD_SCRIPT to a trusted Python file. See README.')
    return args


def run(args):
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    cfg = dict(photo_sha256=digest(args.photo), objects=args.objects, target=args.target)
    manifest = out / 'run.json'
    if manifest.exists():
        if read(manifest) != cfg:
            raise ValueError('Different photo, categories or target. Use a new --out folder.')
    elif any(out.iterdir()):
        raise ValueError('Use an empty folder or resume a run with run.json.')
    else:
        write(manifest, cfg)
    if not shutil.which('node'):
        raise ValueError('Install Node.js 18+ and restart your terminal.')
    if not (out / 'selection.json').exists():
        import torch
        if args.device == 'cuda' and not torch.cuda.is_available():
            raise ValueError('CUDA unavailable. Install the matching PyTorch build or use --device cpu.')
        prepare(args.photo, out, args)
    if not args.tripo and not args.asset:
        print('Local selection ready. Inspect', out / 'cutout.png')
        print('Repeat with --tripo api to submit this cutout, or supply --asset.')
        return
    from align import align
    from rgbd import complete
    print('4  Candidate:', args.tripo or 'local asset', flush=True)
    candidate = generate(out, args)
    print('5  Pose search, silhouette and depth registration', flush=True)
    scene, fit = align(out, candidate, args)
    print('Candidate decision:', fit['decision'], 'IoU', round(fit['iou'], 3), flush=True)
    print('6  Side-view RGB-D completion:', args.rgbd, flush=True)
    views = complete(out, scene, args)
    write(out / 'report.json', dict(selection=read(out / 'selection.json'),
                                    provider=args.tripo or 'asset', mode=args.mode, fit=fit,
                                    rgbd=args.rgbd, views=views, output='final.ply'))
    print('Finished:', out / 'final.ply')


if __name__ == '__main__':
    try:
        run(arguments())
    except KeyboardInterrupt:
        sys.exit('Stopped. Keep the run folder to resume.')
    except Exception as error:
        sys.exit(f'{type(error).__name__}: {error}')
