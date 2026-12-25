/**
 * Clean-room 3D-ellipsoid + 2D Signed Distance Field (SDF) + Marching Squares
 * procedural pet renderer (MIT License).
 *
 * Pipeline per frame:
 *  1. Solve 3D skeleton (spine, neck, head axes, 2-bone IK limbs, ears, tail).
 *  2. Project 3D joints via 22-degree orthographic elevation to 2D capsules.
 *  3. Accumulate analytic 2D tapered-capsule & ellipse SDFs with polynomial
 *     smooth-min onto a compact Float32Array grid.
 *  4. Run Marching Squares at d = +outline (white sticker halo) and d = 0 (fur).
 *  5. Paint clipped markings, 2.5D depth-aware inner rim lines, spherical eyes,
 *     muzzle/mouth, and hand-drawn boiling comic FX (MEOW!, spinner, Zzz, stars).
 */
(function (root) {
  "use strict";

  const DEG = Math.PI / 180;
  const TAU = Math.PI * 2;
  const ELEV = 22 * DEG;
  const SIN_EL = Math.sin(ELEV);
  const COS_EL = Math.cos(ELEV);

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const mix = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  const V3 = (x, y, z) => ({ x, y, z });
  const add3 = (a, b, s = 1) => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
  const sub3 = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
  const lerp3 = (a, b, t) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), z: mix(a.z, b.z, t) });
  const bez3 = (a, b, c, t) => {
    const u = 1 - t;
    return {
      x: u * u * a.x + 2 * u * t * b.x + t * t * c.x,
      y: u * u * a.y + 2 * u * t * b.y + t * t * c.y,
      z: u * u * a.z + 2 * u * t * b.z + t * t * c.z,
    };
  };
  const len3 = (v) => Math.hypot(v.x, v.y, v.z);
  const norm3 = (v, fb = V3(0, 0, 1)) => {
    const l = len3(v);
    return l > 1e-6 ? V3(v.x / l, v.y / l, v.z / l) : fb;
  };
  const cross3 = (a, b) => V3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);

  // Project 3D world point -> 2D screen point + depth (higher depth = closer to camera)
  function project(p) {
    return {
      x: p.x,
      y: p.z * SIN_EL - p.y * COS_EL,
      depth: p.z * COS_EL + p.y * SIN_EL,
    };
  }

  // --- Unified 3D Pose Schema ---
  function makeRestPose() {
    return {
      root: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, pivotY: 20, squash: 1 },
      pelvis: { x: 0, y: 26, z: -15, roll: 0 },
      chest: { x: 0, y: 28, z: 13, roll: 0 },
      head: { x: 0, y: 50, z: 22, yaw: 0, pitch: 0, roll: 0 },
      earL: { pitch: 0, splay: 0 },
      earR: { pitch: 0, splay: 0 },
      legFL: { x: 9.5, y: 0, z: 16, curl: 0 },
      legFR: { x: -9.5, y: 0, z: 16, curl: 0 },
      legBL: { x: 10.0, y: 0, z: -16, curl: 0 },
      legBR: { x: -10.0, y: 0, z: -16, curl: 0 },
      tail: { lift: 42 * DEG, side: 0, curlUp: 45 * DEG, curlSide: 0, wave: 0, phase: 0 },
      eyes: { open: 1, lookX: 0, lookY: 0, happy: 0, dizzy: 0, phase: 0 },
      mouth: { open: 0 },
      spinner: { alpha: 0, phase: 0 },
      shadow: { alpha: 1, scale: 1 },
      fx: { zzz: 0, hearts: 0, stars: 0, meow: 0, purr: 0, boil: 0, phase: 0 },
    };
  }

  const ANGLE_KEYS = new Set(["root.yaw", "root.pitch", "root.roll", "head.yaw", "tail.phase"]);

  function clonePose(p) {
    const out = {};
    for (const k in p) out[k] = Object.assign({}, p[k]);
    return out;
  }

  function mergePose(base, patch) {
    const out = clonePose(base);
    if (!patch) return out;
    for (const k in patch) {
      if (out[k]) Object.assign(out[k], patch[k]);
    }
    return out;
  }

  function lerpPose(a, b, t) {
    const out = {};
    for (const k in a) {
      const o = (out[k] = {});
      for (const f in a[k]) {
        const va = a[k][f];
        const vb = b[k][f];
        o[f] = ANGLE_KEYS.has(k + "." + f) ? va + wrapAngle(vb - va) * t : va + (vb - va) * t;
      }
    }
    return out;
  }

  // --- 3D Root Transform & Skeleton Solver ---
  function makeRootXform(r) {
    const sq = clamp(r.squash == null ? 1 : r.squash, 0.5, 1.8);
    const kx = 1 / Math.sqrt(sq);
    const piv = r.pivotY || 0;
    const cy = Math.cos(r.yaw), sy = Math.sin(r.yaw);
    const cp = Math.cos(r.pitch), sp = Math.sin(r.pitch);
    const cr = Math.cos(r.roll), sr = Math.sin(r.roll);

    const rot = (x, y, z) => {
      const rx = x * cr - y * sr;
      const ry = x * sr + y * cr;
      const py = ry * cp - z * sp;
      const pz = ry * sp + z * cp;
      return V3(rx * cy + pz * sy, py, -rx * sy + pz * cy);
    };

    return {
      dir: (v) => rot(v.x, v.y, v.z),
      pt: (v) => {
        const t = rot(v.x * kx, v.y * sq - piv, v.z * kx);
        return V3(t.x + r.x, t.y + piv + r.y, t.z + r.z);
      },
    };
  }

  function rotLocal(v, yaw, pitch, roll) {
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const x1 = v.x * cr - v.y * sr;
    const y1 = v.x * sr + v.y * cr;
    const y2 = y1 * cp - v.z * sp;
    const z2 = y1 * sp + v.z * cp;
    return V3(x1 * cy + z2 * sy, y2, -x1 * sy + z2 * cy);
  }

  function solveSkeleton(pose, sp) {
    const xf = makeRootXform(pose.root);
    const ls = sp.body.lenScale;

    const pelvisL = V3(pose.pelvis.x, pose.pelvis.y, pose.pelvis.z * ls);
    const chestL = V3(pose.chest.x, pose.chest.y, pose.chest.z * ls);
    const headL = V3(pose.head.x, pose.head.y, pose.head.z * ls);

    const pelvis = xf.pt(pelvisL);
    const chest = xf.pt(chestL);
    const mid = xf.pt(V3((pelvisL.x + chestL.x) * 0.5, (pelvisL.y + chestL.y) * 0.5 + 1.5, (pelvisL.z + chestL.z) * 0.5));
    const head = xf.pt(headL);

    // Local 3D axes of the head in world space
    const hx = norm3(xf.dir(rotLocal(V3(1, 0, 0), pose.head.yaw, pose.head.pitch, pose.head.roll)));
    const hy = norm3(xf.dir(rotLocal(V3(0, 1, 0), pose.head.yaw, pose.head.pitch, pose.head.roll)));
    const hz = norm3(xf.dir(rotLocal(V3(0, 0, 1), pose.head.yaw, pose.head.pitch, pose.head.roll)));
    const hp = (x, y, z) => V3(
      head.x + hx.x * x + hy.x * y + hz.x * z,
      head.y + hx.y * x + hy.y * y + hz.y * z,
      head.z + hx.z * x + hy.z * y + hz.z * z
    );

    // Solve 4 two-segment legs
    const legs = {};
    const legDefs = [
      ["legFL", true, 1],
      ["legFR", true, -1],
      ["legBL", false, 1],
      ["legBR", false, -1],
    ];
    for (const [name, front, side] of legDefs) {
      const lp = pose[name];
      const anchorL = front
        ? V3(chestL.x + side * (sp.body.chestR * 0.52), chestL.y - 6, chestL.z + 2)
        : V3(pelvisL.x + side * (sp.body.pelvisR * 0.54), pelvisL.y - 5, pelvisL.z - 2);
      const pawL = V3(lp.x, lp.y + sp.body.pawR * 0.85, lp.z * ls);
      const hip = xf.pt(anchorL);
      const paw = xf.pt(pawL);
      const bendDir = xf.dir(V3(side * 1.2, 2.5, front ? -4.5 : 4.5));
      const midPt = lerp3(hip, paw, 0.5);
      const knee = add3(midPt, bendDir, 0.45 + lp.curl * 0.55);
      legs[name] = { hip, knee, paw, front, side };
    }

    // Solve articulated 8-segment tail
    const tailPts = [];
    const N = 8;
    const tSeg = sp.body.tailLen / N;
    const tBase = xf.pt(V3(pelvisL.x, pelvisL.y + 3, pelvisL.z - sp.body.pelvisR * 0.72));
    tailPts.push(tBase);
    let cur = tBase;
    for (let i = 1; i <= N; i++) {
      const u = i / N;
      const lift = pose.tail.lift + pose.tail.curlUp * u * u;
      let sideAng = pose.tail.side + pose.tail.curlSide * u + Math.sin(pose.tail.phase - u * 4.2) * pose.tail.wave;
      let pitch = lift;
      if (sp.body.tailStyle === "curled") {
        pitch = 68 * DEG + u * 135 * DEG;
        sideAng += u * 35 * DEG;
      } else if (sp.body.tailStyle === "wag") {
        pitch = 48 * DEG + u * 28 * DEG;
      }
      const dirLocal = V3(
        Math.sin(sideAng) * Math.cos(pitch),
        Math.sin(pitch),
        -Math.cos(sideAng) * Math.cos(pitch)
      );
      const dirWorld = xf.dir(dirLocal);
      cur = add3(cur, dirWorld, tSeg);
      if (cur.y < 3) cur = V3(cur.x, 3, cur.z);
      tailPts.push(cur);
    }

    // Solve 3D ears
    const ears = [
      { side: 1, ctrl: pose.earL },
      { side: -1, ctrl: pose.earR },
    ].map(({ side, ctrl }) => {
      const hr = sp.body.head;
      const style = sp.body.earStyle;
      const base = hp(side * hr[0] * 0.62, hr[1] * 0.62, -1.5);
      let tip;
      if (style === "floppy") {
        const flap = ctrl.splay * 0.65;
        tip = hp(
          side * (hr[0] * 0.88 + 4 + flap * 6),
          hr[1] * 0.62 - sp.body.earLen + Math.abs(ctrl.pitch) * 4,
          1.5 + ctrl.pitch * 3
        );
      } else if (style === "folded") {
        tip = hp(
          side * (hr[0] * 0.86 + 3),
          hr[1] * 0.12 - ctrl.pitch * 2,
          5.0
        );
      } else if (style === "round") {
        tip = hp(
          side * (hr[0] * 0.72 + ctrl.splay * 2),
          hr[1] * 0.96 - ctrl.pitch * 2,
          -1.5
        );
      } else {
        // pointed (cat) or tall (rabbit)
        const splay = side * (0.28 + ctrl.splay);
        const leanBack = -0.18 - ctrl.pitch;
        tip = hp(
          side * hr[0] * 0.62 + splay * sp.body.earLen,
          hr[1] * 0.62 + Math.cos(ctrl.pitch) * sp.body.earLen,
          -1.5 + leanBack * sp.body.earLen
        );
      }
      return { side, base, tip, style };
    });

    return { pelvis, mid, chest, head, hx, hy, hz, hp, legs, tailPts, ears, xf };
  }

  // --- Reusable 2D SDF Grid & Marching Squares Engine ---
  let gridCap = 0;
  let sdfGrid = null;
  let rimGrid = null;
  let depthGrid = null;
  let partGrid = null;

  function ensureGrid(n) {
    if (n <= gridCap) return;
    gridCap = Math.ceil(n * 1.35);
    sdfGrid = new Float32Array(gridCap);
    rimGrid = new Float32Array(gridCap);
    depthGrid = new Float32Array(gridCap);
    partGrid = new Int8Array(gridCap);
  }

  // Polynomial smooth minimum for plush organic silhouette blending
  function smin(a, b, k) {
    if (k <= 0) return a < b ? a : b;
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  }

  // Analytic 2D tapered capsule signed distance
  function sdTaperedCapsule(px, py, ax, ay, bx, by, ra, rb) {
    const pax = px - ax, pay = py - ay;
    const bax = bx - ax, bay = by - ay;
    const lenSq = bax * bax + bay * bay;
    const h = lenSq > 1e-6 ? clamp((pax * bax + pay * bay) / lenSq, 0, 1) : 0;
    const dx = pax - bax * h;
    const dy = pay - bay * h;
    return Math.hypot(dx, dy) - (ra + (rb - ra) * h);
  }

  // Fast oriented ellipse signed distance approximation
  function sdEllipse(px, py, cx, cy, rx, ry, cosA, sinA) {
    const dx = px - cx, dy = py - cy;
    const lx = dx * cosA + dy * sinA;
    const ly = -dx * sinA + dy * cosA;
    const nx = lx / rx, ny = ly / ry;
    const k0 = Math.hypot(nx, ny);
    if (k0 < 1e-6) return -Math.min(rx, ry);
    const k1 = Math.hypot(lx / (rx * rx), ly / (ry * ry));
    return (k0 * (k0 - 1)) / k1;
  }

  // Build primitive list from solved 3D skeleton
  function collectPrimitives(skel, sp) {
    const prims = []; // { kind, partId, ax, ay, bx, by, ra, rb, depth, k }
    const b = sp.body;

    // 1. Spine + neck (part 0)
    const spineSteps = 4;
    let prev = project(skel.pelvis);
    let prevR = b.pelvisR;
    for (let i = 1; i <= spineSteps; i++) {
      const t = i / spineSteps;
      const pt = project(bez3(skel.pelvis, skel.mid, skel.chest, t));
      const r = (1 - t) * (1 - t) * b.pelvisR + 2 * t * (1 - t) * b.midR + t * t * b.chestR;
      prims.push({ kind: "cap", part: 0, ax: prev.x, ay: prev.y, bx: pt.x, by: pt.y, ra: prevR, rb: r, depth: (prev.depth + pt.depth) * 0.5, k: 4.5 });
      prev = pt;
      prevR = r;
    }
    const pHead = project(skel.head);
    prims.push({ kind: "cap", part: 0, ax: prev.x, ay: prev.y, bx: pHead.x, by: pHead.y, ra: b.chestR * 0.88, rb: b.neckR, depth: (prev.depth + pHead.depth) * 0.5, k: 4.0 });

    // 2. Four limbs (parts 1..4)
    const legOrder = ["legFL", "legFR", "legBL", "legBR"];
    legOrder.forEach((name, idx) => {
      const lg = skel.legs[name];
      const pHip = project(lg.hip);
      const pKnee = project(lg.knee);
      const pPaw = project(lg.paw);
      prims.push({ kind: "cap", part: 1 + idx, ax: pHip.x, ay: pHip.y, bx: pKnee.x, by: pKnee.y, ra: b.legR * 1.12, rb: b.legR * 0.92, depth: (pHip.depth + pKnee.depth) * 0.5, k: 2.8 });
      prims.push({ kind: "cap", part: 1 + idx, ax: pKnee.x, ay: pKnee.y, bx: pPaw.x, by: pPaw.y, ra: b.legR * 0.9, rb: b.pawR, depth: (pKnee.depth + pPaw.depth) * 0.5, k: 2.2 });
    });

    // 3. Tail (part 5)
    const pts = skel.tailPts;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = project(pts[i]);
      const c = project(pts[i + 1]);
      const t0 = i / (pts.length - 1);
      const t1 = (i + 1) / (pts.length - 1);
      const ra = mix(b.tailR0, b.tailR1, t0);
      const rb = mix(b.tailR0, b.tailR1, t1);
      prims.push({ kind: "cap", part: 5, ax: a.x, ay: a.y, bx: c.x, by: c.y, ra, rb, depth: (a.depth + c.depth) * 0.5, k: 2.0 });
    }

    // 4. Head skull ellipsoid (part 6)
    const hr = b.head;
    // Project head axes to estimate apparent 2D skull ellipse radii
    const ax2 = project(add3(skel.head, skel.hx, hr[0]));
    const ay2 = project(add3(skel.head, skel.hy, hr[1]));
    const az2 = project(add3(skel.head, skel.hz, hr[2]));
    const vx = { x: ax2.x - pHead.x, y: ax2.y - pHead.y };
    const vy = { x: ay2.x - pHead.x, y: ay2.y - pHead.y };
    const vz = { x: az2.x - pHead.x, y: az2.y - pHead.y };
    const rx = Math.hypot(vx.x, vy.x, vz.x);
    const ry = Math.hypot(vx.y, vy.y, vz.y);
    const headAngle = Math.atan2(vx.y, vx.x) * 0.35;
    prims.push({
      kind: "ell",
      part: 6,
      cx: pHead.x,
      cy: pHead.y,
      rx: Math.max(10, rx),
      ry: Math.max(10, ry),
      cosA: Math.cos(headAngle),
      sinA: Math.sin(headAngle),
      depth: pHead.depth + 2,
      k: 3.6,
    });

    // 5. Ears (parts 7 & 8)
    skel.ears.forEach((ear, idx) => {
      const eb = project(ear.base);
      const et = project(ear.tip);
      const isRound = ear.style === "round";
      const ra = isRound ? b.earWidth : b.earWidth * 0.92;
      const rb = isRound ? b.earWidth * 0.95 : ear.style === "pointed" ? 2.1 : ear.style === "tall" ? 3.5 : b.earWidth * 0.72;
      prims.push({
        kind: "cap",
        part: 7 + idx,
        ax: eb.x,
        ay: eb.y,
        bx: et.x,
        by: et.y,
        ra,
        rb,
        depth: (eb.depth + et.depth) * 0.5,
        k: ear.style === "floppy" ? 1.4 : 2.6,
      });
    });

    return prims;
  }

  // Marching Squares contour tracer for a 2D scalar field
  function traceContours(field, cols, rows, originX, originY, step, iso) {
    const nextEdge = new Int32Array(cols * rows * 2).fill(-1);
    for (let j = 0; j < rows - 1; j++) {
      const rowOff = j * cols;
      for (let i = 0; i < cols - 1; i++) {
        const idx = rowOff + i;
        const c0 = field[idx] < iso ? 1 : 0;
        const c1 = field[idx + 1] < iso ? 2 : 0;
        const c2 = field[idx + cols + 1] < iso ? 4 : 0;
        const c3 = field[idx + cols] < iso ? 8 : 0;
        const mask = c0 | c1 | c2 | c3;
        if (mask === 0 || mask === 15) continue;

        const top = idx * 2;
        const right = (idx + 1) * 2 + 1;
        const bottom = (idx + cols) * 2;
        const left = idx * 2 + 1;

        switch (mask) {
          case 1: nextEdge[left] = top; break;
          case 2: nextEdge[top] = right; break;
          case 3: nextEdge[left] = right; break;
          case 4: nextEdge[right] = bottom; break;
          case 5: nextEdge[left] = top; nextEdge[right] = bottom; break;
          case 6: nextEdge[top] = bottom; break;
          case 7: nextEdge[left] = bottom; break;
          case 8: nextEdge[bottom] = left; break;
          case 9: nextEdge[bottom] = top; break;
          case 10: nextEdge[top] = right; nextEdge[bottom] = left; break;
          case 11: nextEdge[bottom] = right; break;
          case 12: nextEdge[right] = left; break;
          case 13: nextEdge[right] = top; break;
          case 14: nextEdge[top] = left; break;
        }
      }
    }

    const loops = [];
    const total = cols * rows * 2;
    for (let start = 0; start < total; start++) {
      if (nextEdge[start] < 0) continue;
      const pts = [];
      let cur = start;
      while (cur >= 0 && nextEdge[cur] >= 0) {
        const cell = cur >> 1;
        const vert = cur & 1;
        const v0 = field[cell];
        const v1 = field[vert ? cell + cols : cell + 1];
        const denom = v1 - v0;
        const frac = Math.abs(denom) > 1e-6 ? clamp((iso - v0) / denom, 0, 1) : 0.5;
        const gx = cell % cols;
        const gy = (cell - gx) / cols;
        pts.push(
          originX + (gx + (vert ? 0 : frac)) * step,
          originY + (gy + (vert ? frac : 0)) * step
        );
        const nxt = nextEdge[cur];
        nextEdge[cur] = -1;
        cur = nxt;
      }
      if (pts.length >= 10) {
        // 1 pass of smooth circular averaging to remove grid stair-stepping
        const smooth = new Array(pts.length);
        const n = pts.length;
        for (let k = 0; k < n; k += 2) {
          const prev = (k - 2 + n) % n;
          const next = (k + 2) % n;
          smooth[k] = (pts[prev] + 2 * pts[k] + pts[next]) * 0.25;
          smooth[k + 1] = (pts[prev + 1] + 2 * pts[k + 1] + pts[next + 1]) * 0.25;
        }
        loops.push(smooth);
      }
    }
    return loops;
  }

  function traceLoopsToPath(ctx, loops) {
    ctx.beginPath();
    for (const poly of loops) {
      const n = poly.length;
      ctx.moveTo((poly[n - 2] + poly[0]) * 0.5, (poly[n - 1] + poly[1]) * 0.5);
      for (let i = 0; i < n; i += 2) {
        const nxt = (i + 2) % n;
        ctx.quadraticCurveTo(poly[i], poly[i + 1], (poly[i] + poly[nxt]) * 0.5, (poly[i + 1] + poly[nxt + 1]) * 0.5);
      }
      ctx.closePath();
    }
  }

  // --- Soft Layered Ground Shadow ---
  function drawShadow(ctx, pose, skel, sp) {
    const alpha = clamp(pose.shadow.alpha, 0, 1) * 0.16;
    if (alpha <= 0.002) return;
    const sc = pose.shadow.scale == null ? 1 : pose.shadow.scale;
    const pPelvis = project(V3(skel.pelvis.x, 0, skel.pelvis.z));
    const pChest = project(V3(skel.chest.x, 0, skel.chest.z));
    const cx = (pPelvis.x + pChest.x) * 0.5;
    const cy = (pPelvis.y + pChest.y) * 0.5 + 2;
    const rx = (22 * sp.body.lenScale + Math.abs(pChest.x - pPelvis.x) * 0.55) * sc;
    const ry = rx * SIN_EL * 1.15;

    ctx.save();
    for (let i = 0; i < 6; i++) {
      const f = 1.18 - i * 0.14;
      ctx.fillStyle = `rgba(0, 0, 0, ${(alpha / 4.2).toFixed(4)})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * f, ry * f, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // --- Clipped Species Markings (Stripes, Belly, Muzzle, Inner Ears, Paws) ---
  function drawMarkings(ctx, skel, sp) {
    const c = sp.colors;
    const b = sp.body;

    // Cream / white belly patch
    if (c.belly) {
      const pMid = project(add3(skel.chest, V3(0, -6, 3)));
      ctx.fillStyle = c.belly;
      ctx.beginPath();
      ctx.ellipse(pMid.x, pMid.y, b.chestR * 0.72, b.chestR * 0.65, 0, 0, TAU);
      ctx.fill();
    }

    // Orange tabby stripes across back and forehead
    if (c.stripe) {
      ctx.strokeStyle = c.stripe;
      ctx.lineCap = "round";
      ctx.lineWidth = 3.2;
      for (const u of [0.22, 0.48, 0.74]) {
        const p = bez3(skel.pelvis, skel.mid, skel.chest, u);
        const top = project(add3(p, V3(0, b.midR * 0.82, 0)));
        const left = project(add3(p, V3(b.midR * 0.65, 2, 0)));
        const right = project(add3(p, V3(-b.midR * 0.65, 2, 0)));
        ctx.beginPath();
        ctx.moveTo(left.x, left.y);
        ctx.quadraticCurveTo(top.x, top.y, right.x, right.y);
        ctx.stroke();
      }
      // Forehead tabby "M" bars
      for (const off of [-4.5, 0, 4.5]) {
        const a = project(skel.hp(off, b.head[1] * 0.85, b.head[2] * 0.45));
        const d = project(skel.hp(off * 0.8, b.head[1] * 0.42, b.head[2] * 0.75));
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(d.x, d.y);
        ctx.stroke();
      }
    }

    // Floppy / folded darker ear accents & pink inner ears
    for (const ear of skel.ears) {
      const eb = project(ear.base);
      const et = project(ear.tip);
      if ((ear.style === "floppy" || ear.style === "folded") && c.accent) {
        ctx.strokeStyle = c.accent;
        ctx.lineCap = "round";
        ctx.lineWidth = b.earWidth * 1.45;
        ctx.beginPath();
        ctx.moveTo(eb.x, eb.y);
        ctx.lineTo(et.x, et.y);
        ctx.stroke();
      } else if (c.earInner && skel.hz.z > -0.35) {
        const innerA = lerp3(ear.base, ear.tip, 0.22);
        const innerB = lerp3(ear.base, ear.tip, 0.82);
        const pa = project(innerA);
        const pb = project(innerB);
        ctx.strokeStyle = c.earInner;
        ctx.lineCap = "round";
        ctx.lineWidth = ear.style === "round" ? b.earWidth * 0.85 : b.earWidth * 0.62;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }
    }

    // Pink hamster paws / white rabbit cotton tail
    if (b.pawColor) {
      ctx.fillStyle = b.pawColor;
      for (const k of ["legFL", "legFR", "legBL", "legBR"]) {
        const pp = project(skel.legs[k].paw);
        ctx.beginPath();
        ctx.arc(pp.x, pp.y, b.pawR * 0.95, 0, TAU);
        ctx.fill();
      }
    }
    if (b.tailStyle === "cotton") {
      const tp = project(skel.tailPts[skel.tailPts.length - 1]);
      const pHead = project(skel.head);
      if (Math.hypot(tp.x - pHead.x, tp.y - pHead.y) > b.head[0] * 0.9) {
        ctx.fillStyle = c.belly || "#FFFFFF";
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, b.tailR0 * 0.9, 0, TAU);
        ctx.fill();
      }
    } else if (b.tailStyle === "wag" && c.belly) {
      const tp = project(skel.tailPts[skel.tailPts.length - 1]);
      ctx.fillStyle = c.belly;
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, b.tailR1 * 1.2, 0, TAU);
      ctx.fill();
    }
  }

  // --- 2.5D Depth-Aware Inner Rim Separation ---
  function drawDepthRim(ctx, skel, sp) {
    ctx.save();
    ctx.strokeStyle = sp.colors.rim;
    ctx.lineWidth = 1.35;
    ctx.lineCap = "round";
    ctx.globalAlpha = 0.65;

    // Subtle separation arc under chin when head is in front of chest
    const pHead = project(skel.head);
    const pChest = project(skel.chest);
    if (pHead.depth > pChest.depth - 2) {
      const chin = project(skel.hp(0, -sp.body.head[1] * 0.78, sp.body.head[2] * 0.35));
      ctx.beginPath();
      ctx.arc(chin.x, chin.y - 4, sp.body.head[0] * 0.58, 0.22 * Math.PI, 0.78 * Math.PI);
      ctx.stroke();
    }

    // Subtle rim on foreground legs
    for (const k of ["legFL", "legFR"]) {
      const lg = skel.legs[k];
      const pHip = project(lg.hip);
      const pPaw = project(lg.paw);
      if (pPaw.depth > pChest.depth - 4) {
        ctx.beginPath();
        ctx.moveTo(pHip.x - lg.side * 3.5, pHip.y + 4);
        ctx.lineTo(pPaw.x - lg.side * 3.2, pPaw.y - 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // --- Spherical 3D Eyes, Muzzle, Nose, Mouth & Forehead Loading Spinner ---
  function drawFace(ctx, pose, skel, sp) {
    const hr = sp.body.head;
    const c = sp.colors;
    const forward = skel.hz;
    // Hide face details when head faces completely away from camera
    const facing = forward.z * COS_EL + forward.y * SIN_EL;
    if (facing < -0.25) return;

    // Muzzle patch (dogs, pug, hamster, rabbit)
    if (sp.body.muzzle && facing > -0.05) {
      const mz = sp.body.muzzle;
      const pm = project(skel.hp(0, mz.y, mz.z));
      ctx.fillStyle = mz.color;
      ctx.beginPath();
      ctx.ellipse(pm.x, pm.y, mz.rx * (0.65 + 0.35 * Math.max(0, facing)), mz.ry, 0, 0, TAU);
      ctx.fill();
    }

    // Eyes placed on 3D skull spherical coordinates
    const eyeAz = 0.48;
    const eyeEl = 0.1;
    const blink = clamp(1 - pose.eyes.open, 0, 1);

    for (const side of [1, -1]) {
      const ex = side * Math.sin(eyeAz) * hr[0] * 0.88;
      const ey = Math.sin(eyeEl) * hr[1] * 0.88 + 0.5;
      const ez = Math.cos(eyeAz) * Math.cos(eyeEl) * hr[2] * 0.94;
      const normalWorld = norm3(add3(add3(V3(0, 0, 0), skel.hx, side * Math.sin(eyeAz)), skel.hz, Math.cos(eyeAz)));
      const vis = normalWorld.z * COS_EL + normalWorld.y * SIN_EL;
      if (vis < 0.08) continue;

      const pe = project(skel.hp(ex, ey, ez));
      const foreshorten = clamp(vis * 1.15, 0.35, 1.0);
      const rBase = sp.family === "cat" ? 4.3 : 3.5;
      const rx = rBase * foreshorten;
      const ry = rBase * 1.08;

      ctx.save();
      ctx.translate(pe.x, pe.y);

      if (pose.eyes.dizzy > 0.25) {
        // Spinning dizzy spiral eyes
        ctx.strokeStyle = sp.family === "cat" ? c.eye : "#FFFFFF";
        ctx.lineWidth = 1.65;
        ctx.lineCap = "round";
        ctx.rotate(pose.eyes.phase);
        ctx.beginPath();
        for (let a = 0; a < Math.PI * 3.1; a += 0.35) {
          const rr = 0.4 + a * 0.42;
          const px = Math.cos(a) * rr * foreshorten;
          const py = Math.sin(a) * rr;
          a === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.stroke();
      } else if (pose.eyes.happy > 0.45) {
        // Happy curved ^ ^ arcs
        ctx.strokeStyle = c.lid;
        ctx.lineWidth = 2.1;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(0, 2.0, rBase * 0.92, 1.15 * Math.PI, 1.85 * Math.PI);
        ctx.stroke();
      } else if (blink > 0.72) {
        // Sleepy closed crescent u u
        ctx.strokeStyle = c.lid;
        ctx.lineWidth = 1.9;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(0, -0.5, rBase * 0.85, 0.16 * Math.PI, 0.84 * Math.PI);
        ctx.stroke();
      } else {
        const openRy = Math.max(0.8, ry * (1 - blink * 0.85));
        if (sp.id === "black") {
          // Iconic golden ring eyes on black cat
          ctx.fillStyle = c.fur;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, openRy, 0, 0, TAU);
          ctx.fill();
          ctx.strokeStyle = c.eye;
          ctx.lineWidth = 1.7;
          ctx.stroke();
        } else {
          // Expressive bright eyes with specular glint
          ctx.fillStyle = c.eye;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, openRy, 0, 0, TAU);
          ctx.fill();
          if (c.pupil && c.pupil !== c.eye) {
            ctx.fillStyle = c.pupil;
            ctx.beginPath();
            ctx.ellipse(pose.eyes.lookX * 1.1, pose.eyes.lookY * 0.9, rx * 0.56, openRy * 0.72, 0, 0, TAU);
            ctx.fill();
          }
          ctx.fillStyle = "#FFFFFF";
          ctx.beginPath();
          ctx.arc(-rx * 0.28, -openRy * 0.32, 1.05, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Nose
    if (c.nose && facing > 0.05) {
      const pn = project(skel.hp(0, -2.5, hr[2] * 0.98));
      ctx.fillStyle = c.nose;
      ctx.beginPath();
      ctx.ellipse(pn.x, pn.y, 2.8 * Math.max(0.5, facing), 2.1, 0, 0, TAU);
      ctx.fill();
    }

    // Open mouth on meow / bark / squeak
    if (pose.mouth.open > 0.1 && facing > 0.05) {
      const pm = project(skel.hp(0, -6.2, hr[2] * 0.95));
      const m = pose.mouth.open;
      ctx.fillStyle = c.mouth;
      ctx.beginPath();
      ctx.ellipse(pm.x, pm.y, (2.6 + 1.4 * m) * Math.max(0.5, facing), 2.0 + 2.6 * m, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(pm.x - 1.5, pm.y - 1.2);
      ctx.lineTo(pm.x + 1.5, pm.y - 1.2);
      ctx.stroke();
    }

    // Forehead loading spinner ring (Load action)
    if (pose.spinner.alpha > 0.02 && facing > 0) {
      const ps = project(skel.hp(0, hr[1] * 0.68, hr[2] * 0.86));
      const spokes = 8;
      ctx.save();
      ctx.translate(ps.x, ps.y);
      ctx.globalAlpha = pose.spinner.alpha;
      for (let i = 0; i < spokes; i++) {
        const ang = (i / spokes) * TAU + pose.spinner.phase;
        const lum = 0.25 + 0.75 * (i / spokes);
        ctx.strokeStyle = `rgba(255,255,255,${lum.toFixed(2)})`;
        ctx.lineWidth = 1.85;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 2.5, Math.sin(ang) * 2.5);
        ctx.lineTo(Math.cos(ang) * 5.2, Math.sin(ang) * 5.2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // --- Comic FX Layer (MEOW! bubble, Zzz, Hearts, Orbiting Stars, Purr Vibes) ---
  function drawFX(ctx, pose, skel, sp) {
    const fx = pose.fx;
    const ph = ((fx.phase || 0) % 1 + 1) % 1;
    const pHead = project(skel.head);

    // 1. Hand-drawn boiling comic speech bubble (MEOW! / WOOF! / SQUEAK! / THUMP!)
    if (fx.meow > 0.05) {
      const pop = smoothstep(0, 0.25, fx.meow);
      const boil = fx.boil || 0;
      const jitterX = Math.sin(boil * 17.3) * 0.9;
      const jitterY = Math.cos(boil * 23.1) * 0.7;
      const bx = pHead.x - 10 + jitterX;
      const earLift = sp.body.earStyle === "tall" ? 44 : 32;
      const by = pHead.y - sp.body.head[1] - earLift + jitterY;
      const text = sp.word;

      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(0.75 + 0.25 * pop, 0.75 + 0.25 * pop);
      ctx.globalAlpha = clamp(fx.meow * 1.4, 0, 1);

      ctx.font = "800 13px 'SF Pro Rounded', -apple-system, system-ui, sans-serif";
      const tw = ctx.measureText(text).width;
      const rx = Math.max(28, tw * 0.62 + 12);
      const ry = 13.5;

      // White outer sticker halo
      ctx.fillStyle = "#F6F6F3";
      ctx.beginPath();
      ctx.ellipse(0, 0, rx + 3.2, ry + 3.2, 0, 0, TAU);
      ctx.fill();

      // Hand-drawn double-stroke oval bubble
      ctx.fillStyle = "#FFFFFF";
      ctx.strokeStyle = "#161618";
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, (boil - 1) * 0.015, 0, TAU);
      ctx.fill();
      ctx.stroke();

      // Little comic thought/speech dots leading down to head
      for (const [dx, dy, r] of [[8, 17, 3.0], [11, 24, 1.9]]) {
        ctx.fillStyle = "#F6F6F3";
        ctx.beginPath();
        ctx.arc(dx, dy, r + 1.8, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(dx, dy, r, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }

      ctx.fillStyle = "#161618";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, 0, 0.5);
      ctx.restore();
    }

    // 2. Rising Zzz during Sleep
    if (fx.zzz > 0.02) {
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const u = (ph + i / 3) % 1;
        const a = smoothstep(0, 0.18, u) * (1 - smoothstep(0.72, 1, u)) * fx.zzz;
        if (a < 0.02) continue;
        const sz = mix(9, 16, u);
        const zx = pHead.x + 16 + u * 18 + Math.sin(u * 7) * 2.5;
        const zy = pHead.y - 16 - u * 30;
        ctx.globalAlpha = a;
        ctx.font = `800 ${sz.toFixed(1)}px -apple-system, system-ui, sans-serif`;
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = "#F6F6F3";
        ctx.fillStyle = "#3A3A40";
        ctx.strokeText("Z", zx, zy);
        ctx.fillText("Z", zx, zy);
      }
      ctx.restore();
    }

    // 3. Floating Golden/Pink Hearts + Purr Vibration Arcs (Shake gently)
    if (fx.hearts > 0.02) {
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const u = (ph + i / 3) % 1;
        const a = smoothstep(0, 0.16, u) * (1 - smoothstep(0.7, 1, u)) * fx.hearts;
        if (a < 0.02) continue;
        const side = i === 1 ? -1 : 1;
        const hx = pHead.x + side * (22 + u * 10 + Math.sin(u * 9 + i) * 2.5);
        const hy = pHead.y - 12 - u * 32;
        const s = mix(3.2, 5.2, smoothstep(0, 0.5, u));
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(hx, hy);
        ctx.scale(s, s);
        ctx.fillStyle = "#EAB73C";
        ctx.strokeStyle = "#F6F6F3";
        ctx.lineWidth = 2.4 / s;
        ctx.beginPath();
        ctx.moveTo(0, 1);
        ctx.bezierCurveTo(-1.5, -0.05, -1.15, -1.15, -0.5, -1.05);
        ctx.bezierCurveTo(-0.2, -1, 0, -0.75, 0, -0.5);
        ctx.bezierCurveTo(0, -0.75, 0.2, -1, 0.5, -1.05);
        ctx.bezierCurveTo(1.15, -1.15, 1.5, -0.05, 0, 1);
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    if (fx.purr > 0.02) {
      const pBody = project(skel.chest);
      ctx.save();
      ctx.strokeStyle = "#8D8D92";
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      for (const side of [-1, 1]) {
        for (let i = 0; i < 2; i++) {
          const u = (ph * 2 + i * 0.5) % 1;
          const a = smoothstep(0, 0.25, u) * (1 - smoothstep(0.6, 1, u)) * fx.purr;
          if (a < 0.02) continue;
          ctx.globalAlpha = a;
          const rad = 26 + u * 10;
          ctx.beginPath();
          ctx.arc(pBody.x, pBody.y, rad, side > 0 ? -0.35 : Math.PI - 0.35, side > 0 ? 0.35 : Math.PI + 0.35);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 4. Orbiting 3D Golden Stars (Shake hard / Dizzy)
    if (fx.stars > 0.02) {
      ctx.save();
      const orbitR = 23 * (0.75 + 0.25 * fx.stars);
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4 + ph) * TAU;
        const pStar = project(V3(
          skel.head.x + Math.cos(ang) * orbitR,
          skel.head.y + 30 + Math.sin(ang * 2) * 2,
          skel.head.z + Math.sin(ang) * orbitR
        ));
        const r = 4.6 * clamp(fx.stars * 1.4, 0.3, 1);
        ctx.save();
        ctx.globalAlpha = clamp(fx.stars * 1.5, 0, 1);
        ctx.translate(pStar.x, pStar.y);
        ctx.fillStyle = "#F2BC38";
        ctx.strokeStyle = "#F6F6F3";
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = -Math.PI / 2 + (k * Math.PI) / 5;
          const rr = (k & 1) ? r * 0.48 : r;
          k === 0 ? ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // --- Main Render Entrypoint ---
  function drawPet(ctx, pose, opts = {}) {
    const sp = root.PetSpecies.get(opts.coat || "black");
    const scale = (opts.scale || 1) * sp.scale;
    const x = opts.x || 0;
    const y = opts.y || 0;

    const skel = solveSkeleton(pose, sp);
    const prims = collectPrimitives(skel, sp);

    // Compute tight 2D bounding box of primitives in model coordinates
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (const pr of prims) {
      if (pr.kind === "cap") {
        minX = Math.min(minX, pr.ax - pr.ra, pr.bx - pr.rb);
        maxX = Math.max(maxX, pr.ax + pr.ra, pr.bx + pr.rb);
        minY = Math.min(minY, pr.ay - pr.ra, pr.by - pr.rb);
        maxY = Math.max(maxY, pr.ay + pr.ra, pr.by + pr.rb);
      } else {
        const m = Math.max(pr.rx, pr.ry);
        minX = Math.min(minX, pr.cx - m);
        maxX = Math.max(maxX, pr.cx + m);
        minY = Math.min(minY, pr.cy - m);
        maxY = Math.max(maxY, pr.cy + m);
      }
    }

    const pad = 7.5;
    const step = 1.6;
    const ox = Math.floor((minX - pad) / step) * step;
    const oy = Math.floor((minY - pad) / step) * step;
    const cols = Math.ceil((maxX + pad - ox) / step) + 1;
    const rows = Math.ceil((maxY + pad - oy) / step) + 1;
    const total = cols * rows;
    ensureGrid(total);
    sdfGrid.fill(32, 0, total);

    // Evaluate SDF grid with smooth-min blending
    for (const pr of prims) {
      let bx0, by0, bx1, by1;
      if (pr.kind === "cap") {
        bx0 = Math.min(pr.ax - pr.ra, pr.bx - pr.rb) - pad;
        bx1 = Math.max(pr.ax + pr.ra, pr.bx + pr.rb) + pad;
        by0 = Math.min(pr.ay - pr.ra, pr.by - pr.rb) - pad;
        by1 = Math.max(pr.ay + pr.ra, pr.by + pr.rb) + pad;
      } else {
        const m = Math.max(pr.rx, pr.ry) + pad;
        bx0 = pr.cx - m; bx1 = pr.cx + m;
        by0 = pr.cy - m; by1 = pr.cy + m;
      }
      const c0 = Math.max(0, Math.floor((bx0 - ox) / step));
      const c1 = Math.min(cols - 1, Math.ceil((bx1 - ox) / step));
      const r0 = Math.max(0, Math.floor((by0 - oy) / step));
      const r1 = Math.min(rows - 1, Math.ceil((by1 - oy) / step));

      for (let j = r0; j <= r1; j++) {
        const py = oy + j * step;
        const rowOff = j * cols;
        for (let i = c0; i <= c1; i++) {
          const px = ox + i * step;
          const d = pr.kind === "cap"
            ? sdTaperedCapsule(px, py, pr.ax, pr.ay, pr.bx, pr.by, pr.ra, pr.rb)
            : sdEllipse(px, py, pr.cx, pr.cy, pr.rx, pr.ry, pr.cosA, pr.sinA);
          const idx = rowOff + i;
          sdfGrid[idx] = smin(sdfGrid[idx], d, pr.k);
        }
      }
    }

    const outlineLoops = traceContours(sdfGrid, cols, rows, ox, oy, step, 3.1);
    const bodyLoops = traceContours(sdfGrid, cols, rows, ox, oy, step, 0.0);

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // 1. Soft ground shadow
    drawShadow(ctx, pose, skel, sp);

    // 2. Crisp white sticker outline
    ctx.fillStyle = "#F6F6F3";
    traceLoopsToPath(ctx, outlineLoops);
    ctx.fill();

    // 3. Fur silhouette + clipped markings
    ctx.fillStyle = sp.colors.fur;
    traceLoopsToPath(ctx, bodyLoops);
    ctx.fill();

    ctx.save();
    ctx.clip();
    drawMarkings(ctx, skel, sp);
    ctx.restore();

    // 4. Depth-aware inner rim separation
    drawDepthRim(ctx, skel, sp);

    // 5. Spherical 3D eyes, muzzle, nose, mouth, loading ring
    drawFace(ctx, pose, skel, sp);

    // 6. Comic FX overlays (MEOW!, Zzz, hearts, orbiting stars)
    drawFX(ctx, pose, skel, sp);

    ctx.restore();
    return skel;
  }

  root.PetPose = {
    DEG,
    TAU,
    ELEV,
    SIN_EL,
    COS_EL,
    rest: makeRestPose,
    clone: clonePose,
    merge: mergePose,
    lerp: lerpPose,
    wrap: wrapAngle,
    clamp,
    mix,
    smoothstep,
    project,
  };

  root.PetRenderer = {
    draw: drawPet,
    project,
    ELEVATION: ELEV,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
