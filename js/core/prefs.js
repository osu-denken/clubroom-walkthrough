// 設定をブラウザーに保存する（保存できない環境では、その回だけ有効にする）
const PREFIX = 'clubroom-walkthrough:';

export function loadPref(name, fallback, valid = () => true) {
  try {
    const raw = localStorage.getItem(PREFIX + name);
    if (raw === null) return fallback;
    const value = JSON.parse(raw);
    return typeof value === typeof fallback && valid(value) ? value : fallback;
  } catch {
    return fallback;
  }
}
export function savePref(name, value) {
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(value));
  } catch {}
}
