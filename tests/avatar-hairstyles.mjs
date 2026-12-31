import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { cleanCustomValue, readCustomization, visibleNodes, wornZones } from 'metaroom/avatar/appearance-model.js';

for (const avatar of ['kernel', 'pixel', 'shell', 'voxel']) {
  test(`${avatar} の髪型と丸メガネを独立して切り替えられる`, async () => {
    const bytes = await readFile(new URL(`../avatars/${avatar}.vrm`, import.meta.url));
    const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
    const definition = readCustomization({ json });
    const options = (id) => definition.choices.find((choice) => choice.id === id).options;
    const fronts = options('hair');
    const backs = options('backHair');
    assert.deepEqual(fronts.map(({ id }) => id), ['standardHair', 'parallelHair', 'bobHair', 'twinHair', 'mashHair', 'wolfHair']);
    assert.deepEqual(backs.map(({ id }) => id), ['standardBack', 'bobBack', 'mashBack', 'wolfBack']);
    for (const side of ['L', 'R']) {
      assert.deepEqual(options('hairTie' + side).map(({ id }) => id), ['none', 'halfTwin']);
    }
    const all = definition.toggles.find(({ id }) => id === 'hair').nodes;
    const meshes = new Set(json.nodes.filter(({ mesh }) => mesh !== undefined).map(({ name }) => name));
    const expected = [...fronts, ...backs].flatMap(({ nodes }) => nodes).concat('Hair Tie L', 'Hair Tie R');
    assert.deepEqual([...all].sort(), expected.sort());
    for (const name of [...all, 'Glasses']) assert.ok(meshes.has(name), name);
    const initial = visibleNodes(definition, cleanCustomValue(definition, {}));
    assert.deepEqual(all.filter((name) => initial.get(name)), ['Hair', 'Hair Bangs']);
    assert.equal(initial.get('Glasses'), false);

    for (const front of fronts) {
      for (const back of backs) {
        for (const sides of ['', 'L', 'R', 'LR']) {
          const selected = [...front.nodes, ...back.nodes, ...[...sides].map((side) => 'Hair Tie ' + side)].sort();
          for (const glasses of [false, true]) {
            const choices = { hair: front.id, backHair: back.id };
            for (const side of sides) choices['hairTie' + side] = 'halfTwin';
            if (glasses) choices.glasses = 'roundGlasses';
            const value = cleanCustomValue(definition, { choices });
            const zones = wornZones(definition, value).map(({ id }) => id);
            assert.ok(zones.includes('hair') && zones.includes('hairTip'));
            for (const hidden of [[], ['hair']]) {
              const visible = visibleNodes(definition, { ...value, hidden });
              assert.deepEqual(all.filter((node) => visible.get(node)).sort(), hidden.length ? [] : selected);
              assert.equal(visible.get('Glasses'), glasses);
            }
          }
        }
      }
    }
  });
}
