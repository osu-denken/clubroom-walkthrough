// 参加者全員で共有する、入り切りだけの状態（照明・扇風機・冷蔵庫やラックの扉）。
// 操作できる距離と条件は、操作を出すプラグインが決める
import { EntityObject } from 'metaroom';

export class Switch extends EntityObject {
  static state = { on: false };
  static actions = { set: { accepts: (on) => typeof on === 'boolean', reach: Infinity } };
  get on() {
    return this.state.on;
  }
  set(_player, on) {
    this.state.on = on;
  }
}
