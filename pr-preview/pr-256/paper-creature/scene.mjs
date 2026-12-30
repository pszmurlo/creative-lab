// The cutting mat, the drawing, the creature and its sheets, in millimetres: y is up, z comes towards you.
// moment runs from 0 (a flat drawing) over 1 (the creature) to 2 (its pieces on the sheets). Light is a lamp and the whole sky, added up one direction at a time, each with its own shadow map.
import { onSheet, PAPERS } from './net.mjs';
import { FLAT } from './sheets.mjs';

const VS = `#version 300 es
layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec3 uv;layout(location=3) in vec3 edge;
uniform mat4 view,sun;uniform vec2 jit;out vec3 P,N,T,E,S;
void main(){P=p;N=n;T=uv;E=edge;S=(sun*vec4(p+n*.35,1.)).xyz*.5+.5;gl_Position=view*vec4(p,1.);gl_Position.xy+=jit*gl_Position.w;}`;
const FS = `#version 300 es
precision highp float;precision highp sampler2DArray;precision highp sampler2DShadow;
in vec3 P,N,T,E,S;uniform sampler2DArray sheets;uniform sampler2D page;uniform sampler2DShadow shade;uniform vec3 dir,col,amb,eye;uniform int kind;out vec4 o;
float line(float v,float every,float w){float d=abs(fract(v/every+.5)-.5)*every,a=fwidth(v);return (1.-smoothstep(w,w+a*1.2,d))*min(1.,w*2.5/max(a,.001));}
void main(){
  vec3 n=normalize(N),a;bool front=gl_FrontFacing;if(!front&&kind==0)n=-n;float gloss=0.;
  if(kind==0){
    a=front?texture(sheets,T).rgb:vec3(.93,.92,.89);a=pow(a,vec3(2.2))*.9;
    if(front){float e=min(E.x,min(E.y,E.z)),w=fwidth(e);a=mix(a,vec3(.86,.85,.82),.34*(1.-smoothstep(.1,.26+w,e))*min(1.,.5/max(w,.01)));}
  }else if(kind==1){a=pow(texture(page,T.xy).rgb,vec3(2.2))*.9;}
  else if(kind==2){a=pow(texture(sheets,T).rgb,vec3(2.2))*.9;}
  else if(kind==3){
    a=vec3(.030,.128,.118);float g=max(line(P.x,10.,.11),line(P.z,10.,.11))*.35,G=max(line(P.x,50.,.2),line(P.z,50.,.2))*.8;a=mix(a,vec3(.26,.46,.40),max(g,G)*.62);
  }else a=vec3(.75,.72,.66);
  vec3 q=S;float s=1.;if(kind==3||all(greaterThan(q,vec3(0.)))&&all(lessThan(q,vec3(1.)))){s=texture(shade,vec3(q.xy,q.z-.0012));if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)s=1.;}
  float d=max(0.,dot(n,dir));vec3 c=a*(col*d*s+amb*(.55+.45*n.y)+vec3(.05,.12,.105)*(.5-.5*n.y)*.6);
  o=vec4(c,1.);}`;
const DVS = `#version 300 es
layout(location=0) in vec3 p;uniform mat4 sun;void main(){gl_Position=sun*vec4(p,1.);}`;
const DFS = `#version 300 es
precision mediump float;void main(){}`;
const QVS = `#version 300 es
out vec2 u;void main(){u=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(u*2.-1.,0.,1.);}`;
const ADD = `#version 300 es
precision highp float;in vec2 u;uniform sampler2D t;out vec4 o;void main(){o=texture(t,u);}`;
const SHOW = `#version 300 es
precision highp float;in vec2 u;uniform sampler2D t;uniform float n;out vec4 o;
float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){vec3 c=texture(t,u).rgb/n;vec2 v=u-.5;c*=1.12-.62*dot(v,v);float L=max(1e-4,dot(c,vec3(.2126,.7152,.0722))),K=L*(1.04*L+.05)/(L*(.98*L+.38)+.1);vec3 each=c*(1.04*c+.05)/(c*(.98*c+.38)+.1);c=mix(each,c*K/L,.62);o=vec4(pow(clamp(c,0.,1.),vec3(1./2.2))+(h(gl_FragCoord.xy)-.5)/255.,1.);}`;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const mix = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
// A pose is a turn (3×3, by columns) and a shift
const act = (T, p) => [T.x[0] * p[0] + T.y[0] * p[1] + T.z[0] * p[2] + T.o[0], T.x[1] * p[0] + T.y[1] * p[1] + T.z[1] * p[2] + T.o[1], T.x[2] * p[0] + T.y[2] * p[1] + T.z[2] * p[2] + T.o[2]];
const turnOf = (T, p) => [T.x[0] * p[0] + T.y[0] * p[1] + T.z[0] * p[2], T.x[1] * p[0] + T.y[1] * p[1] + T.z[1] * p[2], T.x[2] * p[0] + T.y[2] * p[1] + T.z[2] * p[2]];
const after = (A, B) => ({ x: turnOf(A, B.x), y: turnOf(A, B.y), z: turnOf(A, B.z), o: act(A, B.o) });
function hinge(a, b, angle) { // turn about the line a→b lying in the net's plane
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, 0], c = Math.cos(angle), s = Math.sin(angle), rot = p => { const d = dot(u, p), q = cross(u, p); return p.map((v, k) => v * c + q[k] * s + u[k] * d * (1 - c)); };
  const T = { x: rot([1, 0, 0]), y: rot([0, 1, 0]), z: rot([0, 0, 1]), o: [0, 0, 0] }, m = turnOf(T, [a[0], a[1], 0]); T.o = [a[0] - m[0], a[1] - m[1], -m[2]]; return T;
}
const quat = T => { const [a, b, c] = [T.x, T.y, T.z], t = a[0] + b[1] + c[2]; let q; if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(b[2] - c[1]) / s, (c[0] - a[2]) / s, (a[1] - b[0]) / s, s / 4]; } else if (a[0] > b[1] && a[0] > c[2]) { const s = Math.sqrt(1 + a[0] - b[1] - c[2]) * 2; q = [s / 4, (b[0] + a[1]) / s, (c[0] + a[2]) / s, (b[2] - c[1]) / s]; } else if (b[1] > c[2]) { const s = Math.sqrt(1 + b[1] - a[0] - c[2]) * 2; q = [(b[0] + a[1]) / s, s / 4, (c[1] + b[2]) / s, (c[0] - a[2]) / s]; } else { const s = Math.sqrt(1 + c[2] - a[0] - b[1]) * 2; q = [(c[0] + a[2]) / s, (c[1] + b[2]) / s, s / 4, (a[1] - b[0]) / s]; } return q; };
const unquat = ([x, y, z, w]) => ({ x: [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], y: [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], z: [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)] });
const slerp = (a, b, t) => { let d = a.reduce((s, v, k) => s + v * b[k], 0); if (d < 0) { b = b.map(v => -v); d = -d; } if (d > 0.9995) { const q = a.map((v, k) => mix(v, b[k], t)), l = Math.hypot(...q); return q.map(v => v / l); } const h = Math.acos(d), s = Math.sin(h), p = Math.sin((1 - t) * h) / s, r = Math.sin(t * h) / s; return a.map((v, k) => v * p + b[k] * r); };

const MAP = 1024, SIZE = 12, LOOK = [{ yaw: -0.12, pitch: 0.92 }, { yaw: -0.52, pitch: 0.3 }, { yaw: 0, pitch: 1.12 }];
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

export class Scene {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' }); if (!gl) throw new Error('No WebGL2 here');
    this.canvas = canvas; this.moment = 1; this.yaw = 0; this.pitch = 0; this.model = null; this.count = 0; this.wide = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float'); if (!this.wide) throw new Error('No float targets here');
    const make = (v, f) => { const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(k); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join('\n') || 'The scene did not compile'); const u = {}; for (let k = 0; k < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); k++) { const { name } = gl.getActiveUniform(p, k); u[name] = gl.getUniformLocation(p, name); } return { p, u }; };
    this.main = make(VS, FS); this.depth = make(DVS, DFS); this.add = make(QVS, ADD); this.show = make(QVS, SHOW);
    this.vao = gl.createVertexArray(); this.vbo = gl.createBuffer(); gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); for (const [l, o] of [[0, 0], [1, 3], [2, 6], [3, 9]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, SIZE * 4, o * 4); } this.none = gl.createVertexArray();
    const tex = (target, filter, compare) => { const t = gl.createTexture(); gl.bindTexture(target, t); for (const [n, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, n, v); if (compare) { gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); } return t; };
    this.map = tex(gl.TEXTURE_2D, gl.LINEAR, true); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, MAP, MAP); this.mapFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.mapFbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.map, 0); gl.drawBuffers([gl.NONE]);
    this.newTex = tex; this.page = tex(gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR); this.sheets = null; this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  }
  targets(w, h) {
    const gl = this.gl; if (this.w === w && this.h === h) return; this.w = w; this.h = h; for (const t of this.made || []) { gl.deleteTexture(t.t); gl.deleteFramebuffer(t.f); } if (this.rbo) gl.deleteRenderbuffer(this.rbo); this.rbo = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.rbo); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    this.made = [0, 1].map(k => { const t = this.newTex(gl.TEXTURE_2D, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); if (!k) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.rbo); return { t, f }; }); this.count = 0;
  }
  // body, plan: from shape.mjs and net.mjs; picture: the whole drawing, { canvas, page }, page being its four corners on the mat; pages: the sheets as printed, then the same sheets with their outlines only
  set(body, plan, picture, pages) {
    const gl = this.gl, sharp = target => { gl.generateMipmap(target); if (this.aniso) gl.texParameterf(target, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); };
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.bindTexture(gl.TEXTURE_2D, this.page); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture.canvas); sharp(gl.TEXTURE_2D);
    if (this.sheets) gl.deleteTexture(this.sheets); this.sheets = this.newTex(gl.TEXTURE_2D_ARRAY, gl.LINEAR_MIPMAP_LINEAR); const { width: w, height: h } = pages[0]; gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1 + Math.floor(Math.log2(Math.max(w, h))), gl.RGBA8, w, h, pages.length); pages.forEach((c, k) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, c)); sharp(gl.TEXTURE_2D_ARRAY);
    const P = PAPERS[plan.paper], n = plan.sheets, cols = Array.from({ length: n }, (_, k) => k + 1).reduce((a, b) => { const big = c => Math.min(this.canvas.width / c / P.w, this.canvas.height / Math.ceil(n / c) / P.h / 0.92); return big(b) > big(a) * 1.02 ? b : a; }), rows = Math.ceil(n / cols), gap = 14, tall = body.V.reduce((m, v) => Math.max(m, v[1]), 0);
    // Where each sheet lies, by its bottom left corner
    const where = Array.from({ length: n }, (_, k) => { const c = k % cols, r = k / cols | 0, inRow = r === rows - 1 ? n - r * cols : cols; return [(c - inRow / 2) * (P.w + gap) + gap / 2, 0.3, (r + 1 - rows / 2) * (P.h + gap) - gap / 2]; });
    // Every face hangs on its parent; the root of a piece knows where it sits on the creature
    const pieces = plan.pieces.map((p, k) => {
      const root = p.faces[0], F = body.F[root.i], A = F.v.map(v => body.V[v]), flat = root.pts, x2 = unit([flat[1][0] - flat[0][0], flat[1][1] - flat[0][1], 0]), y2 = [-x2[1], x2[0], 0], x3 = unit(sub(A[1], A[0])), z3 = unit(cross(sub(A[1], A[0]), sub(A.at(-1), A[0]))), y3 = cross(z3, x3);
      // net → creature: x2→x3, y2→y3, z→z3
      const col = e => x3.map((_, i) => x3[i] * dot(e, x2) + y3[i] * dot(e, y2) + z3[i] * e[2]), T = { x: col([1, 0, 0]), y: col([0, 1, 0]), z: col([0, 0, 1]), o: [0, 0, 0] }, m = act(T, [flat[0][0], flat[0][1], 0]); T.o = sub(A[0], m);
      const s = onSheet(p.place), o = s([0, 0]), c = Math.cos(p.place.turn), sn = Math.sin(p.place.turn), at = where[p.sheet], D = { x: [c, 0, -sn], y: [-sn, 0, -c], z: [0, 1, 0], o: [at[0] + o[0], at[1] + 0.25, at[2] - o[1]] }, uv = q => { const [x, y] = s(q); return [x / P.w, 1 - y / P.h, p.sheet]; };
      const mid = p.faces.reduce((a, f) => [a[0] + f.pts[0][0] / p.faces.length, a[1] + f.pts[0][1] / p.faces.length, 0], [0, 0, 0]);
      const order = p.part === 'band' ? 0.0 : p.part === 'right' ? 0.12 : 0.24; return { p, home: T, desk: D, q0: quat(T), q1: quat(D), uv, mid, wait: order + 0.1 * (k / plan.pieces.length) };
    });
    this.model = { body, plan, picture, where, pieces, P, tall, hang: !body.stand.ok, area: [cols * (P.w + gap), rows * (P.h + gap)] }; this.count = 0;
  }
  geometry() { // every triangle at this moment
    const { body, pieces, picture, where, P, hang } = this.model, t = this.moment, out = [], tri = (pts, uvs, edge) => { const n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))); pts.forEach((p, k) => out.push(...p, ...n, ...uvs[k], ...edge[k])); };
    const high = (a, b, c) => { const l = Math.hypot(...sub(c, b)); return l ? Math.hypot(...cross(sub(b, a), sub(c, a))) / l : 0; };
    const fan = (pts, uvs, folds) => { // folds[e]: is the edge e→e+1 creased
      for (let k = 2; k < pts.length; k++) { const q = [pts[0], pts[k - 1], pts[k]], on = [folds[k - 1], k === pts.length - 1 && folds[pts.length - 1], k === 2 && folds[0]], hs = [high(q[0], q[1], q[2]), high(q[1], q[2], q[0]), high(q[2], q[0], q[1])]; tri(q, [uvs[0], uvs[k - 1], uvs[k]], [0, 1, 2].map(i => [0, 1, 2].map(j => on[j] ? (i === j ? hs[j] : 0) : 1e3))); }
    };
    const puff = ease(0, 0.62, t), stand = ease(0.3, 1, t), a = (1 - stand) * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a); let lift = 0;
    const pose = v => { const z = v[2] * puff, y = v[1]; return [v[0], y * ca + z * sa, z * ca - y * sa]; }; for (const v of body.V) lift = Math.max(lift, -pose(v)[1]); lift += 0.5 + (hang ? 46 * stand : 0); this.lift = lift;
    if (!this.folds) this.folds = new WeakMap(); let creased = this.folds.get(body); if (!creased) { const e = this.model.plan.edges, key = (a, b) => a < b ? `${a},${b}` : `${b},${a}`; creased = body.F.map(f => f.v.map((a, k) => Math.abs(e.get(key(a, f.v[(k + 1) % f.v.length])).bend) > FLAT)); this.folds.set(body, creased); }
    if (t <= 1) for (const { p, uv } of pieces) for (const f of p.faces) fan(body.F[f.i].v.map(v => { const q = pose(body.V[v]); q[1] += lift; return q; }), f.pts.map(uv), creased[f.i].map(c => c && puff > 0.05));
    else for (const { p, home, desk, q0, q1, uv, mid, wait } of pieces) {
      const s = ease(wait * 0.9 + 0.08, wait * 0.9 + 0.7, t - 1), bend = 1 - ease(0.05, 0.95, s), T = unquat(slerp(q0, q1, s)), from = act(home, mid), to = act(desk, mid); from[1] += lift; const at = from.map((v, k) => mix(v, to[k], s)); at[1] += Math.sin(Math.PI * s) * (55 + 40 * wait); T.o = [0, 0, 0]; T.o = sub(at, turnOf(T, mid));
      const poses = []; for (const [k, f] of p.faces.entries()) { poses[k] = f.parent < 0 ? T : after(poses[f.parent], hinge(f.hinge[0], f.hinge[1], f.bend * bend)); fan(f.pts.map(q => act(poses[k], [...q, 0])), f.pts.map(uv), creased[f.i].map(c => c && bend > 0.02)); }
      if (s > 0.02) for (const g of p.tabs) { const M = after(poses[g.parent], hinge(g.hinge[0], g.hinge[1], g.bend * bend + 0.12 * bend)); fan(g.pts.map(q => act(M, [...q, -0.02])), g.pts.map(uv), [false, false, false, false]); }
    }
    this.paper = out.length / SIZE; const quad = (x0, z0, x1, z1, y, uvs) => { const p = [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], u = uvs || p.map(() => [0, 0, 0]), e = [1e3, 1e3, 1e3]; tri([p[0], p[1], p[2]], [u[0], u[1], u[2]], [e, e, e]); tri([p[0], p[2], p[3]], [u[0], u[2], u[3]], [e, e, e]); }, corners = l => [[0, 1, l], [1, 1, l], [1, 0, l], [0, 0, l]];
    // The page the drawing is on: its ground line lies under the feet
    const gone = ease(0, 0.34, t - 1) * (Math.max(...picture.page.map(p => p[0])) * 2 + 700), q4 = picture.page.map(([x, z]) => [x - gone, 0.15, z]), u4 = corners(0), e4 = [[1e3, 1e3, 1e3], [1e3, 1e3, 1e3], [1e3, 1e3, 1e3]]; for (const c of [[0, 1, 2], [0, 2, 3]]) tri(c.map(i => q4[i]), c.map(i => u4[i]), e4);
    const come = 1 - ease(0.02, 0.42, t - 1), near = t > 1.02; where.forEach(([x, y, z], i) => quad(x + (near ? come * (700 + 60 * i) : 5000), z - P.h, x + (near ? come * (700 + 60 * i) : 5000) + P.w, z, y - 0.1, corners(i + where.length)));
    if (hang && stand > 0.02 && t < 1.12) { const [x, y] = body.stand.tie, r = 0.35, top = 900, b = lift + y * ca; for (const [p, q] of [[[-r, 0], [r, 0]], [[0, r], [0, -r]]]) { const c = [[x + p[0], b, p[1] - y * sa], [x + q[0], b, q[1] - y * sa], [x + q[0], top, q[1] - y * sa], [x + p[0], top, p[1] - y * sa]], u = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]; fan(c, u, [false, false, false, false]); } }
    this.thread = out.length / SIZE - this.paper - 6 - 6 * where.length; this.mat = out.length / SIZE; for (let x = -3000; x < 3000; x += 500) for (let z = -3000; z < 3000; z += 500) quad(x, z, x + 500, z + 500, 0); this.total = out.length / SIZE; // in tiles: one huge triangle passing the camera loses its place
    return new Float32Array(out);
  }
  camera() { // framed by what matters at this moment, in any shape of window
    const { body, area, picture, tall, hang } = this.model, t = this.moment, i = t < 1 ? 0 : 1, s = ease(i ? 0.02 : 0.1, i ? 0.72 : 1, t - i), a = LOOK[i], b = LOOK[i + 1], still = 1 - Math.max(0, Math.min(1, t - 1)) * 0.75, yaw = mix(a.yaw, b.yaw, s) + this.yaw * still, pitch = clamp(mix(a.pitch, b.pitch, s) + this.pitch, 0.05, 1.5), aspect = this.w / this.h, fov = 0.42, ty = Math.tan(fov / 2), tx = ty * aspect;
    const w = body.width / 2, d = body.depth / 2, up = hang ? 46 : 0, px = picture.page.map(p => p[0]), pz = picture.page.map(p => p[1]), X0 = Math.min(...px), X1 = Math.max(...px), Z0 = Math.min(...pz), Z1 = Math.max(...pz);
    const boxes = [[[X0, 0, Z0], [X1, 2, Z1]], [[-w, 0, -d], [w, tall + up, d]], [[-area[0] / 2, 0, -area[1] / 2], [area[0] / 2, 1, area[1] / 2]]], frame = ([lo, hi], pad) => {
      const back = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)], right = [Math.cos(yaw), 0, -Math.sin(yaw)], top = cross(back, right), c = lo.map((v, k) => (v + hi[k]) / 2), pts = []; for (let n = 0; n < 8; n++) pts.push([n & 1 ? hi[0] : lo[0], n & 2 ? hi[1] : lo[1], n & 4 ? hi[2] : lo[2]]);
      let dist = 0; for (let round = 0; round < 6; round++) { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; dist = 0; for (const p of pts) { const q = sub(p, c); dist = Math.max(dist, Math.abs(dot(q, right)) / tx + dot(q, back), Math.abs(dot(q, top)) / ty + dot(q, back)); } for (const p of pts) { const q = sub(p, c), z = dist - dot(q, back), x = dot(q, right) / z, y = dot(q, top) / z; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } for (let k = 0; k < 3; k++) c[k] += (right[k] * (x0 + x1) + top[k] * (y0 + y1)) / 2 * dist * 0.8; }
      return { c, dist: dist * pad }; };
    const A = frame(boxes[i], [1.12, 1.28][i]), B = frame(boxes[i + 1], [1.28, 1.05][i]), c = A.c.map((v, k) => mix(v, B.c[k], s)), dist = mix(A.dist, B.dist, s), back = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)], right = [Math.cos(yaw), 0, -Math.sin(yaw)], top = cross(back, right), eye = c.map((v, k) => v + back[k] * dist), n = dist * 0.05, f = dist * 12;
    const V = new Float32Array([right[0], top[0], back[0], 0, right[1], top[1], back[1], 0, right[2], top[2], back[2], 0, -dot(right, eye), -dot(top, eye), -dot(back, eye), 1]), Q = new Float32Array([1 / tx, 0, 0, 0, 0, 1 / ty, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
    return { view: mul(Q, V), eye, c, dist };
  }
  light(i) { // the lamp on even samples, a direction of the sky on odd ones
    const n = i >> 1, u = halton(n + 1, 2), v = halton(n + 1, 3); if (!(i & 1)) { const r = Math.sqrt(u) * 0.1, a = v * 6.283, d = unit([-0.62, 0.86, 0.5]), x = unit(cross(d, [0, 1, 0])), y = cross(x, d); return { dir: unit(d.map((k, j) => k + x[j] * r * Math.cos(a) + y[j] * r * Math.sin(a))), col: [3.3, 3.0, 2.55] }; }
    const y = 0.06 + 0.94 * u, r = Math.sqrt(1 - y * y), a = v * 6.283 + 0.4, d = [r * Math.cos(a), y, r * Math.sin(a)], warm = 0.5 + 0.5 * d[0]; return { dir: d, col: [1.0 + 0.1 * warm, 1.06, 1.22 - 0.14 * warm].map(c => c * 0.95) };
  }
  // Adds `samples` more directions of light to the picture and shows it. Returns how many it holds
  draw(samples, fresh) {
    const { gl, canvas } = this; if (!this.model) return 0; this.targets(canvas.width, canvas.height); const { w, h } = this;
    if (fresh || !this.count) { gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferData(gl.ARRAY_BUFFER, this.geometry(), gl.DYNAMIC_DRAW); this.cam = this.camera(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.made[1].f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); this.count = 0; }
    const { model, cam, paper, thread, total } = this, m = this.main.u, sheets = model.where.length, R = Math.max(150, this.moment > 1 ? Math.hypot(...model.area) * 0.62 : Math.hypot(model.body.width, model.tall + this.lift) * 0.95), mid = [0, this.moment > 1 ? 40 : model.tall * 0.4, 0]; gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0);
    for (let k = 0; k < samples; k++) {
      const { dir, col } = this.light(this.count), x = unit(cross(Math.abs(dir[1]) > 0.98 ? [1, 0, 0] : [0, 1, 0], dir)), y = cross(dir, x), s = 1 / R, z = 1 / (R * 2.4), sun = new Float32Array([x[0] * s, y[0] * s, -dir[0] * z, 0, x[1] * s, y[1] * s, -dir[1] * z, 0, x[2] * s, y[2] * s, -dir[2] * z, 0, -dot(x, mid) * s, -dot(y, mid) * s, dot(dir, mid) * z, 1]);
      gl.enable(gl.DEPTH_TEST); gl.bindVertexArray(this.vao); gl.bindFramebuffer(gl.FRAMEBUFFER, this.mapFbo); gl.viewport(0, 0, MAP, MAP); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(this.depth.p); gl.uniformMatrix4fv(this.depth.u.sun, false, sun); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2); gl.drawArrays(gl.TRIANGLES, 0, paper); if (thread) gl.drawArrays(gl.TRIANGLES, paper + 6 + 6 * sheets, thread); gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.made[0].f); gl.viewport(0, 0, w, h); gl.clearColor(0.02, 0.05, 0.05, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.useProgram(this.main.p); gl.uniform1i(m.sheets, 0); gl.uniform1i(m.page, 1); gl.uniform1i(m.shade, 2); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.sheets); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.page); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.map); gl.activeTexture(gl.TEXTURE0);
      const j = this.count + 1; gl.uniformMatrix4fv(m.view, false, cam.view); gl.uniformMatrix4fv(m.sun, false, sun); gl.uniform2f(m.jit, (halton(j, 2) - 0.5) * 2.4 / w, (halton(j, 3) - 0.5) * 2.4 / h); gl.uniform3fv(m.dir, dir); gl.uniform3fv(m.col, col); gl.uniform3f(m.amb, 0.10, 0.105, 0.115);
      const part = (kind, from, n) => { gl.uniform1i(m.kind, kind); gl.drawArrays(gl.TRIANGLES, from, n); }; gl.depthMask(false); part(3, this.mat, total - this.mat); gl.depthMask(true); part(0, 0, paper); part(1, paper, 6); part(2, paper + 6, 6 * sheets); if (thread) part(4, paper + 6 + 6 * sheets, thread);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.made[1].f); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(this.add.p); gl.bindVertexArray(this.none); gl.bindTexture(gl.TEXTURE_2D, this.made[0].t); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND); this.count++;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.useProgram(this.show.p); gl.bindVertexArray(this.none); gl.bindTexture(gl.TEXTURE_2D, this.made[1].t); gl.uniform1f(this.show.u.n, this.count); gl.drawArrays(gl.TRIANGLES, 0, 3); return this.count;
  }
}
