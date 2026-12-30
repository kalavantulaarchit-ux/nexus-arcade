// Ray-traced black hole (WebGL2). Every pixel's light path is bent by an approximation of
// Schwarzschild gravity, so lensing, the shadow and the disc's "halo" come from the maths.

const VS = `#version 300 es
void main(){ gl_Position = vec4(vec2((gl_VertexID<<1)&2, gl_VertexID&2)*2.-1., 0., 1.); }`;

const SCENE_FS = `#version 300 es
precision highp float;
uniform vec2 res; uniform vec3 camPos, camR, camU, camF;
uniform float time, mass, disc, stars, zoom, lift, scale;
uniform int steps;
out vec4 o;

float hash(vec3 p){ p = fract(p*.3183099 + vec3(.1,.17,.13)); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+1.), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = .5, s = 0.; for (int i=0;i<OCTAVES;i++){ s += a*noise(p); p = p*2.03 + 7.1; a *= .5; } return s; }

vec3 starLayer(vec3 d, float n, float rare, float size){
  vec3 p = d*n, c = floor(p);
  float h = hash(c);
  if (h < rare) return vec3(0.);
  vec3 at = c + .5 + (vec3(hash(c+1.3), hash(c+2.7), hash(c+4.1)) - .5)*.6;
  float l = length(p - at);
  float b = exp(-l*l/(size*size)) * (.4 + 3.*pow((h-rare)/(1.-rare), 3.));
  vec3 tint = mix(vec3(.6,.72,1.), vec3(1.,.82,.6), hash(c+9.));
  return tint * b * (.85 + .15*sin(time*2. + h*90.));
}
vec3 galaxy(vec3 d, vec3 at, float size, float tilt, vec3 tint){
  float facing = dot(d, at);
  if (facing < .9) return vec3(0.);
  vec3 a = normalize(cross(at, vec3(0,1,0))), b = cross(at, a);
  vec2 q = vec2(dot(d,a), dot(d,b)) / size;
  q = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt)) * q;
  q.y *= 2.4;
  float r = length(q);
  float arms = .5 + .5*sin(atan(q.y, q.x)*2. - log(r+.05)*7.);
  float g = exp(-r*3.2) * (.35 + arms) + exp(-r*r*55.)*1.8;
  return mix(vec3(1.,.86,.66), tint, smoothstep(.05,.55,r)) * g * (.6 + .8*noise(vec3(q*9., 1.)));
}
vec3 sky(vec3 d){
  vec3 c = vec3(.0008,.0011,.003);
  float n1 = fbm(d*2.1 + 3.), n2 = fbm(d*4.3 + 11.);
  float band = exp(-pow(dot(d, normalize(vec3(.35,.9,.25)))*3.2, 2.));
  c += vec3(.05,.022,.10) * pow(n1, 4.) * 1.5;
  c += vec3(.012,.04,.085) * pow(n2, 4.) * 1.6;
  c += vec3(.09,.062,.05) * band * pow(fbm(d*7.), 3.) * 1.6 * (1. - .8*smoothstep(.45,.7,n2));
  c += starLayer(d, 45., .93, .10) + starLayer(d, 110., .91, .13)*.6;
#if OCTAVES > 3
  c += starLayer(d, 240., .9, .2)*(.22 + band*.5);
#endif
  c += galaxy(d, normalize(vec3(-.42,.11,-.9)), .085, .5, vec3(.45,.55,1.)) * .55;
  c += galaxy(d, normalize(vec3(.55,-.02,-.83)), .05, -.9, vec3(.75,.45,1.)) * .5;
  c += galaxy(d, normalize(vec3(.2,.38,-.9)), .035, 1.9, vec3(.5,.8,1.)) * .45;
  return c * stars;
}

vec3 heat(float x){
  vec3 c = mix(vec3(.16,.03,.30), vec3(.85,.17,.025), smoothstep(.08,.34,x));
  c = mix(c, vec3(1.,.52,.11), smoothstep(.3,.55,x));
  c = mix(c, vec3(1.,.86,.62), smoothstep(.52,.82,x));
  return mix(c, vec3(.62,.76,1.), smoothstep(.9,1.35,x));
}
const float IN = 2.55, OUT = 13.;

// Colour and opacity of the disc where a ray crosses its plane.
vec4 discAt(vec3 p, vec3 dir){
  float r = length(p.xz);
  if (r < IN || r > OUT) return vec4(0.);
  float a = atan(p.z, p.x), w = 2.6 * pow(r, -1.5) * 3.2;
  // Two offset copies of the flow, cross-faded, so the gas shears forever without winding up.
  float n = 0., fine = 0.;
  for (int k=0;k<2;k++){
    float ph = fract(time*.09 + float(k)*.5), weight = 1. - abs(2.*ph - 1.);
    float aa = a - w*(ph - .5)*5. + float(k)*2.4;
    vec3 q = vec3(cos(aa)*2.1, sin(aa)*2.1, r*1.7);
    n += weight * fbm(q + fbm(q*1.9)*1.3);
    fine += weight * noise(vec3(cos(aa)*5., sin(aa)*5., r*9.));
  }
  float lanes = .55 + .45*noise(vec3(r*4.6, 1.7, 0.));
  float dens = pow(smoothstep(.2,.82,n), 1.7) * lanes * (.65 + .7*fine) * 1.6;
  float edge = smoothstep(IN, IN+.35, r) * (1. - smoothstep(OUT*.55, OUT, r));
  // Doppler beaming: gas coming towards the viewer is brighter and bluer.
  float beta = min(sqrt(.5/max(r - 1., .3)), .62);
  vec3 tangent = normalize(vec3(-p.z, 0., p.x));
  float D = sqrt(1. - beta*beta) / (1. - beta*dot(tangent, -dir));
  float grav = sqrt(max(1. - 1./r, 0.));
  float temp = pow(IN/r, .85) * D * grav * 1.12;
  vec3 col = heat(temp) * pow(D*grav, 2.7) * pow(IN/r, 1.5) * (dens*3.4 + .06);
  col += vec3(1.,.9,.78) * exp(-pow((r - IN - .22)*4.5, 2.)) * pow(D, 3.) * 1.5;   // hot inner rim
  return vec4(col * edge * disc, clamp((dens*.9 + .1) * edge * disc, 0., .96));
}

void main(){
  vec2 uv = (gl_FragCoord.xy*2. - res) / res.y;
  uv.y -= lift;
  vec3 v = normalize(camF + (uv.x*camR + uv.y*camU) * zoom), p = camPos;
  vec3 h = cross(p, v); float h2 = dot(h,h);
  vec3 col = vec3(0.); float through = 1.; bool captured = false;
  float far = length(camPos)*1.25 + 8.;
  // a little per-pixel jitter hides stepping bands
  p += v * hash(vec3(gl_FragCoord.xy, 1.)) * .25;
  for (int i=0;i<steps;i++){
    float r2 = dot(p,p), r = sqrt(r2);
    if (mass > .05 && r < mass*1.02) { captured = true; break; }
    if (r > far && dot(p,v) > 0.) break;
    float dt = clamp((r - mass*.8)*.11, .025, 1.6) * scale;
    if (r < OUT*1.15) dt = min(dt, (abs(p.y)*.55 + .09) * scale * 1.3);
    vec3 prev = p;
    v += -1.5 * mass * h2 * p / (r2*r2*r) * dt;
    p += v * dt;
    if (prev.y * p.y < 0.) {
      vec3 hit = mix(prev, p, prev.y/(prev.y - p.y));
      vec4 d = discAt(hit, normalize(v));
      col += through * d.rgb; through *= 1. - d.a;
    }
    float rr = length(p.xz);
    if (rr > IN && rr < OUT) {   // thin luminous haze gives the disc volume
      float haze = exp(-abs(p.y)/(.05 + .035*rr)) * pow(IN/rr, 2.2) * disc;
      col += through * heat(pow(IN/rr, .8)) * haze * dt * .055;
    }
    if (through < .02) break;
  }
  if (!captured) col += through * sky(normalize(v));
  o = vec4(col, 1.);
}`;

// Debris spiralling inwards, drawn as additive points.
const PART_VS = `#version 300 es
uniform vec2 res; uniform vec3 camPos, camR, camU, camF;
uniform float time, mass, disc, zoom, lift;
out vec3 vC;
float h(float n){ return fract(sin(n*91.3458)*47453.5453); }
void main(){
  float i = float(gl_VertexID), a = h(i), b = h(i+.31), c = h(i+.77), d = h(i+1.9);
  float life = fract(time*(.018 + .05*b) + a);
  float r0 = mix(6., 24., c*c);
  float r = mix(r0, 2.4, pow(life, 1.7));
  float ang = d*6.2831 + time*2.6*pow(r, -1.5) + 9./(r + .6);
  vec3 P = vec3(cos(ang)*r, (b - .5)*.14*r*(1. - life*.7), sin(ang)*r);
  vec3 toHole = normalize(-camPos), ray = normalize(P - camPos);
  float miss = length(cross(camPos, ray));
  bool behind = dot(P, toHole) > 0.;
  if (behind && miss < 2.6*mass) {   // light from behind is pushed out around the shadow
    vec3 out_ = P - toHole*dot(P, toHole);
    P += normalize(out_ + vec3(0.,1e-3,0.)) * (2.7*mass - miss);
  }
  float over = !behind && miss < 2.6*mass && length(P) < 5. ? .2 : 1.;
  vec3 q = P - camPos;
  float z = dot(q, camF);
  vec2 uv = vec2(dot(q, camR), dot(q, camU)) / (z*zoom);
  uv.y += lift;
  gl_Position = z > 0. ? vec4(uv.x*res.y/res.x, uv.y, 0., 1.) : vec4(2.,2.,2.,1.);
  gl_PointSize = clamp((.8 + 2.2*h(i+3.)*h(i+4.)) * res.y/720. * 26./z, 1., 6.);
  vec3 hot = mix(vec3(.45,.3,1.), vec3(1.,.6,.22), smoothstep(14., 5., r));
  hot = mix(hot, vec3(.8,.9,1.), smoothstep(4.5, 1.8, r));
  vC = hot * (.12 + 1.1*pow(h(i+5.), 4.)) * smoothstep(0., .12, life) * smoothstep(1., .85, life) * disc * over;
}`;
const PART_FS = `#version 300 es
precision highp float; in vec3 vC; uniform float k; out vec4 o;
void main(){ vec2 p = gl_PointCoord*2. - 1.; o = vec4(vC * max(0., 1. - dot(p,p)) * k, 1.); }`;

// Bloom: keep the bright parts, blur down through smaller buffers, then add back up.
const DOWN_FS = `#version 300 es
precision highp float; uniform sampler2D src; uniform vec2 texel; uniform float threshold; out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy * texel * 2.;
  vec3 c = vec3(0.);
  for (int x=-1;x<=1;x+=2) for (int y=-1;y<=1;y+=2) c += texture(src, uv + vec2(x,y)*texel).rgb;
  c *= .25;
  if (threshold > 0.) { float l = max(c.r, max(c.g, c.b)); c *= max(l - threshold, 0.) / max(l, 1e-4); }
  o = vec4(c, 1.);
}`;
const UP_FS = `#version 300 es
precision highp float; uniform sampler2D src; uniform vec2 texel; uniform vec2 size; out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy / size;
  vec3 c = texture(src, uv).rgb * 4.;
  c += texture(src, uv + vec2(texel.x,0)).rgb*2. + texture(src, uv - vec2(texel.x,0)).rgb*2.;
  c += texture(src, uv + vec2(0,texel.y)).rgb*2. + texture(src, uv - vec2(0,texel.y)).rgb*2.;
  c += texture(src, uv + texel).rgb + texture(src, uv - texel).rgb + texture(src, uv + vec2(texel.x,-texel.y)).rgb + texture(src, uv + vec2(-texel.x,texel.y)).rgb;
  o = vec4(c / 16., 1.);
}`;
const FINAL_FS = `#version 300 es
precision highp float; uniform sampler2D scene, bloom, wide; uniform vec2 res; uniform float time, k, flash; out vec4 o;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
void main(){
  vec2 uv = gl_FragCoord.xy / res, d = uv - .5;
  float edge = dot(d,d);
  vec2 px = 1./res;
  // soft focus and slight colour fringing towards the corners, like a wide cinema lens
  vec2 ca = d * edge * .006;
  vec3 c = vec3(texture(scene, uv + ca).r, texture(scene, uv).g, texture(scene, uv - ca).b);
  float blur = smoothstep(.2, .5, edge) * 1.1;
  vec3 soft = texture(scene, uv + px*vec2(blur,blur)).rgb + texture(scene, uv - px*vec2(blur,blur)).rgb
            + texture(scene, uv + px*vec2(blur,-blur)).rgb + texture(scene, uv - px*vec2(blur,-blur)).rgb;
  c = mix(c, soft*.25, smoothstep(.16, .45, edge)) / k;
  vec3 b = texture(bloom, uv).rgb / k;
  vec3 streak = vec3(0.);
  for (int i=-20;i<=20;i++) streak += texture(wide, uv + vec2(float(i)*.006, 0.)).rgb * (1. - abs(float(i))/21.);
  c += b*.42 + streak / k * vec3(.0035,.0048,.0095);
  c += flash * vec3(.5,.55,.8) * exp(-edge*5.);
  c = aces(c * 1.05);
  c *= 1. - edge*.75;
  c = pow(c, vec3(1./2.2));
  c += (fract(sin(dot(gl_FragCoord.xy + fract(time)*91., vec2(12.9898,78.233))) * 43758.5453) - .5) * .022;
  o = vec4(c, 1.);
}`;

export const QUALITY = {
  low: { pixels: 500_000, steps: 110, stepScale: 1.6, octaves: 3, particles: 1500, bloom: 4 },
  medium: { pixels: 1_100_000, steps: 190, stepScale: 1.05, octaves: 4, particles: 5000, bloom: 5 },
  high: { pixels: 2_300_000, steps: 300, stepScale: .7, octaves: 5, particles: 11000, bloom: 6 },
};

export class BlackHole {
  constructor(canvas, quality = 'medium') {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2 unavailable');
    this.canvas = canvas;
    this.hdr = !!gl.getExtension('EXT_color_buffer_float');
    this.k = this.hdr ? 1 : .25;    // without float buffers, store darker and brighten at the end
    this.targets = [];
    this.vao = gl.createVertexArray();
    this.setQuality(quality);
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
  setQuality(name) {
    const gl = this.gl;
    this.quality = QUALITY[name] ? name : 'medium';
    this.q = QUALITY[this.quality];
    for (const pr of Object.values(this.programs || {})) gl.deleteProgram(pr.p);
    const fs = SCENE_FS.replace('precision highp float;', `precision highp float;\n#define OCTAVES ${this.q.octaves}`);
    this.programs = {
      scene: this.program(VS, fs), part: this.program(PART_VS, PART_FS), down: this.program(VS, DOWN_FS),
      up: this.program(VS, UP_FS), final: this.program(VS, FINAL_FS),
    };
    this.size = '';
  }
  target(w, h) {
    const gl = this.gl, tex = gl.createTexture(), fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, this.hdr ? gl.RGBA16F : gl.RGBA8, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }
  freeTargets() {
    for (const t of this.targets) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fbo); }
    this.targets = [];
  }
  resize() {
    const cv = this.canvas;
    const cw = Math.max(2, cv.clientWidth), ch = Math.max(2, cv.clientHeight);
    const s = Math.min(Math.min(window.devicePixelRatio || 1, 1.5), Math.sqrt(this.q.pixels / (cw * ch)));
    const w = Math.max(2, Math.round(cw * s)), h = Math.max(2, Math.round(ch * s));
    if (this.size === w + 'x' + h) return;
    this.size = w + 'x' + h;
    cv.width = w; cv.height = h;
    this.freeTargets();
    this.targets.push(this.target(w, h));
    for (let i = 1; i <= this.q.bloom; i++) this.targets.push(this.target(Math.max(1, w >> i), Math.max(1, h >> i)));
  }
  // s: {time, mass, disc, stars, camPos, camR, camU, camF, zoom, lift, flash}
  render(s) {
    this.resize();
    const gl = this.gl, P = this.programs, [scene, ...mips] = this.targets;
    const set = (pr) => {
      gl.useProgram(pr.p);
      const u = pr.u;
      for (const k of ['camPos', 'camR', 'camU', 'camF']) if (u[k]) gl.uniform3fv(u[k], s[k]);
      for (const k of ['time', 'mass', 'disc', 'stars', 'zoom', 'lift', 'flash']) if (u[k]) gl.uniform1f(u[k], s[k]);
      if (u.k) gl.uniform1f(u.k, this.k);
    };
    const into = (t) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t?.fbo || null); gl.viewport(0, 0, t?.w || this.canvas.width, t?.h || this.canvas.height); };
    const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t.tex); };
    const full = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);

    for (const unit of [2, 1, 0]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, null); }
    into(scene); set(P.scene);
    gl.uniform2f(P.scene.u.res, scene.w, scene.h);
    gl.uniform1i(P.scene.u.steps, this.q.steps);
    gl.uniform1f(P.scene.u.scale, this.q.stepScale);
    // the scene shader writes linear HDR, scaled down if the buffer cannot hold it
    gl.enable(gl.BLEND); gl.blendColor(this.k, this.k, this.k, 1); gl.blendFunc(gl.CONSTANT_COLOR, gl.ZERO);
    full();
    gl.blendFunc(gl.ONE, gl.ONE);
    set(P.part); gl.uniform2f(P.part.u.res, scene.w, scene.h);
    gl.drawArrays(gl.POINTS, 0, this.q.particles);
    gl.disable(gl.BLEND);

    set(P.down);
    gl.uniform1i(P.down.u.src, 0);
    let src = scene;
    mips.forEach((t, i) => {
      into(t); bind(0, src);
      gl.uniform2f(P.down.u.texel, 1 / src.w, 1 / src.h);
      gl.uniform1f(P.down.u.threshold, i ? 0 : .75 * this.k);
      full(); src = t;
    });
    set(P.up);
    gl.uniform1i(P.up.u.src, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = mips.length - 1; i > 0; i--) {
      into(mips[i - 1]); bind(0, mips[i]);
      gl.uniform2f(P.up.u.texel, 1 / mips[i].w, 1 / mips[i].h);
      gl.uniform2f(P.up.u.size, mips[i - 1].w, mips[i - 1].h);
      full();
    }
    gl.disable(gl.BLEND);

    into(null); set(P.final);
    bind(0, scene); bind(1, mips[0]); bind(2, mips[2]);
    gl.uniform1i(P.final.u.scene, 0); gl.uniform1i(P.final.u.bloom, 1); gl.uniform1i(P.final.u.wide, 2);
    gl.uniform2f(P.final.u.res, this.canvas.width, this.canvas.height);
    full();
    gl.activeTexture(gl.TEXTURE0);
  }
  destroy() {
    const gl = this.gl;
    this.freeTargets();
    for (const pr of Object.values(this.programs)) gl.deleteProgram(pr.p);
    gl.deleteVertexArray(this.vao);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
