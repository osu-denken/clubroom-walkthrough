const encoder = new TextEncoder(),
  decoder = new TextDecoder('utf-8', { fatal: true });
const MAGIC = 0x4357;
export const PROTOCOL_VERSION = 10;
const HEADER = 39,
  MAX_ACTION = 1024;
export function encodeState(m) {
  if (
    !Array.isArray(m.p) ||
    m.p.length !== 4 ||
    !m.p.every(Number.isFinite) ||
    m.p.slice(0, 3).some((v) => Math.abs(v) > 32) ||
    !Number.isInteger(m.seq) ||
    m.seq < 0 ||
    m.seq > 0xffffffff
  )
    return null;
  if (
    m.pose &&
    (!Array.isArray(m.pose) ||
      m.pose.length !== 8 ||
      !m.pose.every(Number.isFinite) ||
      m.pose.slice(0, 7).some((v) => v < 0 || v > 1))
  )
    return null;
  const id = encoder.encode(m.id || ''),
    action = encoder.encode(JSON.stringify(m.action ?? null));
  if (id.length > 255 || action.length > MAX_ACTION) return null;
  const b = new ArrayBuffer(HEADER + id.length + action.length),
    d = new DataView(b),
    u = new Uint8Array(b);
  d.setUint16(0, MAGIC, true);
  d.setUint8(2, PROTOCOL_VERSION);
  d.setUint8(3, m.pose ? 1 : 0);
  d.setUint8(4, id.length);
  d.setUint16(5, action.length, true);
  d.setUint32(7, m.seq, true);
  let o = 11;
  for (let i = 0; i < 3; i++, o += 2) d.setInt16(o, Math.round(m.p[i] * 1000), true);
  d.setFloat32(o, m.p[3], true);
  o += 4;
  for (let i = 0; i < 7; i++, o += 2) d.setUint16(o, Math.round((m.pose?.[i] || 0) * 10000), true);
  d.setFloat32(o, m.pose?.[7] || 0, true);
  o += 4;
  u.set(id, o);
  u.set(action, o + id.length);
  return b;
}
export function decodeState(b) {
  try {
    if (!(b instanceof ArrayBuffer) || b.byteLength < HEADER) return null;
    const d = new DataView(b),
      u = new Uint8Array(b);
    if (d.getUint16(0, true) !== MAGIC || d.getUint8(2) !== PROTOCOL_VERSION) return null;
    const flags = d.getUint8(3),
      il = d.getUint8(4),
      al = d.getUint16(5, true),
      seq = d.getUint32(7, true);
    if (flags > 1 || al > MAX_ACTION || b.byteLength !== HEADER + il + al) return null;
    let o = 11;
    const p = [];
    for (let i = 0; i < 3; i++, o += 2) p.push(d.getInt16(o, true) / 1000);
    p.push(d.getFloat32(o, true));
    o += 4;
    const pose = [];
    for (let i = 0; i < 7; i++, o += 2) pose.push(d.getUint16(o, true) / 10000);
    pose.push(d.getFloat32(o, true));
    o += 4;
    if (!p.every(Number.isFinite) || !pose.every(Number.isFinite) || pose.slice(0, 7).some((v) => v > 1)) return null;
    const id = decoder.decode(u.subarray(o, o + il)),
      action = JSON.parse(decoder.decode(u.subarray(o + il)));
    if (action !== null && (typeof action !== 'object' || Array.isArray(action))) return null;
    return { type: 'state', seq, id, p, pose: flags ? pose : null, action };
  } catch {
    return null;
  }
}
