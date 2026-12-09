const EXPRESSION_FADE = 12;
const AUTO_BLINK_CLOSE_SECONDS = 0.075,
  AUTO_BLINK_OPEN_SECONDS = 0.12;
const nextAutoBlinkDelay = () => 2.5 + Math.random() * 3.5;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const smoothstep = (x, min, max) => {
  const t = Math.max(0, Math.min(1, (x - min) / (max - min)));
  return t * t * (3 - 2 * t);
};
export function createExpressionController(targets, vrm = null) {
  const manual = new Map(),
    tracked = new Map();
  let delay = nextAutoBlinkDelay(),
    elapsed = null;
  return {
    update(dt, { expression = null, face = {}, blink = true } = {}) {
      let automatic = 0;
      if (blink && targets.has('blink')) {
        if (elapsed === null) {
          delay -= dt;
          if (delay <= 0) elapsed = 0;
        }
        if (elapsed !== null) {
          elapsed += dt;
          if (elapsed < AUTO_BLINK_CLOSE_SECONDS) automatic = smoothstep(elapsed / AUTO_BLINK_CLOSE_SECONDS, 0, 1);
          else if (elapsed < AUTO_BLINK_CLOSE_SECONDS + AUTO_BLINK_OPEN_SECONDS)
            automatic = 1 - smoothstep((elapsed - AUTO_BLINK_CLOSE_SECONDS) / AUTO_BLINK_OPEN_SECONDS, 0, 1);
          else {
            elapsed = null;
            delay = Math.random() < 0.12 ? 0.2 + Math.random() * 0.18 : nextAutoBlinkDelay();
          }
        }
      } else {
        elapsed = null;
      }
      const values = new Map();
      targets.forEach((bindings, id) => {
        const mw = damp(manual.get(id) || 0, id === expression ? 1 : 0, EXPRESSION_FADE, dt);
        const tw = damp(tracked.get(id) || 0, Object.hasOwn(face, id) ? face[id] : 0, id === 'blink' ? 35 : 12, dt);
        manual.set(id, mw);
        tracked.set(id, tw);
        const w = Math.max(mw, tw, id === 'blink' ? automatic : 0);
        if (typeof bindings === 'string') {
          vrm?.expressionManager.setValue(bindings, w);
          return;
        }
        for (const t of bindings) {
          const key = t.mesh.uuid + ':' + t.index,
            v = t.base + (1 - t.base) * w * (t.weight ?? 1);
          if (!values.has(key) || values.get(key).v < v) values.set(key, { t, v });
        }
      });
      for (const { t, v } of values.values()) t.mesh.morphTargetInfluences[t.index] = v;
    }
  };
}
