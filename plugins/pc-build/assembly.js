// 組み立て中の PC の規則。作業できるのは同時に1人だけで、取り付けたパーツと電源の状態を共有する。
//   parts: 取り付けたパーツ（取り付けた順）/ powered: 電源が入っているか
//   worker: 作業中の参加者 / step: 作業中の手順（{ part }。part が null なら電源の操作）
import { EntityObject } from 'metaroom';

export class PcAssembly extends EntityObject {
  static state = { parts: [], powered: false, worker: null, step: null };
  static actions = {
    claim: { reach: Infinity },
    release: { reach: Infinity },
    start: { accepts: (value) => value?.part === null || typeof value?.part === 'string', reach: Infinity },
    finish: { reach: Infinity },
    reset: { reach: Infinity }
  };

  // partIds: 取り付けられるパーツの一覧
  constructor(partIds) {
    super();
    this.partIds = partIds;
  }
  claim(player) {
    if (this.state.worker && this.state.worker !== player.id) return this.refuse('pc-build.inUse');
    this.state.worker = player.id;
  }
  release(player) {
    if (this.state.worker !== player.id) return;
    this.state.worker = null;
    this.state.step = null;
  }
  start(player, { part }) {
    const { worker, parts, powered } = this.state;
    if (worker !== player.id) return this.refuse('pc-build.inUse');
    if (part !== null && (powered || parts.includes(part) || !this.partIds.includes(part)))
      return this.refuse('object.unavailable');
    this.state.step = { part };
  }
  finish(player) {
    const { worker, step } = this.state;
    if (worker !== player.id) return this.refuse('pc-build.inUse');
    if (step?.part === null) this.state.powered = !this.state.powered;
    else if (step) this.state.parts.push(step.part);
    this.release(player);
  }
  reset(player) {
    if (this.state.worker && this.state.worker !== player.id) return this.refuse('pc-build.inUse');
    Object.assign(this.state, { parts: [], powered: false, worker: null, step: null });
  }
  playerLeft(player) {
    this.release(player);
  }
}
