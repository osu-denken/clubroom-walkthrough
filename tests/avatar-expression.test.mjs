import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source=await readFile(new URL('../js/avatar/avatar-expression.js',import.meta.url),'utf8');
const {createExpressionController}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
function avatar(base=0){const mesh={uuid:'face',morphTargetInfluences:[base]};const controller=createExpressionController(new Map([['happy',[{mesh,index:0,base}]],['sad',[{mesh,index:0,base}]]]));return {mesh,controller};}
test('independent avatars and neutral baseline',()=>{const a=avatar(.2),b=avatar(.2);a.controller.update(1,{expression:'happy',blink:false});b.controller.update(1,{blink:false});assert.ok(a.mesh.morphTargetInfluences[0]>.99);assert.equal(b.mesh.morphTargetInfluences[0],.2);a.controller.update(2,{blink:false});assert.ok(Math.abs(a.mesh.morphTargetInfluences[0]-.2)<1e-8);});
test('overlapping bindings use maximum rather than sum',()=>{const a=avatar();a.controller.update(1,{expression:'happy',face:{sad:1},blink:false});assert.ok(a.mesh.morphTargetInfluences[0]<=1);});
