import * as THREE from 'three';
import { VRMHumanoid } from '@pixiv/three-vrm';
import { setupNaturalPoseAndBones } from '../avatar-loader.js';

const required=['hips','spine','head','leftUpperArm','leftLowerArm','leftHand','rightUpperArm','rightLowerArm','rightHand','leftUpperLeg','leftLowerLeg','leftFoot','rightUpperLeg','rightLowerLeg','rightFoot'];
const names=new Set([...required,'chest','upperChest','neck','leftEye','rightEye','jaw','leftToes','rightToes','leftShoulder','rightShoulder']);
for(const side of ['left','right']){
  for(const finger of ['Index','Middle','Ring','Little'])for(const joint of ['Proximal','Intermediate','Distal'])names.add(side+finger+joint);
  for(const joint of ['Metacarpal','Proximal','Distal'])names.add(side+'Thumb'+joint);
}

// A shared GLB contains the raw rest skeleton, not a live VRM runtime.
export function createSharedVrmRig(root){
  let model=null;
  root.traverse(o=>{if(o.userData.sharedVrmModel===1&&!model)model=o;});
  if(!model)return null;
  const humanBones={};
  let duplicate=false;
  model.traverse(o=>{
    const name=o.userData.sharedHumanoid;
    if(!names.has(name))return;
    if(humanBones[name]){duplicate=true;return;}
    humanBones[name]={node:o};
  });
  if(duplicate||required.some(name=>!humanBones[name]))return null;
  const parent=model.parent;
  const position=model.position.clone(),rotation=model.quaternion.clone(),scale=model.scale.clone();
  let humanoid;
  // Recreate the normalized rig in original model space, before avatar sizing and VRM0 orientation.
  try{
    model.removeFromParent();
    model.position.set(0,0,0);model.quaternion.identity();model.scale.setScalar(1);
    model.updateMatrixWorld(true);
    humanoid=new VRMHumanoid(humanBones);
  }finally{
    model.position.copy(position);model.quaternion.copy(rotation);model.scale.copy(scale);
    parent?.add(model);
    root.updateMatrixWorld(true);
  }
  model.add(humanoid.normalizedHumanBonesRoot);
  root.updateMatrixWorld(true);
  const rig=setupNaturalPoseAndBones(model,{humanoid});
  if(rig?.leftUpperLeg)rig.hipY=rig.leftUpperLeg.bone.getWorldPosition(new THREE.Vector3()).y;
  humanoid.update();
  return {rig,humanoid};
}
