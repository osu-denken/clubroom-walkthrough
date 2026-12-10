import { lang as coreLang } from 'metaroom/lang/index.js';
import { createTranslator, localeFromLanguage } from 'metaroom/i18n.js';

// 表示する言語の文字列。プラグインの lang/ を追加して使う
const LOCALES = ['ja_jp', 'en_us'];
export const translator = createTranslator(localeFromLanguage(navigator.language, LOCALES));
export const t = translator.t;

// metaroom のコアの文字列（metaroom.*）
addLang(coreLang);

// プラグインの lang（{ ja_jp: {...}, en_us: {...} }）を登録する
export function addLang(lang) {
  for (const [name, entries] of Object.entries(lang)) translator.add(name, entries);
}
