// PC の組み立てのプラグイン。組み立て台（ケース・パーツ・手順の動き）を作る。
// 置き場所・パーツの所持・効果音は、利用する側が createPcBuild に渡す
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { createPcBuild } from './pc-build.js';

export const lang = { ja_jp, en_us };
export { createPcBuild };
