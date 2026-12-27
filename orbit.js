// Live 3DGS rendering for the room. One sorted draw, one camera, two visibility masks.
const roomVertex = `#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D records;
uniform mat3 view;
uniform vec3 offset;
uniform vec2 size;
uniform float focal;
uniform float spread;
uniform float split;
uniform int stage;
uniform int selected;
uniform int accepted;
uniform bool background;
layout(location=0) in uint id;
out vec2 delta;
flat out vec4 color;
flat out int side;
void main() {
    ivec2 at = ivec2((id & 1023u)*2u, id>>10u);
    uvec4 g = texelFetch(records, at+ivec2(1,0), 0);
    int flags = int(g.w);
    int layer = flags & 15;
    bool source = layer == 0;
    bool removed = stage == 2 ? ((flags>>7) & accepted) != 0 :
                                ((flags>>10) & (1<<accepted)) != 0;
    bool show = source ? !removed : (layer == 8 ? background && stage >= 3 : (layer & accepted) != 0);
    if (layer == 15) show = stage >= 3;
    if (stage < 2) show = source;
    bool compare = stage == 4;
    gl_Position = vec4(2., 2., 2., 1.);
    if (!show && !(compare && source)) return;
    side = compare ? (source ? (show ? 0 : -1) : 1) : 0;
    uvec4 p = texelFetch(records, at, 0);
    vec3 center = view * uintBitsToFloat(p.xyz) + offset;
    if (center.z <= .05) return;
    vec2 slope = center.xy / center.z;
    vec2 pixel = focal * slope + .5 * size;
    if (any(greaterThan(abs(pixel - .5*size), .65*size))) return;
    color = vec4(uvec4(p.w,p.w>>8u,p.w>>16u,p.w>>24u) & 255u) / 255.;
    if (stage == 1 && ((flags>>4) & selected) != 0)
        color.rgb = mix(color.rgb,vec3(.90,1.,.2),.7);
    vec2 a = unpackHalf2x16(g.x), b = unpackHalf2x16(g.y), c = unpackHalf2x16(g.z);
    mat3 covariance = mat3(a.x,a.y,b.x, a.y,b.y,c.x, b.x,c.x,c.y);
    // Project the 3D covariance with the perspective Jacobian, then factor the
    // 2D ellipse. The worker multiplied covariance by 256 before packing.
    mat3 world = transpose(view);
    float scale = (focal / 16.) / center.z * spread;
    vec3 dx = scale * (world[0] - slope.x * world[2]);
    vec3 dy = scale * (world[1] - slope.y * world[2]);
    float xx = dot(dx, covariance * dx) + .3;
    float xy = dot(dx, covariance * dy);
    float yy = dot(dy, covariance * dy) + .3;
    float l = sqrt(xx);
    if ((side == 1 && pixel.x + 3.*l < split) || (side == -1 && pixel.x - 3.*l > split)) return;
    float m = xy / l;
    delta = vec2((gl_VertexID & 1)*2-1, (gl_VertexID >> 1)*2-1) * 3.;
    pixel += mat2(l,m,0.,sqrt(max(.3, yy-m*m))) * delta;
    gl_Position = vec4((pixel / size * 2. - 1.) * vec2(1.,-1.),0.,1.);
}`;

const roomFragment = `#version 300 es
precision highp float;
precision highp int;
uniform float split;
in vec2 delta;
flat in vec4 color;
flat in int side;
out vec4 frag;
void main() {
    if ((side == -1 && gl_FragCoord.x >= split) || (side == 1 && gl_FragCoord.x < split)) discard;
    float alpha = min(.999, color.a*exp(-.5*dot(delta,delta)));
    if (alpha < .00392) discard;
    frag = vec4(color.rgb*alpha,alpha);
}`;

function createRenderer(canvas) {
    const gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false});
    if (!gl) throw Error('WebGL 2 unavailable');
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER,roomVertex], [gl.FRAGMENT_SHADER,roomFragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program,shader);
        gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(.13,.13,.13,1);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.enableVertexAttribArray(0);
    gl.vertexAttribIPointer(0,1,gl.UNSIGNED_INT,0,0);
    gl.vertexAttribDivisor(0,1);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    const uniform = name => gl.getUniformLocation(program,name);
    let instances = 0;
    return {
        texture(data,start) {
            // Reserve 256 texture rows for 32 independently undoable brush stamps.
            if (!start) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32UI,2048,data.length/8192+256,0,gl.RGBA_INTEGER,gl.UNSIGNED_INT,null);
            gl.texSubImage2D(gl.TEXTURE_2D,0,0,start/1024,2048,data.length/8192,gl.RGBA_INTEGER,gl.UNSIGNED_INT,data);
            if (gl.getError()) throw Error('Scene upload failed');
        },
        sort(data) {
            instances = data.order.length;
            gl.bufferData(gl.ARRAY_BUFFER, data.order, gl.DYNAMIC_DRAW);
            gl.uniform1f(uniform('spread'), Math.sqrt(data.stride));
        },
        draw(pose, mode) {
            if (mode.scene==='stump' || mode.scene==='window') gl.clearColor(.94,.94,.9,1);
            else gl.clearColor(.13,.13,.13,1);
            gl.viewport(0,0,canvas.width,canvas.height);
            gl.uniformMatrix3fv(uniform('view'),false,pose.view);
            gl.uniform3fv(uniform('offset'),pose.offset);
            gl.uniform2f(uniform('size'),canvas.width,canvas.height);
            gl.uniform1f(uniform('focal'),canvas.width * pose.zoom);
            gl.uniform1f(uniform('split'),canvas.width * mode.split);
            for (const name of ['selected','accepted','stage','background']) gl.uniform1i(uniform(name),mode[name]);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,instances);
        }
    };
}

async function mountOrbit({canvas, divider, ready, changed, painted, fail, loadFailed}) {
    let worker, observer, stopped = false;
    const events = new AbortController();
    const listen = (el, event, fn) => el.addEventListener(event, fn, {signal: events.signal, passive:false});
    function fallback(error) {
        if (stopped) return;
        stopped = true;
        worker?.terminate();
        observer?.disconnect();
        events.abort();
        console.warn('Room viewer', error);
        fail();
    }
    try {
        const renderer = createRenderer(canvas);
        listen(canvas,'webglcontextlost',fallback);
        const meta = window.localDemo?.room || await (await fetch('assets/room/orbit.json')).json();
        if (stopped) return;
        const scenes = window.localDemo?.scenes || await (await fetch('assets/scenes/manifest.json')).json();
        scenes.room = meta;
        worker = window.localDemo?.worker('lab') || new Worker('orbit-worker.js?v=release1');
        worker.onerror = fallback;
        let mode, pose, pending, frame, settle, loaded = false, sorting = false;
        let current = 'room', loading = false, pen, lastStamp;
        const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
        let yaw, pitch, zoom, panX, panY;
        function draw() {
            if (frame || !mode || stopped || loading) return;
            frame = requestAnimationFrame(() => {
                frame = null;
                if (!stopped && !loading) renderer.draw(pose,mode);
            });
        }
        function requestOrder() {
            if (!pending || sorting || stopped || loading) return;
            sorting = true;
            worker.postMessage(pending);
            pending = null;
        }
        function update(moving = false) {
            const y = yaw * Math.PI/180, t = pitch * Math.PI/180;
            const sy = Math.sin(y), cy = Math.cos(y), st = Math.sin(t), ct = Math.cos(t);
            const forward = [-sy*ct,st,cy*ct];
            // World-to-camera matrix, column-major. Target the center of the table.
            const view = [cy,sy*st,forward[0], 0,ct,st, sy,-cy*st,forward[2]];
            const offset = [panX - 3.04*sy, panY - .28*ct + 3.04*cy*st, 3.04 - .28*st - 3.04*cy*ct];
            pose = {view,offset,zoom};
            document.getElementById('angles').textContent =
                Math.round(yaw)+'° orbit  ·  '+Math.round(pitch)+'° tilt  ·  '+zoom.toFixed(1)+'×';
            pending = {forward,translation:offset[2],stride:moving ? 3 : 1};
            requestOrder();
            clearTimeout(settle);
            if (moving) settle = setTimeout(() => update(),140);
        }
        function preset(name) {
            yaw = name === 'center' ? 0 : name === 'left' ? -meta.yaw : meta.yaw;
            pitch = name === 'center' ? Math.atan2(.28,3.04)*180/Math.PI : meta.pitch;
            zoom = name === 'center' ? 1.08 : 1;
            panX = panY = 0;
            if (current==='stump') {
                yaw = {left:-55,center:0,right:55}[name];
                pitch = 12;
                zoom = .84;
                panY = -.15;
            }
            if (current==='window') {
                yaw = {left:-8,center:0,right:8}[name];
                pitch = 0;
                zoom = 1.76;
            }
            if (name === 'arm') [yaw,pitch,zoom,panX,panY] = [-45,8,1.48,.4,-.12];
            if (name === 'cloth') [yaw,pitch,zoom,panX,panY] = [42,11,1.81,.045,-.04];
            // Camera saved by the web worker at the first flower stroke in the recording.
            if (name === 'paint') {
                yaw = 0;
                pitch = Math.atan2(.28,3.04)*180/Math.PI;
                zoom = 1.9212212300066762;
                panX = -.12374204768483517;
                panY = .07267384107986186;
            }
            if (name === 'wall') [yaw,pitch,zoom,panX,panY] = [29,12,1.1,.70,0];
            update();
        }
        function resize() {
            const width = Math.max(3, Math.round(Math.min(1350, canvas.parentElement.clientWidth * Math.max(1.25,devicePixelRatio))));
            if (canvas.width === width) return;
            canvas.width = width;
            canvas.height = Math.round(width * 2/3);
            draw();
        }
        function orbit(dx,dy,pan,factor=1) {
            if (pan) {
                panX = clamp(panX+dx*3/canvas.clientWidth/zoom,-1.5,1.5);
                panY = clamp(panY+dy*3/canvas.clientWidth/zoom,-.95,.95);
            } else {
                const move = yaw-dx*130/canvas.clientWidth;
                const limit = current==='window' ? 30 : 78;
                yaw = current==='stump' ? (move+540)%360-180 : clamp(move,-limit,limit);
                pitch = clamp(pitch+dy*100/canvas.clientWidth,-22,54);
            }
            zoom = clamp(zoom * factor,.72,3.4);
            changed();
            update(true);
        }
        const pointers = new Map();
        function stamp(e) {
            const box=canvas.getBoundingClientRect();
            const spacing=Math.max(10,box.width*pen.size*zoom*.20);
            if (lastStamp && Math.hypot(e.clientX-lastStamp.x,e.clientY-lastStamp.y)<spacing) return;
            lastStamp={x:e.clientX,y:e.clientY};
            const u=(e.clientX-box.left-box.width/2)/box.width;
            const v=(e.clientY-box.top-box.height/2)/box.width;
            api.stamp(u,v);
        }
        const distance = () => {
            const [p,q] = pointers.values();
            return Math.hypot(p.clientX-q.clientX,p.clientY-q.clientY);
        };
        listen(canvas,'contextmenu',e=>e.preventDefault());
        listen(canvas,'pointerdown',e=>{
            if (loading) return;
            canvas.setPointerCapture(e.pointerId);
            pointers.set(e.pointerId,e);
            if (pen && e.button===0 && !e.shiftKey) {
                lastStamp=null;
                stamp(e);
                return;
            }
            canvas.classList.add('dragging');
        });
        listen(canvas,'pointermove',e=>{
            const prev = pointers.get(e.pointerId);
            if (!prev) return;
            const pinch = pointers.size === 2;
            const before = pinch ? distance() : 0;
            pointers.set(e.pointerId,e);
            if (pen && !e.shiftKey && e.buttons!==2) {
                if (pointers.size===1) stamp(e);
                return;
            }
            if (pinch) orbit(0,0,false,distance()/Math.max(1,before));
            else orbit(e.clientX-prev.clientX,e.clientY-prev.clientY,e.shiftKey || e.buttons === 2);
        });
        listen(canvas,'lostpointercapture',e=>{
            pointers.delete(e.pointerId);
            if (!pointers.size) canvas.classList.remove('dragging');
        });
        listen(canvas,'wheel',e=>{
            e.preventDefault();
            orbit(0,0,false,Math.exp(-clamp(e.deltaY,-120,120)*.0016));
        });
        listen(canvas,'keydown',e=>{
            const step = canvas.clientWidth / 24;
            const keys = {ArrowLeft:[step,0],ArrowRight:[-step,0],ArrowUp:[0,step],
                ArrowDown:[0,-step],'+':[0,0,false,1.12], '-':[0,0,false,1/1.12]};
            if (e.key === 'Home') document.querySelector('[data-camera="center"]').click();
            else if (Object.hasOwn(keys,e.key)) orbit(...keys[e.key]);
            else return;
            e.preventDefault();
        });
        // Only the handle owns divider gestures. The entire remaining scene orbits.
        const handle = canvas.parentElement.querySelector('.comparison-divider');
        function slide(e) {
            const rect = canvas.getBoundingClientRect();
            divider.value = 100*(e.clientX-rect.left)/rect.width;
            divider.dispatchEvent(new Event('input'));
        }
        listen(handle,'pointerdown',e=>{handle.setPointerCapture(e.pointerId);slide(e);});
        listen(handle,'pointermove',e=>{if (handle.hasPointerCapture(e.pointerId)) slide(e);});
        listen(divider,'input',()=>{if (mode) {mode.split = divider.valueAsNumber/100;draw();}});
        observer = new ResizeObserver(resize);
        observer.observe(canvas.parentElement);
        resize();
        function load(scene) {
            loading = true;
            clearTimeout(settle);
            pending = null;
            worker.postMessage({scene,count:scenes[scene].count,
                path:scene==='room' ? 'assets/room/orbit.bin' : 'assets/scenes/'+scene+'.bin'});
        }
        const api = {
            load, preset,
            stamp(u,v) {
                if (!pen || loading || stopped) return;
                worker.postMessage({action:'stamp',u,v,pose,mode,...pen});
            },
            set(next) {mode = {...next, scene:current, split:divider.valueAsNumber/100};draw();},
            tool(next) {pen=next;canvas.classList.toggle('painting',!!pen);},
            edit(action) {worker.postMessage({action});}
        };
        worker.onmessage = ({data}) => {
            if (stopped) return;
            if (data.error) {
                if (!loaded) return fallback(data.error);
                loading=false;
                loadFailed();
                return;
            }
            if (data.texture) {
                try { renderer.texture(data.texture,data.start); } catch (error) { return fallback(error); }
                return;
            }
            if (data.loaded) {
                current=data.loaded;
                loaded=false;
                loading=false;
                preset(current==='room' ? 'right' : 'center');
                return;
            }
            if (data.marks!==undefined) {
                painted(data.marks,data.message);
                if (!loading) update();
                return;
            }
            sorting = false;
            if (loading) return;
            renderer.sort(data);
            requestOrder();
            if (!loaded) {
                loaded = true;
                ready(api,scenes[current],current);
            }
            draw();
        };
        const requested = window.localDemo?.scene || new URLSearchParams(location.search).get('scene');
        load(['stump','window'].includes(requested) ? requested : 'room');
    } catch (error) {
        fallback(error);
    }
}
