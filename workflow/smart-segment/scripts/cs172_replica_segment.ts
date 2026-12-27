// Offline adapter to the two production Smart Segment stages.
import { readFileSync, writeFileSync } from 'node:fs';
import { projectMaskToGaussianEvidence } from '../src/tools/gaussian-mask-projection';
import { segmentGaussianGraph } from '../src/tools/gaussian-cut-core';

const folder=process.argv[2];
const {width,height,fx,fy}=JSON.parse(readFileSync(folder+'/camera.json','utf8'));
const raw=readFileSync(folder+'/graph.f32');
const floats=new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4);
const count=floats.length/9;
const column=(i:number)=>floats.subarray(i*count,(i+1)*count);
const positions=floats.subarray(0,count*3);
for (const name of process.argv.slice(3)) {
    const prompt=JSON.parse(readFileSync(folder+'/'+name+'.json','utf8'));
    const mask={...prompt,width,height,data:new Uint8Array(readFileSync(folder+'/'+name+'.u8'))};
    const inputs={
        positions, mask, anchorNx:prompt.x/width,anchorNy:prompt.y/height,
        viewProjection:[2*fx/width,0,0,0,0,-2*fy/height,0,0,0,0,1,1,0,0,-.2,0],
        viewportWidth:width,viewportHeight:height,coreRadiusPixels:6
    };
    const {seedId,foregroundHits,backgroundHits,foregroundSeeds,maskSupport}=projectMaskToGaussianEvidence(inputs);
    if(seedId<0) throw Error('Empty projection: '+name);
    const ids=segmentGaussianGraph({positions,seedId,foregroundHits,backgroundHits,foregroundSeeds,
        colorR:column(3),colorG:column(4),colorB:column(5),scale0:column(6),scale1:column(7),scale2:column(8),
        maxGraphNodes:12000,colorSigma:.14,smoothness:1.7});
    const cut=ids.filter(i=>maskSupport[i]!==0);
    writeFileSync(folder+'/'+name+'-ids.bin',cut);
    console.log(name,cut.length,'selected of',maskSupport.reduce((s,x)=>s+x,0),'projected');
}
