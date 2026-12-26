// The letter in its window. Face draws the lit side of the paper: where sunlight through the front sheet meets a window in the back one.
// Scene puts that picture on a box taped to a pane, in a room with a sill, and lights all of it with the same sun.
import { GAP, RIM, SUN } from './letter.mjs';

export class Face {
  constructor(px) { this.px = px; this.canvas = document.createElement('canvas'); this.holes = document.createElement('canvas'); this.windows = document.createElement('canvas'); this.letter = null; }
  set(letter) {
    this.letter = letter; const w = Math.round(letter.W * this.px), h = Math.round(letter.H * this.px);
    for (const c of [this.canvas, this.holes, this.windows]) { c.width = w; c.height = h; }
    // The sun is a disc, so the edge of each spot is soft: full inside r − blur, gone at r + blur
    const blur = GAP * SUN / 2, spots = (canvas, points, d, soft) => {
      const g = canvas.getContext('2d'), r = (d / 2 + soft) * this.px, stamp = document.createElement('canvas'); stamp.width = stamp.height = Math.ceil(r * 2) + 2;
      const s = stamp.getContext('2d'), c = stamp.width / 2, fill = s.createRadialGradient(c, c, Math.max(0, (d / 2 - soft) * this.px), c, c, r); fill.addColorStop(0, '#fff'); fill.addColorStop(1, '#fff0');
      s.fillStyle = fill; s.fillRect(0, 0, stamp.width, stamp.height);
      for (const [x, y] of points) g.drawImage(stamp, (x + letter.W / 2) * this.px - c, (letter.H / 2 - y) * this.px - c);
    };
    spots(this.holes, letter.front, letter.hole, blur); spots(this.windows, letter.back, letter.window, 0.6 / this.px);
  }
  draw(slope) { // white where the sun gets through, on black
    const g = this.canvas.getContext('2d'), { width: w, height: h } = this.canvas; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, w, h);
    if (slope) { g.drawImage(this.holes, slope[0] * GAP * this.px, -slope[1] * GAP * this.px); g.globalCompositeOperation = 'destination-in'; g.drawImage(this.windows, 0, 0); }
    g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  }
}

const VS = `#version 300 es
void main(){gl_Position=vec4(vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.,0.,1.);}`;
// Units are mm; the glass is the plane z = 0, the room is z > 0
const FS = `#version 300 es
precision highp float;
uniform vec2 res,card;uniform vec3 eye,right,up,ahead,sun,sunCol,zenith,haze;uniform float zoom,gap,rim,sill,aa,room;uniform sampler2D lit,windows;out vec4 o;
const float DEEP=230.;
// Glass on both sides of a mullion; x is measured from the letter's middle
const vec4 PANES=vec4(-172.,168.,222.,760.);const float TOP=560.;
float soft(float d,float w){return smoothstep(-w,w,d);}
float inside(vec2 p,vec2 lo,vec2 hi,float w){return soft(p.x-lo.x,w)*soft(hi.x-p.x,w)*soft(p.y-lo.y,w)*soft(hi.y-p.y,w);}
float panes(vec2 p,float w){float b=sill+26.;return inside(p,vec2(PANES.x,b),vec2(PANES.y,TOP),w)+inside(p,vec2(PANES.z,b),vec2(PANES.w,TOP),w);}
// How much of the sun a point in the room sees: past the frame, which is 18 mm thick, and past the box
float seesSun(vec3 p){
  if(sun.z>-.02)return 0.;
  float t=p.z/-sun.z,w=t*.0047+.25;vec2 a=p.xy+sun.xy*t;
  float v=panes(a,w)*(1.-inside(a,-card-rim,card+rim,w));
  if(p.z>18.){float q=(p.z-18.)/-sun.z;v*=panes(p.xy+sun.xy*q,q*.0047+.25);}
  if(p.z>gap){float q=(p.z-gap)/-sun.z;v*=1.-inside(p.xy+sun.xy*q,-card,card,q*.0047+.25);}
  return v;
}
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
// The street from an upper floor, far out of focus: sky, clouds, a row of roofs and a tree
vec3 outside(vec3 d){
  float e=d.y/length(d.xz)+.235,x=d.x/-d.z;vec3 c=mix(haze,zenith,smoothstep(.0,.5,e));
  float cloud=smoothstep(.42,.8,noise(vec2(x*2.6+3.,e*7.))*.6+noise(vec2(x*6.+9.,e*16.))*.4);c=mix(c,(haze+.6*sunCol*.2)*1.15,cloud*.6);
  float g=max(dot(d,sun),0.);c+=sunCol*(pow(g,20.)*.12+pow(g,260.)*.6+smoothstep(.99985,.99997,g)*20.)*step(0.,-sun.z);
  vec3 lamp=(haze+zenith)*.28+sunCol*.17; // what lights the street
  float roof=.05+.07*abs(fract(x*7.+.2)-.5)+.09*noise(vec2(x*9.,1.)),wall=roof-.045-.03*noise(vec2(x*17.,3.));
  vec3 tiles=mix(vec3(.50,.20,.11),vec3(.36,.17,.12),noise(vec2(x*14.,8.))),stucco=mix(vec3(.72,.60,.42),vec3(.62,.62,.58),smoothstep(.4,.6,noise(vec2(x*8.,5.))));
  c=mix(c,tiles*lamp,smoothstep(.011,-.011,e-roof));c=mix(c,stucco*lamp*(1.-.55*smoothstep(.30,.18,abs(fract(x*26.)-.5))*smoothstep(.34,.2,abs(fract(e*17.+.1)-.5))),smoothstep(.013,-.013,e-wall));
  float leaf=noise(vec2(x*28.+2.,e*28.))*.6+noise(vec2(x*60.,e*60.))*.4,crown=smoothstep(.15,.10,length(vec2(x+.06,(e+.02)*.8))+leaf*.07-.02);
  c=mix(c,mix(vec3(.10,.17,.05),vec3(.34,.42,.12),smoothstep(.35,.7,leaf))*lamp*1.3,crown*.94);
  return c;
}
vec3 light(vec3 p,vec3 n){ // on something white
  float sky=.16*(1.-abs(n.z))+.10*max(0.,n.y);vec3 amb=(haze+zenith)*.5*(.02+sky*exp(-max(p.z,0.)/170.))+room*vec3(1.,.86,.68)+sunCol*vec3(1.,.82,.6)*.034*max(0.,-sun.z)*(1.-smoothstep(0.,1.2,abs(p.y-sill)/160.)*.6);
  return amb+sunCol*max(0.,dot(n,sun))*seesSun(p+n*.05);
}
vec3 shade(vec2 px){
  vec2 q=(px*2.-res)/res.y;vec3 d=normalize(ahead*zoom+right*q.x+up*q.y);
  float t=1e6;vec3 c=vec3(0.),n;vec3 p;float s;
  // the pane and the view
  if(d.z<0.){c=outside(d);p=eye-d*eye.z/d.z;c*=.94;}
  // frame, 18 mm proud of the glass, with a chamfer
  if(d.z<0.){s=(18.-eye.z)/d.z;p=eye+d*s;if(panes(p.xy,.01)<.5&&p.y>sill){t=s;n=vec3(0,0,1);float b=panes(p.xy,5.);n=normalize(vec3(0.,.35*b,1.));c=vec3(.83,.81,.77)*light(p,n);
      float e=panes(p.xy+vec2(0.,0.),1.4);c*=1.-.25*e;}
    else{ // the frame's inner edges, between the glass and its face
      float b=sill+26.;vec3 k=vec3(1e6);
      if(d.y<0.){float u=(b-eye.y)/d.y;vec3 r=eye+d*u;if(r.z>0.&&r.z<18.&&panes(vec2(r.x,b+1.),.01)>.5){t=u;c=vec3(.83,.81,.77)*light(r,vec3(0,1,0));}}
      float ex=d.x>0.?PANES.y:PANES.z;float u=(ex-eye.x)/d.x;vec3 r=eye+d*u;if(r.z>0.&&r.z<18.&&r.y>b&&u<t){t=u;c=vec3(.83,.81,.77)*light(r,vec3(-sign(d.x),0,0));}
    }}
  // the sill
  if(d.y<0.){s=(sill-eye.y)/d.y;p=eye+d*s;if(p.z>0.&&p.z<DEEP&&s<t){t=s;float edge=smoothstep(DEEP-7.,DEEP,p.z);n=normalize(vec3(0.,1.,edge*1.3));float grain=noise(vec2(p.x*.02,p.z*.5))*.035+noise(vec2(p.x*.3,p.z*2.))*.015;
      c=vec3(.86,.84,.79)*(1.-grain)*light(p,n);c*=1.-.35*exp(-p.z/3.);
      // the envelope it came in
      vec2 e=mat2(.985,.174,-.174,.985)*(p.xz-vec2(-112.,92.)),h=vec2(81.,57.);vec2 a=abs(e)-h;float m=max(a.x,a.y);
      if(m<0.){float fold=min(abs(e.y+h.y-(h.x-abs(e.x))*.86*step(0.,1.)),1e3)/1.3;float flap=step(e.y+h.y,(h.x-abs(e.x))*.86);
        c=vec3(.82,.70,.52)*(.98+.05*flap-.02*noise(p.xz*.8))*light(p+vec3(0,1.,0),n)*(1.-.32*exp(-fold*fold));}
      else c*=1.-.45*exp(-m/2.2);}
    else if(s<t&&p.z>=DEEP){float u=(DEEP-eye.z)/d.z;p=eye+d*u;if(d.z<0.&&p.y<sill&&u<t){t=u;c=vec3(.8,.78,.73)*light(p,vec3(0,0,1))*smoothstep(-26.,-22.,p.y-sill)+vec3(.55,.52,.47)*light(p,vec3(0,0,1))*.55*(1.-smoothstep(-26.,-22.,p.y-sill));}}
  }
  // the box: its paper face, its walls and the rim taped to the glass
  if(d.z<0.){
    s=(gap-eye.z)/d.z;p=eye+d*s;vec2 a=abs(p.xy)-card;
    if(max(a.x,a.y)<0.){
      vec2 uv=vec2(p.x/card.x,-p.y/card.y)*.5+.5;float L=texture(lit,uv).r,w=texture(windows,uv).a;
      float glow=textureLod(lit,uv,3.).r*.5+textureLod(lit,uv,4.5).r*.6+textureLod(lit,uv,6.).r*.5;
      vec3 k=light(p,vec3(0,0,1));c=vec3(.86,.85,.82)*k*mix(.62,.85,w); // print on the far side greys the paper
      c+=sunCol*vec3(1.,.84,.55)*(L*2.4+glow*.24)+(haze+zenith)*w*.014;
      c*=1.-.25*exp(min(0.,max(a.x,a.y))*-1.2*-1.);t=s;
    }else{
      vec3 b=vec3(0.);bool hit=false;
      for(int k=0;k<2;k++){float side=k==0?card.x:card.y,dd=k==0?d.x:d.y,ee=k==0?eye.x:eye.y;if(abs(dd)<1e-5)continue;float sg=-sign(dd);float u=(sg*side-ee)/dd;vec3 r=eye+d*u;float other=k==0?abs(r.y)-card.y:abs(r.x)-card.x;
        if(r.z>0.&&r.z<gap&&other<0.&&u>0.&&u<t){t=u;vec3 nn=k==0?vec3(sg,0,0):vec3(0,sg,0);c=vec3(.88,.87,.84)*light(r,nn)*(.72+.28*smoothstep(0.,6.,r.z));hit=true;}}
      s=-eye.z/d.z;p=eye+d*s;vec2 q2=abs(p.xy)-card-rim;if(!hit&&max(q2.x,q2.y)<0.&&s<t){t=s;c=vec3(.88,.87,.84)*light(p+vec3(0,0,.1),vec3(0,0,1))*.9+(haze+zenith)*.05;
        // tape over the corners
        }
    }
  }
  return c;
}
void main(){
  vec3 c=vec3(0.);int n=int(aa);for(int i=0;i<n;i++)for(int j=0;j<n;j++)c+=min(shade(gl_FragCoord.xy+(vec2(i,j)+.5)/aa-.5),6.);c/=aa*aa;
  vec2 v=gl_FragCoord.xy/res-.5;c*=1.-.45*dot(v,v);
  c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.22);c=max(c,0.);c=c*(1.1*c+.06)/(c*(.98*c+.55)+.12);o=vec4(pow(clamp(c,0.,1.),vec3(1./2.2))+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}`;

const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t), step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Colours of the light for the sun's altitude, in linear units: the sun itself, the sky overhead and at the horizon
export function sky(alt) {
  const day = step(-6, 12, alt), low = step(-7, -1, alt) * (1 - step(4, 22, alt)), up = step(-0.6, 5, alt);
  return { sun: mix([2.1, 0.8, 0.26], [2.7, 2.25, 1.65], step(2, 24, alt)).map(v => v * up), zenith: mix(mix([0.010, 0.016, 0.045], [0.16, 0.42, 1.0], day), [0.16, 0.26, 0.56], low * 0.7), haze: mix(mix([0.02, 0.028, 0.06], [0.82, 1.0, 1.15], day), [1.1, 0.62, 0.34], low * 0.75), room: 0.03 * (1 - day) + 0.02 };
}

export class Scene {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' }); if (!gl) throw new Error('No WebGL2 here');
    this.canvas = canvas; this.turn = -0.16; this.tilt = 0.15; const p = this.p = gl.createProgram();
    for (const [k, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const o = gl.createShader(k); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join('\n') || 'The scene did not compile');
    this.u = {}; for (let k = 0; k < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); k++) { const { name } = gl.getActiveUniform(p, k); this.u[name] = gl.getUniformLocation(p, name); }
    gl.useProgram(p); gl.bindVertexArray(gl.createVertexArray()); gl.uniform1i(this.u.lit, 0); gl.uniform1i(this.u.windows, 1);
    this.tex = [0, 1].map(k => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t); for (const [n, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, n, v); return t; });
  }
  upload(unit, canvas) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas); gl.generateMipmap(gl.TEXTURE_2D); }
  // sun: { az, alt } in degrees; facing: the window's; fine: smooth the edges, for a still
  draw(face, sun, facing, fine) {
    const { gl, u, canvas } = this, L = face.letter, W = canvas.width, H = canvas.height; if (!L) return;
    if (this.drawn !== L) { this.drawn = L; this.upload(1, face.windows); } this.upload(0, face.canvas);
    const narrow = W / H < 1.15, dist = 780, sill = -(L.H / 2 + RIM + (narrow ? 62 : 40)), ct = Math.cos(this.tilt), at = [narrow ? 0 : 14, narrow ? -30 : -22, GAP / 2];
    const back = [Math.sin(this.turn) * ct, Math.sin(this.tilt), Math.cos(this.turn) * ct], eye = at.map((v, k) => v + back[k] * dist), right = [Math.cos(this.turn), 0, -Math.sin(this.turn)];
    const up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
    const wide = L.W + 2 * RIM + (narrow ? 56 : 160), zoom = 2 * dist / (wide / (W / H)), r = (sun.az - facing) * Math.PI / 180, a = sun.alt * Math.PI / 180, c = sky(sun.alt);
    gl.viewport(0, 0, W, H); gl.uniform2f(u.res, W, H); gl.uniform2f(u.card, L.W / 2, L.H / 2);
    for (const [k, v] of Object.entries({ eye, right, up, ahead: back.map(v => -v), sun: [Math.cos(a) * Math.sin(r), Math.sin(a), -Math.cos(a) * Math.cos(r)], sunCol: c.sun, zenith: c.zenith, haze: c.haze })) gl.uniform3fv(u[k], v);
    for (const [k, v] of Object.entries({ zoom, gap: GAP, rim: RIM, sill, aa: fine ? 2 : 1, room: c.room })) gl.uniform1f(u[k], v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

// Without WebGL2: the paper face alone
export function drawFlat(canvas, face, sun) {
  const g = canvas.getContext('2d'), { width: w, height: h } = canvas, L = face.letter; if (!L) return;
  const k = Math.min(w / L.W, h / L.H) * 0.94, W = L.W * k, H = L.H * k, x = (w - W) / 2, y = (h - H) / 2, day = step(-4, 12, sun.alt);
  g.globalCompositeOperation = 'source-over'; g.fillStyle = `rgb(${20 + 150 * day} ${24 + 170 * day} ${40 + 175 * day})`; g.fillRect(0, 0, w, h);
  g.fillStyle = '#2b2927'; g.fillRect(x, y, W, H); g.globalAlpha = 0.2 * day; g.drawImage(face.windows, x, y, W, H); g.globalAlpha = 1;
  g.globalCompositeOperation = 'lighter'; g.drawImage(face.canvas, x, y, W, H); g.globalCompositeOperation = 'multiply'; g.fillStyle = '#ffedc4'; g.fillRect(x, y, W, H); g.globalCompositeOperation = 'source-over';
}
