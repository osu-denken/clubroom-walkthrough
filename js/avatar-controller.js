import * as THREE from 'three';
import { applyBodyPose, getLocalPoseContext, applyAvatarHeadLook, updateHeadLook, updateRemoteHandTargets, resolveSharedEmote } from './pose.js';
import { createExpressionController } from './avatar-expression.js';
import { collectMorphTargets, updateExpression } from '../avatar-loader.js';

export class AvatarController {
  constructor({root,actor=root,rig=null,height=1.6,local=false}={}){
    this.root=root;this.actor=actor;this.rig=rig;this.height=height;this.local=local;
    this.hands={};this.look=[0,0];
    this.expression=local?null:createExpressionController(collectMorphTargets(root));
  }
  update(dt,{pose,action={},actionAge=0}={}){
    if(this.local){
      if(pose){const [sit,,,,walk,run,sprint,phase]=pose;applyBodyPose(phase,walk,run,sprint,sit,dt,getLocalPoseContext());}
      updateHeadLook(dt);updateExpression(dt);return;
    }
    if(this.rig&&pose){
      const [sit,crouch,deep,prone,walk,run,sprint,phase]=pose;
      this.root.position.set(0,0,0);this.root.rotation.set(0,0,0);
      updateRemoteHandTargets(this.hands,action.hands);
      const def=resolveSharedEmote(action.id,action.params||{}),t=(action.t||0)+Math.max(0,actionAge);
      const active=def&&t<def.duration;
      const fade=def?.blendTime||.25;
      const blend=active?Math.max(0,Math.min(1,t/fade,(def.duration-t)/fade)):0;
      applyBodyPose(phase,walk,run,sprint,sit,dt,{root:this.root,actor:this.actor,rig:this.rig,hands:this.hands,height:this.height,hipY:this.rig.hipY||.8,crouch,deep,prone,tuck:action.tuck||0,floor:action.floor,emote:{id:active?action.id:null,def:active?def:null,t,blend,params:action.params,prone}});
      for(let i=0;i<2;i++)this.look[i]=THREE.MathUtils.damp(this.look[i],action.look?.[i]||0,12,dt);
      applyAvatarHeadLook(this.rig,this.actor,this.root,this.look[0],this.look[1],prone);
    }
    this.expression.update(dt,{expression:action.expression,face:action.face||{},blink:action.blink!==false});
  }
}
export const localAvatarController=new AvatarController({local:true});
