// Live 3DGS rendering for the room. One sorted draw, one camera, two visibility masks.
const roomVertex = `#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D records;
uniform mat3 view;
uniform vec3 offset;
uniform vec2 size;
uniform float focal;
uniform vec2 principal;
uniform bool comparing;
uniform bool sideBackground;
uniform int restoreMask;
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
    bool removed = ((flags>>10)&2)!=0;
    bool restoredObject = layer>=9 && layer<=13 && (restoreMask & (1 << (layer-9)))!=0;
    bool restoredBackground = layer==14 && sideBackground;
    bool show = source ? (stage<5 || !removed) :
      (restoredObject && stage>=2) || (restoredBackground && stage>=3) ||
      (layer==15 && background && stage>=6) ||
      (layer>0 && layer<=8 && stage>=7 && (layer&accepted)!=0);
    bool compare = comparing && (stage==2 || stage==3 || stage>=5);
    // The redesign is compared against the restored original, including its
    // accepted object surfaces and background. The restoration itself uses SHARP.
    bool showLeft = compare && (source || (stage>=5 && (restoredObject || restoredBackground)));
    gl_Position = vec4(2., 2., 2., 1.);
    if (!show && !showLeft) return;
    side = compare ? (showLeft ? (show ? 0 : -1) : 1) : 0;
    uvec4 p = texelFetch(records, at, 0);
    vec3 center = view * uintBitsToFloat(p.xyz) + offset;
    if (center.z <= .05) return;
    vec2 slope = center.xy / center.z;
    vec2 pixel = focal * (slope+principal) + .5 * size;
    if (any(greaterThan(abs(pixel - .5*size), .65*size))) return;
    color = vec4(uvec4(p.w,p.w>>8u,p.w>>16u,p.w>>24u) & 255u) / 255.;
    if ((stage == 1 || stage == 4) && source && ((flags>>4) & selected) != 0)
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
            gl.uniform2fv(uniform('principal'),pose.principal);
            gl.uniform1i(uniform('comparing'),mode.compare);
            gl.uniform1i(uniform('sideBackground'),mode.sideBackground);
            gl.uniform1i(uniform('restoreMask'),mode.restoreMask);
            gl.uniform1f(uniform('split'),canvas.width * mode.split);
            for (const name of ['selected','accepted','stage','background']) gl.uniform1i(uniform(name),mode[name]);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,instances);
        }
    };
}
