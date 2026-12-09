// マルチプレイのチャットと表示名。
// 参加者はホストへ送信し、ホストが送信者の ID を付けて全員へ中継する（ID のなりすましを防ぐ）
export const MAX_NAME_LENGTH = 24;
export const MAX_TEXT_LENGTH = 200;
export const MIN_INTERVAL_MS = 500; // 1人あたりの送信間隔の下限
const NAME_KEY = 'clubroom-walkthrough:player-name';

// 制御文字を除いて前後の空白を詰め、長さを制限する。空になれば null
export function cleanText(value, max) {
  if (typeof value !== 'string') return null;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: 制御文字を取り除くため
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  return text || null;
}

// 受け取ったチャットのメッセージを検査し、表示できる形にする
export function validateChat(message) {
  if (!message || message.type !== 'chat') return null;
  const text = cleanText(message.text, MAX_TEXT_LENGTH);
  if (!text) return null;
  return { text, name: cleanText(message.name, MAX_NAME_LENGTH) };
}

export function loadName(storage) {
  try {
    return cleanText(storage.getItem(NAME_KEY), MAX_NAME_LENGTH) || '';
  } catch {
    return '';
  }
}
export function saveName(storage, name) {
  try {
    const value = cleanText(name, MAX_NAME_LENGTH);
    if (value) storage.setItem(NAME_KEY, value);
    else storage.removeItem(NAME_KEY);
  } catch {}
}

// 送信者ごとの間隔を確認する（ホストで使用する）
export function createRateLimiter(interval = MIN_INTERVAL_MS, now = () => performance.now()) {
  const last = new Map();
  return {
    allow(id) {
      const t = now();
      if (t - (last.get(id) ?? -Infinity) < interval) return false;
      last.set(id, t);
      return true;
    },
    forget(id) {
      last.delete(id);
    }
  };
}
