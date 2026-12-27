"""One resumable Tripo task per run. Only cutout.png goes to Tripo."""
import asyncio
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import time
from urllib.parse import urlparse
import uuid

import numpy as np
import requests

from scene import load, points, read, save, write


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def from_glb(path, count=120000):
    """Bake scene transforms and sample the textured surface into isotropic DC splats."""
    import trimesh
    scene = trimesh.load_scene(path, file_type='glb', process=False, allow_remote=False)
    meshes = []
    for node in scene.graph.nodes_geometry:
        matrix, key = scene.graph[node]
        geom = scene.geometry[key]
        if isinstance(geom, trimesh.Trimesh) and len(geom.faces):
            mesh = geom.copy().apply_transform(matrix)
            if mesh.area > 0:
                meshes.append(mesh)
    if not meshes:
        raise ValueError('Tripo GLB contains no triangle surfaces')
    total = sum(m.area for m in meshes)
    radius = .86 * np.sqrt(total/count)
    chunks = []
    for i, mesh in enumerate(meshes):
        n = max(1, round(count * mesh.area/total))
        xyz, faces = trimesh.sample.sample_surface(mesh, n, seed=42+i)
        visual = mesh.visual
        if visual.kind == 'texture':
            # GLB PBR materials keep a baseColorTexture, not a SimpleMaterial image.
            uv = np.zeros((n, 2))
            if visual.uv is not None:
                weights = trimesh.triangles.points_to_barycentric(mesh.triangles[faces], xyz)
                uv = np.einsum('ij,ijk->ik', weights, visual.uv[mesh.faces[faces]])
            rgb = visual.material.to_color(uv)
            if rgb is None:
                rgb = np.array([180, 180, 180])
            rgb = np.broadcast_to(np.asarray(rgb)[..., :3], (n, 3))
        else:
            rgb = visual.face_colors[faces, :3]
        chunks.append(points(xyz, rgb.astype(np.float32)/255, radius))
    return np.concatenate(chunks)


def reserve(out, provider):
    """A lost POST response is ambiguous. Never auto-submit another paid task."""
    path = out / 'task.json'
    fingerprint = digest(out / 'cutout.png')
    if path.exists():
        job = read(path)
        if job['provider'] != provider or job['cutout'] != fingerprint:
            raise ValueError('Provider or cutout changed. Use a fresh output directory.')
        if not job.get('id'):
            raise RuntimeError('Submission interrupted. Check your Tripo dashboard and recover the task ID. See README.')
        return job
    job = dict(provider=provider, cutout=fingerprint, id=None)
    # Exclusive creation prevents two concurrent invocations from submitting.
    with path.open('x', encoding='utf8') as handle:
        json.dump(job, handle, indent=2)
    return job


async def api(out):
    from tripo3d import TripoClient, TaskStatus
    if not os.getenv('TRIPO_API_KEY'):
        raise ValueError('Set TRIPO_API_KEY to use --tripo api')
    region = os.getenv('TRIPO_REGION', 'global')
    if region not in ('global', 'cn'):
        raise ValueError('TRIPO_REGION must be global or cn')
    async with TripoClient(api_key=os.environ['TRIPO_API_KEY'], IS_GLOBAL=region == 'global') as client:
        job = reserve(out, 'api-' + region)
        if job['id'] is None:
            job['id'] = await client.image_to_model(image=str(out / 'cutout.png'), texture=True)
            write(out / 'task.json', job)
        task = await client.wait_for_task(job['id'], timeout=1200)
        if task.status != TaskStatus.SUCCESS:
            raise RuntimeError(f'Tripo status {task.status}. Check your account.')
        url = task.output.model_url or task.output.model or task.output.pbr_model
        if not url or urlparse(url).scheme != 'https':
            raise ValueError('No secure Tripo model URL in the result')
        download(url, out / 'model.glb')


def download(url, path, headers=None):
    tmp = path.with_suffix('.partial')
    with requests.get(url, headers=headers, timeout=(15, 180), stream=True) as response:
        response.raise_for_status()
        with tmp.open('wb') as f:
            for chunk in response.iter_content(1024*1024):
                f.write(chunk)
    tmp.replace(path)


def server(out):
    base = os.getenv('TRIPO_SERVER_URL', '').rstrip('/')
    if urlparse(base).scheme not in ('https', 'http'):
        raise ValueError('Set TRIPO_SERVER_URL to your compatible server origin.')
    headers = {}
    if os.getenv('TRIPO_SERVER_TOKEN'):
        headers['Authorization'] = 'Bearer ' + os.environ['TRIPO_SERVER_TOKEN']
    job = reserve(out, 'server-' + hashlib.sha256(base.encode()).hexdigest()[:12])
    if job['id'] is None:
        data = base64.b64encode((out / 'cutout.png').read_bytes()).decode()
        body = dict(image=dict(name='selection.png', base64=data), seed=42, steps=20,
                    guidance_scale=3., shift=3., num_gaussians=262144, erode_radius=0,
                    remove_background=False, formats=['ply'], request_id=uuid.uuid4().hex)
        response = requests.post(base + '/v1/agent/generate', headers=headers, json=body,
                                 timeout=(10, 120), allow_redirects=False)
        response.raise_for_status()
        job['id'] = response.json()['job']['job_id']
        write(out / 'task.json', job)
    if not re.fullmatch(r'[A-Za-z0-9_.-]+', job['id']):
        raise ValueError('Invalid server job ID')
    deadline = time.monotonic() + 1200
    while time.monotonic() < deadline:
        response = requests.get(base+'/v1/jobs/'+job['id'], headers=headers, timeout=30)
        response.raise_for_status()
        info = response.json()['job']
        if info['status'] == 'succeeded':
            route = next(x['url_path'] for x in info['result']['outputs'] if x['url_path'].endswith('.ply'))
            if not route.startswith('/outputs/') or '..' in route:
                raise ValueError('Unexpected Tripo result route')
            download(base+route, out / 'generated.ply', headers)
            return
        if info['status'] in ('failed', 'cancelled', 'canceled'):
            raise RuntimeError('Tripo server task failed')
        time.sleep(3)
    raise TimeoutError('Task still pending. Re-run to resume polling.')


def generate(out, args):
    path = out / 'candidate.ply'
    signature = digest(out / 'cutout.png')
    source = args.tripo if args.asset is None else 'asset-' + digest(args.asset)
    record = out / 'candidate.json'
    if record.exists():
        if read(record) != dict(source=source, cutout=signature):
            raise ValueError('Candidate source or cutout changed. Start a new run.')
        return load(path)
    if args.asset is not None:
        asset = args.asset
    elif args.tripo == 'api':
        asyncio.run(api(out))
        asset = out / 'model.glb'
    elif args.tripo == 'server':
        server(out)
        asset = out / 'generated.ply'
    else:
        raise ValueError('Choose --tripo api, --tripo server or --asset.')
    if asset.suffix.lower() == '.glb':
        candidate = from_glb(asset)
    elif asset.suffix.lower() == '.ply':
        candidate = load(asset)
    else:
        raise ValueError('Use a GLB or Gaussian PLY')
    save(path, candidate)
    write(record, dict(source=source, cutout=signature))
    return candidate
