/**
 * Clean-room procedural 3D animation clips for all 11+ pet actions (MIT License).
 *
 * Includes species-specific behavioral overrides:
 *  - Rabbit: bouncy bunny-hop gait & joyful vertical jump in purr360
 *  - Hamster: adorable two-paw face-wash in purr360
 *  - Dogs (dog / pug / dachshund): high-energy tail-wagging 360 spin in purr360
 */
(function (root) {
  "use strict";

  const P = root.PetPose;
  const { DEG, TAU, clamp, mix, smoothstep } = P;
  const sinC = (t) => Math.sin(t * TAU);
  const cosC = (t) => Math.cos(t * TAU);
  const bump = (t, c, w) => {
    const d = Math.abs(t - c) / w;
    return d >= 1 ? 0 : 0.5 * (1 + Math.cos(d * Math.PI));
  };

  // Base standing posture
  const STAND = P.merge(P.rest(), {
    pelvis: { y: 27, z: -15.5 },
    chest: { y: 28.5, z: 13.5 },
    head: { y: 51, z: 22 },
    tail: { lift: 48 * DEG, curlUp: 50 * DEG },
  });

  // Base sitting posture
  const SIT = P.merge(P.rest(), {
    pelvis: { y: 14, z: -6 },
    chest: { y: 33, z: 4 },
    head: { y: 60, z: 12, yaw: 0.32, roll: 0.08 },
    legFL: { x: 7.5, z: 16.5 },
    legFR: { x: -7.5, z: 16.5 },
    legBL: { x: 14.5, z: 6 },
    legBR: { x: -14.5, z: 6 },
    tail: { lift: 4 * DEG, side: 115 * DEG, curlUp: 8 * DEG, curlSide: -90 * DEG },
  });

  // 4-legged cyclical foot trajectory helper
  function footCycle(phase, stride, duty, liftH) {
    const p = ((phase % 1) + 1) % 1;
    const half = (stride * duty) * 0.5;
    if (p < duty) {
      return { z: half - stride * p, y: 0, curl: 0 };
    }
    const w = (p - duty) / (1 - duty);
    const z = mix(-half, half, smoothstep(0, 1, w));
    const y = liftH * Math.pow(Math.sin(Math.PI * w), 1.3);
    return { z, y, curl: Math.sin(Math.PI * w) };
  }

  const CLIPS = {
    idle: {
      duration: 3.8,
      loop: true,
      pose(t) {
        const p = P.clone(STAND);
        const breathe = 0.5 - 0.5 * cosC(2 * t);
        p.chest.y += 1.0 * breathe;
        p.pelvis.y += 0.5 * breathe;
        p.head.y += 1.3 * (0.5 - 0.5 * cosC(2 * t - 0.1));
        p.head.yaw += 7 * DEG * bump(t, 0.62, 0.22);
        p.head.roll += 4 * DEG * bump(t, 0.62, 0.22);
        p.tail.side += 15 * DEG * sinC(t);
        p.tail.curlSide += 26 * DEG * sinC(t - 0.15);
        p.eyes.open = 1 - bump(t, 0.32, 0.04);
        const earTwitch = bump(t, 0.56, 0.03);
        p.earL.splay += 20 * DEG * earTwitch;
        return p;
      },
    },

    walk: {
      duration: 0.72,
      loop: true,
      strideLength: 38,
      pose(t, family) {
        if (family === "rabbit") return rabbitHop(t, 1.0);
        const p = P.clone(STAND);
        const offsets = { legBL: 0, legFL: 0.25, legBR: 0.5, legFR: 0.75 };
        for (const k in offsets) {
          const f = footCycle(t - offsets[k], 38, 0.62, k[3] === "F" ? 10 : 8.5);
          p[k].z += f.z;
          p[k].y = f.y;
          p[k].curl = 0.75 * f.curl;
        }
        p.pelvis.y = 26.5 + 1.4 * cosC(2 * t - 0.5);
        p.chest.y = 28.2 + 1.4 * cosC(2 * t);
        p.head.y = 50.5 + 1.2 * cosC(2 * t - 0.2);
        p.head.pitch = 4 * DEG + 2.5 * DEG * cosC(2 * t);
        p.tail.side = 14 * DEG * cosC(t - 0.4);
        p.tail.curlSide = 28 * DEG * cosC(t - 0.65);
        return p;
      },
    },

    run: {
      duration: 0.46,
      loop: true,
      strideLength: 82,
      pose(t, family) {
        if (family === "rabbit") return rabbitHop(t, 1.45);
        const p = P.clone(STAND);
        const offsets = { legBL: 0, legBR: 0.08, legFR: 0.45, legFL: 0.53 };
        for (const k in offsets) {
          const f = footCycle(t - offsets[k], 76, 0.3, k[3] === "F" ? 13 : 12);
          p[k].z += f.z;
          p[k].y = f.y;
          p[k].curl = 0.9 * f.curl;
        }
        const hop = 0.5 + 0.5 * cosC(2 * t - 0.6);
        p.pelvis.y = 26 + 4.5 * hop;
        p.chest.y = 27 + 4.5 * hop;
        p.head.y = 47 + 4.0 * hop;
        p.tail.lift = 22 * DEG + 12 * DEG * cosC(t);
        p.tail.wave = 0.14;
        p.tail.phase = -TAU * t;
        p.shadow.scale = 1 - 0.12 * hop;
        return p;
      },
    },

    sit: {
      duration: 3.8,
      loop: true,
      pose(t) {
        const p = P.clone(SIT);
        const breathe = 0.5 - 0.5 * cosC(2 * t);
        p.chest.y += 0.9 * breathe;
        p.head.y += 1.2 * breathe;
        p.head.roll += 3 * DEG * sinC(t);
        p.tail.curlSide += 16 * DEG * sinC(t - 0.1);
        p.eyes.open = 1 - bump(t, 0.42, 0.04);
        return p;
      },
    },

    loading: {
      duration: 2.8,
      loop: true,
      pose(t) {
        const p = P.clone(SIT);
        const tilt = Math.sin(t * TAU) * 10 * DEG;
        p.head.yaw = 0;
        p.head.roll = tilt;
        p.head.x = Math.sin(t * TAU) * 1.8;
        p.eyes.open = 1 - bump(t, 0.54, 0.035);
        p.tail.curlSide += 18 * DEG * sinC(t);
        p.spinner.alpha = 1;
        p.spinner.phase = t * TAU * 2;
        return p;
      },
    },

    lieDown: {
      duration: 1.4,
      loop: false,
      next: "sleep",
      pose(t) {
        const u = smoothstep(0, 1, t);
        return P.lerp(SIT, sleepBase(), u);
      },
    },

    sleep: {
      duration: 3.6,
      loop: true,
      pose(t) {
        const p = sleepBase();
        const breathe = 0.5 - 0.5 * cosC(t);
        p.chest.y += 1.3 * breathe;
        p.pelvis.y += 0.9 * breathe;
        p.head.y += 0.7 * breathe;
        p.fx.zzz = 1;
        p.fx.phase = t;
        return p;
      },
    },

    wake: {
      duration: 1.0,
      loop: false,
      next: "idle",
      pose(t) {
        return P.lerp(sleepBase(), STAND, smoothstep(0, 1, t));
      },
    },

    pawLeft: {
      duration: 0.48,
      loop: false,
      next: "idle",
      hitAt: 0.45,
      pose(t) {
        return pawStrike(t, "left");
      },
    },

    pawRight: {
      duration: 0.48,
      loop: false,
      next: "idle",
      hitAt: 0.45,
      pose(t) {
        return pawStrike(t, "right");
      },
    },

    pawBoth: {
      duration: 0.58,
      loop: false,
      next: "idle",
      hitAt: 0.46,
      pose(t) {
        return pawStrike(t, "both");
      },
    },

    stretch: {
      duration: 2.2,
      loop: true,
      pose(t) {
        const p = P.clone(STAND);
        const sway = 0.5 - 0.5 * cosC(2 * t);
        // Classic playful play-bow reaching forward
        p.pelvis.y = 33;
        p.pelvis.z = -18;
        p.chest.y = 15 + 1.2 * sway;
        p.chest.z = 11;
        p.head.y = 30 + 1.4 * sway;
        p.head.z = 22;
        p.head.pitch = 6 * DEG;
        p.head.roll = 4 * DEG * sinC(t);
        p.legFL.z = 27;
        p.legFR.z = 27;
        p.legFL.x = 7;
        p.legFR.x = -7;
        p.legBL.z = -20;
        p.legBR.z = -20;
        p.tail.lift = 72 * DEG;
        p.tail.curlUp = 32 * DEG;
        p.tail.side = 15 * DEG * sinC(t);
        p.eyes.open = 1 - bump(t, 0.5, 0.05);
        return p;
      },
    },

    roll: {
      duration: 0.68,
      loop: true,
      pose(t) {
        const p = P.merge(P.rest(), {
          root: { pivotY: 22, pitch: t * TAU, y: 3 * Math.sin(t * Math.PI) },
          pelvis: { y: 18, z: -10 },
          chest: { y: 25, z: 2 },
          head: { y: 22, z: 14, pitch: 28 * DEG },
          legFL: { x: 7, y: 4, z: 7, curl: 1 },
          legFR: { x: -7, y: 4, z: 7, curl: 1 },
          legBL: { x: 8, y: 3, z: -2, curl: 1 },
          legBR: { x: -8, y: 3, z: -2, curl: 1 },
          tail: { lift: -95 * DEG, curlUp: -90 * DEG },
        });
        p.earL.pitch = p.earR.pitch = 35 * DEG;
        return p;
      },
    },

    meow: {
      duration: 1.15,
      loop: false,
      next: "idle",
      pose(t) {
        const p = P.clone(STAND);
        const env = smoothstep(0.04, 0.18, t) * (1 - smoothstep(0.72, 0.96, t));
        p.chest.y += 3.5 * env;
        p.head.y += 6.5 * env;
        p.head.z += 2.5 * env;
        p.head.pitch -= 18 * DEG * env;
        p.earL.splay += 14 * DEG * env;
        p.earR.splay += 14 * DEG * env;
        p.tail.lift += 18 * DEG * env;
        p.mouth.open = env * (0.85 + 0.15 * Math.sin(t * 36));
        p.eyes.happy = smoothstep(0.3, 0.7, env);
        p.fx.meow = env;
        p.fx.boil = Math.floor(t * 8) % 3;
        return p;
      },
    },

    purr360: {
      duration: 2.2,
      loop: false,
      next: "idle",
      pose(t, family) {
        const env = smoothstep(0.05, 0.18, t) * (1 - smoothstep(0.84, 0.98, t));
        if (family === "hamster") {
          // Cute two-paw face washing
          const p = P.clone(SIT);
          const rub = Math.sin(t * TAU * 5);
          p.head.yaw = 0;
          p.head.pitch = 10 * DEG;
          p.head.roll = rub * 9 * DEG * env;
          p.legFL = { x: 7, y: 40 + rub * 4, z: 18, curl: 0.7 };
          p.legFR = { x: -7, y: 40 - rub * 4, z: 18, curl: 0.7 };
          p.eyes.happy = env;
          p.fx.hearts = env;
          p.fx.purr = env;
          p.fx.phase = t;
          return p;
        }
        if (family === "rabbit") {
          // Joyful vertical bunny jumps
          const p = P.clone(STAND);
          const jump = Math.abs(Math.sin(t * Math.PI * 3));
          p.root.y = 20 * jump * env;
          p.root.yaw = TAU * smoothstep(0.1, 0.85, t);
          p.root.squash = 1 + (jump - 0.4) * 0.18 * env;
          p.earL.pitch = -18 * DEG * jump;
          p.earR.pitch = -18 * DEG * jump;
          p.eyes.happy = env;
          p.fx.hearts = env;
          p.fx.phase = t;
          return p;
        }
        // Cat purr & spin / Dog wag & spin
        const p = P.clone(STAND);
        const spin = smoothstep(0.08, 0.88, t);
        p.root.yaw = TAU * spin;
        p.root.y = 3.5 * Math.abs(Math.sin(t * Math.PI * 4)) * env;
        p.head.roll = 10 * DEG * Math.sin(t * TAU * 3) * env;
        p.tail.lift = 62 * DEG;
        p.tail.side = (family === "cat" ? 28 : 55) * DEG * Math.sin(t * TAU * (family === "cat" ? 4 : 9));
        p.eyes.happy = env;
        p.fx.hearts = env;
        p.fx.purr = env;
        p.fx.phase = t;
        return p;
      },
    },

    spinFall: {
      duration: 2.8,
      loop: false,
      next: "idle",
      pose(t) {
        const p = P.clone(STAND);
        if (t < 0.32) {
          // Fast dizzy spin
          const u = t / 0.32;
          p.root.yaw = TAU * 2.5 * u;
          p.root.y = 14 * Math.sin(u * Math.PI);
          p.root.roll = 25 * DEG * u;
          p.eyes.dizzy = smoothstep(0.1, 0.25, u);
        } else if (t < 0.84) {
          // Tumbled on back with twitching paws & orbiting stars
          const u = (t - 0.32) / 0.52;
          const tw = Math.sin(u * TAU * 5) * 4;
          p.root.roll = Math.PI * 0.92;
          p.root.y = 6;
          p.pelvis.y = 18;
          p.chest.y = 18;
          p.head.y = 24;
          p.head.roll = 12 * DEG * Math.sin(u * TAU * 2);
          p.legFL = { x: 10, y: 12 + tw, z: 15, curl: 0.9 };
          p.legFR = { x: -10, y: 12 - tw, z: 15, curl: 0.9 };
          p.legBL = { x: 10, y: 12 - tw, z: -15, curl: 0.9 };
          p.legBR = { x: -10, y: 12 + tw, z: -15, curl: 0.9 };
          p.eyes.dizzy = 1;
          p.fx.stars = smoothstep(0, 0.15, u) * (1 - smoothstep(0.85, 1, u));
        } else {
          // Recover smoothly back to standing
          const u = (t - 0.84) / 0.16;
          p.root.roll = Math.PI * 0.92 * (1 - smoothstep(0, 1, u));
          p.eyes.dizzy = 1 - u;
        }
        p.eyes.phase = t * TAU * 5;
        p.fx.phase = (t * 2.4) % 1;
        return p;
      },
    },
  };

  function sleepBase() {
    return P.merge(P.rest(), {
      pelvis: { y: 12, z: -10 },
      chest: { y: 13, z: 9 },
      head: { x: 4, y: 18, z: 18, yaw: -0.35, pitch: 0.18, roll: -0.14 },
      earL: { pitch: 18 * DEG, splay: 15 * DEG },
      earR: { pitch: 18 * DEG, splay: 15 * DEG },
      legFL: { x: 9, y: 0, z: 16, curl: 0.7 },
      legFR: { x: -9, y: 0, z: 16, curl: 0.7 },
      legBL: { x: 12, y: 0, z: -10, curl: 0.9 },
      legBR: { x: -12, y: 0, z: -10, curl: 0.9 },
      tail: { lift: 0, side: 125 * DEG, curlUp: 0, curlSide: -115 * DEG },
      eyes: { open: 0 },
    });
  }

  function rabbitHop(t, amp) {
    const p = P.clone(STAND);
    const hop = Math.sin(Math.PI * t);
    p.root.y = 14 * amp * hop;
    p.root.pitch = -18 * DEG * Math.cos(Math.PI * t);
    p.legFL.z = 16 + 10 * amp * hop;
    p.legFR.z = 16 + 10 * amp * hop;
    p.legBL.z = -16 - 10 * amp * hop;
    p.legBR.z = -16 - 10 * amp * hop;
    p.legFL.y = p.legFR.y = 8 * hop;
    p.legBL.y = p.legBR.y = 6 * hop;
    p.earL.pitch = -16 * DEG * hop;
    p.earR.pitch = -16 * DEG * hop;
    p.shadow.scale = 1 - 0.18 * hop;
    return p;
  }

  function pawStrike(t, side) {
    const p = P.clone(STAND);
    const strike = Math.sin(clamp(t / 0.85, 0, 1) * Math.PI);
    p.chest.y += 5 * strike;
    p.head.y += 6 * strike;
    p.head.yaw = side === "left" ? 10 * DEG * strike : side === "right" ? -10 * DEG * strike : 0;
    if (side === "left" || side === "both") {
      p.legFL.y = 20 * strike;
      p.legFL.z = 26 * strike + 16 * (1 - strike);
      p.legFL.x = 12;
    }
    if (side === "right" || side === "both") {
      p.legFR.y = 20 * strike;
      p.legFR.z = 26 * strike + 16 * (1 - strike);
      p.legFR.x = -12;
    }
    p.tail.lift += 16 * DEG * strike;
    return p;
  }

  root.PetAnimations = {
    CLIPS,
    names: Object.keys(CLIPS),
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
