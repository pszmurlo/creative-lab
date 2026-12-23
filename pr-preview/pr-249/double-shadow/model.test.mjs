import assert from 'node:assert/strict';
import test from 'node:test';
import {layers, partName, project, size} from './model.mjs';

test('all bricks fit, have stock sizes, and attach to the build below', () => {
  const sizes = new Set(['1×2','2×2','2×3','2×4','2×6','2×8']);
  let below = new Set();
  for (const [z,course] of layers.entries()) {
    const here = new Set();
    for (const brick of course) {
      const {x,y,w,d} = brick;
      assert.equal(brick.z,z);
      assert.ok(sizes.has(partName(brick)));
      assert.ok([x,y,w,d].every(Number.isInteger));
      assert.ok(x>=0 && y>=0 && x+w<=size && y+d<=size);
      let engaged = 0;
      for (let i=x;i<x+w;i++) for (let j=y;j<y+d;j++) {
        const stud = i+','+j;
        assert.ok(!here.has(stud),'overlap at '+[i,j,z]);
        here.add(stud);
        if (!z || below.has(stud)) engaged++;
      }
      assert.ok(engaged>=2,'insufficient supporting studs at '+[x,y,z]);
    }
    below = here;
  }
});

// Silhouette references in screen order, top down. These are test fixtures only.
const cat = [
  '..#.....#.......', '..###.###.......', '..#######.......', '..########......',
  '..########......', '....######......', '.....#####...##.', '.....######...##',
  '....#######....#', '....########..##', '....###########.', '...############.',
];
const teapot = [
  '.......##.......', '......#####.....', '.....########...', '....###########.',
  '##..########..##', '###..#######...#', '.############..#', '..##########..##',
  '...############.', '....#########...', '....#########...', '.....#######....',
];
for (const [angle, reference] of [[0,cat],[90,teapot]]) {
  test('geometry and projected intervals match every cell at '+angle+'°', () => {
    const profiles = project(layers,angle);
    for (const [z,course] of layers.entries()) {
      for (let i=0;i<size;i++) {
        // Independently sight along the grid axis, without the interval projector.
        const blocked = course.some(({x,y,w,d}) => angle===0 ? x<=i && i<x+w : y<=i && i<y+d);
        assert.equal(blocked, reference[layers.length-1-z][i]==='#');
        const u = i+.5-size/2;
        assert.equal(profiles[z].some(([a,b]) => a<u && u<b),blocked);
      }
    }
  });
}
test('oblique and reverse angles project the rotated corners of every brick', () => {
  for (const angle of [35,123,180,215,270,309,360]) {
    const theta = angle*Math.PI/180, profiles = project(layers,angle);
    for (const [z,course] of layers.entries()) {
      const intervals = course.map(({x,y,w,d}) => {
        const points = [[x,y],[x+w,y],[x,y+d],[x+w,y+d]].map(([i,j]) =>
          (i-size/2)*Math.cos(theta)+(j-size/2)*Math.sin(theta));
        return [Math.min(...points), Math.max(...points)];
      });
      for (let u=-12.01;u<12;u+=.11) {
        assert.equal(profiles[z].some(([a,b]) => a<u && u<b),intervals.some(([a,b]) => a<u && u<b));
      }
    }
  }
});
