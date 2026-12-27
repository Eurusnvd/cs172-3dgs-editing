// Byte-planar quantized 3DGS. Expand covariance once, then sort off the UI thread.
let xyz, keys, count, flagsByPoint, firstStamp, scene;
const STAMP = 8192, LIMIT = 32;
const strokes = new Map();
const models = {};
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

function unpack(raw, n, pose, start=0) {
    if (raw.length !== n * 20) throw Error('Unexpected scene size');
    if (!pose) {
        count = n;
        firstStamp = Math.ceil(n/1024)*1024;
        keys = new Uint16Array(firstStamp + STAMP*LIMIT);
        flagsByPoint = new Uint32Array(n);
        xyz = new Float32Array(3 * keys.length);
    }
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
            f[t+a] = (raw[j] + 256*signed[j+n]) / divisor;
        }
        if (pose) {
            const {origin, axes, size} = pose;
            const x = f[t], y = f[t+1], z = f[t+2];
            for (let j=0;j<3;j++)
                f[t+j] = origin[j]+size*(axes[0][j]*x+axes[1][j]*y+axes[2][j]*z);
        }
        for (let j=0;j<3;j++) xyz[3*(start+i)+j] = f[t+j];
        texture[t+3] = raw[6*n+i] | (raw[7*n+i]<<8) | (raw[8*n+i]<<16) | (raw[9*n+i]<<24);
        const w = signed[10*n+i], x = signed[11*n+i], y = signed[12*n+i], z = signed[13*n+i];
        const s = 2 / (w*w+x*x+y*y+z*z);
        let a = 1-s*(y*y+z*z), b = s*(x*y-z*w), c = s*(x*z+y*w);
        let d = s*(x*y+z*w), e = 1-s*(x*x+z*z), h = s*(y*z-x*w);
        let j = s*(x*z-y*w), k = s*(y*z+x*w), l = 1-s*(x*x+y*y);
        if (pose) {
            const [r,t,n] = pose.axes;
            const rotate = (i,m) => pose.size*(r[i]*m[0]+t[i]*m[1]+n[i]*m[2]);
            const col1=[a,d,j], col2=[b,e,k], col3=[c,h,l];
            a=rotate(0,col1); b=rotate(0,col2); c=rotate(0,col3);
            d=rotate(1,col1); e=rotate(1,col2); h=rotate(1,col3);
            j=rotate(2,col1); k=rotate(2,col2); l=rotate(2,col3);
        }
        const u = variance[raw[14*n+i]], v = variance[raw[15*n+i]], r = variance[raw[16*n+i]];
        const xx = u*a*a+v*b*b+r*c*c, xy = u*a*d+v*b*e+r*c*h, xz = u*a*j+v*b*k+r*c*l;
        const yy = u*d*d+v*e*e+r*h*h, yz = u*d*j+v*e*k+r*h*l, zz = u*j*j+v*k*k+r*l*l;
        texture[t+4] = half(xx) | half(xy)<<16;
        texture[t+5] = half(xz) | half(yy)<<16;
        texture[t+6] = half(yz) | half(zz)<<16;
        texture[t+7] = (flags & 15) | raw[18*n+i]<<4 | raw[19*n+i]<<10;
        if (!pose) flagsByPoint[i] = raw[9*n+i] > 45 ? texture[t+7] : 0xffffffff;
    }
    self.postMessage({texture,start}, [texture.buffer]);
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

const unit = v => {
    const length = Math.hypot(...v);
    return v.map(x => x/length);
};

// Find a local patch of visible splats on the repaired surface, ignoring previous
// brush marks. Fit a tangent plane in camera space and return a world-space frame.
function pick({pose, mode, u, v, size, brush}) {
    const {view:m, offset:t, zoom} = pose;
    const points = [], near = [];
    for (let i=0; i<flagsByPoint.length; ++i) {
        const f=flagsByPoint[i], layer=f&15;
        if (f===0xffffffff || (layer===0 ? (f>>10)&(1<<mode.accepted) :
            (layer===8 ? !mode.background : !(layer&mode.accepted)))) continue;
        const x=xyz[i*3], y=xyz[i*3+1], z=xyz[i*3+2];
        const depth=m[2]*x+m[5]*y+m[8]*z+t[2];
        if (depth<.1 || depth>12) continue;
        const dx=(m[0]*x+m[3]*y+m[6]*z+t[0])*zoom/depth-u;
        if (Math.abs(dx)>.021) continue;
        const dy=(m[1]*x+m[4]*y+m[7]*z+t[1])*zoom/depth-v;
        const r2=dx*dx+dy*dy;
        if (r2<.021**2) points.push([dx,dy,depth]);
        if (r2<.006**2) near.push(depth);
    }
    near.sort((a,b)=>a-b);
    const at=near.findIndex((z,i)=>near[i+2]-z<.045);
    if (at<0) return null;
    const depth=near[at+1];
    let xx=.0006, yy=.0006, xy=0, xz=0, yz=0;
    for (const [dx,dy,d] of points) {
        if (Math.abs(d-depth)>.055) continue;
        const x=dx*d/zoom, y=dy*d/zoom, z=d-depth;
        xx+=x*x; yy+=y*y; xy+=x*y; xz+=x*z; yz+=y*z;
    }
    const det=xx*yy-xy*xy;
    const world=(x,y,z)=>[0,3,6].map(k=>m[k]*x+m[k+1]*y+m[k+2]*z);
    const origin=world(u*depth/zoom-t[0],v*depth/zoom-t[1],depth-t[2]);
    const back=unit(world((yz*xy-xz*yy)/det,(xz*xy-yz*xx)/det,1));
    const right=unit([back[2],0,-back[0]]);
    const down=[back[1]*right[2],back[2]*right[0]-back[0]*right[2],-back[1]*right[0]];
    return {origin, axes:[right,down,back], size, brush};
}

async function fetchData(url, bytes) {
    const response = await (self.localBinary ? self.localBinary(url) : fetch(url));
    if (!response.ok) throw Error('Scene request failed');
    let body = response.body;
    if (bytes) {
        let loaded = 0, progress = 0;
        body = body.pipeThrough(new TransformStream({
            transform(chunk, controller) {
                loaded += chunk.byteLength;
                const percent = Math.min(100, Math.floor(loaded * 100 / bytes));
                if (percent > progress) {
                    progress = percent;
                    self.postMessage({progress});
                }
                controller.enqueue(chunk);
            }
        }));
    }
    const stream = body.pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

function upload(pose,i) {
    unpack(models[pose.brush],STAMP,pose,firstStamp+i*STAMP);
}

function status(message) {
    const marks = strokes.get(scene).length;
    count = marks ? firstStamp + STAMP*marks : flagsByPoint.length;
    self.postMessage({marks,message});
}

async function loadScene(data) {
    const raw = await fetchData(data.path, data.bytes);
    scene = data.scene;
    if (!strokes.has(scene)) strokes.set(scene,[]);
    unpack(raw,data.count);
    strokes.get(scene).forEach(upload);
    status();
    self.postMessage({loaded:scene});
}

// Decode on demand so normal viewing doesn't retain another 50 MB buffer.
async function exportScene(mode) {
    try {
        if (typeof DormLayers === 'undefined') importScripts('compose.js?v=1');
        const raw = await fetchData('assets/scene.bin');
        const summary = DormLayers.describe(raw, mode);
        const file = new Blob([...DormLayers.ply(raw, mode, summary.count)],
            {type: 'application/octet-stream'});
        self.postMessage({file, exported:summary.count, stage:mode.stage});
    } catch (error) {
        self.postMessage({exportError:error.message});
    }
}

async function paint(data) {
    const list = strokes.get(scene);
    if (data.action==='undo') list.pop();
    else if (data.action==='clear') list.length=0;
    else {
        if (list.length>=LIMIT) return status('32 stamps reached. Undo or clear to continue.');
        const pose=pick(data);
        if (!pose) return status('No surface here. Try a solid part of the scene.');
        models[pose.brush] ??= await fetchData('assets/scenes/'+pose.brush+'.bin');
        upload(pose, list.length);
        list.push(pose);
    }
    status();
}

// Serialize stamps so a slow first asset request cannot race Undo or a scene switch.
let queue=Promise.resolve();
self.onmessage = ({data}) => {
    queue=queue.then(()=>{
        if (data.exportMode) return exportScene(data.exportMode);
        if (data.forward) return sort(data);
        if (data.action) return paint(data);
        return loadScene(data);
    }).catch(error=>{
        if (data.action) status('Brush asset unavailable. Try again.');
        else self.postMessage({error:error.message});
    });
};
