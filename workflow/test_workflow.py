"""CPU checks. No checkpoints, private services, network calls or Tripo credits."""
from argparse import Namespace
import asyncio
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import AsyncMock, patch

import numpy as np
from PIL import Image
from scipy.spatial.transform import Rotation

from align import align, similarity
from generate import api, from_glb, reserve
from prepare import segment
from rgbd import complete, local_fill
from scene import colors, load, points, read, save, write


class Workflow(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name)
        self.cam = dict(width=128, height=128, cx=64., cy=64., fx=120., fy=120.,
                        world_to_camera=np.eye(4).tolist())

    def test_sim3(self):
        x = np.random.default_rng(3).normal(size=(256, 3))
        r = Rotation.from_euler('xyz', [.4, -.3, 1.]).as_matrix()
        y = 1.72 * (x @ r.T) + [.1, .35, 2.4]
        s, rot, t = similarity(x, y)
        np.testing.assert_allclose(s*x @ rot.T+t, y, atol=1e-6)
        self.assertAlmostEqual(np.linalg.det(rot), 1.)

    def test_black_is_observed(self):
        rgb = np.zeros((48, 48, 3), 'u1')
        alpha = np.ones(rgb.shape[:2], 'f4')
        alpha[20:24, 20:24] = 0
        rgb[20:24, 20:24] = 255
        fixed, z = local_fill(rgb, alpha, 3*alpha)
        self.assertEqual(int(fixed.max()), 0)
        np.testing.assert_allclose(z, 3., atol=1e-5)

    def test_segment_fit_reject_and_complete(self):
        # A red foreground tile in front of a smaller back wall.
        path = self.path
        write(path / 'camera.json', self.cam)
        y, x = np.mgrid[:128, :128]
        mask = ((x >= 42) & (x < 86) & (y >= 42) & (y < 86)).astype('u1')
        z = np.where(mask, 2., 3.).astype('f4')
        xyz = np.stack([(x-63.5)*z/120, (y-63.5)*z/120, z], axis=-1)
        rgb = np.zeros((*mask.shape, 3), 'u1') + 120
        rgb[mask > 0] = (255, 0, 0)
        v = points(xyz.reshape(-1, 3), rgb.reshape(-1, 3)/255., .012)
        save(path / 'source.ply', v)
        im = Image.fromarray(rgb)
        im.save(path / 'input.png')
        count = segment(path, im, mask)
        self.assertGreater(count, 100)
        self.assertLess(count, len(v)//3)
        args = Namespace(min_iou=.6, mode='replace', angle=16., rgbd='local')
        scene, fit = align(path, load(path / 'selection.ply'), args)
        self.assertIn('flat geometry', fit['reasons'])
        np.testing.assert_array_equal(scene, v)
        views = complete(path, scene, args)
        self.assertGreater(sum(row['added'] for row in views), 0)
        self.assertTrue(all(row['holes_after'] <= row['holes_before'] for row in views))
        self.assertGreater(len(load(path / 'final.ply')), len(v))

    def test_sdk_resume_and_textured_glb(self):
        import trimesh
        from tripo3d import TripoClient
        image = self.path / 'cutout.png'
        Image.new('RGBA', (64, 64), 'red').save(image)
        mock_http = AsyncMock()
        mock_http.request.side_effect = [
            {'task_id': 'test-job'},
            {'task_id': 'test-job', 'status': 'success',
             'output': {'model_url': 'https://example.invalid/test.glb'}},
            {'task_id': 'test-job', 'status': 'success',
             'output': {'model_url': 'https://example.invalid/test.glb'}}]
        def download(url, dst):
            self.assertEqual(url, 'https://example.invalid/test.glb')
            mesh = trimesh.creation.icosphere(subdivisions=2)
            mesh.visual = trimesh.visual.TextureVisuals(
                uv=np.zeros((len(mesh.vertices), 2)), image=Image.open(image).convert('RGB'))
            mesh.export(dst)
        with (patch.dict(os.environ, {'TRIPO_API_KEY': 'tsk_' + 'test-only', 'TRIPO_REGION': 'global'}),
              patch('tripo3d.client.create_http_backend', return_value=mock_http),
              patch.object(TripoClient, 'upload_file', new_callable=AsyncMock,
                           return_value={'file_token': 'testfile'}) as upload,
              patch('generate.download', side_effect=download)):
            asyncio.run(api(self.path))
            asyncio.run(api(self.path))
        self.assertEqual(upload.await_count, 1)
        self.assertEqual(mock_http.request.call_count, 3)
        self.assertEqual(read(self.path / 'task.json')['id'], 'test-job')
        result = from_glb(self.path / 'model.glb', count=2500)
        self.assertEqual(len(result), 2500)
        self.assertGreater(float(colors(result)[:, 0].mean()), .9)
        self.assertLess(float(colors(result)[:, 1].mean()), .1)
        with self.assertRaises(ValueError):
            reserve(self.path, 'different-provider')

    def test_no_resubmission_without_id(self):
        (self.path / 'cutout.png').write_bytes(b'image')
        reserve(self.path, 'api-global')
        with self.assertRaises(RuntimeError):
            reserve(self.path, 'api-global')


if __name__ == '__main__':
    unittest.main()
