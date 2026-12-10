import chat, { lang } from 'metaroom/plugins/chat';
import { host } from './plugin-host.js';
import { addLang, t } from './i18n.js';
import { pluginConfig } from './plugin-config.js';

// metaroom の chat プラグインを、部室の画面に組み込む
// 送信した発言は window の 'chat-send'（detail: 文字列）として multiplayer.js に渡す
addLang(lang);
host.use(
  chat({
  config: pluginConfig('chat'),
  t,
  onSend: (text) => window.dispatchEvent(new CustomEvent('chat-send', { detail: text })),
    toolbar: document.querySelector('.toolbar')
  })
);
const { overlay, bubbles } = host.plugins.get('chat');

export const openChat = overlay.open;
export const closeChat = overlay.close;
export const isChatOpen = overlay.isOpen;
export const showChatMessage = overlay.show;
export const showChatBubble = bubbles.show;
export const removeChatBubble = bubbles.remove;
