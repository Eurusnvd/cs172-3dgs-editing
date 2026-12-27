"""Fill low-coverage side views, back-project RGB-D and verify the merged scene."""
import os
from pathlib import Path
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image
from scipy.spatial.transform import Rotation

from render import render
from scene import cols, load, points, project, read, save, transform, write


def camera(cam, pivot, degrees):
    r = Rotation.from_euler('y', degrees, degrees=True).as_matrix()
    view = np.eye(4)
    view[:3, :3], view[:3, 3] = r, pivot-r@pivot
    ratio = min(1., 768/max(cam['width'], cam['height']))
    w, h = (max(32, round(cam[k]*ratio/16)*16) for k in ('width', 'height'))
    return dict(width=w, height=h, fx=cam['fx']*w/cam['width'], fy=cam['fy']*h/cam['height'],
                cx=w/2, cy=h/2, world_to_camera=view.tolist())


def local_fill(rgb, alpha, depth):
    # Low alpha is missing evidence. A black observed pixel is valid.
    holes = ((alpha < .75) | (depth <= 0)).astype('u1')
    if holes.all():
        raise ValueError('View has no reliable RGB-D support.')
    known = holes == 0
    filled = cv2.inpaint(rgb, holes, 5, cv2.INPAINT_TELEA)
    # Extrapolate background rather than extending the closest foreground edge.
    z = depth.copy()
    z[~known] = 0
    farther = cv2.dilate(z, np.ones((7, 7), 'u1'))
    rim = (cv2.dilate(holes, np.ones((5, 5), 'u1')) > 0) & known
    z[rim] = farther[rim]
    inverse = np.zeros_like(z)
    inverse[known] = 1 / z[known]
    completed = cv2.inpaint(inverse, holes, 5, cv2.INPAINT_NS)
    completed = 1 / completed.clip(inverse[known].min(), inverse[known].max())
    completed[known] = depth[known]
    return filled, completed


def external(folder, dst):
    # Pass only file paths. The configured program controls any external transfer.
    script = Path(os.environ['RGBD_SCRIPT']).resolve()
    subprocess.run([sys.executable, str(script), str(folder), str(dst)], check=True)
    rgb = np.asarray(Image.open(dst / 'rgb.png').convert('RGB'))
    z = np.load(dst / 'depth.npy', allow_pickle=False)
    return rgb, z


def sharp_geometry(net, rgb, z, cam, device, dst):
    """Experimental fixed-camera SHARP pass with repeated completed z layers."""
    import torch
    from torch.nn.functional import interpolate
    from sharp.cli.predict import predict_image, save_ply

    def set_depth(module, inputs, output):
        depth, scale = output
        measured = torch.as_tensor(z, device=depth.device, dtype=depth.dtype)[None, None]
        repeated = interpolate(measured, size=depth.shape[-2:], mode='nearest').expand_as(depth)
        return repeated.contiguous(), scale

    hook = net.depth_alignment.register_forward_hook(set_depth)
    try:
        with torch.inference_mode():
            raw = predict_image(net, rgb, cam['fx'], torch.device(device))
            save_ply(raw, cam['fx'], z.shape, dst / 'camera.ply')
    finally:
        hook.remove()


def lift(rgb, z, support, cam, dst, external_geometry):
    raw = dst / 'camera.ply'
    if external_geometry and raw.exists():
        v = load(raw)
        u, y, ok = project(cols(v), cam)
        indices = np.flatnonzero(ok)
        ref = z[y[ok], u[ok]]
        take = support[y[ok], u[ok]] & (np.abs(v['z'][ok]-ref) <= .06+.06*ref)
        patch = v[indices[take & (v['opacity'][ok] > -4.6)]]
    else:
        y, x = np.where(support)
        d = z[y, x]
        xyz = np.column_stack([(x+.5-cam['cx'])*d/cam['fx'], (y+.5-cam['cy'])*d/cam['fy'], d])
        patch = points(xyz, rgb[y, x]/255., .78*d/cam['fx'], .80)
    if not len(patch):
        return patch
    inv = np.linalg.inv(cam['world_to_camera'])
    return transform(patch, 1., inv[:3, :3], inv[:3, 3])


def preview(path, rgb, alpha):
    Image.fromarray(np.uint8(rgb * alpha.clip(0, 1)[..., None])).save(path)


def complete(out, scene, args):
    source = read(out / 'camera.json')
    original = load(out / 'source.ply')
    pivot = np.array([0., 0., np.median(original['z'])])
    cam0 = camera(source, pivot, 0.)
    _, original_alpha, original_z = render(original, cam0)
    hi = np.percentile(original['z'], 99) * 1.5
    views = []
    net = None
    # Render from the edited scene. A replacement can also expose holes head on.
    angles = [('left', -args.angle), ('right', args.angle)]
    if args.mode == 'replace':
        angles.insert(0, ('front', 0.))
    for label, angle in angles:
        folder = out / args.mode / args.rgbd / label
        folder.mkdir(exist_ok=True, parents=True)
        (folder / 'patch.ply').unlink(missing_ok=True)
        cam = camera(source, pivot, angle)
        write(folder / 'camera.json', cam)
        rgb, alpha, depth = render(scene, cam)
        preview(folder / 'before.png', rgb, alpha)
        Image.fromarray(rgb).save(folder / 'input_rgb.png')
        np.save(folder / 'continuous_alpha.npy', alpha)
        np.save(folder / 'depth.npy', depth)
        holes = alpha < .5
        # Do not invent large unseen regions beyond the photograph.
        distance = cv2.distanceTransform(holes.astype('u1'), cv2.DIST_L2, 5)
        support = holes & (distance <= 24)
        Image.fromarray(np.uint8(support)*255).save(folder / 'holes.png')
        info = dict(view=label, angle=angle, holes_before=int(holes.sum()),
                    eligible=int(support.sum()), added=0, holes_after=int(holes.sum()))
        views.append(info)
        if not support.any():
            preview(folder / 'after.png', rgb, alpha)
            continue
        dst = folder / 'completion'
        dst.mkdir(exist_ok=True)
        if args.rgbd == 'external':
            # An adapter can return a different set of optional outputs on retry.
            for name in ('rgb.png', 'depth.npy', 'uncertainty_log_depth.npy', 'camera.ply'):
                (dst / name).unlink(missing_ok=True)
            filled, z = external(folder, dst)
        else:
            filled, z = local_fill(rgb, alpha, depth)
            Image.fromarray(filled).save(dst / 'rgb.png')
            np.save(dst / 'depth.npy', z)
        if (filled.shape != rgb.shape or z.shape != depth.shape or
                not np.isfinite(z).all() or np.any(z <= 0)):
            raise ValueError('Incomplete or malformed RGB-D output.')
        if args.rgbd == 'external' and (dst / 'uncertainty_log_depth.npy').exists():
            sigma = np.load(dst / 'uncertainty_log_depth.npy', allow_pickle=False)
            if sigma.shape != z.shape:
                raise ValueError('Bad uncertainty grid')
            support &= sigma <= .30
        if args.rgbd == 'sharp':
            if net is None:
                from prepare import predictor
                net = predictor(args.device)
            sharp_geometry(net, filled, z, cam, args.device, dst)
        patch = lift(filled, z, support, cam, dst, args.rgbd != 'local')
        # A patch seen from the source camera must lie behind the existing surface.
        x, y, valid = project(cols(patch), cam0)
        visible = np.zeros(len(patch), bool)
        visible[valid] = ((original_alpha[y[valid], x[valid]] > .8) &
                          (patch['z'][valid] <= 1.003*original_z[y[valid], x[valid]]))
        patch = patch[~visible & (patch['z'] > 0) & (patch['z'] < hi)]
        if len(patch):
            scene = np.concatenate([scene, patch])
            save(folder / 'patch.ply', patch)
        after, coverage, _ = render(scene, cam)
        preview(folder / 'after.png', after, coverage)
        info.update(added=len(patch), holes_after=int((coverage < .5).sum()))
        print('  ', label, info['holes_before'], '->', info['holes_after'], 'low-alpha pixels', flush=True)
    save(out / 'final.ply', scene)
    return views
