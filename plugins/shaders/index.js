// 見た目（シェーダー）の切り替え。設定画面の「シェーダー」で、登録した見た目から選ぶ。
// 「なし」は効果を通さずに描画する。既定の「シンプル」は薄い影だけ、「リッチ」は影と画面全体の効果を加える。
// 「カスタム」は、画面で入力した GLSL を通す（custom.js）。
//
// 登録先 shader-style: 見た目。{ label, order?, objects?（家具の艶と縁の光の強さ。0〜1）, create?(context) }
//   create は画面全体の効果を作り、{ render(draw, camera), dispose() } を返す。選んだときに作り、ほかを選ぶと片付ける。
//   draw() は今のレンダーターゲットに 1 フレームを描画する
// options（config/shaders.json）: style: 選んでいないときの見た目（既定 simple）
import { loadPref, savePref } from 'metaroom/prefs.js';
import { checkCode, createCustomStyle, SAMPLE_CODE } from './custom.js';
import { openCodeEditor } from './editor.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { createRichStyle } from './rich.js';
import { createShadows } from './shadows.js';

export const lang = { ja_jp, en_us };

const NONE = 'none';
const CUSTOM = 'custom';
// 元の明るさに近いまま、薄く、縁をあまりぼかさない影だけを付ける。影は小さい画像に描く
const SIMPLE_SHADOWS = { ambient: 0.92, direct: 1.2, size: 1024, blur: 1 };

export default function shaders({ style: initial = 'simple' } = {}) {
  return {
    id: 'shaders',
    lang,
    setup(context) {
      const { renderer, t, dialog, hooks } = context;
      context.defineRegistry('shader-style');
      const styles = context.registry('shader-style');
      context.register('shader-style', NONE, { label: t('shaders.none'), order: 0 });
      context.register('shader-style', 'simple', {
        label: t('shaders.simple'),
        order: 10,
        create: (c) => createShadows(c, SIMPLE_SHADOWS)
      });
      context.register('shader-style', 'rich', {
        label: t('shaders.rich'),
        order: 20,
        objects: 1,
        create: createRichStyle
      });
      let code = loadPref('shader-code', SAMPLE_CODE, (value) => typeof value === 'string');
      const draft = { code };
      context.register('shader-style', CUSTOM, {
        label: t('shaders.custom'),
        order: 90,
        create: (c) => createCustomStyle(c, code, createShadows(c, SIMPLE_SHADOWS))
      });

      let selected = loadPref('shader-style', initial, (value) => typeof value === 'string');
      const current = () => (styles.has(selected) ? selected : NONE);
      // 作った画面全体の効果。{ id, effect }
      let active = null;
      function discard() {
        active?.effect?.dispose();
        active = null;
      }
      function effect() {
        const id = current();
        if (active?.id !== id) {
          discard();
          active = { id, effect: styles.get(id).create?.(context) ?? null };
        }
        return active.effect;
      }

      // 家具の素材に、艶と縁の光を加える。強さが 0 の間は元の色のまま。
      // 同じ素材は、加えた後も共有する（描画をまとめるため）
      const strength = { value: 0 };
      const extended = new Map();
      context.hooks.filter('object:material', (material) => {
        if (!material.isMeshLambertMaterial) return material;
        if (!extended.has(material))
          extended.set(material, context.shaders.extend(material, 'shaders/furniture', { uniforms: { strength } }));
        return extended.get(material);
      });

      context.hooks.filter('render:frame', (draw, camera) => () => {
        strength.value = styles.get(current()).objects ?? 0;
        // VR では左右の目の描画先を three.js が管理するため、画面全体の効果を通さない
        const screen = renderer.xr.isPresenting ? null : effect();
        return screen ? screen.render(draw, camera) : draw();
      });
      context.onDispose(discard);

      function set(id) {
        selected = id;
        savePref('shader-style', id);
      }
      // エラーのあるコードは保存せず、今の見た目のままにする
      function applyCode(next) {
        const error = checkCode(context, next);
        if (error !== null) return error;
        code = next;
        savePref('shader-code', code);
        discard();
        set(CUSTOM);
        return null;
      }
      // 重すぎるコードで描画が止まったときに、次の起動でも止まらないようにする
      const onContextLost = () => {
        if (current() === CUSTOM && !document.hidden) set(NONE);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);
      context.onDispose(() => renderer.domElement.removeEventListener('webglcontextlost', onContextLost));
      context.settings.addSection({
        id: 'shaders',
        order: 15,
        label: t('shaders.title'),
        icon: 'display',
        items: () => [
          {
            type: 'select',
            label: t('shaders.style'),
            options: Object.fromEntries(
              [...styles.entries()]
                .sort(([, a], [, b]) => (a.order ?? 50) - (b.order ?? 50))
                .map(([id, style]) => [id, style.label ?? id])
            ),
            value: current,
            set
          },
          {
            type: 'button',
            label: t('shaders.code'),
            note: t('shaders.codeNote'),
            button: t('shaders.edit'),
            run() {
              dialog.closeDialog();
              openCodeEditor({ dialog, t, hooks, draft, sample: SAMPLE_CODE, apply: applyCode });
            }
          }
        ]
      });
      return { current, set };
    }
  };
}
