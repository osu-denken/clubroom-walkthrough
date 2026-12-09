const KEY = 'clubroom-walkthrough:avatar-sharing:v1';
const modes = new Set(['private', 'public']);
const qualities = new Set(['original', 'high', 'medium', 'low']);
export function validateSharePreference(value) {
  if (
    !value ||
    !modes.has(value.mode) ||
    !qualities.has(value.quality) ||
    typeof value.source !== 'string' ||
    !/^([a-f0-9]{64}):[01]*:\d+$/.test(value.source) ||
    value.source.length > 12000
  )
    return null;
  return { source: value.source, mode: value.mode, quality: value.quality };
}
export function readSharePreference(storage) {
  try {
    return validateSharePreference(JSON.parse(storage.getItem(KEY) || 'null'));
  } catch {
    return null;
  }
}
export function writeSharePreference(storage, value) {
  try {
    const preference = validateSharePreference(value);
    if (preference) storage.setItem(KEY, JSON.stringify(preference));
    else storage.removeItem(KEY);
  } catch {}
}
export function matchSharePreference(value, source) {
  const preference = validateSharePreference(value);
  return preference && preference.source === source ? preference : null;
}
