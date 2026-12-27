// Read camera-space splats sorted front to back. Write RGB, coverage and
// surface z (the contribution with the greatest visible weight) as float32.
const raw = require('node:fs').readFileSync(0);
const data = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
const [w, h, fx, fy, cx, cy] = process.argv.slice(2).map(Number);
const out = new Float32Array(w * h * 5);
const peak = new Float32Array(w * h);
for (let i = 0; i < data.length; i += 16) {
    const x = data[i], y = data[i+1], z = data[i+2], opacity = data[i+3];
    if (z <= 1e-4 || opacity < .005) continue;
    const u = fx*x/z + cx - .5, v = fy*y/z + cy - .5;
    if (u < -16 || u > w+16 || v < -16 || v > h+16) continue;
    // J R diag(s) projects the three oriented axes into the image.
    let a = .22, b = 0, c = .22;
    for (let k = i+7; k < i+10; ++k) {
        const dx = fx/z * (data[k] - x/z * data[k+6]);
        const dy = fy/z * (data[k+3] - y/z * data[k+6]);
        a += dx*dx;
        b += dx*dy;
        c += dy*dy;
    }
    const det = a*c - b*b;
    if (det <= 0) continue;
    const rx = Math.min(16, 3*Math.sqrt(a)), ry = Math.min(16, 3*Math.sqrt(c));
    for (let row = Math.max(0, Math.ceil(v-ry)); row <= Math.min(h-1, v+ry); ++row) {
        for (let col = Math.max(0, Math.ceil(u-rx)); col <= Math.min(w-1, u+rx); ++col) {
            const px = row*w+col, offset = 5*px;
            if (out[offset+3] >= .998) continue;
            const du = col-u, dv = row-v;
            const d = (c*du*du - 2*b*du*dv + a*dv*dv) / det;
            if (d > 9) continue;
            const weight = (1-out[offset+3]) * opacity * Math.exp(-.5*d);
            out[offset+3] += weight;
            for (let ch = 0; ch < 3; ++ch) out[offset+ch] += weight * data[i+4+ch];
            if (weight > peak[px]) {
                peak[px] = weight;
                out[offset+4] = z;
            }
        }
    }
}
process.stdout.write(Buffer.from(out.buffer));
