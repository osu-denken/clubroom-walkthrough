// アイテムの全回収と、自作PCの初回起動を知らせる。通知の表示は metaroom の achievements プラグインが行う
import { createAchievements } from 'metaroom/plugins/achievements/index.js';
import { playSfx } from '../../audio.js';

const achievements = createAchievements({
  onShow: ({ icon }) => playSfx('achievements/achievement', icon === 'computer' ? 0.63 : 0.025)
});
export const showAchievement = achievements.show;
