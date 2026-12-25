/**
 * Clean-room pet state machine, gait physics, pose blender, and shake detector
 * (MIT License).
 */
(function (root) {
  "use strict";

  const P = root.PetPose;
  const { CLIPS } = root.PetAnimations;
  const { clamp, smoothstep } = P;

  function createController(opts = {}) {
    let boundsW = opts.width || 380;
    let boundsH = opts.height || 190;
    let scale = opts.scale || 0.88;
    let coat = opts.coat || "black";

    // Ground coordinates (x, y) in stage CSS pixels
    let posX = opts.x || boundsW * 0.45;
    let posY = opts.y || boundsH * 0.77;
    let yaw = -0.68;
    let targetYaw = yaw;
    let yawVel = 0;

    let state = "idle";
    let clipTime = 0;
    let prevPose = P.rest();
    let blend = 1;
    let blendDur = 0.22;
    let hitFired = false;

    let idleClock = 0;
    let loadingActive = false;
    let grabbing = false;
    let patrol = null; // { targetX, targetY, until }
    let rollUntil = 0;

    // Shake detector history: [{ x, t }]
    const shakeHist = [];
    let lastShakeMs = 0;

    const listeners = { state: new Set(), hit: new Set(), meow: new Set() };
    const emit = (ev, data) => {
      for (const fn of listeners[ev] || []) fn(data);
    };

    function family() {
      return root.PetSpecies.get(coat).family;
    }

    function sampleClip(name, tNorm) {
      const clip = CLIPS[name] || CLIPS.idle;
      return clip.pose(tNorm, family());
    }

    function currentPose() {
      const clip = CLIPS[state] || CLIPS.idle;
      const tNorm = clip.loop ? ((clipTime / clip.duration) % 1 + 1) % 1 : clamp(clipTime / clip.duration, 0, 1);
      const p = sampleClip(state, tNorm);
      return blend < 1 ? P.lerp(prevPose, p, smoothstep(0, 1, blend)) : p;
    }

    function transition(next, fade = 0.2) {
      if (next === state && !CLIPS[next]?.loop) {
        clipTime = 0;
        hitFired = false;
        return;
      }
      const prev = state;
      prevPose = currentPose();
      state = next;
      clipTime = 0;
      hitFired = false;
      blend = 0;
      blendDur = Math.max(0.08, fade);
      if (prev !== next) emit("state", { state: next, prev });
    }

    function setLoading(on) {
      loadingActive = !!on;
      if (loadingActive) {
        patrol = null;
        grabbing = false;
        idleClock = 0;
        targetYaw = -0.18;
        transition("loading", 0.22);
      } else if (state === "loading") {
        transition("idle", 0.22);
      }
    }

    function trigger(action) {
      idleClock = 0;
      rollUntil = 0;
      if (action === "loading") {
        setLoading(true);
        return;
      }
      loadingActive = false;

      if (action === "meow") {
        meow(1);
        return;
      }
      if (action === "walk" || action === "run") {
        const destX = posX < boundsW * 0.5 ? boundsW * 0.62 : boundsW * 0.3;
        patrol = { targetX: destX, targetY: posY, until: performance.now() + 2400 };
        transition(action, 0.18);
        return;
      }
      if (action === "roll") {
        rollUntil = performance.now() + 1050;
        transition("roll", 0.14);
        return;
      }
      if (action === "stretch") {
        patrol = { targetX: posX, targetY: posY, until: performance.now() + 2200, holdStretch: true };
        transition("stretch", 0.18);
        return;
      }
      if (action === "sleep" || action === "rest") {
        transition("lieDown", 0.25);
        return;
      }
      if (CLIPS[action]) {
        patrol = null;
        transition(action, 0.16);
      }
    }

    function press(side, x, y) {
      idleClock = 0;
      loadingActive = false;
      patrol = null;
      if (x != null && y != null) {
        targetYaw = Math.atan2(x - posX, (y - posY) / P.SIN_EL);
      }
      const map = { left: "pawLeft", right: "pawRight", both: "pawBoth" };
      transition(map[side] || "pawLeft", 0.1);
    }

    function meow(loud = 1) {
      idleClock = 0;
      loadingActive = false;
      patrol = null;
      targetYaw = -0.62;
      transition("meow", 0.14);
      emit("meow", { loud });
    }

    function scroll(dx, dy) {
      idleClock = 0;
      loadingActive = false;
      patrol = null;
      rollUntil = performance.now() + 950;
      targetYaw = (dy >= 0 ? 1 : -1) * Math.PI * 0.5;
      if (state !== "roll") transition("roll", 0.12);
    }

    function grab() {
      idleClock = 0;
      loadingActive = false;
      patrol = null;
      grabbing = true;
      transition("stretch", 0.16);
    }

    function drop() {
      grabbing = false;
      if (state === "stretch") transition("idle", 0.24);
    }

    function pointerMove(x, y, nowMs = performance.now()) {
      idleClock = 0;
      if (grabbing) {
        const dx = x - posX;
        const dy = y - posY;
        const dist = Math.hypot(dx, dy);
        targetYaw = Math.atan2(dx, Math.max(8, dy / P.SIN_EL));
        if (dist > 42) {
          posX = clamp(posX + dx * 0.14, 58, boundsW - 58);
          posY = clamp(posY + dy * 0.1, 128, boundsH - 22);
        }
        return;
      }

      // Shake detection (gentle rub -> purr360, rapid shake -> spinFall)
      shakeHist.push({ x, t: nowMs });
      while (shakeHist.length && nowMs - shakeHist[0].t > 550) shakeHist.shift();
      if (shakeHist.length >= 6 && nowMs - lastShakeMs > 1200) {
        let flips = 0;
        let dist = 0;
        let prevDir = 0;
        for (let i = 1; i < shakeHist.length; i++) {
          const d = shakeHist[i].x - shakeHist[i - 1].x;
          dist += Math.abs(d);
          if (Math.abs(d) > 3) {
            const s = Math.sign(d);
            if (prevDir !== 0 && s !== prevDir) flips++;
            prevDir = s;
          }
        }
        if (flips >= 4 && dist > 155) {
          lastShakeMs = nowMs;
          shakeHist.length = 0;
          trigger("spinFall");
          return;
        }
        if (flips >= 3 && dist > 55) {
          lastShakeMs = nowMs;
          shakeHist.length = 0;
          trigger("purr360");
          return;
        }
      }
    }

    function update(dt, nowMs = performance.now()) {
      clipTime += dt;
      if (blend < 1) blend = Math.min(1, blend + dt / blendDur);

      const clip = CLIPS[state] || CLIPS.idle;

      // Fire paw strike hit event at peak impact frame
      if (clip.hitAt && !hitFired && clipTime / clip.duration >= clip.hitAt) {
        hitFired = true;
        const side = state === "pawLeft" ? "left" : state === "pawRight" ? "right" : "both";
        emit("hit", {
          side,
          x: posX + Math.sin(yaw) * 24 * scale,
          y: posY + Math.cos(yaw) * 14 * scale,
        });
      }

      // Patrol walking / stretch duration handling
      if (patrol) {
        if (nowMs >= patrol.until) {
          patrol = null;
          transition("idle", 0.22);
        } else if (!patrol.holdStretch && (state === "walk" || state === "run")) {
          const dx = patrol.targetX - posX;
          if (Math.abs(dx) < 8) {
            patrol.targetX = posX < boundsW * 0.5 ? boundsW * 0.64 : boundsW * 0.28;
          }
          const dir = Math.sign(patrol.targetX - posX) || 1;
          targetYaw = dir > 0 ? Math.PI * 0.42 : -Math.PI * 0.42;
          const speed = (state === "run" ? 130 : 72) * scale;
          posX = clamp(posX + dir * speed * dt, 58, boundsW - 58);
        }
      }

      // Roll timeout & horizontal momentum
      if (state === "roll") {
        posX = clamp(posX + Math.sin(yaw) * 34 * dt, 58, boundsW - 58);
        if (rollUntil > 0 && nowMs >= rollUntil) {
          rollUntil = 0;
          transition("idle", 0.2);
        }
      }

      // Non-looping clip completion
      if (!clip.loop && clipTime >= clip.duration) {
        transition(clip.next || "idle", 0.2);
      }

      // Automatic 3-stage idle rest: idle -> sit -> lieDown -> sleep
      if (!loadingActive && !grabbing && !patrol && (state === "idle" || state === "sit")) {
        idleClock += dt;
        if (state === "idle" && idleClock > 6.5) {
          transition("sit", 0.35);
        } else if (state === "sit" && idleClock > 15.0) {
          transition("lieDown", 0.35);
        }
      }

      // Critically-damped yaw spring
      const err = P.wrap(targetYaw - yaw);
      const omega = 9.0;
      yawVel += (omega * omega * err - 2 * omega * yawVel) * dt;
      yaw = P.wrap(yaw + yawVel * dt);

      const pose = currentPose();
      pose.root.yaw = P.wrap(pose.root.yaw + yaw);

      return {
        pose,
        x: posX,
        y: posY,
        scale,
        state,
        grip: grabbing ? { x: posX + Math.sin(yaw) * 26 * scale, y: posY + 4, g: 1 } : null,
      };
    }

    return {
      update,
      trigger,
      press,
      meow,
      scroll,
      grab,
      drop,
      pointerMove,
      setLoading,
      setCoat(c) { coat = c; },
      setBounds(w, h) { boundsW = w; boundsH = h; },
      setScale(s) { scale = s; },
      on(ev, fn) {
        if (!listeners[ev]) return () => {};
        listeners[ev].add(fn);
        return () => listeners[ev].delete(fn);
      },
      get state() { return state; },
    };
  }

  root.PetController = { create: createController };
})(typeof globalThis !== "undefined" ? globalThis : window);
