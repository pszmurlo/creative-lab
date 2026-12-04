// Coordinates are studs from the front-left corner of a 16 × 16 baseplate.
// Each entry is one stock rectangular brick [x, y, width, depth], bottom layer first.
export const size = 16;
export const rise = 1.2; // 9.6 mm brick / 8 mm stud pitch
export const layers = [
  [[3,7,8,2],[11,7,4,2],[7,5,2,2],[7,9,2,3]],
  [[7,4,2,6],[7,10,2,3],[4,7,3,2],[9,7,6,2]],
  [[4,7,8,2],[14,7,2,2],[7,4,2,3],[7,9,2,4]],
  [[7,3,2,8],[7,11,2,4],[4,7,3,2],[9,7,2,2],[15,7,1,2]],
  [[5,7,6,2],[14,7,2,2],[7,2,2,4],[7,6,2,1],[7,9,2,3],[7,14,2,2]],
  [[7,1,2,4],[7,5,2,8],[7,15,2,1],[5,7,2,2],[9,7,1,2],[13,7,2,2]],
  [[4,7,6,2],[7,0,2,3],[7,5,2,2],[7,9,2,3],[7,15,2,1]],
  [[7,0,2,2],[7,4,2,8],[7,14,2,2],[2,7,3,2],[5,7,2,2],[9,7,1,2]],
  [[2,7,8,2],[7,4,2,3],[7,9,2,6]],
  [[7,5,2,8],[2,7,3,2],[5,7,2,2]],
  [[2,7,3,2],[6,7,3,2],[7,6,2,1],[7,9,2,2]],
  [[2,7,1,2],[8,7,1,2]]
].map((course, z) => course.map(([x,y,w,d]) => ({x,y,w,d,z})));

// Orthographic projection onto an upright screen normal to the lamp direction.
// A rectangular brick projects to a horizontal interval at its own height.
export function project(courses, degrees) {
  const radians = degrees * Math.PI / 180;
  const c = Math.cos(radians), s = Math.sin(radians);
  return courses.map(course => {
    const spans = course.map(({x,y,w,d}) => {
      const a = (x-size/2)*c + (y-size/2)*s;
      return [a + Math.min(0,w*c) + Math.min(0,d*s), a + Math.max(0,w*c) + Math.max(0,d*s)];
    }).sort((a,b) => a[0] - b[0]);
    const merged = [];
    for (const span of spans) {
      const last = merged.at(-1);
      if (last && span[0] <= last[1] + 1e-8) last[1] = Math.max(last[1],span[1]);
      else merged.push(span);
    }
    return merged;
  });
}

export function partName({w,d}) {
  return Math.min(w,d) + '×' + Math.max(w,d);
}
