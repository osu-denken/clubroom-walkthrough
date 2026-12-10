import { createPluginHost } from 'metaroom';
import { t } from './i18n.js';

// 部室のプラグインのホスト。プラグインの登録先（host.registries）とフック（hooks）をここから使う
export const host = createPluginHost({ t });
export const hooks = host.hooks;
