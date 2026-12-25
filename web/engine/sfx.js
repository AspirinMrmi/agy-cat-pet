/**
 * 100% original procedural WebAudio synthesizer for all 7 species (MIT License).
 * Zero external or third-party audio files required.
 */
(function (root) {
  "use strict";

  function createSFX() {
    let enabled = true;
    let ac = null;
    let master = null;
    let lastTime = 0;

    function ensure() {
      if (!enabled || (typeof document !== "undefined" && document.hidden)) return null;
      if (!ac) {
        const Ctx = root.AudioContext || root.webkitAudioContext;
        if (!Ctx) return null;
        ac = new Ctx();
        master = ac.createGain();
        master.gain.value = 0.65;
        master.connect(ac.destination);
      }
      if (ac.state === "suspended") ac.resume().catch(() => {});
      return ac;
    }

    function playVocal(coatId) {
      const nowMs = performance.now();
      if (nowMs - lastTime < 150) return;
      const c = ensure();
      if (!c) return;
      lastTime = nowMs;

      const sp = root.PetSpecies.get(coatId);
      const pitch = sp.pitch || 1;
      const t = c.currentTime;

      if (sp.family === "cat") {
        // Two-formant expressive meow glide
        const osc1 = c.createOscillator();
        const osc2 = c.createOscillator();
        const filt = c.createBiquadFilter();
        const g = c.createGain();
        osc1.type = "triangle";
        osc2.type = "sine";
        osc1.frequency.setValueAtTime(520 * pitch, t);
        osc1.frequency.exponentialRampToValueAtTime(840 * pitch, t + 0.11);
        osc1.frequency.exponentialRampToValueAtTime(450 * pitch, t + 0.36);
        osc2.frequency.setValueAtTime(1040 * pitch, t);
        osc2.frequency.exponentialRampToValueAtTime(1600 * pitch, t + 0.11);
        osc2.frequency.exponentialRampToValueAtTime(880 * pitch, t + 0.36);
        filt.type = "bandpass";
        filt.frequency.setValueAtTime(1200 * pitch, t);
        filt.Q.value = 1.5;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.14, t + 0.045);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
        osc1.connect(filt); osc2.connect(filt); filt.connect(g); g.connect(master);
        osc1.start(t); osc2.start(t); osc1.stop(t + 0.4); osc2.stop(t + 0.4);
      } else if (sp.family === "dog" || sp.family === "pug" || sp.family === "dachshund") {
        // Playful double-bark ("woof-woof" / "arf-arf" / "ruff-ruff")
        for (const off of [0, 0.22]) {
          const osc = c.createOscillator();
          const filt = c.createBiquadFilter();
          const g = c.createGain();
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(240 * pitch, t + off);
          osc.frequency.exponentialRampToValueAtTime(360 * pitch, t + off + 0.04);
          osc.frequency.exponentialRampToValueAtTime(135 * pitch, t + off + 0.14);
          filt.type = "lowpass";
          filt.frequency.setValueAtTime(950 * pitch, t + off);
          g.gain.setValueAtTime(0.0001, t + off);
          g.gain.linearRampToValueAtTime(0.14, t + off + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.16);
          osc.connect(filt); filt.connect(g); g.connect(master);
          osc.start(t + off); osc.stop(t + off + 0.17);
        }
      } else if (sp.family === "hamster") {
        // Cute high-pitched double squeak
        for (const off of [0, 0.14]) {
          const osc = c.createOscillator();
          const g = c.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(1450, t + off);
          osc.frequency.exponentialRampToValueAtTime(2350, t + off + 0.05);
          osc.frequency.exponentialRampToValueAtTime(1700, t + off + 0.1);
          g.gain.setValueAtTime(0.0001, t + off);
          g.gain.linearRampToValueAtTime(0.09, t + off + 0.015);
          g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.11);
          osc.connect(g); g.connect(master);
          osc.start(t + off); osc.stop(t + off + 0.12);
        }
      } else if (sp.family === "rabbit") {
        // Soft punchy foot thump
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(145, t + 0.06);
        osc.frequency.exponentialRampToValueAtTime(48, t + 0.18);
        g.gain.setValueAtTime(0.0001, t + 0.06);
        g.gain.linearRampToValueAtTime(0.22, t + 0.07);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        osc.connect(g); g.connect(master);
        osc.start(t + 0.06); osc.stop(t + 0.24);
      }
    }

    function playFX(kind) {
      const c = ensure();
      if (!c) return;
      const t = c.currentTime;

      if (kind === "pat" || kind === "pats") {
        const hits = kind === "pats" ? [0, 0.075] : [0];
        for (const off of hits) {
          const osc = c.createOscillator();
          const g = c.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(220, t + off);
          osc.frequency.exponentialRampToValueAtTime(80, t + off + 0.055);
          g.gain.setValueAtTime(0.09, t + off);
          g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.065);
          osc.connect(g); g.connect(master);
          osc.start(t + off); osc.stop(t + off + 0.07);
        }
      } else if (kind === "purr") {
        const osc = c.createOscillator();
        const lfo = c.createOscillator();
        const lfoG = c.createGain();
        const g = c.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(92, t);
        lfo.frequency.setValueAtTime(25, t);
        lfoG.gain.setValueAtTime(0.04, t);
        g.gain.setValueAtTime(0.06, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
        lfo.connect(lfoG); lfoG.connect(g.gain);
        osc.connect(g); g.connect(master);
        osc.start(t); lfo.start(t); osc.stop(t + 0.68); lfo.stop(t + 0.68);
      } else if (kind === "dizzy") {
        const osc = c.createOscillator();
        const lfo = c.createOscillator();
        const lfoG = c.createGain();
        const g = c.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(520, t);
        osc.frequency.exponentialRampToValueAtTime(210, t + 0.44);
        lfo.frequency.setValueAtTime(22, t);
        lfoG.gain.setValueAtTime(40, t);
        g.gain.setValueAtTime(0.09, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.46);
        lfo.connect(lfoG); lfoG.connect(osc.frequency);
        osc.connect(g); g.connect(master);
        osc.start(t); lfo.start(t); osc.stop(t + 0.48); lfo.stop(t + 0.48);
      } else if (kind === "roll") {
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(260, t);
        osc.frequency.exponentialRampToValueAtTime(480, t + 0.16);
        osc.frequency.exponentialRampToValueAtTime(220, t + 0.34);
        g.gain.setValueAtTime(0.06, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
        osc.connect(g); g.connect(master);
        osc.start(t); osc.stop(t + 0.38);
      }
    }

    return {
      unlock: ensure,
      playVocal,
      playFX,
      setEnabled(v) { enabled = !!v; },
    };
  }

  root.PetSFX = { create: createSFX };
})(typeof globalThis !== "undefined" ? globalThis : window);
