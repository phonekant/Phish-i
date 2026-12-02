import * as ort from './node_modules/onnxruntime-web/dist/ort.wasm.min.mjs';
import {Features,loadFeatures,normalize,roundEven} from './features.mjs';

export class Classifier extends Features {
  static async load(base='../model/browser/'){
    const start=performance.now();ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths=new URL('./node_modules/onnxruntime-web/dist/',import.meta.url).href;
    const features=await loadFeatures(base);
    const get=async name=>{const response=await fetch(base+name);if(!response.ok)throw Error('Asset unavailable: '+name);return response;};
    const context=await ort.InferenceSession.create(await (await get('context.onnx')).arrayBuffer(),{executionProviders:['wasm']});
    const fusion=await ort.InferenceSession.create(await (await get('fusion.onnx')).arrayBuffer(),{executionProviders:['wasm']});
    const instance=new Classifier();Object.assign(instance,{...features,context,fusion});instance.loadMs=performance.now()-start;return instance;
  }
  async score(row){
    const start=performance.now(),t=this.tokenize(row),chunks=[];const {cls,sep,pad}=this.manifest.special;
    for(let offset=0;offset<Math.max(1,t.context_ids.length);offset+=254)chunks.push([cls,...t.context_ids.slice(offset,offset+254),sep]);
    const vectors=[];
    for(let start=0;start<chunks.length;start+=1){const group=chunks.slice(start,start+1),length=Math.max(...group.map(x=>x.length));const ids=new BigInt64Array(group.length*length),mask=new BigInt64Array(ids.length);if(pad)ids.fill(BigInt(pad));group.forEach((chunk,i)=>chunk.forEach((v,j)=>{ids[i*length+j]=BigInt(v);mask[i*length+j]=v===pad?0n:1n;}));const output=await this.context.run({input_ids:new ort.Tensor('int64',ids,[group.length,length]),attention_mask:new ort.Tensor('int64',mask,[group.length,length])});for(let i=0;i<group.length;i++)vectors.push(output.chunks.data.slice(i*128,(i+1)*128));}
    const mean=new Float32Array(128);for(const v of vectors)for(let j=0;j<128;j++)mean[j]+=v[j]/vectors.length;
    const context=new Float32Array([...vectors[0],...normalize(mean)]),semantic=new Float32Array([...this.staticVector(t.subject_ids),...this.staticVector(t.body_ids.slice(0,48)),...this.staticVector(t.body_ids)]);
    const output=await this.fusion.run({semantic:new ort.Tensor('float32',semantic,[1,768]),context:new ort.Tensor('float32',context,[1,256]),lexical:new ort.Tensor('float32',this.bag(t.lexical_ids,'network'),[1,3]),subword:new ort.Tensor('float32',this.bag(t.subword_ids,'subword',true),[1,3])});
    const odds=output.odds.data[0],probability=1/(1+Math.exp(-odds)),score=roundEven(Math.fround(Math.fround(probability)*99))+1;
    return {odds,score,warning:score>=this.manifest.threshold,ms:performance.now()-start,chunks:chunks.length};
  }
  async dispose(){await this.context.release();await this.fusion.release();}
}
