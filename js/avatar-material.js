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
