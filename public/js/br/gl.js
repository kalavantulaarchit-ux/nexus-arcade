// Small instanced WebGL2 renderer: one sun with shadows, sky gradient and fog.
const VS = `#version 300 es
layout(location=0) in vec3 pos; layout(location=1) in vec3 nrm; layout(location=2) in vec3 col;
layout(location=3) in mat4 model; layout(location=7) in vec4 tint;
uniform mat4 vp, light;
out vec3 vN, vC, vW; out vec4 vL; out float vE;
void main(){
  vec4 w = model * vec4(pos,1.);
  vW = w.xyz; vN = normalize(mat3(model) * (nrm / vec3(dot(model[0].xyz,model[0].xyz), dot(model[1].xyz,model[1].xyz), dot(model[2].xyz,model[2].xyz))));
  vC = col * tint.rgb; vE = tint.a; vL = light * w; gl_Position = vp * w;
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vN, vC, vW; in vec4 vL; in float vE;
uniform vec3 eye, sun, fog; uniform float alpha, time, cosmos; uniform highp sampler2DShadow shadow;
out vec4 o;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+1.),f.x), f.y); }
void main(){
  vec3 n = normalize(vN);
  vec3 p = vL.xyz / vL.w * .5 + .5;
  float s = 1.;
  if (p.x>0.&&p.x<1.&&p.y>0.&&p.y<1.&&p.z<1.) {
    s = 0.;
    for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) s += texture(shadow, vec3(p.xy + vec2(x,y)/2048., p.z - .0022));
    s /= 9.;
  }
  float d = max(dot(n, sun), 0.);
  vec3 amb = mix(vec3(.30,.27,.34), vec3(.52,.62,.82), n.y*.5+.5);
  vec3 base = vC;
  float water = step(1.5, vE);
  float far = length(vW - eye);
  if (water > .5) {
    vec2 w = vW.xz * .16;
    float a = noise(w + vec2(time*.35, time*.2)), b = noise(w*2.3 - vec2(time*.5, time*.3));
    n = normalize(vec3((a-.5)*.5, 1., (b-.5)*.5));
  } else if (vE < .1) {
    // patchy colour and fine grain so large surfaces are not flat; grain fades with distance
    vec2 p = vW.xz + vW.y * .7;
    base *= .86 + .2 * noise(p * .11) + .14 * (noise(p * 1.7) - .25) * clamp(1. - far/60., 0., 1.);
    base *= mix(1., .82 + .18 * clamp(vW.y * .25, 0., 1.), 1. - abs(n.y));   // darker towards the foot of walls
  }
  d = max(dot(n, sun), 0.);
  vec3 c = base * (amb + vec3(1.28,1.02,.72) * d * s);
  vec3 view = normalize(eye - vW);
  if (water > .5) {
    c = mix(c, vec3(.62,.72,.9), pow(1. - max(view.y, 0.), 4.) * .8);
    c += vec3(1.,.85,.6) * pow(max(dot(reflect(-sun, n), view), 0.), 90.) * 1.4 * s;
  }
  c += vC * pow(1. - max(dot(n, normalize(eye - vW)), 0.), 3.) * .18;
  c = mix(c, vC * 1.25, clamp(vE, 0., 1.) * (1. - water));
  c = mix(vec3(dot(c, vec3(.299,.587,.114))), c, 1.08);   // a touch more saturation
  c = c / (1. + max(c - .75, 0.) * .55);                    // soft highlights
  float f = 1. - exp(-pow(length(vW - eye) / 330., 2.));
  o = vec4(mix(c, fog, f) * mix(vec3(1.), vec3(.1,.12,.22), cosmos), alpha);
}`;
const SHADOW_FS = `#version 300 es
precision highp float; void main(){}`;
const SKY_VS = `#version 300 es
out vec2 uv; void main(){ uv = vec2((gl_VertexID<<1)&2, gl_VertexID&2)*2.-1.; gl_Position = vec4(uv,.9999,1.); }`;
const SKY_FS = `#version 300 es
precision highp float; in vec2 uv; uniform vec3 f, r, u, sun; uniform float time, cosmos; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p), g=fract(p); g=g*g*(3.-2.*g); return mix(mix(h(i),h(i+vec2(1,0)),g.x), mix(h(i+vec2(0,1)),h(i+1.),g.x), g.y); }
void main(){
  vec3 d = normalize(f + r*uv.x + u*uv.y);
  vec3 c = mix(vec3(.72,.70,.86), vec3(.16,.30,.62), pow(max(d.y,0.), .6));
  c += vec3(1.,.75,.45) * (pow(max(dot(d,sun),0.), 600.) * 2. + pow(max(dot(d,sun),0.), 8.) * .22);
  if (d.y > 0.) {
    vec2 p = d.xz / (d.y + .15) * 1.6 + time * .008;
    float k = n(p)*.6 + n(p*2.3)*.28 + n(p*5.1)*.12;
    c = mix(c, vec3(.97,.92,.94), smoothstep(.55,.82,k) * min(1., d.y*5.) * .85);
  }
  // two ridges of distant mountains
  float az = atan(d.x, d.z);
  float ridge = .035 + .05*n(vec2(az*7., 1.)) + .018*n(vec2(az*23., 4.));
  float near_ = .01 + .04*n(vec2(az*11., 9.)) + .01*n(vec2(az*37., 2.));
  if (d.y < ridge) c = mix(c, vec3(.50,.52,.74), smoothstep(ridge, ridge-.003, d.y));
  if (d.y < near_) c = mix(c, vec3(.40,.45,.64), smoothstep(near_, near_-.003, d.y));
  c = mix(c, vec3(.66,.66,.82), smoothstep(.02, -.03, d.y));
  if (cosmos > 0.) {
    vec3 q = d*160.; float star = step(.995, fract(sin(dot(floor(q), vec3(12.9,78.2,37.7)))*43758.5453)) * smoothstep(.45, .1, length(fract(q)-.5));
    c = mix(c, vec3(.006,.008,.022) + star*vec3(.8,.85,1.), cosmos);
  }
  o = vec4(c, 1.);
}`;

// ---- small matrix helpers (column-major) ----
export function perspective(fov, aspect, near, far) {
  const t = 1 / Math.tan(fov / 2), m = new Float32Array(16);
  m[0] = t / aspect; m[5] = t; m[10] = (far + near) / (near - far); m[11] = -1; m[14] = 2 * far * near / (near - far);
  return m;
}
export function ortho(s, near, far) {
  const m = new Float32Array(16);
  m[0] = 1 / s; m[5] = 1 / s; m[10] = -2 / (far - near); m[14] = -(far + near) / (far - near); m[15] = 1;
  return m;
}
export const norm = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function view(eye, fwd) {
  const r = norm(cross(fwd, [0, 1, 0])), u = cross(r, fwd);
  return new Float32Array([r[0], u[0], -fwd[0], 0, r[1], u[1], -fwd[1], 0, r[2], u[2], -fwd[2], 0,
    -dot(r, eye), -dot(u, eye), dot(fwd, eye), 1]);
}
export function mul(a, b) {
  const m = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    m[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return m;
}

// ---- unit meshes (fit in -0.5..0.5) ----
export function tri(out, a, b, c, col = [1, 1, 1]) {
  const n = norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
  for (const p of [a, b, c]) out.push(...p, ...n, ...col);
}
export const quad = (out, a, b, c, d, col) => { tri(out, a, b, c, col); tri(out, a, c, d, col); };
function cube() {
  const o = [], h = 0.5, v = (x, y, z) => [x * h, y * h, z * h];
  quad(o, v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1));
  quad(o, v(1, -1, -1), v(-1, -1, -1), v(-1, 1, -1), v(1, 1, -1));
  quad(o, v(1, -1, 1), v(1, -1, -1), v(1, 1, -1), v(1, 1, 1));
  quad(o, v(-1, -1, -1), v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1));
  quad(o, v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1), v(-1, 1, -1));
  quad(o, v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1));
  return o;
}
function cone(seg = 8) {
  const o = [];
  for (let i = 0; i < seg; i++) {
    const a = i / seg * Math.PI * 2, b = (i + 1) / seg * Math.PI * 2;
    const p = [Math.sin(a) * 0.5, -0.5, Math.cos(a) * 0.5], q = [Math.sin(b) * 0.5, -0.5, Math.cos(b) * 0.5];
    tri(o, p, q, [0, 0.5, 0]); tri(o, q, p, [0, -0.5, 0]);
  }
  return o;
}
function cylinder(seg = 8) {
  const o = [];
  for (let i = 0; i < seg; i++) {
    const a = i / seg * Math.PI * 2, b = (i + 1) / seg * Math.PI * 2;
    const x0 = Math.sin(a) * 0.5, z0 = Math.cos(a) * 0.5, x1 = Math.sin(b) * 0.5, z1 = Math.cos(b) * 0.5;
    quad(o, [x0, -0.5, z0], [x1, -0.5, z1], [x1, 0.5, z1], [x0, 0.5, z0]);
    tri(o, [0, 0.5, 0], [x0, 0.5, z0], [x1, 0.5, z1]);
  }
  return o;
}
function ball() {
  const t = (1 + Math.sqrt(5)) / 2;
  const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
    .map(p => norm(p).map(c => c * 0.5));
  const o = [];
  for (const f of [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]) tri(o, v[f[0]], v[f[1]], v[f[2]]);
  return o;
}

export class Renderer {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: true });
    if (!gl) throw new Error('This browser does not support WebGL 2, which the 3D game needs.');
    this.canvas = canvas;
    this.main = this.program(VS, FS);
    this.depth = this.program(VS, SHADOW_FS);
    this.sky = this.program(SKY_VS, SKY_FS);
    this.shapes = {};
    for (const [name, data] of Object.entries({ box: cube(), cone: cone(), cyl: cylinder(), ball: ball() })) this.shapes[name] = this.mesh(data);
    this.ghost = this.mesh(cube());
    this.sun = norm([0.45, 0.75, 0.3]);
    this.shadowSize = 2048;
    const tex = this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(p));
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n);
    }
    return { p, u };
  }
  mesh(data) {
    const gl = this.gl, vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, i * 12); }
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ib);
    for (let i = 0; i < 5; i++) {
      gl.enableVertexAttribArray(3 + i); gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, 80, i * 16); gl.vertexAttribDivisor(3 + i, 1);
    }
    gl.bindVertexArray(null);
    return { vao, vb, ib, verts: data.length / 9, list: [], count: 0 };
  }
  // A mesh drawn once with an identity transform (terrain, walls of the map).
  setStatic(data) {
    this.static = this.mesh(data);
    this.static.list.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0);
    this.upload(this.static);
  }
  setWater(y, half) {
    const o = [], col = [0.09, 0.36, 0.55], n = 14, step = half * 2 / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = -half + i * step, z = -half + j * step;
      quad(o, [x, y, z], [x, y, z + step], [x + step, y, z + step], [x + step, y, z], col);
    }
    this.water = this.mesh(o);
    this.water.list.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 1, 1, 2);
    this.upload(this.water);
  }
  begin() { for (const s of Object.values(this.shapes)) s.list.length = 0; this.ghost.list.length = 0; }
  // Transform = translate * rotateY(yaw) * rotateX(pitch) * rotateZ(roll) * scale.
  add(shape, x, y, z, sx, sy, sz, c, yaw = 0, pitch = 0, roll = 0, glow = 0) {
    const cy = Math.cos(yaw), sn = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const list = shape === 'ghost' ? this.ghost.list : this.shapes[shape].list;
    list.push(
      (cy * cr + sn * sp * sr) * sx, cp * sr * sx, (-sn * cr + cy * sp * sr) * sx, 0,
      (-cy * sr + sn * sp * cr) * sy, cp * cr * sy, (sn * sr + cy * sp * cr) * sy, 0,
      sn * cp * sz, -sp * sz, cy * cp * sz, 0,
      x, y, z, 1,
      c[0], c[1], c[2], glow);
  }
  upload(m) {
    const gl = this.gl;
    m.count = m.list.length / 20;
    gl.bindBuffer(gl.ARRAY_BUFFER, m.ib);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(m.list), gl.DYNAMIC_DRAW);
  }
  draw(m) {
    if (!m?.count) return;
    this.gl.bindVertexArray(m.vao);
    this.gl.drawArraysInstanced(this.gl.TRIANGLES, 0, m.verts, m.count);
  }
  render({ eye, fwd, fov = 1.15, time = 0, cosmos = 0 }) {
    const gl = this.gl, cv = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    for (const s of Object.values(this.shapes)) this.upload(s);
    this.upload(this.ghost);
    const solid = [this.static, ...Object.values(this.shapes)];

    const focus = [eye[0] + fwd[0] * 22, eye[1] + fwd[1] * 22, eye[2] + fwd[2] * 22];
    const sunEye = focus.map((v, i) => v + this.sun[i] * 80);
    const light = mul(ortho(48, 1, 190), view(sunEye, this.sun.map(v => -v)));
    gl.enable(gl.DEPTH_TEST);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.depth.p);
    gl.uniformMatrix4fv(this.depth.u.vp, false, light);
    for (const m of solid) this.draw(m);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    const right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd), t = Math.tan(fov / 2);
    gl.useProgram(this.sky.p);
    gl.depthMask(false);
    gl.uniform3fv(this.sky.u.f, fwd);
    gl.uniform3fv(this.sky.u.r, right.map(v => v * t * w / h));
    gl.uniform3fv(this.sky.u.u, up.map(v => v * t));
    gl.uniform3fv(this.sky.u.sun, this.sun);
    gl.uniform1f(this.sky.u.time, time);
    gl.uniform1f(this.sky.u.cosmos, cosmos);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);

    const m = this.main;
    gl.useProgram(m.p);
    gl.uniformMatrix4fv(m.u.vp, false, mul(perspective(fov, w / h, 0.15, 900), view(eye, fwd)));
    gl.uniformMatrix4fv(m.u.light, false, light);
    gl.uniform3fv(m.u.eye, eye);
    gl.uniform3fv(m.u.sun, this.sun);
    gl.uniform3f(m.u.fog, 0.66, 0.66, 0.82);
    gl.uniform1f(m.u.alpha, 1);
    gl.uniform1f(m.u.time, time);
    gl.uniform1f(m.u.cosmos, cosmos);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.uniform1i(m.u.shadow, 0);
    for (const s of solid) this.draw(s);
    this.draw(this.water);
    if (this.ghost.count) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false); gl.uniform1f(m.u.alpha, 0.28);
      this.draw(this.ghost);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }
  destroy() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
