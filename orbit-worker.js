// Byte-planar quantized 3DGS. Expand covariance once, then sort off the UI thread.
let xyz, keys, count;
const histogram = new Uint32Array(65536);
const scratch = new Float32Array(1);
const bits = new Uint32Array(scratch.buffer);

// Store covariance scaled by 256 to preserve the small Tripo splats in binary16.
function half(x) {
    scratch[0] = x * 256;
    const b = bits[0];
    const sign = (b >>> 16) & 32768;
    const exp = ((b >>> 23) & 255) - 112;
    if (exp <= 0) return sign | Math.round(Math.abs(scratch[0]) * 16777216);
    if (exp > 30) return sign | 31743;
    return sign | ((exp << 10) + (((b & 8388607) + 4096) >>> 13));
}

function unpack(raw, n) {
    if (raw.length !== n * 20) throw Error('Unexpected scene size');
    count = n;
    keys = new Uint16Array(n);
    xyz = new Float32Array(3 * n);
    const texture = new Uint32Array(8192 * Math.ceil(n / 1024));
    const f = new Float32Array(texture.buffer);
    const signed = new Int8Array(raw.buffer);
    const variance = Float64Array.from({length: 256}, (_, i) => Math.exp(i / 8 - 24));
    for (let i = 0; i < n; ++i) {
        const t = 8 * i;
        const flags = raw[17*n+i];
        const divisor = flags & 128 ? 150 : 5600;
        for (let a = 0; a < 3; ++a) {
            const j = 2*a*n+i;
            xyz[3*i+a] = f[t+a] = (raw[j] + 256*signed[j+n]) / divisor;
        }
        texture[t+3] = raw[6*n+i] | (raw[7*n+i]<<8) | (raw[8*n+i]<<16) | (raw[9*n+i]<<24);
        const w = signed[10*n+i], x = signed[11*n+i], y = signed[12*n+i], z = signed[13*n+i];
        const s = 2 / (w*w+x*x+y*y+z*z);
        const a = 1-s*(y*y+z*z), b = s*(x*y-z*w), c = s*(x*z+y*w);
        const d = s*(x*y+z*w), e = 1-s*(x*x+z*z), h = s*(y*z-x*w);
        const j = s*(x*z-y*w), k = s*(y*z+x*w), l = 1-s*(x*x+y*y);
        const u = variance[raw[14*n+i]], v = variance[raw[15*n+i]], r = variance[raw[16*n+i]];
        const xx = u*a*a+v*b*b+r*c*c, xy = u*a*d+v*b*e+r*c*h, xz = u*a*j+v*b*k+r*c*l;
        const yy = u*d*d+v*e*e+r*h*h, yz = u*d*j+v*e*k+r*h*l, zz = u*j*j+v*k*k+r*l*l;
        texture[t+4] = half(xx) | half(xy)<<16;
        texture[t+5] = half(xz) | half(yy)<<16;
        texture[t+6] = half(yz) | half(zz)<<16;
        texture[t+7] = (flags & 15) | raw[18*n+i]<<4 | raw[19*n+i]<<10;
    }
    self.postMessage({texture}, [texture.buffer]);
}

function sort({forward, translation, stride}) {
    const [x,y,z] = forward;
    histogram.fill(0);
    for (let i = 0; i < count; i += stride) {
        const depth = x*xyz[3*i]+y*xyz[3*i+1]+z*xyz[3*i+2]+translation;
        // Spend most bins on the room, reserving a tail for sky at ~180 m.
        const key = depth < 8 ? Math.max(0, depth * 7600 | 0) : Math.min(65535, 60800 + (depth-8)*22 | 0);
        keys[i] = key;
        histogram[key]++;
    }
    let total = 0;
    for (let i = 65535; i >= 0; --i) {
        const size = histogram[i];
        histogram[i] = total;
        total += size;
    }
    const order = new Uint32Array(total);
    for (let i = 0; i < count; i += stride) order[histogram[keys[i]]++] = i;
    self.postMessage({order, stride}, [order.buffer]);
}

self.onmessage = async ({data}) => {
    if (data.forward) return sort(data);
    try {
        const response = await fetch('assets/room/orbit.bin');
        if (!response.ok) throw Error('Scene request failed');
        const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
        unpack(new Uint8Array(await new Response(stream).arrayBuffer()), data.count);
    } catch (error) {
        self.postMessage({error: error.message});
    }
};
