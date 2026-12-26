// Progressive daylight for a tabletop, in plain WebGL2.
// Every frame draws the scene with one shadow map for the sun, aimed at a random point of its disc, and four for random
// patches of sky. Averaging the frames gives soft sun shadows, soft sky shadows and antialiasing together; once the average
// has settled, drawing stops. Sun and sky keep separate averages, so dragging the time only re-averages the sun.
const K = 4;            // patches of sky per frame
const SKY_MAP = 1024, SUN_MAP = 2048;
const SETTLED = 72;     // frames until an average counts as finished
const STRIDE = 12;      // floats per vertex: position, normal, uv, colour, material
export const CAST = { size: 60, throwMm: 80, peak: 4 }; // Bent Light's glass, as tools/table/bake.mjs traced it
export const LAMP = { dir: [-0.64, 0.42, 0.74], color: [1.35, 0.98, 0.62], spread: 0.045 }; // on when the sun is down

const HEAD = '#version 300 es\nprecision highp float;precision highp sampler2DShadow;\n';
const DEPTH_VS = HEAD + `layout(location=0) in vec3 p;layout(location=2) in vec2 uv;layout(location=3) in vec4 col;
uniform mat4 model,view;out vec2 vUv;flat out int mat;
void main(){vUv=uv;mat=int(col.a+.5);gl_Position=view*(model*vec4(p,1.));}`;
// The scanimation's mask is striped and punch cards have holes, for light as well as for the eye.
// Bent Light's glass (8) casts no shadow of its own: where its light goes is worked out where it lands (7)
const HOLES = `const float SLIT=1.4;
bool hole(int m,vec2 uv,float alpha){
  if(m==4)return uv.x>4.&&uv.x<206.&&uv.y>4.&&uv.y<140.&&mod(uv.x,SLIT*6.)<SLIT;
  return m==1&&alpha<.5;}`;
const DEPTH_FS = HEAD + `in vec2 vUv;flat in int mat;uniform sampler2D art;${HOLES}void main(){if(mat==8||hole(mat,vUv,texture(art,vUv).a))discard;}`;
const DRAW_VS = HEAD + `layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec2 uv;layout(location=3) in vec4 col;
uniform mat4 model,view;uniform vec2 jitter;uniform vec3 sunD;out vec3 P,N,C;out vec2 vUv,slide;flat out int mat;
void main(){vec3 l=transpose(mat3(model))*sunD;slide=l.xy/max(l.z,.2)*${CAST.throwMm}.; // how far light off the glass's axis lands from its place
vec4 w=model*vec4(p,1.);P=w.xyz;N=mat3(model)*n;vUv=uv;C=col.rgb;mat=int(col.a+.5);
gl_Position=view*w;gl_Position.xy+=jitter*gl_Position.w;}`;
const DRAW_FS = HEAD + `in vec3 P,N,C;in vec2 vUv,slide;flat in int mat;
layout(location=0) out vec4 sky;layout(location=1) out vec4 sun;
uniform sampler2D art;uniform sampler2DShadow skyMap,sunMap;
uniform mat4 skyM[${K}],sunM;uniform vec3 skyD[${K}],sunD,table,rim,ink;uniform vec4 scan[6],thrown;uniform vec2 size;uniform float seed;
${HOLES}
float lit(sampler2DShadow map,mat4 m,vec3 p){vec3 q=(m*vec4(p,1.)).xyz*.5+.5;return texture(map,vec3(q.xy,min(q.z,.9999)));}
float open(int i,vec3 p){vec3 q=(skyM[i]*vec4(p,1.)).xyz*.5+.5;vec2 e=q.xy*2.-vec2(i&1,i>>1); // outside its own quarter, nothing is in the way
  return any(lessThan(e,vec2(0.)))||any(greaterThan(e,vec2(1.)))?1.:texture(skyMap,vec3(q.xy,min(q.z,.9999)));}
void main(){
  float beam=0.;vec3 n=normalize(N),c=C;vec4 print=texture(art,vUv);if(!gl_FrontFacing)n=-n;
  if(hole(mat,vUv,print.a))discard;
  if(mat==5){vec2 e=min(gl_FragCoord.xy,size-gl_FragCoord.xy)/size;c=mix(rim,table,smoothstep(0.,.22,e.x)*smoothstep(0.,.2,e.y));}
  else if(mat==1||mat==3)c=gl_FrontFacing?print.rgb*(mat==3?1.:.93):vec3(.86,.84,.79);
  else if(mat==2){int f=int(mod(floor(vUv.x/SLIT),6.));vec4 r=scan[f];vec2 q=(vUv-vec2(4.))/vec2(202.,136.);
    c=q.x<0.||q.y<0.||q.x>1.||q.y>1.?vec3(.86):textureLod(art,r.xy+q*r.zw,0.).rgb*.93;}
  else if(mat==4)c=vec3(.012);
  else if(mat==6)c=ink;
  else if(mat==7){vec2 q=(vUv+slide)/${CAST.size}.*vec2(1.,-1.)+.5; // the picture Bent Light's glass throws, on a grey card
    beam=any(lessThan(q,vec2(0.)))||any(greaterThan(q,vec2(1.)))?1.:textureLod(art,thrown.xy+q*thrown.zw,1.).r*${CAST.peak}.;}
  else if(mat==8&&fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+seed)>.14)discard; // clear: one frame in seven sees it
  if(mat==3&&gl_FrontFacing){sky=sun=vec4(c*.95,1.);return;}
  float s=0.,all=0.;
  for(int i=0;i<${K};i++){float w=1./(.5*skyD[i].z+.25),d=dot(n,skyD[i]);all+=w*skyD[i].z;
    if(d>0.)s+=w*d*open(i,P+n*1.1);}
  // Light that has already bounced off the table reaches the sides and undersides of things
  float bounce=.36*(1.-n.z)*max(max(table.r,table.g),.25);
  sky=vec4(c*(s/all+bounce),1.);
  float d=dot(n,sunD);
  // The thrown picture keeps one exposure all day, as an eye would
  sun=vec4(c*(d>0.?(mat==7?beam*1.6:mat==8?1.:min(d/max(sunD.z,.02),3.2))*lit(sunMap,sunM,P+n*.55):0.)+c*bounce*.6,1.);
}`;
const FULL_VS = HEAD + `void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;
const COPY_FS = HEAD + `uniform sampler2D src;uniform float a;out vec4 o;void main(){o=vec4(texelFetch(src,ivec2(gl_FragCoord.xy),0).rgb,a);}`;
const SHOW_FS = HEAD + `uniform sampler2D skyA,sunA;uniform vec3 skyC,sunC,paper;uniform vec2 size;uniform float gain;out vec4 o;
void main(){ivec2 i=ivec2(gl_FragCoord.xy);
  vec3 c=(texelFetch(skyA,i,0).rgb*skyC+texelFetch(sunA,i,0).rgb*sunC)*gain;
  c=mix(c,.86+.14*(1.-exp(-(c-.86)/.14)),step(.86,c)); // film-like shoulder: bright paper never clips flat
  vec2 e=min(gl_FragCoord.xy,size-gl_FragCoord.xy)/size;
  c=mix(paper,c,smoothstep(0.,.05,e.x)*smoothstep(0.,.07,e.y));
  c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
  float r=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  o=vec4(c+(r-.5)/255.,1.);}`;

const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
export { mul };

export class Light {
  constructor(canvas, pages, atlasInfo) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, failIfMajorPerformanceCaveat: true, powerPreference: 'high-performance' });
    if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) throw new Error('This browser cannot draw the table');
    this.gl = gl; this.canvas = canvas;
    this.depth = this.program(DEPTH_VS, DEPTH_FS); this.draw = this.program(DRAW_VS, DRAW_FS);
    this.copy = this.program(FULL_VS, COPY_FS); this.show = this.program(FULL_VS, SHOW_FS);
    this.art = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.art);
    const [W, H] = atlasInfo.size;
    gl.texStorage2D(gl.TEXTURE_2D, 4, gl.SRGB8_ALPHA8, W, H);
    pages.forEach((page, k) => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, atlasInfo.pages[k].y, gl.RGBA, gl.UNSIGNED_BYTE, page)); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, 3);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    const rect = name => { const [x, y, w, h] = atlasInfo.rects[name]; return [(x + 0.5) / W, (y + 0.5) / H, (w - 1) / W, (h - 1) / H]; };
    this.scan = [0, 1, 2, 3, 4, 5].flatMap(k => rect(`scan${k}`)); this.thrown = rect('cast');
    this.skyMap = this.shadowMap(SKY_MAP * 2); this.sunMap = this.shadowMap(SUN_MAP);
    this.blank = gl.createVertexArray();
    this.parts = []; this.frame = 0; this.restart();
  }
  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join('\n') + gl.getProgramInfoLog(p));
    const u = {};
    for (let k = 0; k < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); k++) { const { name } = gl.getActiveUniform(p, k); u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  shadowMap(size) {
    const gl = this.gl, tex = gl.createTexture(), fb = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0); gl.drawBuffers([gl.NONE]);
    return { tex, fb, size };
  }
  // parts: { first, count, matrix } ranges of the index buffer. bounds: the box everything that casts a shadow stays inside
  setScene(vertices, indices, parts, bounds) {
    const gl = this.gl;
    if (this.vao) { gl.deleteVertexArray(this.vao); this.buffers.forEach(b => gl.deleteBuffer(b)); }
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    const vb = gl.createBuffer(), ib = gl.createBuffer(); this.buffers = [vb, ib];
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 3], [2, 2, 6], [3, 4, 8]].forEach(([loc, n, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, STRIDE * 4, off * 4); });
    gl.bindVertexArray(null);
    this.parts = parts; this.bounds = bounds; this.restart();
  }
  resize(w, h) {
    const gl = this.gl;
    if (this.w === w && this.h === h) return;
    this.w = this.canvas.width = w; this.h = this.canvas.height = h;
    this.targets?.forEach(t => { t.tex.forEach(x => gl.deleteTexture(x)); gl.deleteFramebuffer(t.fb); if (t.rb) gl.deleteRenderbuffer(t.rb); });
    const target = (n, depth) => {
      const fb = gl.createFramebuffer(), tex = []; gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      for (let k = 0; k < n; k++) {
        const t = gl.createTexture(); tex.push(t); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t, 0);
      }
      let rb = null;
      if (depth) { rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); }
      gl.drawBuffers(tex.map((_, k) => gl.COLOR_ATTACHMENT0 + k));
      return { fb, tex, rb };
    };
    this.targets = [target(2, true), target(1), target(1)];
    this.restart();
  }
  restart() { this.skyN = this.sunN = 0; this.region = this.patches = null; }
  get settled() { return this.skyN >= SETTLED && this.sunN >= SETTLED; }

  // An orthographic view down direction d that just covers the scene, nudged by less than a texel to soften the map's own grid
  lightView(d, size, quadrant) {
    const [x0, y0, z0, x1, y1, z1] = this.bounds, l = Math.hypot(d[0], d[1]) || 1;
    const r = l > 1e-4 ? [-d[1] / l, d[0] / l, 0] : [1, 0, 0], u = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) [r, u, d].forEach((a, k) => { const v = a[0] * x + a[1] * y + a[2] * z; lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); });
    const m = new Float32Array(16);
    [r, u, d].forEach((a, k) => {
      const pad = k < 2 ? (hi[k] - lo[k]) * 3 / size + 1 : 40, s = (k < 2 ? 2 : -2) / (hi[k] - lo[k] + 2 * pad), mid = (hi[k] + lo[k]) / 2;
      m[k] = a[0] * s; m[4 + k] = a[1] * s; m[8 + k] = a[2] * s; m[12 + k] = -mid * s + (k < 2 ? (Math.random() - 0.5) * 2 / size : 0);
    });
    m[15] = 1;
    if (!quadrant) return [m, m];
    // The four sky maps share one texture: look up each in its own quarter
    const q = new Float32Array(m), [qx, qy] = quadrant;
    for (let c = 0; c < 4; c++) { q[c * 4] = m[c * 4] / 2; q[c * 4 + 1] = m[c * 4 + 1] / 2; }
    q[12] += qx - 0.5; q[13] += qy - 0.5;
    return [m, q];
  }
  drawParts(u) { const gl = this.gl; for (const p of this.parts) { gl.uniformMatrix4fv(u.model, false, p.matrix); gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_INT, p.first * 4); } }

  // s: { view, sun: { dir, spread }, skyColor, sunColor, table, rim, paper, gain }
  // sky / sun: 'move' while that light or the scene is changing (a short running average), 'hold' to refine
  // region: [x, y, w, h] in pixels when only that part of the picture changes
  // patches: regions round the pieces that turn with the clock. While the sun moves, the sky's light changes only there
  render(s, { sky = 'hold', sun = 'hold', region = null, patches = null } = {}) {
    const gl = this.gl, full = [0, 0, this.w, this.h];
    if (sky === 'move') this.patches = null;
    else if (patches) {
      if (this.skyN >= SETTLED && !this.region) { this.patches = patches; this.skyN = 0; }
      sky = 'move';
    }
    const { p: dp, u: du } = this.depth, { p, u } = this.draw;
    if (region && this.settled) { this.region = region; this.skyN = this.sunN = 0; }
    else if (region && this.region) { const [a, b] = [this.region, region], x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]); this.region = [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y]; }
    else if (sky === 'move' || sun === 'move') this.region = null;
    const box = this.region || full, doSky = sky === 'move' || this.skyN < SETTLED, doSun = sun === 'move' || this.sunN < SETTLED, k = this.frame++;
    gl.bindVertexArray(this.vao); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.depthMask(true);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.art);
    gl.useProgram(dp); gl.uniform1i(du.art, 0); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
    if (doSky) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.skyMap.fb); gl.clear(gl.DEPTH_BUFFER_BIT);
      this.skyM = new Float32Array(16 * K); this.skyD = new Float32Array(3 * K);
      for (let i = 0; i < K; i++) {
        // A low-discrepancy walk over the sky dome, half cosine-weighted (for the table) and half even (for upright things)
        const n = k * K + i, a = frac(0.5 + n * 0.7548776662466927), b = frac(0.5 + n * 0.5698402909980532), z = Math.max(0.06, (Math.sqrt(1 + 8 * a) - 1) / 2);
        const c = Math.sqrt(1 - z * z), d = [c * Math.cos(b * 2 * Math.PI), c * Math.sin(b * 2 * Math.PI), z], q = [i & 1, i >> 1];
        const [m, look] = this.lightView(d, SKY_MAP, q);
        gl.viewport(q[0] * SKY_MAP, q[1] * SKY_MAP, SKY_MAP, SKY_MAP); gl.uniformMatrix4fv(du.view, false, m); this.drawParts(du);
        this.skyM.set(look, i * 16); this.skyD.set(d, i * 3);
      }
    }
    if (doSun) {
      const r = s.sun.spread * Math.sqrt(frac(0.5 + k * 0.7548776662466927)), t = 2 * Math.PI * frac(0.5 + k * 0.5698402909980532), d = s.sun.dir, h = Math.hypot(d[0], d[1]) || 1;
      const e = [-d[1] / h, d[0] / h, 0], f = [-d[2] * e[1], d[2] * e[0], h], j = d.map((v, i) => v + r * (Math.cos(t) * e[i] + Math.sin(t) * f[i])), l = Math.hypot(...j);
      this.sunD = j.map(v => v / l); this.sunD[2] = Math.max(this.sunD[2], 0.012);
      [this.sunM] = this.lightView(this.sunD, SUN_MAP);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sunMap.fb); gl.viewport(0, 0, SUN_MAP, SUN_MAP); gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(du.view, false, this.sunM); this.drawParts(du);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.enable(gl.SCISSOR_TEST); gl.scissor(...box);

    gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[0].fb); gl.viewport(0, 0, this.w, this.h); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.skyMap.tex); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.sunMap.tex);
    gl.uniform1i(u.art, 0); gl.uniform1i(u.skyMap, 1); gl.uniform1i(u.sunMap, 2);
    gl.uniformMatrix4fv(u.view, false, s.view); gl.uniformMatrix4fv(u.skyM, false, this.skyM); gl.uniformMatrix4fv(u.sunM, false, this.sunM);
    gl.uniform3fv(u.skyD, this.skyD); gl.uniform3fv(u.sunD, this.sunD); gl.uniform3fv(u.table, s.table); gl.uniform3fv(u.rim, s.rim); gl.uniform3fv(u.ink, s.ink); gl.uniform4fv(u.scan, this.scan); gl.uniform4fv(u.thrown, this.thrown); gl.uniform1f(u.seed, frac(k * 0.618034)); gl.uniform2f(u.size, this.w, this.h);
    gl.uniform2f(u.jitter, (frac(0.5 + k * 0.618034) - 0.5) * 2.2 / this.w, (frac(0.5 + k * 0.414214) - 0.5) * 2.2 / this.h);
    this.drawParts(u);

    // Fold this frame into the averages
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.blank); gl.useProgram(this.copy.p); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1i(this.copy.u.src, 0);
    const fold = (i, mode, n, short, boxes) => {
      const next = mode === 'move' ? Math.min(n + 1, short) : n + 1;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.targets[0].tex[i]); gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[1 + i].fb);
      gl.uniform1f(this.copy.u.a, 1 / next);
      for (const b of boxes) { gl.scissor(...b); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      return next;
    };
    if (doSky) this.skyN = fold(0, sky, this.skyN, 10, this.patches || [box]);
    if (doSun) this.sunN = fold(1, sun, this.sunN, 5, [box]);
    this.present(s);
    if (this.settled) this.region = this.patches = null;
  }
  present(s) {
    const gl = this.gl, { p, u } = this.show;
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.blank);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.w, this.h); gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.targets[1].tex[0]); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.targets[2].tex[0]);
    gl.uniform1i(u.skyA, 0); gl.uniform1i(u.sunA, 1); gl.uniform3fv(u.skyC, s.skyColor); gl.uniform3fv(u.sunC, s.sunColor); gl.uniform3fv(u.paper, s.paper); gl.uniform2f(u.size, this.w, this.h); gl.uniform1f(u.gain, s.gain);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
const frac = v => v - Math.floor(v);
