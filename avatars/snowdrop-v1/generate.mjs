import { writeFileSync } from 'node:fs';

// Units are 1/1000 of the height. Work in front view, Y down, Z towards the viewer.
const { sin, cos, PI, sqrt, abs, exp, pow, max, min } = Math,
  tau = 2 * PI;
const clamp = (x) => max(0, min(1, x)),
  lerp = (a, b, t) => a + (b - a) * t;
const add = (a, b) => a.map((x, i) => x + b[i]),
  mul = (a, f) => a.map((x) => x * f),
  sub = (a, b) => add(a, mul(b, -1));
const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x];
const unit = (v) => mul(v, 1 / (Math.hypot(...v) || 1)),
  mix = (a, b, t) => add(mul(a, 1 - clamp(t)), mul(b, clamp(t)));
const rgb = (c) => (typeof c === 'number' ? [c >> 16, (c >> 8) & 255, c & 255] : c);
const tint = (a, b, t) => mix(rgb(a), rgb(b), t);
const ink = 0x23223d,
  navy = 0x182345,
  blue = 0x2476d9,
  sky = 0x70d9ff,
  white = 0xfffefe,
  ice = 0xcbd9f4,
  skin = 0xffebdd;
const path = (p, u) => {
  const z = clamp(u) * (p.length - 1),
    i = min(p.length - 2, Math.floor(z)),
    t = z - i;
  const b = p[i],
    c = p[i + 1],
    a = p[i - 1] || sub(mul(b, 2), c),
    d = p[i + 2] || sub(mul(c, 2), b);
  return b.map(
    (x, k) =>
      x + 0.5 * t * (c[k] - a[k] + t * (2 * a[k] - 5 * x + 4 * c[k] - d[k] + t * (3 * x - 3 * c[k] + d[k] - a[k])))
  );
};
const meshes = [],
  bones = [],
  ids = {};
function bone(name, parent, ...pos) {
  ids[name] = bones.length;
  bones.push({ name, parent, pos });
}
bone('hips', null, 0, 582, 0);
bone('spine', 'hips', 0, 536, 0);
bone('chest', 'spine', 0, 463, 0);
bone('upperChest', 'chest', 0, 423, 0);
bone('neck', 'upperChest', 0, 393, 0);
bone('head', 'neck', 0, 353, 0);
for (const s of [-1, 1]) {
  const k = s > 0 ? 'left' : 'right';
  bone(k + 'Shoulder', 'upperChest', s * 27, 416, 0);
  bone(k + 'UpperArm', k + 'Shoulder', s * 85, 420, 0);
  bone(k + 'LowerArm', k + 'UpperArm', s * 212, 420, 1);
  bone(k + 'Hand', k + 'LowerArm', s * 340, 420, 0);
  bone(k + 'UpperLeg', 'hips', s * 43, 589, 0);
  bone(k + 'LowerLeg', k + 'UpperLeg', s * 43, 779, 6);
  bone(k + 'Foot', k + 'LowerLeg', s * 43, 944, 0);
  bone(k + 'Toes', k + 'Foot', s * 43, 977, 57);
  for (const [i, f] of ['Thumb', 'Index', 'Middle', 'Ring', 'Little'].entries()) {
    let parent = k + 'Hand';
    for (const [j, link] of ['Proximal', 'Intermediate', 'Distal'].entries()) {
      const name = k + f + link;
      bone(name, parent, s * (i === 0 ? 350 + j * 7 : 370 + j * 9), 419, i === 0 ? 12 + j * 6 : 25 - i * 10);
      parent = name;
    }
  }
}
let mesh, bind;
function group(name, joint) {
  mesh = { name, p: [], c: [], i: [], skin: [], morph: [] };
  meshes.push(mesh);
  bind = joint;
}
const blend = (a, b, t) => [a, b, clamp(t)];
function grid(n, m, sample) {
  const start = mesh.p.length;
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= m; j++) {
      const [p, c, sk = bind, morph] = sample(i / n, j / m);
      mesh.p.push(p);
      mesh.c.push(rgb(c));
      mesh.skin.push(sk);
      mesh.morph.push(morph);
      const k = start + i * (m + 1) + j;
      if (i * j) mesh.i.push(k - m - 2, k - 1, k, k - m - 2, k, k - m - 1);
    }
}
function oval(center, r, c, joint = bind, n = 16) {
  grid(8, n, (u, v) => {
    const a = v * tau,
      b = PI * u;
    const off = [sin(a) * sin(b), -cos(b), cos(a) * sin(b)];
    return [
      add(
        center,
        r.map((x, i) => x * off[i])
      ),
      typeof c === 'function' ? c(...off) : c,
      joint
    ];
  });
}
function tube(points, width, color, joint = bind, N = 0, M = 6) {
  grid(N || max(8, points.length * 4), M, (t, v) => {
    const p = path(points, t),
      d = unit(sub(path(points, t + 0.001), path(points, t - 0.001)));
    const a = unit(cross(d, abs(d[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1])),
      b = cross(d, a);
    const r = typeof width === 'function' ? width(t) : width,
      off = add(mul(a, cos(tau * v)), mul(b, sin(tau * v)));
    return [add(p, mul(off, r)), color, typeof joint === 'function' ? joint(t) : joint];
  });
}
function lathe(profile, color, sk = bind, n = 19, m = 40, fold = () => 0) {
  grid(n, m, (t, v) => {
    let [y, w, d, z = 0, x = 0] = path(profile, t);
    const a = v * tau,
      f = fold(t, a);
    const p = [x + (w + f) * sin(a), y, z + (d + f) * cos(a)];
    return [p, typeof color === 'function' ? color(t, a, p, f) : color, typeof sk === 'function' ? sk(p) : sk];
  });
}
const soft = (light, shadow) => (t, a) => tint(light, shadow, 0.07 + 0.51 * (1 - cos(a)) + 0.17 * sin(a));

group('Face', 'head');
// Straight temples, cheeks that turn in below the eyes, and a small chin set well forward.
// [y, half width, front z, z of the widest point, back z]
const profile = [
  [154, 1, 2, 0, -2],
  [166, 57, 55, 0, -55],
  [199, 94, 88, 0, -88],
  [238, 105, 102, 0, -102],
  [272, 106, 104, 2, -100],
  [300, 104, 101, 4, -97],
  [322, 100, 99, 8, -88],
  [341, 92, 98, 14, -68],
  [353, 78, 96, 22, -42],
  [363, 57, 92, 32, -18],
  [371, 35, 85, 42, 2],
  [375.5, 15, 74, 50, 22],
  [376.5, 0.3, 56, 54, 52]
];
const bump = (x, y, cx, cy, rx, ry) => exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));
// Shallow eye sockets, a small nose and soft cheeks on the front of the head
const sculpt = (x, y) =>
  4 * bump(x, y, 0, 333, 8, 8) +
  3 * bump(x, y, 0, 320, 6, 14) -
  5 * bump(abs(x), y, 44, 303, 25, 18) +
  4 * bump(abs(x), y, 56, 338, 20, 13) -
  2 * bump(x, y, 0, 358, 20, 5);
function faceZ(x, y) {
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 15; i++) {
    let m = (lo + hi) / 2;
    if (path(profile, m)[0] < y) lo = m;
    else hi = m;
  }
  const [, w, front, mid] = path(profile, (lo + hi) / 2);
  const f = sqrt(max(0, 1 - (x / w) ** 2));
  return mid + (front - mid) * f + sculpt(x, y) * clamp(f * 3);
}
grid(60, 72, (t, v) => {
  const [y, w, front, mid, back] = path(profile, t),
    a = v * tau,
    f = cos(a),
    x = w * sin(a);
  const z = f > 0 ? mid + (front - mid) * f + sculpt(x, y) * clamp(f * 3) : mid + (mid - back) * f;
  const shade = 0.05 + 0.2 * clamp((300 - y) / 30) + 0.42 * (1 - f) + 0.5 * clamp((y - 365) / 10);
  const blush = bump(abs(x), y, 60, 338, 24, 13) * clamp(f * 3);
  return [[x, y, z], tint(tint(0xfff3e8, 0xf7b9aa, shade), 0xff9a94, 0.42 * blush)];
});
group('Expression', 'head');
const project = (x, y, d) => [x, y, faceZ(x, y) + d];
function patch(cx, cy, rx, ry, d, color, motion, slant = 0, steps = 20) {
  grid(3, steps, (t, v) => {
    const x = cx + rx * cos(v * tau) * t,
      y = cy + ry * sin(v * tau) * t + (x - cx) * slant;
    const p = project(x, y, d);
    return [p, typeof color === 'function' ? color(t, v) : color, bind, motion?.(p)];
  });
}
const eyeInk = 0x301f35;
for (const s of [-1, 1]) {
  const lash = (x) => 294 - 2.8 * (1 - ((x - 47) / 30) ** 2) + 0.025 * (x - 47);
  const bottom = (x) => lash(x) + 36 * sqrt(max(0, 1 - ((x - 47) / 27) ** 2));
  const closed = (x) => 316 + 3 * (1 - ((x - 47) / 28) ** 2);
  function motion(p, f = 0) {
    const x = abs(p[0]),
      y = closed(x) + f;
    const delta = (ty, layer) => sub(project(p[0], ty, layer), p);
    const blink = delta(y, 3 + f * 0.2);
    return {
      blink,
      [s > 0 ? 'blinkLeft' : 'blinkRight']: blink,
      joy: delta(621 - y, 3 + f * 0.2),
      angry: delta(p[1] - (x - 47) * 0.19, p[2] - faceZ(...p)),
      sorrow: delta(p[1] + (x - 47) * 0.19, p[2] - faceZ(...p))
    };
  }
  function eyeBand(x1, x2, n, m, fn) {
    grid(n, m, (t, v) => {
      const x = lerp(x1, x2, t),
        [y, d, c, f] = fn(x, v, t);
      const p = project(s * x, y, d);
      return [p, c, bind, motion(p, f || 0)];
    });
  }
  eyeBand(20, 74, 36, 5, (x, v) => [lerp(lash(x), bottom(x), v), 1.4, tint(0xb7abc5, 0xfffcff, v * 3)]);
  // Curved, lid-clipped irises with a dark limbal ring and a pool of cyan at the bottom.
  eyeBand(24, 66, 40, 21, (x, v) => {
    const h = 24 * sqrt(max(0, 1 - ((x - 45) / 21) ** 2)),
      y = lerp(max(305 - h, lash(x)), min(305 + h, bottom(x)), v);
    const r = Math.hypot((x - 45) / 21, (y - 305) / 24);
    let color = tint(0x151136, 0x125bd4, (y - 293) / 22);
    color = tint(color, 0x55efff, (y - 312) / 14);
    color = tint(color, 0x151039, (r - 0.82) * 13);
    return [y, 2.25 + 0.7 * (1 - r), color];
  });
  patch(s * 45, 306, 6.8, 10, 3.4, 0x121138, motion);
  patch(s * 45, 307, 4.5, 6, 3.7, 0x203784, motion);
  patch(s * 45 - 6, 300, 3.2, 3.6, 4.3, white, motion);
  patch(s * 45 + 9, 318, 2, 1.7, 4.1, 0xc9fdff, motion);
  for (let i = 0; i < 4; i++) patch(s * 45 - 9 + 5 * i, 322 - abs(i - 1.5), 0.9, 0.8, 4.2, 0x9ff7ff, motion, 0, 10);
  eyeBand(15, 81, 40, 4, (x, v, t) => {
    const w = pow(max(0, sin(PI * t)), 0.52),
      wing = clamp((x - 72) / 9);
    const f = (v - 0.45) * 9 * w + wing * 4;
    return [lash(x) + f + wing * 3, 5, tint(eyeInk, 0x150f24, v), f * 0.64];
  });
  eyeBand(67, 79, 16, 2, (x, v, t) => [lash(x) + 2 + 13 * t + 6 * v * sin(PI * t), 4.9, eyeInk, 2 * t]);
  eyeBand(33, 61, 24, 2, (x, v, t) => [bottom(x) + 1 + (v - 0.5) * 2.7 * sin(t * PI), 3.2, 0x4f2b3b]);
  patch(s * 57, 337, 11, 5.6, 1.2, (t) => tint(0xffaea4, 0xf6a69c, t), null, -s * 0.095);
  for (let k = -1; k <= 1; k++) patch(s * 57 + k * 4.4, 337 - k * s * 0.45, 0.8, 3, 1.7, 0xdc7271, null, -0.15, 16);
}
patch(0, 334, 1.3, 1, 0.6, 0xd58d83);
// A closed, gently curved mouth. The lip lines part to show the inside when speaking.
const lips = (u, v, width, up, down, smile) => {
  const x = width * (2 * u - 1),
    h = sin(u * PI) ** 0.65,
    base = 350 - smile * (2 * u - 1) ** 2,
    line = 0.3 + 0.6 * h;
  const top = base - up * h,
    bottom = base + down * h;
  const y =
    v === 0
      ? top - line
      : v === 1
        ? bottom + line
        : lerp(top + line, max(top + line, bottom - line), clamp((v - 0.125) / 0.75));
  return project(x, y, 1.2);
};
const mouths = {
  a: [10, 5, 11, 0],
  i: [13, 2, 3, 1],
  u: [5, 3, 5, 0],
  e: [12, 3, 6, 1],
  o: [7, 5, 9, 0],
  joy: [13, 1, 9, 4],
  angry: [9, 0, 0, -3],
  sorrow: [8, 0, 0, -2],
  fun: [13, 0, 0, 3.5]
};
grid(24, 8, (u, v) => {
  const p = lips(u, v, 10.5, 0, 0, 1.8);
  const edge = v < 0.2 || v > 0.8 || u < 0.03 || u > 0.97;
  const motion = Object.fromEntries(Object.entries(mouths).map(([key, shape]) => [key, sub(lips(u, v, ...shape), p)]));
  return [p, edge ? 0x6b3340 : tint(0x8c3a4c, 0xff929a, clamp((v - 0.4) * 3)), bind, motion];
});

group('Snow', 'head');
const hairLight = 0xf9faff,
  hairShade = 0xa6afcf;
function lock(points, axis = 0, dark = false, sk = bind, steps = 20) {
  grid(steps, 16, (t, v) => {
    const p = path(points, t),
      [x, y, z, w, d] = p;
    const tang = unit(sub(path(points, t + 0.003), path(points, t - 0.003)).slice(0, 3));
    const right = unit(cross(tang, [sin(axis), 0, cos(axis)])),
      out = cross(right, tang);
    const a = tau * v,
      side = cos(a),
      f = sin(a);
    const q = add([x, y, z], add(mul(right, w * side), mul(out, d * f)));
    let b = 0.05 + 0.24 * (1 - f) + 0.19 * side ** 2 + 0.28 * clamp((t - 0.67) * 3) + 0.12 * sin(8 * side + t);
    let c = dark ? tint(0x454970, 0x101834, b) : tint(hairLight, hairShade, b);
    if (!dark) {
      c = tint(c, white, 0.75 * exp(-(((y - 236 + 5 * side ** 2) / 7) ** 2)) * clamp(f * 3));
      c = tint(c, 0x86ceff, 0.48 * clamp((y - 437) / 107));
      c = tint(c, 0x63627f, clamp((abs(side) - 0.938) * 16) * 0.92);
    }
    return [q, c, typeof sk === 'function' ? sk(t) : sk];
  });
}
// Cap and layered back hair
lathe(
  [
    [138, 1, 1, -8],
    [148, 55, 54, -8],
    [175, 93, 94, -9],
    [207, 116, 110, -10],
    [251, 124, 115, -10],
    [300, 122, 103, -17],
    [335, 111, 73, -34],
    [350, 85, 52, -48],
    [357, 1, 1, -54]
  ],
  (t, a) => tint(0xf4f6ff, 0xadb7d6, 0.2 + 0.32 * t + 0.1 * cos(17 * a)),
  bind,
  28,
  56
);
for (let j = -5; j <= 5; j++) {
  const a = j * 0.307 + PI,
    s = sin(a),
    c = cos(a),
    h = 562 + 35 * cos(j * 0.63) + 14 * sin(j * 4);
  const pt = (r, y, w, d, k = 0) => [s * r + k, y, c * r - 17, w, d];
  lock(
    [
      pt(13, 159, 12, 6),
      pt(102, 198, 31, 17),
      pt(120, 293, 33, 15),
      pt(132, 393, 32, 19),
      pt(145, h - 61, 24, 13, 5 * sin(j)),
      pt(138, h, 0.2, 0.1, 15 * sin(j + 1))
    ],
    a
  );
}
for (const s of [-1, 1]) {
  const strand = (p, a = 0, dark = false) =>
    lock(
      p.map(([x, ...q]) => [x * s, ...q]),
      a * s,
      dark
    );
  strand(
    [
      [63, 200, 28, 23, 16],
      [86, 310, 48, 28, 20],
      [79, 380, 55, 19, 12],
      [62, 401, 70, 0.1, 0.1]
    ],
    0.45
  );
  strand(
    [
      [36, 154, 22, 19, 9],
      [103, 217, 39, 31, 14],
      [119, 305, 33, 29, 20],
      [123, 419, 42, 25, 15],
      [134, 472, 66, 16, 11],
      [161, 492, 82, 0.2, 0.1]
    ],
    0.75
  );
  strand(
    [
      [100, 212, 39, 14, 8],
      [114, 311, 55, 20, 9],
      [108, 418, 74, 20, 12],
      [86, 479, 103, 0.1, 0.1]
    ],
    0.68
  );
  strand(
    [
      [20, 149, 24, 10, 5],
      [86, 190, 53, 25, 15],
      [111, 253, 67, 23, 13],
      [127, 264, 75, 15, 9],
      [157, 268, 66, 0.1, 0.1]
    ],
    0.4
  );
  strand(
    [
      [29, 156, 47, 14, 9],
      [78, 200, 72, 28, 16],
      [99, 268, 75, 24, 12],
      [96, 330, 71, 19, 12],
      [91, 382, 72, 10, 6],
      [69, 401, 78, 0.15, 0.1]
    ],
    0.58
  );
  strand(
    [
      [41, 159, 43, 17, 7],
      [83, 208, 70, 23, 11],
      [88, 277, 84, 19, 11],
      [84, 324, 80, 12, 8],
      [s < 0 ? 55 : 51, s < 0 ? 371 : 357, 91, 0.1, 0.1]
    ],
    0.48
  );
  strand(
    [
      [48, 175, 65, 8, 5],
      [90, 231, 80, 12, 7],
      [105, 314, 74, 6, 6],
      [122, 343, 74, 0.1, 0.1]
    ],
    0.6
  );
}
// Side-swept, asymmetric fringe
lock(
  [
    [-17, 150, 19, 15, 7],
    [-63, 180, 62, 25, 17],
    [-78, 229, 88, 23, 14],
    [-84, 274, 88, 12, 9],
    [-70, 309, 86, 0.1, 0.1]
  ],
  -0.35
);
lock(
  [
    [1, 151, 33, 17, 9],
    [-36, 181, 79, 28, 14],
    [-59, 237, 97, 25, 14],
    [-62, 277, 91, 15, 11],
    [-45, 292, 102, 0.1, 0.1]
  ],
  -0.25
);
lock(
  [
    [6, 150, 39, 17, 11],
    [49, 171, 68, 26, 14],
    [71, 218, 89, 26, 13],
    [83, 271, 87, 17, 8],
    [80, 294, 86, 0.1, 0.1]
  ],
  0.4
);
lock(
  [
    [3, 151, 42, 13, 6],
    [30, 181, 86, 28, 13],
    [43, 230, 109, 26, 13],
    [53, 265, 106, 19, 9],
    [76, 295, 93, 0.1, 0.1]
  ],
  0.22
);
lock(
  [
    [-4, 152, 37, 17, 10],
    [15, 185, 90, 23, 10],
    [23, 234, 114, 24, 12],
    [14, 272, 119, 15, 10],
    [-6, 295, 119, 0.1, 0.1]
  ],
  0.15
);
lock(
  [
    [-6, 149, 38, 10, 7],
    [-29, 180, 87, 21, 11],
    [-40, 237, 108, 23, 10],
    [-37, 272, 111, 13, 8],
    [-21, 303, 111, 0.1, 0.1]
  ],
  -0.18
);
lock(
  [
    [-8, 148, 41, 9, 6],
    [-10, 179, 94, 22, 10],
    [-11, 221, 119, 26, 10],
    [-14, 268, 124, 18, 7],
    [-21, 297, 122, 0.1, 0.1]
  ],
  0.06
);
for (const s of [-1, 1]) {
  tube(
    [
      [s * 25, 246 - 3 * s, 132],
      [s * 39, 244 - 3 * s, 128],
      [s * 61, 247 - 3 * s, 117],
      [s * 74, 253 - 3 * s, 110]
    ],
    (t) => 1.55 * pow(sin(PI * t), 0.42),
    0x51485f
  );
}
// Round the crown above the fringe.
for (const p of mesh.p) p[1] -= 22 * clamp((256 - p[1]) / 111) ** 2;
// Soft, tapered ears, with a recessed shell and three tufts on the inner edge
for (const s of [-1, 1]) {
  const tip = s < 0 ? 102 : 97,
    high = s < 0 ? 6 : 0;
  const ear = (t, u, layer) => {
    const w = 56 * (1 - t) ** 0.68 + 0.1,
      x = lerp(73, tip, t) + 12 * sin(PI * t);
    const y = lerp(201, high, t) + u * 10 * (1 - t);
    const z = 1 + 6 * t + 36 * (1 - t) ** 0.67 * sqrt(max(0, 1 - u * u)) + u * 9 * (1 - t) + layer;
    return [s * (x + w * u), y, z];
  };
  grid(20, 32, (t, v) => {
    const a = tau * v,
      u = sin(a),
      f = cos(a),
      p = ear(t, u, 0);
    if (f < 0) p[2] += 72 * f * (1 - t) ** 0.67;
    let c = tint(0xfcfcff, 0xaab4d7, 0.18 + 0.32 * (1 - f) + 0.19 * u);
    if (abs(u) > 0.988) c = 0x8288a3;
    return [p, c];
  });
  grid(18, 14, (t, v) => {
    const x = (v * 2 - 1) * 0.63,
      p = ear(0.13 + 0.66 * t, x, 1.2);
    return [p, tint(0xffe7dd, 0xe2a6b4, t * 0.65 + 0.35 * abs(x))];
  });
  for (let i = 0; i < 3; i++) {
    const root = ear(0.25 + 0.105 * i, -0.39, 4),
      end = ear(0.34 + 0.13 * i, 0.34 - i * 0.075, 6);
    lock(
      [
        [...root, 12, 6],
        [...add(mix(root, end, 0.5), [0, 0, 4]), 10 - i, 4],
        [...end, 0.1, 0.1]
      ],
      0,
      false,
      bind,
      12
    );
  }
}
function clip(s) {
  const a = s < 0 ? -0.17 : -0.38,
    cs = cos(a),
    sn = sin(a);
  const frame = (x, y, z = 0) => {
    const X = x * cs - y * sn,
      Y = y * cs + x * sn;
    return [s * 78 + X, s < 0 ? 216 + Y : 196 + Y, 107 - s * 0.55 * X + 0.28 * Y + z];
  };
  const square = (size, z, c) => {
    const f = (x) => Math.sign(x) * abs(x) ** 0.32;
    grid(4, 32, (u, v) => [
      frame(size * u * f(cos(v * tau)), size * u * f(sin(v * tau)), z + 1.5 * (1 - u * u)),
      typeof c === 'function' ? c(v, u) : c
    ]);
  };
  const corner = (x) => Math.sign(x) * abs(x) ** 0.32;
  grid(3, 32, (u, v) => [
    frame((20 - u * 4) * corner(cos(v * tau)), (20 - u * 4) * corner(sin(v * tau)), -2 - u * 21),
    tint(0x475072, navy, u)
  ]);
  square(20, -2, 0x202946);
  square(18.6, -0.9, 0xf2fbff);
  const stripe = (points, w, c) =>
    tube(
      points.map(([x, y]) => frame(x, y, 3.6)),
      w,
      c
    );
  if (s < 0) {
    grid(9, 4, (t, u) => {
      const y = t * 32 - 16;
      return [
        frame(lerp(-17 + abs(y) ** 6 / 4200000, y < 3 ? -2 - y * 0.18 : 3 + y * 0.12, u), y, 1.2),
        tint(0x58bbff, 0x2876ed, t)
      ];
    });
    stripe(
      [
        [1, -17],
        [-2, -5],
        [-2, 3],
        [3, 3],
        [5, 17]
      ],
      1,
      ink
    );
    for (const x of [-9, 9])
      stripe(
        [
          [x, -7],
          [x, -2]
        ],
        1.25,
        ink
      );
    stripe(
      [
        [-11, 6],
        [-6, 9],
        [1, 10],
        [7, 9],
        [12, 6]
      ],
      1.15,
      ink
    );
  } else {
    for (const x of [-1, 1])
      for (const y of [-1, 1])
        grid(3, 3, (u, v) => [
          frame(x * (1.2 + 14.5 * u), y * (1.2 + 14.5 * v), 1.6),
          tint(0x59caff, 0x1964d6, 0.48 + 0.29 * y + 0.18 * v)
        ]);
  }
}
clip(-1);
clip(1);

group('Jacket', 'chest');
const bodyWeight = ([, y]) =>
  y < 467
    ? blend('upperChest', 'chest', (y - 427) / 40)
    : y < 540
      ? blend('chest', 'spine', (y - 467) / 73)
      : blend('spine', 'hips', (y - 540) / 43);
lathe(
  [
    [348, 17, 16],
    [364, 20, 18],
    [392, 24, 22],
    [403, 51, 34],
    [420, 55, 41]
  ],
  (t, a) => tint(skin, 0xe09692, 0.45 * (1 - t) + 0.2 * (1 - cos(a))),
  (p) => blend('head', 'upperChest', (p[1] - 360) / 40),
  12
);
// Zip hoodie with an indigo lining. Panel seams follow the body at the waist.
const cobalt = 0x2a63ce,
  snow = 0xf4faff;
const jacket = [
  [393, 53, 34],
  [407, 86, 54],
  [441, 103, 64],
  [475, 102, 63],
  [520, 104, 66],
  [566, 115, 75],
  [597, 116, 76],
  [606, 107, 72]
];
lathe(
  jacket,
  (t, a, p) => {
    const stripe = abs(sin(a)),
      side = clamp((stripe - 0.76) * 20);
    const fold = sin(13 * a + 4 * t) * 0.065 + exp(-(((t - 0.84) / 0.1) ** 2)) * 0.16;
    return tint(
      tint(snow, 0xa7c2e6, 0.1 + 0.22 * (1 - cos(a)) + fold),
      tint(cobalt, 0x1b428f, 0.26 + 0.19 * (1 - cos(a)) + fold),
      side
    );
  },
  bodyWeight,
  28,
  72,
  (t, a) => 2.5 * t * sin(13 * a + t * 5)
);
lathe(
  [
    [600, 117, 78],
    [604, 116, 80],
    [620, 114, 78],
    [623, 112, 76]
  ],
  (t, a) => (t < 0.12 || t > 0.9 ? navy : tint(0x3a75e6, 0x233974, 0.15 + 0.22 * (1 - cos(a)) + 0.08 * cos(53 * a))),
  'hips',
  9,
  64
);
lathe(
  [
    [408, 64, 45, -29],
    [393, 103, 45, -47],
    [419, 121, 57, -51],
    [468, 96, 49, -59],
    [497, 37, 35, -57],
    [499, 0, 0, -57]
  ],
  soft(cobalt, 0x17285b),
  bodyWeight,
  20
);
lathe(
  [
    [403, 54, 32],
    [383, 55, 39],
    [385, 69, 48],
    [400, 71, 50],
    [425, 38, 59]
  ],
  (t, a) => (t < 0.29 ? navy : t < 0.4 ? sky : tint(0x357be4, 0x243584, 0.05 + 0.33 * (1 - cos(a)) + 0.28 * t)),
  bodyWeight,
  22,
  64
);
const zip = [
  [0, 383, 41],
  [0, 398, 52],
  [0, 419, 60],
  [0, 446, 66],
  [0, 481, 65],
  [0, 522, 70],
  [0, 564, 80],
  [0, 595, 84],
  [0, 621, 81]
];
const fastener = (t) => bodyWeight(path(zip, t));
tube(zip, 3.8, navy, fastener, 42);
tube(
  zip.map(([x, y, z]) => [x, y, z + 3]),
  1.4,
  0x9eeeff,
  fastener,
  42
);
// Hollow rectangular zipper tab
tube(
  [
    [-5, 415, 66],
    [-5, 408, 63],
    [0, 405, 62],
    [5, 408, 63],
    [5, 418, 68],
    [5, 426, 70],
    [0, 429, 71],
    [-5, 426, 70],
    [-5, 415, 66]
  ],
  2.1,
  sky,
  'upperChest'
);
for (const s of [-1, 1]) {
  const cord = [
    [s * 43, 404, 42],
    [s * 39, 420, 56],
    [s * 34, 448, 64],
    [s * 36, 469, 64]
  ];
  oval(cord[0], [6, 6, 4], navy, 'upperChest');
  tube(cord, 2.7, 0x345595, (t) => bodyWeight(path(cord, t)));
  tube(
    [
      [s * 36, 467, 64],
      [s * 36, 481, 65]
    ],
    3.4,
    sky,
    'chest'
  );
  // Curved patch pockets and diagonal piping
  grid(12, 16, (u, v) => {
    const y = 526 + 70 * u,
      x = s * lerp(9, 51 + 39 * sin(u * PI * 0.58), v);
    return [
      [x, y, lerp(73, 85, u) - 0.0031 * x * x],
      v > 0.92 ? cobalt : tint(0xe7f3ff, 0xb3c9eb, 0.28 * v + 0.32 * u),
      bodyWeight([0, y])
    ];
  });
  tube(
    [
      [s * 51, 526, 66],
      [s * 66, 541, 63],
      [s * 79, 559, 60],
      [s * 87, 577, 59]
    ],
    3.7,
    navy,
    (t) => bodyWeight([0, 526 + t * 51])
  );
}
// A small pixel cursor stitched to the chest
for (const [i, row] of ['100000', '110000', '111000', '111100', '111110', '111000', '101100', '000100'].entries())
  for (const [j, pixel] of [...row].entries()) {
    if (pixel === '1')
      grid(1, 1, (u, v) => {
        const x = 54 + (j + u) * 3.6,
          y = 458 + (i + v) * 3.6;
        return [[x, y, 69 - 0.0036 * x * x], i > 5 ? blue : navy, bodyWeight([x, y])];
      });
  }
group('Pleats', 'hips');
const crease = (t, a) => (2 + 4 * t) * cos(a * 16);
lathe(
  [
    [584, 91, 59],
    [620, 106, 69],
    [667, 132, 85],
    [700, 144, 91]
  ],
  (t, a, p, f) => (t > 0.92 ? sky : tint(0x152345, 0x445d93, 0.35 + 0.05 * f + 0.14 * cos(a))),
  bind,
  23,
  96,
  crease
);
lathe(
  [
    [698, 144, 92],
    [706, 146, 93],
    [709, 140, 92],
    [709, 0, 0]
  ],
  0x131937,
  bind,
  6,
  96,
  (t, a) => crease(1, a) * (1 - t)
);
group('Sleeves', 'chest');
for (const s of [-1, 1]) {
  const k = s > 0 ? 'left' : 'right',
    upper = k + 'UpperArm',
    lower = k + 'LowerArm',
    hand = k + 'Hand';
  const arm = (x) => (x < 280 ? blend(upper, lower, (x - 177) / 70) : blend(lower, hand, (x - 329) / 22));
  const sleeve = [
    [54, 23],
    [68, 38],
    [95, 45],
    [146, 42],
    [204, 45],
    [273, 48],
    [307, 42],
    [318, 34],
    [338, 33]
  ];
  grid(36, 36, (t, v) => {
    const [x, r] = path(sleeve, t),
      a = tau * v;
    const wave = cos(7 * a + 1.6 * sin(5 * t)),
      w = r + 3 * t * wave;
    const p = [s * x, 420 + w * sin(a), w * cos(a)];
    const c =
      x > 331
        ? navy
        : x > 316
          ? blue
          : x > 305
            ? sky
            : x < 131 || sin(a) < -0.76
              ? tint(0x3879ee, 0x0c328a, 0.15 + 0.31 * (1 - cos(a)) + 0.1 * wave)
              : x < 140
                ? sky
                : tint(white, 0xa1b9db, 0.12 + 0.26 * (1 - cos(a)) + 0.14 * t * wave + 0.1 * sin(t * 18 + a * 4));
    return [p, c, arm(x)];
  });
  grid(4, 56, (u, v) => [
    [s * (337 + u), 420 + 33 * u * sin(tau * v), 33 * u * cos(tau * v)],
    tint(0x10132b, 0x273663, u),
    lower
  ]);
  oval([s * 353, 420, 0], [24, 12, 21], skin, hand);
  for (const [i, f] of ['Thumb', 'Index', 'Middle', 'Ring', 'Little'].entries()) {
    const z = 25 - i * 10,
      base = k + f;
    const points =
      i === 0
        ? [
            [346, 420, 10],
            [357, 420, 23],
            [369, 422, 30]
          ]
        : [
            [364, 420, z],
            [380, 420 + z * 0.26, z],
            [396 - abs(i - 2) * 3, 422 + z * 0.58, z * 0.97]
          ];
    tube(
      points.map(([x, y, z]) => [s * x, y, z]),
      (t) => 5.7 - t * 1.7,
      skin,
      (t) =>
        t < 0.5
          ? blend(base + 'Proximal', base + 'Intermediate', t * 2)
          : blend(base + 'Intermediate', base + 'Distal', t * 2 - 1),
      9
    );
    let [x, y, Z] = points[2];
    oval([s * x, y, Z], [4.2, 4.2, 4.2], skin, base + 'Distal', 10);
  }
}
group('Trainers', 'hips');
for (const s of [-1, 1]) {
  const k = s > 0 ? 'left' : 'right',
    thigh = k + 'UpperLeg',
    shin = k + 'LowerLeg',
    foot = k + 'Foot';
  const leg = (p) => (p[1] < 850 ? blend(thigh, shin, (p[1] - 755) / 50) : blend(shin, foot, (p[1] - 920) / 40));
  const at = (profile) => profile.map(([y, w, d, z = 0]) => [y, w, d, z, s * 43]);
  lathe(
    at([
      [586, 40, 38],
      [629, 43, 41],
      [690, 37, 36],
      [765, 26, 29, 5],
      [787, 25, 25, 4],
      [836, 28, 26],
      [916, 19, 20],
      [945, 19, 21]
    ]),
    soft(0x353448, 0x141424),
    leg
  );
  lathe(
    at([
      [853, 28, 28],
      [863, 29, 29],
      [890, 25, 25],
      [915, 25, 27],
      [939, 25, 26]
    ]),
    (t, a) => (t < 0.11 ? blue : t > 0.15 && t < 0.23 ? sky : soft(snow, ice)(t, a)),
    leg,
    18
  );
  lathe(
    at([
      [914, 30, 30],
      [926, 33, 35],
      [943, 32, 34],
      [958, 37, 46, 9],
      [970, 40, 64, 25],
      [990, 41, 65, 26]
    ]),
    (t, a) => (t < 0.12 ? navy : t < 0.23 ? sky : t > 0.77 ? soft(snow, ice)(t, a) : soft(cobalt, navy)(t, a)),
    leg,
    24
  );
  lathe(
    at([
      [980, 41, 66, 26],
      [985, 42, 68, 26],
      [995, 41, 67, 26],
      [1000, 36, 63, 26],
      [1000, 0, 0, 26]
    ]),
    (t) => (t < 0.12 ? navy : t < 0.49 ? white : 0x2650b0),
    foot,
    12
  );
  for (const h of [932, 941, 950]) {
    const z = 38 + (h - 932) * 0.64;
    tube(
      [
        [s * 43 - 20, h, z - 9],
        [s * 43, h + 3, z + 2],
        [s * 43 + 20, h, z - 9]
      ],
      2.4,
      white,
      foot
    );
  }
}

// Encode an independent VRM 0.x file. The scene is Y-up, facing -Z.
const toWorld = ([x, y, z]) => [-0.00146 * x, 0.00146 * max(0, 1000 - y), -0.00146 * z];
const vector = ([x, y, z]) => [-0.00146 * x, -0.00146 * y, -0.00146 * z];
const material = {
  name: 'Porcelain',
  doubleSided: true,
  pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 },
  extensions: { KHR_materials_unlit: {} }
};
const nodes = bones.map(({ name, parent, pos }) => ({
  name,
  translation: parent ? vector(sub(pos, bones[ids[parent]].pos)) : toWorld(pos),
  children: bones.flatMap((b, i) => (b.parent === name ? [i] : []))
}));
for (const n of nodes) if (!n.children.length) delete n.children;
const avatar = {
  exporterVersion: 'clubroom',
  specVersion: '0.0',
  meta: { title: 'Snowdrop', author: 'clubroom', version: '1.2', allowedUserName: 'Everyone', licenseName: 'Other' },
  humanoid: {
    humanBones: bones.map(({ name }, node) => ({ bone: name, node, useDefaultValues: true })),
    hasTranslationDoF: false
  },
  firstPerson: {
    firstPersonBone: ids.head,
    firstPersonBoneOffset: { x: 0, y: 0.059, z: -0.1 },
    lookAtTypeName: 'Bone',
    meshAnnotations: []
  },
  blendShapeMaster: { blendShapeGroups: [] },
  secondaryAnimation: { boneGroups: [], colliderGroups: [] },
  materialProperties: [
    {
      name: material.name,
      shader: 'VRM_USE_GLTFSHADER',
      renderQueue: -1,
      floatProperties: {},
      vectorProperties: {},
      textureProperties: {},
      keywordMap: {},
      tagMap: {}
    }
  ]
};
for (const dir of ['HorizontalInner', 'HorizontalOuter', 'VerticalDown', 'VerticalUp']) {
  avatar.firstPerson['lookAt' + dir] = { curve: [0, 0, 0, 1, 1, 1, 1, 0], xRange: 90, yRange: 10 };
}
const doc = {
  asset: { version: '2.0', generator: 'clubroom / Snowdrop' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes,
  meshes: [],
  materials: [material],
  bufferViews: [],
  accessors: [],
  skins: [],
  extensionsUsed: ['KHR_materials_unlit', 'VRM'],
  extensions: { VRM: avatar }
};
const chunks = [];
let bytes = 0;
function buffer(data, dim, target, bounds = false) {
  const type = { 1: 'SCALAR', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4' }[dim],
    componentType = data instanceof Float32Array ? 5126 : data instanceof Uint16Array ? 5123 : 5121;
  const acc = { componentType, count: data.length / dim, type, bufferView: doc.bufferViews.length };

  if (bounds) {
    acc.min = Array(dim).fill(Infinity);
    acc.max = Array(dim).fill(-Infinity);
    for (const [i, f] of data.entries()) {
      acc.min[i % dim] = min(acc.min[i % dim], f);
      acc.max[i % dim] = max(acc.max[i % dim], f);
    }
  }
  doc.bufferViews.push({ buffer: 0, byteOffset: bytes, byteLength: data.byteLength, target });
  const pad = -data.byteLength & 3;
  chunks.push(Buffer.from(data.buffer), Buffer.alloc(pad));
  bytes += data.byteLength + pad;
  return doc.accessors.push(acc) - 1;
}
const inverseBindMatrices = buffer(
  new Float32Array(bones.flatMap(({ pos }) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...mul(toWorld(pos), -1), 1])),
  16
);
doc.skins.push({ joints: bones.map((_, i) => i), skeleton: 0, inverseBindMatrices });
const expressions = ['blink', 'blinkLeft', 'blinkRight', 'a', 'i', 'u', 'e', 'o', 'joy', 'angry', 'sorrow', 'fun'];
const linear = (value) => (value <= 10.31475 ? value / 3294.6 : ((value / 255 + 0.055) / 1.055) ** 2.4);
for (const [index, { name, p, c, skin, i, morph }] of meshes.entries()) {
  const joints = [],
    weights = [];
  for (const link of skin) {
    const [a, b, w] = typeof link === 'string' ? [link, link, 0] : link;
    if (ids[a] == null || ids[b] == null || !Number.isFinite(w)) throw Error('Unknown joint ' + link);
    joints.push(ids[a], ids[b], 0, 0);
    weights.push(1 - w, w, 0, 0);
  }
  const positions = p.map(toWorld),
    normals = p.map(() => [0, 0, 0]);
  for (let j = 0; j < i.length; j += 3) {
    const [a, b, d] = i.slice(j, j + 3);
    const fn = cross(sub(positions[b], positions[a]), sub(positions[d], positions[a]));
    for (const k of [a, b, d]) normals[k] = add(normals[k], fn);
  }
  const attr = (values, mm = false) => buffer(new Float32Array(values.flat()), 3, 34962, mm);
  const prim = {
    mode: 4,
    material: 0,
    indices: buffer(new Uint16Array(i), 1, 34963),
    attributes: {
      POSITION: attr(positions, true),
      NORMAL: attr(normals.map((n) => (Math.hypot(...n) < 1e-14 ? [0, 1, 0] : unit(n)))),
      COLOR_0: attr(c.map((color) => color.map(linear))),
      JOINTS_0: buffer(new Uint8Array(joints), 4, 34962),
      WEIGHTS_0: buffer(new Float32Array(weights), 4, 34962)
    }
  };
  const output = { name, primitives: [prim] };
  if (morph.some(Boolean)) {
    prim.targets = expressions.map((key, idx) => {
      avatar.blendShapeMaster.blendShapeGroups.push({
        name: key,
        presetName: key.toLowerCase(),
        binds: [{ mesh: index, index: idx, weight: 100 }],
        materialValues: [],
        isBinary: false
      });
      return {
        POSITION: attr(
          morph.map((m) => (m?.[key] ? vector(m[key]) : [0, 0, 0])),
          true
        )
      };
    });
    output.extras = { targetNames: expressions };
    output.weights = expressions.map(() => 0);
  }
  doc.meshes.push(output);
  doc.scenes[0].nodes.push(nodes.length);
  nodes.push({ name, mesh: index, skin: 0 });
  avatar.firstPerson.meshAnnotations.push({
    mesh: index,
    firstPersonFlag: ['Face', 'Expression', 'Snow'].includes(name) ? 'ThirdPersonOnly' : 'Both'
  });
}
doc.buffers = [{ byteLength: bytes }];
const json = Buffer.from(JSON.stringify(doc));
const padded = Buffer.concat([json, Buffer.alloc(-json.length & 3, 32)]);
const header = Buffer.alloc(20),
  payload = Buffer.alloc(8);
header.write('glTF');
header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + padded.length + bytes, 8);
header.writeUInt32LE(padded.length, 12);
header.write('JSON', 16);
payload.writeUInt32LE(bytes);
payload.write('BIN', 4);
const file = Buffer.concat([header, padded, payload, ...chunks]);
writeFileSync(process.argv[2] || 'snowdrop.vrm', file);
console.log(
  'Snowdrop',
  bones.length,
  'bones',
  meshes.reduce((n, m) => n + m.i.length / 3, 0),
  'triangles',
  file.length,
  'bytes'
);
