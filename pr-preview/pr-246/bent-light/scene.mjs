// The view: a table in the sun, a dark card held over it, and the glass in the card's window. WebGL2, no library.
// The light on the table is computed, not painted: every corner of the glass sends its ray down by Snell's law, once each for red,
// green and blue, and the mesh they land on is as bright as it is squeezed. Raise the glass and you see any other distance.
import { corners, SUN_RADIUS } from './optics.mjs';

const HEAD = '#version 300 es\nprecision highp float;\n';
const FIELD = 1024;                 // the light map, over a square 2.2 × the glass
const SPREAD = [-0.0031, 0, 0.0062]; // how the index shifts for red and blue (clear acrylic resin, Abbe number about 55)

const LIGHT_VS = HEAD + `layout(location=0) in vec4 a;layout(location=1) in vec4 d;layout(location=2) in float t2;
uniform float index,base,high,field;out float bright;
void main(){vec2 g=a.zw;float t=t2,k=length(vec3(g,1.));
  // Leaving glass of slope g: refract straight-down light about the surface normal
  vec3 n=vec3(-g,-1.)/k;float c=1./k,r=sqrt(max(0.,1.-index*index*(1.-c*c)))-index*c;vec3 o=vec3(0.,0.,-index)+r*n;
  vec2 s=o.xy/-o.z;float f=high-t;gl_Position=vec4((a.xy+s*f)/field*2.,0.,1.);
  // How much a small patch of glass is stretched or squeezed on the way
  mat2 J=mat2(1.)+f*(index-1.)/(base-1.)*mat2(d.xy,d.zw)-mat2(s*g.x,s*g.y);bright=1./max(abs(determinant(J)),.03);}`;
const LIGHT_FS = HEAD + `in float bright;out vec4 o;void main(){o=vec4(bright);}`;
const FULL_VS = HEAD + `out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}`;
// The sun is a disc: each point of light is really a small round picture of it
const SUN_FS = HEAD + `in vec2 uv;uniform sampler2D src;uniform float r;out vec4 o;
void main(){vec3 s=vec3(0.);for(int i=0;i<72;i++){float a=float(i)*2.399963,q=sqrt((float(i)+.5)/72.);s+=textureLod(src,uv+r*q*vec2(cos(a),sin(a)),0.).rgb;}o=vec4(s/72.,1.);}`;

const TABLE = `uniform sampler2D light;uniform float field,size,card,high,shade,expo;
float box(vec2 p,float h,float w){vec2 q=smoothstep(-w,w,h-abs(p));return q.x*q.y;}
float line(float d,float w){float f=fwidth(d);return 1.-smoothstep(w-f*.5,w+f*.5,abs(d));}
float hash(vec2 p){p=fract(p*vec2(.1031,.103));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.13);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f*=f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
vec3 wood(vec2 p){float w=noise(p*vec2(.004,.02)+7.)*5.+p.y*.03,a=noise(vec2(p.x*.01,w*6.)),b=noise(p*vec2(.03,1.1)),c=noise(p*vec2(.012,.3)+40.);return mix(vec3(.05,.028,.018),vec3(.15,.085,.05),.45*a+.2*b+.35*c);}
vec3 ground(vec2 p){
  float pen=max(high*${(2 * SUN_RADIUS).toFixed(5)}*.5,.15),dim=box(p,card*.5,pen)*shade;
  vec2 q=abs(p);float edge=card*.5+16.,on=1.-smoothstep(-.25,.25,max(q.x,q.y)-edge); // the printed target sheet, on a dark table
  vec3 paper=mix(wood(p),vec3(.88,.86,.81),on);
  float m=max(q.x,q.y)-size*.5-2.5,mark=(line(m,.18))*step(size*.5-size*.09,min(q.x,q.y)); // corner marks of the printed target
  paper*=1.-.5*mark*on;
  vec3 sun=(vec3(1.)*(1.-dim)+texture(light,p/field+.5).rgb*.92*shade)*vec3(1.,.87,.64);
  float near=smoothstep(card*.9,card*.25,length(p))*shade*smoothstep(260.,40.,high);
  return paper*(sun+vec3(.04,.05,.072)*(1.-.4*near));}
vec3 film(vec3 c){c*=expo;c=min(c*(2.51*c+.05)/(c*(2.43*c+.59)+.16),1.);return mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));}
float grain(vec2 p){return (fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))))-.5)/255.;}`;
const SOLID_VS = HEAD + `layout(location=0) in vec3 p;layout(location=1) in vec4 c;uniform mat4 view;out vec3 P;out vec4 C;void main(){P=p;C=c;gl_Position=view*vec4(p,1.);}`;
const SOLID_FS = HEAD + `in vec3 P;in vec4 C;uniform vec3 eye;uniform sampler2D relief;uniform float index,fade;out vec4 o;${TABLE}
vec3 above(vec3 d){return mix(vec3(.5,.52,.55),vec3(.2,.3,.46),smoothstep(0.,.9,d.z));}
void main(){
  if(C.a<.5){vec2 q=P.xy;vec3 c=ground(q);o=vec4(film(c*mix(1.,.25,smoothstep(card*.9,card*3.,length(q))))+grain(gl_FragCoord.xy),1.);return;}
  if(C.a<1.5){o=vec4(film(C.rgb)+grain(gl_FragCoord.xy),fade);return;}
  // The glass: in through the flat face, out through the shaped one, and on to whatever that ray meets on the table
  vec3 e=normalize(P-eye),d=refract(e,vec3(0.,0.,1.),1./index);vec2 q=P.xy;vec4 r=vec4(0.);
  for(int i=0;i<5;i++){r=texture(relief,vec2(q.x,-q.y)/size+.5);q=P.xy+d.xy/-d.z*r.x;}
  vec3 n=normalize(vec3(r.y,-r.z,1.)),x=refract(d,n,index),c;
  bool side=max(abs(q.x),abs(q.y))>size*.5;
  // Too steep to leave: that light is mirrored back up and out, and shows the sky
  vec3 b2=reflect(d,n),inner=b2.z>.0?above(refract(b2,vec3(0.,0.,-1.),index)+vec3(0.,0.,1e-4))*.55:vec3(.06,.07,.072);
  if(side||x.z>-.02)c=inner;else{vec2 g=q+x.xy/-x.z*(P.z-r.x);float out_=1.-max(dot(-x,n),0.);c=mix(ground(g)*vec3(.9,.94,.92),inner,smoothstep(.55,1.,out_));}
  float f=.04+.96*pow(1.-max(-e.z,0.),5.);c=mix(c,above(reflect(e,vec3(0.,0.,1.))),f);
  vec2 b=size*.5-abs(P.xy);c+=.5*smoothstep(.9,0.,min(b.x,b.y));
  o=vec4(film(c)+grain(gl_FragCoord.xy),fade);}`;
const RAY_VS = HEAD + `layout(location=0) in vec4 a;layout(location=1) in float t;uniform mat4 view;uniform float index,high;out float z;
void main(){vec2 g=a.zw;float k=length(vec3(g,1.)),c=1./k,r=sqrt(max(0.,1.-index*index*(1.-c*c)))-index*c;vec3 o=vec3(0.,0.,-index)+r*vec3(-g,-1.)/k;
  bool end=(gl_VertexID&1)==1;float f=high-t;z=end?0.:1.;gl_Position=view*vec4(a.xy+(end?o.xy/-o.z*f:vec2(0.)),end?.1:f,1.);}`;
const RAY_FS = HEAD + `in float z;uniform float fade;out vec4 o;void main(){o=vec4(1.,.93,.75,1.)*fade*(.25+.75*(1.-z)*(1.-z));}`;
// The shaped face on its own, turned up to the light, so its shape shows in what it reflects
const GLASS_VS = HEAD + `layout(location=0) in vec4 a;layout(location=2) in float t;uniform mat4 view;out vec3 P,N;void main(){P=vec3(-a.x,a.y,t);N=normalize(vec3(a.z,-a.w,1.));gl_Position=view*vec4(P,1.);}`;
const GLASS_FS = HEAD + `in vec3 P,N;uniform vec3 eye;uniform float index,size,wall;out vec4 o;
// Stripes of light seen in the surface, the way car makers inspect a panel: where they bend, so will the sun
float bars(vec3 d){vec2 q=d.xy/max(d.z,.1);float w=q.y*5.+q.x*1.2,f=fwidth(w);float v=abs(fract(w)-.5);return (smoothstep(.27+f,.27-f,v)*(.55+.45*smoothstep(.27,0.,v)))*smoothstep(3.6,.5,length(q-vec2(-.2,.5)));}
void main(){if(wall>0.){vec3 m=normalize(cross(dFdx(P),dFdy(P)));o=vec4(pow(vec3(.05,.1,.11)*(.6+P.z*.22)*(1.2+m.x*.6)+vec3(.25,.33,.35)*smoothstep(.35,0.,abs(P.z)),vec3(1./2.2)),1.);return;}
  vec3 n=normalize(N),e=normalize(P-eye),r=reflect(e,n),x=refract(e,n,1./index);
  vec2 g=P.xy+x.xy/-x.z*(P.z+size*.35),a=abs(fract(g/10.)-.5)*10.,w=fwidth(g);float grid=max(smoothstep(.22+w.x,.22,a.x),smoothstep(.22+w.y,.22,a.y));
  vec3 c=mix(vec3(.012,.022,.027),vec3(.09,.14,.15),grid)+vec3(.02,.036,.04)*P.z/6.;
  c+=mix(vec3(.55,.66,.8),vec3(1.,.8,.5),smoothstep(-.6,.9,r.y/max(r.z,.1)))*bars(r)*(.1+1.1*pow(1.-max(dot(-e,n),0.),2.5));
  c=c/(1.+c*.3);o=vec4(pow(c,vec3(1./2.2)),1.);}`;

export class Scene {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('No WebGL2 here');
    this.canvas = canvas;
    this.lightP = this.program(LIGHT_VS, LIGHT_FS); this.sunP = this.program(FULL_VS, SUN_FS); this.solidP = this.program(SOLID_VS, SOLID_FS); this.rayP = this.program(RAY_VS, RAY_FS); this.glassP = this.program(GLASS_VS, GLASS_FS);
    this.raw = this.map(); this.soft = this.map(); this.relief = gl.createTexture(); this.empty = gl.createVertexArray();
    this.buffers = {}; this.az = -0.42; this.el = 0.62; this.glass = null;
  }
  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [k, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const o = gl.createShader(k); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join('\n'));
    const u = {}; for (let k = 0; k < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); k++) { const { name } = gl.getActiveUniform(p, k); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  map() {
    const gl = this.gl, tex = gl.createTexture(), fb = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, FIELD, FIELD);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb };
  }
  mesh(name, attrs, index) { // attrs: [location, size, Float32Array]
    const gl = this.gl, old = this.buffers[name];
    if (old) { gl.deleteVertexArray(old.vao); old.b.forEach(b => gl.deleteBuffer(b)); }
    const vao = gl.createVertexArray(), b = []; gl.bindVertexArray(vao);
    for (const [loc, size, data] of attrs) { const q = gl.createBuffer(); b.push(q); gl.bindBuffer(gl.ARRAY_BUFFER, q); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); }
    if (index) { const q = gl.createBuffer(); b.push(q); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, q); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); }
    gl.bindVertexArray(null); this.buffers[name] = { vao, b, count: index ? index.length : attrs[0][2].length / attrs[0][1] };
  }

  // t: thickness at n × n cell centres, row 0 at the top of the picture
  setGlass({ t, n, size, index }) {
    const N = n + 1, h = size / n, c = corners(t, n), at = (i, j) => c[Math.min(n, Math.max(0, j)) * N + Math.min(n, Math.max(0, i))];
    const a = new Float32Array(N * N * 4), d = new Float32Array(N * N * 4), sx = new Float32Array(N * N), sy = new Float32Array(N * N), tex = new Float32Array(N * N * 4);
    const bend = (gx, gy) => { const k = Math.hypot(gx, gy, 1), q = 1 / k, r = Math.sqrt(Math.max(0, 1 - index * index * (1 - q * q))) - index * q, z = index + r / k; return [-gx * r / k / z, -gy * r / k / z]; };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { // world: x right, y up the picture
      const k = j * N + i, gx = (at(i + 1, j) - at(i - 1, j)) / (2 * h), gy = (at(i, j - 1) - at(i, j + 1)) / (2 * h);
      a.set([i * h - size / 2, size / 2 - j * h, gx, gy], k * 4); [sx[k], sy[k]] = bend(gx, gy); tex.set([c[k], gx, -gy, 0], k * 4);
    }
    const S = (s, i, j) => s[Math.min(n, Math.max(0, j)) * N + Math.min(n, Math.max(0, i))];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) d.set([(S(sx, i + 1, j) - S(sx, i - 1, j)) / (2 * h), (S(sy, i + 1, j) - S(sy, i - 1, j)) / (2 * h), (S(sx, i, j - 1) - S(sx, i, j + 1)) / (2 * h), (S(sy, i, j - 1) - S(sy, i, j + 1)) / (2 * h)], (j * N + i) * 4);
    const idx = new Uint32Array(n * n * 6); for (let j = 0, o = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * N + i; idx.set([k, k + N, k + N + 1, k, k + N + 1, k + 1], o); o += 6; }
    this.mesh('light', [[0, 4, a], [1, 4, d], [2, 1, c]], idx);
    const wa = [], wt = [], edge = (k, l) => { for (const [q, z] of [[k, 1], [l, 1], [l, 0], [k, 1], [l, 0], [k, 0]]) { wa.push(...a.subarray(q * 4, q * 4 + 4)); wt.push(z * c[q]); } };
    for (let i = 0; i < n; i++) { edge(i, i + 1); edge(n * N + i, n * N + i + 1); edge(i * N, (i + 1) * N); edge(i * N + n, (i + 1) * N + n); }
    this.mesh('walls', [[0, 4, new Float32Array(wa)], [2, 1, new Float32Array(wt)]]);
    const rays = [], rt = []; for (let j = 6; j < N; j += 12) for (let i = 6; i < N; i += 12) { const k = j * N + i; for (let e = 0; e < 2; e++) { rays.push(...a.subarray(k * 4, k * 4 + 4)); rt.push(c[k]); } }
    this.mesh('rays', [[0, 4, new Float32Array(rays)], [1, 1, new Float32Array(rt)]]);
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.relief); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, N, N, 0, gl.RGBA, gl.FLOAT, tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.glass = { size, index, card: size + 60, field: size * 2.2 };
  }
  setHeight(high) { // the light on the table with the flat face `high` mm above it
    const gl = this.gl, { index, field } = this.glass; this.high = high;
    gl.disable(gl.DEPTH_TEST); gl.viewport(0, 0, FIELD, FIELD); gl.bindFramebuffer(gl.FRAMEBUFFER, this.raw.fb); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const { p, u } = this.lightP, m = this.buffers.light; gl.useProgram(p); gl.bindVertexArray(m.vao); gl.uniform1f(u.base, index); gl.uniform1f(u.high, high); gl.uniform1f(u.field, field);
    SPREAD.forEach((s, k) => { gl.colorMask(k === 0, k === 1, k === 2, false); gl.uniform1f(u.index, index + s); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0); });
    gl.colorMask(true, true, true, true); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.soft.fb); gl.useProgram(this.sunP.p); gl.bindVertexArray(this.empty); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.raw.tex); gl.uniform1i(this.sunP.u.src, 0);
    gl.uniform1f(this.sunP.u.r, Math.max(high * SUN_RADIUS, 0.12) / field); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  camera(target, dist, el, az, lift = 0) {
    const W = this.canvas.width, H = this.canvas.height, ce = Math.cos(el), se = Math.sin(el), back = [Math.sin(az) * ce, -Math.cos(az) * ce, se], right = [Math.cos(az), Math.sin(az), 0];
    const up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]], eye = target.map((v, k) => v + back[k] * dist);
    const f = 1 / Math.tan(0.24), s = Math.min(1, W / H / 1.02), n = 10, r = 6000, dot = a => a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2], fx = f * s * H / W, fy = f * s, A = -(r + n) / (r - n), B = -2 * r * n / (r - n);
    return { eye, view: new Float32Array([right[0] * fx, up[0] * fy, back[0] * A, -back[0], right[1] * fx, up[1] * fy, back[1] * A, -back[1], right[2] * fx, up[2] * fy, back[2] * A, -back[2], -dot(right) * fx, -dot(up) * fy + lift, -dot(back) * A + B, dot(back)]) };
  }
  // from: 0 at the table's side, 1 straight above with the glass lifted out of the picture. glassView: the shaped face alone
  draw({ from = 0, glassView = false, expo = 1, rays = 1 } = {}) {
    if (!this.glass) return;
    const gl = this.gl, { size, index, card, field } = this.glass, high = this.high, W = this.canvas.width, H = this.canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    if (glassView) {
      const { eye, view } = this.camera([0, 0, 0], size * 2.75, this.el - 0.02, this.az), { p, u } = this.glassP; gl.clearColor(0.055, 0.06, 0.065, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(p); gl.uniformMatrix4fv(u.view, false, view); gl.uniform3fv(u.eye, eye); gl.uniform1f(u.index, index); gl.uniform1f(u.size, size); gl.uniform1f(u.wall, 0); gl.bindVertexArray(this.buffers.light.vao); gl.drawElements(gl.TRIANGLES, this.buffers.light.count, gl.UNSIGNED_INT, 0);
      gl.uniform1f(u.wall, 1); gl.bindVertexArray(this.buffers.walls.vao); gl.drawArrays(gl.TRIANGLES, 0, this.buffers.walls.count);
      return;
    }
    const mix = (a, b) => a + (b - a) * from, el = mix(this.el, Math.PI / 2 - 0.001), az = mix(this.az, 0), fade = Math.max(0, 1 - from * 2.2);
    const { eye, view } = this.camera([0, 0, mix(high * 0.44, 0)], mix(card * 2.5 + high * 1.05, size * 2.75), el, az);
    gl.clearColor(0.5, 0.5, 0.5, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.furniture(high, size, card);
    const { p, u } = this.solidP; gl.useProgram(p); gl.uniformMatrix4fv(u.view, false, view); gl.uniform3fv(u.eye, eye);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.soft.tex); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.relief); gl.uniform1i(u.light, 0); gl.uniform1i(u.relief, 1);
    for (const [k, v] of Object.entries({ field, size, card, high, index, expo, shade: 1, fade: 1 })) if (u[k]) gl.uniform1f(u[k], v);
    const m = this.buffers.furniture; gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, 6);
    if (fade <= 0) return;
    gl.enable(gl.BLEND);
    if (rays > 0) { gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); const { p: q, u: v } = this.rayP, b = this.buffers.rays; gl.useProgram(q); gl.uniformMatrix4fv(v.view, false, view); gl.uniform1f(v.index, index); gl.uniform1f(v.high, high); gl.uniform1f(v.fade, 0.05 * fade * rays); gl.bindVertexArray(b.vao); gl.drawArrays(gl.LINES, 0, b.count); gl.depthMask(true); }
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(p); gl.uniform1f(u.fade, fade); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 6, m.count - 6); gl.disable(gl.BLEND);
  }
  furniture(high, size, card) { // table, legs, card, glass: position and [r, g, b, kind]
    const key = `${high}:${size}`; if (this.fKey === key) return; this.fKey = key;
    const p = [], c = [], quad = (a, b, d, e, col, kind) => { for (const q of [a, b, d, a, d, e]) { p.push(...q); c.push(...col, kind); } };
    const box = (x0, y0, z0, x1, y1, z1, top, side) => {
      quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], top, 1);
      quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], side, 1); quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], side.map(v => v * 0.7), 1);
      quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], side.map(v => v * 0.85), 1); quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], side.map(v => v * 0.85), 1);
    };
    const W = 900, k = card / 2, s = size / 2, top = [0.055, 0.054, 0.056], edge = [0.022, 0.022, 0.025], leg = [0.3, 0.21, 0.12];
    quad([-W, -W, 0], [W, -W, 0], [W, W, 0], [-W, W, 0], [0, 0, 0], 0);
    for (const [x, y] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) box(x * (k - 5) - 1.2, y * (k - 5) - 1.2, 0, x * (k - 5) + 1.2, y * (k - 5) + 1.2, high - 1.5, leg, leg);
    for (const [x0, y0, x1, y1] of [[-k, s, k, k], [-k, -k, k, -s], [-k, -s, -s, s], [s, -s, k, s]]) box(x0, y0, high - 1.5, x1, y1, high, top, edge);
    quad([-s, -s, high], [s, -s, high], [s, s, high], [-s, s, high], [0, 0, 0], 2);
    this.mesh('furniture', [[0, 3, new Float32Array(p)], [1, 4, new Float32Array(c)]]);
  }
}
