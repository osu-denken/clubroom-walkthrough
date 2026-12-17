// 「カスタム」のコードを入力する画面。部屋を見ながら書けるよう、画面の端に置く
import { createElement as el } from 'metaroom/util.js';
import './style.css';

// draft: 編集中の { code }。閉じても残す / sample: 最初のコード
// apply(code): 適用し、エラーの文章を返す（なければ null）
export function openCodeEditor({ dialog, t, hooks, draft, sample, apply }) {
  const body = el('div', 'shader-editor');
  const area = el('textarea', '', { value: draft.code, spellcheck: false, wrap: 'off' });
  area.setAttribute('aria-label', t('shaders.code'));
  area.setAttribute('autocapitalize', 'off');
  const result = el('output');
  const run = el('button', 'btn', { type: 'button', textContent: t('shaders.apply') });
  const reset = el('button', 'btn', { type: 'button', textContent: t('shaders.reset') });
  const buttons = el('div', 'shader-editor-buttons');
  buttons.append(run, reset);
  body.append(area, result, buttons);

  function submit() {
    const error = apply(draft.code);
    result.textContent = error ?? t('shaders.applied');
    result.toggleAttribute('data-error', error !== null);
  }
  area.addEventListener('input', () => {
    draft.code = area.value;
    result.textContent = '';
  });
  area.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
    }
  });
  run.addEventListener('click', submit);
  reset.addEventListener('click', () => {
    draft.code = sample;
    area.value = sample;
    result.textContent = '';
  });
  // 背景のドラッグで視点を回す。渡しておくと、背景を押しても閉じない
  const onDrag = (dx, dy) => hooks.emit('look:rotate', { dx: dx * 0.005, dy: dy * 0.005 });
  if (dialog.openDialog('shader-code', t('shaders.code'), body, null, { onDrag })) area.focus();
}
