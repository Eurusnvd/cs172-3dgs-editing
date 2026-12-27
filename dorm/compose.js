// Shared by the viewer's export worker and the command-line experiment.
'use strict';
const DormLayers = (() => {
    const fields = ['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity',
        'scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
    const stride = fields.length * 4;

    // Re-evaluate the recorded measurements using the original acceptance rules.
    function approve(object, minIoU = object.thresholds.min_iou) {
        const fit = object.chosen;
        return fit.iou >= minIoU && fit.depth_error <= object.thresholds.max_depth_error &&
            fit.color_error <= object.thresholds.max_color_error && object.front_mae < 0.008 &&
            object.front_strong_change_fraction < 0.005 &&
            object.views.some(v => v.angle !== 0 && v.visible_added_pixels > 20);
    }

    function configuration(report, stage, minIoU, omit = []) {
        let restoreMask = 0, accepted = 0;
        for (const item of report.restoration.objects) {
            if (item.added && approve(item, minIoU) && !omit.includes(item.name)) restoreMask |= item.bit;
        }
        for (const item of report.operations) {
            if (!omit.includes(item.name)) accepted |= item.layer;
        }
        return {stage, restoreMask, accepted, sideBackground: !omit.includes('background'),
            background: !omit.includes('bedding')};
    }

    // Masking is equivalent to the right-hand side of the comparison shader.
    function include(layer, removed, mode) {
        if (layer === 0) return mode.stage < 5 || !(removed & 2);
        if (layer === 15) return mode.stage >= 6 && mode.background;
        if (layer === 14) return mode.stage >= 3 && mode.sideBackground;
        if (layer >= 9) return mode.stage >= 2 && (mode.restoreMask & (1 << (layer - 9)));
        return mode.stage >= 7 && (mode.accepted & layer);
    }

    function describe(raw, mode) {
        const n = raw.length / 20;
        if (!n || !Number.isInteger(n)) throw new Error('Invalid 20-plane Gaussian file.');
        const layers = new Array(16).fill(0);
        for (let i = 0; i < n; i++) {
            const id = raw[17*n+i] & 15;
            if (include(id, raw[19*n+i], mode)) layers[id]++;
        }
        return {layers, count: layers.reduce((sum, x) => sum + x, 0)};
    }

    // Stream a binary little-endian, degree-zero 3DGS PLY in bounded chunks.
    // The web preview stores quantized RGB, alpha, log scale and unit quaternions.
    function* ply(raw, mode, total = describe(raw, mode).count) {
        const n = raw.length / 20;
        const header = ['ply','format binary_little_endian 1.0',
            'comment Beyond the First View - quantized 3DGS preview',
            'element vertex ' + total, ...fields.map(f => 'property float ' + f), 'end_header',''];
        yield new TextEncoder().encode(header.join('\n'));
        const signed = new Int8Array(raw.buffer, raw.byteOffset, raw.length);
        const dc = Array.from({length:256}, (_, c) => (c / 255 - .5) / .28209479177387814);
        // Clamp alpha half a quantization step from 0/1 so both logits stay finite.
        const opacity = dc.map((_, i) => Math.log(Math.max(i, .5) / Math.max(255-i, .5)));
        let block = new Uint8Array(16384 * stride), view = new DataView(block.buffer), offset = 0;
        function put(value) {
            view.setFloat32(offset, value, true);
            offset += 4;
        }
        for (let i = 0; i < n; i++) {
            const flag = raw[17*n+i];
            if (!include(flag & 15, raw[19*n+i], mode)) continue;
            const divisor = flag & 128 ? 150 : 5600;
            for (let a = i; a < i+6*n; a += 2*n) put((raw[a]+256*signed[a+n])/divisor);
            for (let k = 6; k < 9; k++) put(dc[raw[k*n+i]]);
            put(opacity[raw[9*n+i]]);
            for (let k = 14; k < 17; k++) put(raw[k*n+i]/16 - 12);
            const w=signed[10*n+i], x=signed[11*n+i], y=signed[12*n+i], z=signed[13*n+i];
            const norm=Math.sqrt(w*w+x*x+y*y+z*z);
            if (!norm) throw new Error('Invalid Gaussian orientation.');
            put(w/norm); put(x/norm); put(y/norm); put(z/norm);
            if (offset === block.length) {
                yield block;
                block = new Uint8Array(block.length);
                view = new DataView(block.buffer);
                offset = 0;
            }
        }
        if (offset) yield block.subarray(0, offset);
    }

    return {approve, configuration, include, describe, ply, stride};
})();
if (typeof module !== 'undefined') module.exports = DormLayers;
