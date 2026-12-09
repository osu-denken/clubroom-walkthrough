import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../js/multiplayer/remote-footsteps.js',import.meta.url),'utf8');
const {nextRemoteFootstep,spatialFootstep}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
test('remote footsteps play once per new step, not on initial connection',()=>{
  const state={};
  assert.equal(nextRemoteFootstep(state,20,0),null);
  assert.equal(nextRemoteFootstep(state,20,50),null);
  assert.equal(nextRemoteFootstep(state,21,200),1);
  assert.equal(nextRemoteFootstep(state,21,400),null);
  assert.equal(nextRemoteFootstep(state,22,600),-1);
  assert.equal(nextRemoteFootstep(state,23,3000),null);
});
test('remote footsteps skip stale bursts and limit playback rate',()=>{
  const state={};
  assert.equal(nextRemoteFootstep(state,0xffffffff,0),null);
  assert.equal(nextRemoteFootstep(state,0,200),-1);
  assert.equal(nextRemoteFootstep(state,1,250),null);
  assert.equal(nextRemoteFootstep(state,50,500),null);
  assert.equal(nextRemoteFootstep(state,51,700),1);
});
test('remote audio attenuates with distance and pans in camera space',()=>{
  const listener={x:0,y:0,z:0},right={x:1,y:0,z:0};
  const near=spatialFootstep({x:1,y:0,z:0},listener,right);
  const far=spatialFootstep({x:-5,y:0,z:0},listener,right);
  assert.equal(near.pan,1);
  assert.equal(far.pan,-1);
  assert.ok(near.gain>far.gain&&far.gain>0);
  assert.equal(spatialFootstep({x:10,y:0,z:0},listener,right).gain,0);
});
