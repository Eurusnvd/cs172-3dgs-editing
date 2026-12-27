"""Silhouette search, visible-depth Sim(3) refinement and conservative fusion."""
import cv2
import numpy as np
from PIL import Image
from scipy.spatial.transform import Rotation

from scene import cols, colors, load, project, read, save, transform, write


def similarity(src, dst):
    """Umeyama fit with a proper rotation, never a reflection."""
    a, b = src.mean(axis=0), dst.mean(axis=0)
    x, y = src - a, dst - b
    u, s, vt = np.linalg.svd(y.T @ x)
    sign = np.array([1., 1., np.sign(np.linalg.det(u @ vt))])
    r = (u * sign) @ vt
    scale = (s @ sign) / max(1e-12, (x*x).sum())
    return scale, r, b - scale * (r @ a)


def front(xyz, camera):
    u, v, ok = project(xyz, camera)
    w, h = camera['width'], camera['height']
    idx = np.where(ok)[0]
    order = idx[np.argsort(xyz[idx, 2])[::-1]]
    grid = np.full((h, w), -1, np.int32)
    grid[v[order], u[order]] = order
    return grid


def register(candidate, selection, mask, rgb, cam):
    # Use a fixed-size square crop to compare every pose at the same resolution.
    y, x = np.where(mask)
    mid = np.array([x.min()+x.max()+1, y.min()+y.max()+1]) / 2
    width = max(np.ptp(x)+1, np.ptp(y)+1)
    ratio = 100 / width
    shift = 64 - mid * ratio
    affine = np.array([[ratio, 0, shift[0]], [0, ratio, shift[1]]])
    target = cv2.warpAffine(mask, affine, (128, 128), flags=cv2.INTER_NEAREST) > 0
    photo = cv2.warpAffine(rgb, affine, (128, 128)) / 255.
    small = dict(width=128, height=128, fx=cam['fx']*ratio, fy=cam['fy']*ratio,
                 cx=cam['cx']*ratio+shift[0], cy=cam['cy']*ratio+shift[1])
    observed = cols(selection[selection['opacity'] > -2])
    if len(observed) < 50:
        raise ValueError('Too few visible selected points for alignment.')
    reference = front(observed, small)
    z = np.median(observed[:, 2])
    center = np.array([(mid[0]-cam['cx'])/cam['fx'], (mid[1]-cam['cy'])/cam['fy'], 1.]) * z
    extent = width * z / cam['fx']
    samples = np.flatnonzero(candidate['opacity'] > -2)
    if len(samples) < 100:
        raise ValueError('Too few visible candidate points.')
    samples = np.random.default_rng(42).choice(samples, min(18000, len(samples)), replace=False)
    p, rgbp = cols(candidate[samples]).astype(float), colors(candidate[samples])
    lo, hi = np.percentile(p, [1, 99], axis=0)
    initial = extent / max(1e-8, (hi-lo).max())
    thickness = float(np.sqrt(np.linalg.eigvalsh(np.cov(p.T)).clip(0)).min() /
                      max(1e-8, (hi-lo).max()))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))

    def score(s, r, t):
        q = s*(p @ r.T) + t
        ids = front(q, small)
        valid = ids >= 0
        sil = cv2.dilate(valid.astype(np.uint8), kernel) > 0
        iou = (sil & target).sum() / max(1, (sil | target).sum())
        both = valid & target & (reference >= 0)
        a, b = ids[both], reference[both]
        if len(a) < 30:
            return -1., iou, 1., a, b, sil
        depth = np.median(abs(q[a, 2]-observed[b, 2])) / extent
        error = np.abs(rgbp[a]-photo[both]).mean()
        return iou - .23*depth - .15*error, iou, depth, a, b, sil

    best = None

    def consider(s, r, t):
        nonlocal best
        result = score(s, r, t)
        if best is None or result[0] > best[0][0]:
            best = (result, s, r, t)

    # Six possible up axes. Sweep azimuth about the vertical for each.
    for base in [Rotation.from_euler('x', i*90, degrees=True) for i in range(4)] + [
            Rotation.from_euler('z', i, degrees=True) for i in (90, -90)]:
        for yaw in range(0, 360, 20):
            r = (Rotation.from_euler('y', yaw, degrees=True)*base).as_matrix()
            low, high = np.percentile(p @ r.T, [1, 99], axis=0)
            s = min(2*initial, extent/max(1e-8, max((high-low)[:2])))
            pivot = (low+high)/2
            pivot[2] = np.percentile(p @ r[2], 25)
            consider(s, r, center-s*pivot)

    for angle in (12, 6, 3):
        res, s, r, t = best
        pivot = s * (r @ ((hi+lo)/2)) + t
        for axis in 'xyz':
            for sign in (-1, 1):
                dr = Rotation.from_euler(axis, sign*angle, degrees=True).as_matrix()
                consider(s, dr @ r, pivot + dr @ (t-pivot))
        for factor in (1-angle/120, 1+angle/120):
            consider(s*factor, r, pivot + factor*(t-pivot))
        for axis in np.eye(3):
            for sign in (-1, 1):
                consider(s, r, t + sign * axis * extent*angle/250)
        # Match the nearest visible surfaces in the same pixel and trim high residuals.
        (_, _, _, a, b, _), s, r, t = best
        if len(a) >= 30:
            distance = np.linalg.norm(s*(p[a] @ r.T)+t-observed[b], axis=1)
            keep = distance <= np.percentile(distance, 75)
            fit = similarity(p[a[keep]], observed[b[keep]])
            if .75*s <= fit[0] <= 1.25*s:
                consider(*fit)
    (_, iou, depth, a, _, sil), s, r, t = best
    debug = np.dstack([sil, target, target]).astype(np.uint8)*255
    metrics = dict(iou=float(iou), normalized_depth_error=float(depth), matches=len(a),
                   relative_thickness=thickness, scale=float(s), rotation=r.tolist(), translation=t.tolist())
    return transform(candidate, s, r, t), metrics, debug


def align(out, candidate, args):
    cam = read(out / 'camera.json')
    mask = np.asarray(Image.open(out / 'support.png').convert('L'))
    rgb = np.asarray(Image.open(out / 'input.png'))
    src = load(out / 'source.ply')
    ids = np.fromfile(out / 'object-ids.bin', '<u4')
    aligned, fit, preview = register(candidate, src[ids], mask, rgb, cam)
    save(out / 'aligned.ply', aligned)
    Image.fromarray(preview).resize((512, 512), Image.Resampling.NEAREST).save(out / 'fit.png')
    reasons = []
    if fit['iou'] < args.min_iou:
        reasons.append('silhouette')
    if fit['matches'] < 30 or fit['normalized_depth_error'] > .18:
        reasons.append('depth')
    if fit['relative_thickness'] < .012:
        reasons.append('flat geometry')
    u, v, good = project(cols(aligned), cam)
    keep = np.zeros(len(aligned), bool)
    keep[good] = mask[v[good], u[good]] > 0
    keep &= aligned['opacity'] > -4
    if args.mode == 'restore':
        # Add only surfaces behind the measured front. Preserve every original splat.
        depth = np.full_like(mask, np.inf, np.float32)
        a, b, ok = project(cols(src[ids]), cam)
        np.minimum.at(depth, (b[ok], a[ok]), src['z'][ids][ok])
        depth = cv2.erode(depth, np.ones((7, 7), np.uint8))
        keep[good] &= aligned['z'][good] > 1.003 * depth[v[good], u[good]]
    if keep.sum() < 100:
        reasons.append('insufficient supported surface')
    if reasons:
        keep[:] = False
    remove = not reasons and args.mode == 'replace'
    scene = np.delete(src, ids) if remove else src
    fit.update(decision='rejected' if reasons else 'accepted', reasons=reasons,
               min_iou=args.min_iou, added=int(keep.sum()), removed=len(ids) if remove else 0)
    write(out / 'fit.json', fit)
    return np.concatenate([scene, aligned[keep]]), fit
