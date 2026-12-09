import * as THREE from 'three';
// Preserve MToon using the standard VRMC_materials_mtoon extension.
const numeric=['shadingShiftFactor','shadingToonyFactor','giEqualizationFactor','rimLightingMixFactor','parametricRimFresnelPowerFactor','parametricRimLiftFactor','outlineWidthFactor','outlineLightingMixFactor','uvAnimationScrollXSpeedFactor','uvAnimationScrollYSpeedFactor','uvAnimationRotationSpeedFactor'];
const colors=['shadeColorFactor','matcapFactor','parametricRimColorFactor','outlineColorFactor'];
const textures=['shadeMultiplyTexture','shadingShiftTexture','matcapTexture','rimMultiplyTexture','outlineWidthMultiplyTexture','uvAnimationMaskTexture'];
const extensionName='VRMC_materials_mtoon';
export function registerMToonExporter(exporter,sourceMaterials,renderOrders){
  exporter.register(writer=>({
    writeMaterial(material,definition){
      const source=sourceMaterials.get(material);
      if(!source?.isMToonMaterial)return;
      const transparentWithZWrite=!!source.transparent&&!!source.depthWrite;
      const extension={specVersion:'1.0',transparentWithZWrite,renderQueueOffsetNumber:Math.round(Math.max(transparentWithZWrite?0:-9,Math.min(transparentWithZWrite?9:0,(renderOrders.get(source)??(transparentWithZWrite?0:19))-(transparentWithZWrite?0:19)))),outlineWidthMode:source.outlineWidthMode||'none'};
      for(const key of numeric)if(Number.isFinite(source[key]))extension[key]=source[key];
      for(const key of colors)if(source[key]?.isColor)extension[key]=source[key].toArray();
      for(const key of textures){
        const texture=source[key];if(!texture?.isTexture||!texture.image)continue;
        const info={index:writer.processTexture(texture),texCoord:texture.channel||0};
        writer.applyTextureTransform(info,texture);
        if(key==='shadingShiftTexture'&&Number.isFinite(source.shadingShiftTextureScale))info.scale=source.shadingShiftTextureScale;
        extension[key]=info;
      }
      (definition.extensions??={})[extensionName]=extension;
      writer.extensionsUsed[extensionName]=true;
    }
  }));
  return exporter;
}

 // glTF cannot represent material visibility, BackSide, or Three-specific depth settings.
export function captureMaterialState(material){
  return {type:material.type,visible:material.visible!==false,side:material.side,
    alphaTest:material.alphaTest,alphaToCoverage:material.alphaToCoverage===true,
    transparent:material.transparent===true,depthWrite:material.depthWrite!==false,
    depthTest:material.depthTest!==false,depthFunc:material.depthFunc};
}
export function restoreSharedMaterialState(root){
  const replacements=new Map();
  const restore=m=>{
    if(!m)return m;
    if(replacements.has(m))return replacements.get(m);
    const state=m.userData?.sharedMaterial;
    if(!state||typeof state!=='object')return m;
    let result=m;
    // The local FBX renderer uses Lambert, not the PBR material selected by GLTFLoader.
    if(state.type==='MeshLambertMaterial'&&!m.isMeshLambertMaterial&&!m.isMToonMaterial){
      result=new THREE.MeshLambertMaterial();
      THREE.Material.prototype.copy.call(result,m);
      for(const key of ['map','lightMap','lightMapIntensity','aoMap','aoMapIntensity','emissiveMap','emissiveIntensity','alphaMap','envMap','wireframe','flatShading','fog'])if(key in m&&key in result)result[key]=m[key];
      result.color.copy(m.color);
      if(m.emissive)result.emissive.copy(m.emissive);
    }
    result.visible=state.visible!==false;
    if(!result.isOutline&&[THREE.FrontSide,THREE.BackSide,THREE.DoubleSide].includes(state.side))result.side=state.side;
    if(Number.isFinite(state.alphaTest))result.alphaTest=Math.max(0,Math.min(1,state.alphaTest));
    if(typeof state.transparent==='boolean')result.transparent=state.transparent;
    if(typeof state.depthWrite==='boolean')result.depthWrite=state.depthWrite;
    if(typeof state.depthTest==='boolean')result.depthTest=state.depthTest;
    if(Number.isInteger(state.depthFunc)&&state.depthFunc>=0&&state.depthFunc<=7)result.depthFunc=state.depthFunc;
    result.alphaToCoverage=state.alphaToCoverage===true;
    result.needsUpdate=true;
    replacements.set(m,result);
    return result;
  };
  root.traverse(node=>{
    if(!node.isMesh)return;
    node.material=Array.isArray(node.material)?node.material.map(restore):restore(node.material);
    const order=node.userData.sharedRenderOrder;
    if(Number.isFinite(order))node.renderOrder=Math.max(-1000,Math.min(1000,order));
  });
  // GLTFLoader splits a multi-material mesh into a group of mesh primitives;
  // node extras belong to the group, not the individual primitives.
  root.traverse(node=>{
    if(node.isMesh||node.userData.sharedMesh!==true)return;
    for(const child of node.children){
      if(!child.isMesh||child.userData.sharedMesh===true)continue;
      if(Number.isFinite(node.userData.sharedRenderOrder))child.renderOrder=Math.max(-1000,Math.min(1000,node.userData.sharedRenderOrder));
      if(Array.isArray(node.userData.sharedExpressions))child.userData.sharedExpressions=node.userData.sharedExpressions;
      if(node.userData.isBrowOverlay)child.userData.isBrowOverlay=true;
    }
  });
  for(const [old,replacement] of replacements)if(old!==replacement)old.dispose();
}
