"""Predict the room, rank objects, prompt SAM and run the editor's Smart Segment."""
import gc
import os
from pathlib import Path
import subprocess

import cv2
import numpy as np
from PIL import Image, ImageDraw

from scene import DC, SCALE, cols, load, project, read, save, write

DINO = 'IDEA-Research/grounding-dino-tiny'
SAM = 'Zigeng/SlimSAM-uniform-77'
QUERIES = 'chair,stool,armchair,table lamp,houseplant,backpack,plush toy,cushion,sofa,bed,desk'
SEGMENT = Path(__file__).resolve().parent / 'smart-segment' / 'segment.cjs'


def predictor(device):
    import torch
    from sharp.cli.predict import create_predictor, PredictorParams, DEFAULT_MODEL_URL
    net = create_predictor(PredictorParams())
    weights = os.getenv('SHARP_CHECKPOINT')
    state = (torch.load(weights, map_location='cpu', weights_only=True, mmap=True) if weights
             else torch.hub.load_state_dict_from_url(DEFAULT_MODEL_URL, map_location='cpu', weights_only=True))
    net.load_state_dict(state)
    del state
    return net.eval().to(device)


def sharp(photo, out, device):
    import torch
    from sharp.cli.predict import predict_image, save_ply, io
    rgb, _, focal = io.load_rgb(photo)
    image = Image.fromarray(rgb).convert('RGB')
    image.thumbnail((1400, 1400), Image.Resampling.LANCZOS)
    f = float(focal) * image.width / rgb.shape[1]
    w, h = image.size
    image.save(out / 'input.png')
    write(out / 'camera.json', dict(width=w, height=h, fx=f, fy=f, cx=w/2, cy=h/2,
                                    world_to_camera=np.eye(4).tolist()))
    net = predictor(device)
    with torch.inference_mode():
        result = predict_image(net, np.asarray(image).copy(), f, torch.device(device))
    tmp = out / 'source.partial.ply'
    save_ply(result, f, (h, w), tmp)
    tmp.replace(out / 'source.ply')


def detect(image, queries, device):
    import torch
    from transformers import AutoProcessor, AutoModelForZeroShotObjectDetection
    name = os.environ.get('DINO_MODEL') or DINO
    prep = AutoProcessor.from_pretrained(name)
    net = AutoModelForZeroShotObjectDetection.from_pretrained(name).eval().to(device)
    prompt = '. '.join(x.strip().lower() for x in queries.split(',') if x.strip()) + '.'
    inputs = prep(images=image, text=prompt, return_tensors='pt').to(device)
    with torch.inference_mode():
        result = prep.post_process_grounded_object_detection(
            net(**inputs), inputs.input_ids, threshold=.21, text_threshold=.18,
            target_sizes=[image.size[::-1]])[0]
    labels = result['text_labels'] if 'text_labels' in result else result['labels']
    w, h = image.size
    proposals = []
    for i, confidence in enumerate(result['scores'].cpu().tolist()):
        box = result['boxes'][i].detach().cpu().numpy()
        x, y, X, Y = np.rint(np.clip(box, 0, [w, h, w, h])).astype(int).tolist()
        area = (X-x) * (Y-y) / (w*h)
        if min(X-x, Y-y) < 24 or not .002 <= area <= .62:
            continue
        # Penalize cropped silhouettes, very small props and large room fixtures.
        clipped = min(x, y, w-X, h-Y) < 3
        rank = confidence - .33 * clipped - .075 * abs(np.log(area/.08))
        proposals.append(dict(label=str(labels[i]), box=[x, y, X, Y],
                              confidence=confidence, clipped=clipped, rank=float(rank)))
    return sorted(proposals, key=lambda p: -p['rank'])


def mask_for(image, proposal, device):
    import torch
    from transformers import SamModel, SamProcessor
    name = os.environ.get('SAM_MODEL') or SAM
    prep = SamProcessor.from_pretrained(name)
    model = SamModel.from_pretrained(name).eval().to(device)
    x, y, X, Y = proposal['box']
    a, b = max(0, 2*x-X), max(0, 2*y-Y)
    crop = image.crop((a, b, min(image.width, 2*X-x), min(image.height, 2*Y-y)))
    box = [x-a, y-b, X-a, Y-b]
    inputs = prep(images=crop, input_boxes=[[box]], return_tensors='pt').to(device)
    with torch.inference_mode():
        res = model(pixel_values=inputs['pixel_values'], input_boxes=inputs['input_boxes'])
    masks = prep.image_processor.post_process_masks(
        res.pred_masks.cpu(), inputs['original_sizes'].cpu(),
        inputs['reshaped_input_sizes'].cpu())[0][0].numpy()
    roi = np.zeros((crop.height, crop.width), bool)
    roi[y-b:Y-b, x-a:X-a] = True
    scores = res.iou_scores.flatten().cpu().numpy()
    quality = [q + .25*(m & roi).sum()/max(1, m.sum()) -
               .07*abs(np.log(max(1, (m & roi).sum()) / roi.sum())) for q, m in zip(scores, masks)]
    mask = np.zeros(image.size[::-1], np.uint8)
    mask[b:b+crop.height, a:a+crop.width] = masks[np.argmax(quality)]
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
    if count < 2 or mask.sum() < 100:
        raise ValueError('Empty SAM mask. Choose another --target index in a new run.')
    return (labels == 1 + stats[1:, cv2.CC_STAT_AREA].argmax()).astype(np.uint8)


def segment(out, image, mask):
    yy, xx = np.where(mask)
    delta = cv2.distanceTransform(mask, cv2.DIST_L2, 5)
    y, x = np.unravel_index(delta.argmax(), delta.shape)
    write(out / 'object.json', dict(x=int(x), y=int(y), minX=int(xx.min()), maxX=int(xx.max()),
                                    minY=int(yy.min()), maxY=int(yy.max())))
    mask.tofile(out / 'object.u8')
    Image.fromarray(mask*255).save(out / 'mask.png')
    scene = load(out / 'source.ply')
    graph = out / 'graph.f32'
    try:
        with graph.open('wb') as f:
            cols(scene).tofile(f)
            for name in DC + SCALE:
                scene[name].tofile(f)
        subprocess.run(['node', str(SEGMENT), str(out), 'object'], check=True)
    finally:
        graph.unlink(missing_ok=True)
    ids = np.fromfile(out / 'object-ids.bin', dtype='<u4')
    if len(ids) < 100:
        raise ValueError('Not enough selected Gaussians. Try a larger object.')
    # SAM may fill the space between thin chair legs. Reject a distinct
    # distant depth layer in the graph result before constructing the cutout.
    z = scene['z'][ids]
    near, far = np.percentile(z, [5, 95])
    if near > 0 and far > 1.18 * near:
        z8 = np.clip(255 * (z-near)/(far-near), 0, 255).astype(np.uint8)
        split, _ = cv2.threshold(z8, 0, 255, cv2.THRESH_OTSU)
        front = z8 <= split
        if .5 < front.mean() < .95 and np.median(z[~front]) > 1.15 * np.median(z[front]):
            ids = ids[front]
            ids.tofile(out / 'object-ids.bin')
    obj = scene[ids]
    save(out / 'selection.ply', obj)
    u, v, good = project(cols(obj), read(out / 'camera.json'))
    support = np.zeros_like(mask)
    support[v[good], u[good]] = 1
    alpha = mask & cv2.dilate(support, np.ones((5, 5), np.uint8))
    if alpha.sum() < .3 * mask.sum():
        raise ValueError('Poor Smart Segment support. Inspect mask.png and choose another target.')
    Image.fromarray(alpha*255).save(out / 'support.png')
    rgba = np.dstack([np.asarray(image)*alpha[..., None], alpha*255])
    size = int(1.14 * max(np.ptp(xx)+1, np.ptp(yy)+1))
    left, top = int(xx.min()+xx.max()-size)//2, int(yy.min()+yy.max()-size)//2
    cutout = Image.fromarray(rgba).crop((left, top, left+size, top+size))
    cutout.resize((512, 512), Image.Resampling.LANCZOS).save(out / 'cutout.png')
    return len(ids)


def release():
    import torch
    gc.collect()
    torch.cuda.empty_cache()


def prepare(photo, out, args):
    if not (out / 'source.ply').exists():
        print('1  SHARP room reconstruction', flush=True)
        sharp(photo, out, args.device)
        release()
    image = Image.open(out / 'input.png').convert('RGB')
    print('2  Agent detection and object ranking', flush=True)
    proposals = detect(image, args.objects, args.device)
    release()
    write(out / 'proposals.json', proposals)
    preview = image.copy()
    draw = ImageDraw.Draw(preview)
    for i, p in enumerate(proposals):
        x, y, X, Y = p['box']
        draw.rectangle((x, y, X, Y), outline='#b3fc4f', width=3)
        draw.text((x+3, y+3), f"{i} {p['label']} {p['confidence']:.2f}",
                  fill='white', stroke_width=2, stroke_fill='black')
    preview.save(out / 'detections.jpg', quality=93)
    if not 0 <= args.target < len(proposals):
        raise ValueError('No such detection. Check detections.jpg or change --objects in a fresh run.')
    target = proposals[args.target]
    print('3  SlimSAM + Smart Segment:', target['label'], target['box'], flush=True)
    mask = mask_for(image, target, args.device)
    release()
    count = segment(out, image, mask)
    write(out / 'selection.json', dict(target=target, selected_gaussians=count, mask_pixels=int(mask.sum())))
