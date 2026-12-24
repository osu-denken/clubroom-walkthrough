// 通り抜けるための扉。通っている参加者が1人でもいる間は開き、全員が通り終えると閉まる。
// 通っている途中で接続が切れた参加者は、数えない
import { EntityObject } from 'metaroom';

export class Doorway extends EntityObject {
  static state = { users: [] };
  static actions = { enter: { reach: Infinity }, leave: { reach: Infinity } };
  get open() {
    return this.state.users.length > 0;
  }
  // id 以外に、通っている参加者がいるか
  usedByOthers(id) {
    return this.state.users.some((user) => user !== id);
  }
  enter(player) {
    if (!this.state.users.includes(player.id)) this.state.users.push(player.id);
  }
  leave(player) {
    this.state.users = this.state.users.filter((id) => id !== player.id);
  }
  playerLeft(player) {
    this.leave(player);
  }
}
