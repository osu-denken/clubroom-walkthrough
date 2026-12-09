import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const js=await readFile(new URL('../js/multiplayer/avatar-share-preference.js',import.meta.url),'utf8');
const {readSharePreference,writeSharePreference,matchSharePreference}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const source='a'.repeat(64)+':101:0';
const choice={source,mode:'private',quality:'medium'};
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
test('sharing approval persists only settings for an exact model identity',()=>{
  const st=storage();writeSharePreference(st,{...choice,bytes:new ArrayBuffer(10),key:'secret'});
  assert.deepEqual(readSharePreference(st),choice);
  assert.deepEqual(matchSharePreference(readSharePreference(st),source),choice);
  assert.equal(matchSharePreference(readSharePreference(st),'b'.repeat(64)+':101:0'),null);
  assert.equal(matchSharePreference(readSharePreference(st),'a'.repeat(64)+':101:1'),null);
  writeSharePreference(st,null);assert.equal(readSharePreference(st),null);
});
test('invalid and unavailable storage never approves sharing',()=>{
  const st=storage();writeSharePreference(st,{...choice,mode:'invalid'});
  assert.equal(readSharePreference(st),null);
  assert.equal(readSharePreference({getItem(){throw Error('denied');}}),null);
});
