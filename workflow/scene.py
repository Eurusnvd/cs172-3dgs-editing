"""Degree-zero Gaussian I/O. OpenCV coordinates, positive z, quaternions in wxyz order."""
import json
from pathlib import Path

import numpy as np
from plyfile import PlyData, PlyElement
from scipy.spatial.transform import Rotation

SH = 0.28209479177387814
DC = ['f_dc_' + str(i) for i in range(3)]
SCALE = ['scale_' + str(i) for i in range(3)]
QUAT = ['rot_' + str(i) for i in range(4)]
FIELDS = list('xyz') + DC + ['opacity'] + SCALE + QUAT
DT = np.dtype([(k, '<f4') for k in FIELDS])


def write(path, info):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(info, indent=2, allow_nan=False) + '\n', encoding='utf8')
    tmp.replace(path)


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def cols(v, names='xyz'):
    return np.column_stack([v[k] for k in names])


def put(v, names, values):
    for k, a in zip(names, values.T):
        v[k] = a


def colors(v):
    return np.clip(0.5 + SH * cols(v, DC), 0, 1)


def load(path):
    raw = PlyData.read(path)['vertex'].data
    v = np.empty(len(raw), DT)
    for k in FIELDS:
        v[k] = raw[k]
    if not len(v) or not np.isfinite(v.view('<f4')).all():
        raise ValueError(f'Empty or non-finite Gaussian PLY: {path.name}')
    return v


def save(path, v):
    if not np.isfinite(v.view('<f4')).all():
        raise ValueError('Non-finite export')
    tmp = path.with_suffix('.partial')
    PlyData([PlyElement.describe(v, 'vertex')], byte_order='<').write(tmp)
    tmp.replace(path)


def points(xyz, rgb, radius, alpha=0.85):
    v = np.zeros(len(xyz), DT)
    put(v, 'xyz', xyz)
    put(v, DC, (rgb - 0.5) / SH)
    for name in SCALE:
        v[name] = np.log(np.maximum(radius, 1e-7))
    v['opacity'] = np.log(alpha / (1 - alpha))
    v['rot_0'] = 1
    return v


def transform(v, scale, rotation, translation):
    out = v.copy()
    put(out, 'xyz', scale * (cols(v) @ rotation.T) + translation)
    put(out, SCALE, cols(v, SCALE) + np.log(scale))
    q = Rotation.from_quat(np.roll(cols(v, QUAT), -1, axis=1))
    put(out, QUAT, np.roll((Rotation.from_matrix(rotation) * q).as_quat(), 1, axis=1))
    return out


def project(xyz, cam):
    z = xyz[:, 2].clip(1e-6)
    u = np.floor(cam['fx'] * xyz[:, 0] / z + cam['cx']).astype(np.int64)
    v = np.floor(cam['fy'] * xyz[:, 1] / z + cam['cy']).astype(np.int64)
    good = (xyz[:, 2] > 0) & (u >= 0) & (u < cam['width']) & (v >= 0) & (v < cam['height'])
    return u, v, good
