import {size,rise} from './model.mjs';

// The visible faces look towards +x, -y and +z. Paint unit cells back to front
// so a long brick passing behind another cannot hide its nearer end.
export function drawModel(canvas, courses, angle) {
  const ctx = canvas.getContext('2d');
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const dpr = Math.min(devicePixelRatio, 2);
  canvas.width = Math.round(width*dpr);
  canvas.height = Math.round(height*dpr);
  const scale = Math.min(width/33, height/26);
  ctx.setTransform(scale*dpr,0,0,scale*dpr,width*dpr*.5,height*dpr*.69);
  const point = (x,y,z) => [(.87*x+.87*y)-size*.87, .44*(x-y)-z*.92];
  function face(corners, fill) {
    ctx.beginPath();
    for (const [i,p] of corners.entries()) {
      const [a,b] = point(...p);
      if (i === 0) ctx.moveTo(a,b); else ctx.lineTo(a,b);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    // Cover antialiasing seams between adjacent polygons of the same face.
    ctx.lineWidth = .027;
    ctx.strokeStyle = fill;
    ctx.stroke();
  }
  function stud(x,y,z,top,side) {
    const [a,b] = point(x+.5,y+.5,z);
    ctx.fillStyle = side;
    ctx.beginPath();
    ctx.ellipse(a,b-.045,.31,.153,0,0,2*Math.PI);
    ctx.fill();
    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.ellipse(a,b-.15,.31,.153,0,0,2*Math.PI);
    ctx.fill();
  }
  const shadow = ctx.createRadialGradient(0,2,1,0,2,13);
  shadow.addColorStop(0,'#34452b60');
  shadow.addColorStop(1,'#34452b00');
  ctx.save();
  ctx.scale(1,.50);
  ctx.fillStyle = shadow;
  ctx.fillRect(-14,-13,28,30);
  ctx.restore();
  face([[0,0,-.35],[16,0,-.35],[16,0,0],[0,0,0]],'#707c5e');
  face([[16,0,-.35],[16,16,-.35],[16,16,0],[16,0,0]],'#51604c');
  face([[0,0,0],[16,0,0],[16,16,0],[0,16,0]],'#bbc5a6');
  for (let x=0;x<size;x++) for (let y=0;y<size;y++) stud(x,y,0,'#ced6b9','#929e7f');

  const cells = [];
  for (const layer of courses) for (const b of layer) {
    for (let x=b.x;x<b.x+b.w;x++) for (let y=b.y;y<b.y+b.d;y++) cells.push({x,y,b});
  }
  cells.sort((a,b) => (a.x-a.y+a.b.z) - (b.x-b.y+b.b.z));
  const sun = angle * Math.PI/180;
  const light = (base,n) => 'hsl(72 38% '+(base+5*n)+'%)';
  const front = light(47,Math.cos(sun)), right = light(33,Math.sin(sun));
  for (const {x,y,b} of cells) {
    const z = b.z*rise, top = z+rise-.035;
    const left = x + (x===b.x ? .018 : 0), far = y+1 - (y===b.y+b.d-1 ? .018 : 0);
    const near = y + (y===b.y ? .018 : 0), end = x+1 - (x===b.x+b.w-1 ? .018 : 0);
    if (y===b.y) face([[left,near,z],[end,near,z],[end,near,top],[left,near,top]],front);
    if (x===b.x+b.w-1) face([[end,near,z],[end,far,z],[end,far,top],[end,near,top]],right);
    face([[left,near,top],[end,near,top],[end,far,top],[left,far,top]],'#c6d77c');
    stud(x,y,top,'#dbe893','#a6b662');
  }
}
