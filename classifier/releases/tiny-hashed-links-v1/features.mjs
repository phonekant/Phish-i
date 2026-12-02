import {Tokenizer} from './node_modules/@huggingface/tokenizers/dist/tokenizers.mjs';

const encoder = new TextEncoder();
const crcTable = Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function hash(text){let c=0xffffffff;for(const b of encoder.encode(text))c=crcTable[(c^b)&255]^(c>>>8);return ((c^0xffffffff)>>>0)%262144;}
const words = text=>text.toLowerCase().match(/[a-z0-9]+(?:['.@-][a-z0-9]+)*/g)||[];
function lexicalIds(row){const w=words(row.subject+' '+row.body).slice(0,256);const domain=row.sender.toLowerCase().split('@').at(-1).replace(/^[ >"']+|[ >"']+$/g,'');return [...w,...w.slice(1).map((v,i)=>w[i]+' '+v),...words(row.subject).map(w=>'subject:'+w),'sender:'+domain].map(hash);}
function subwordIds(row){const w=(row.subject+' '+row.body).toLowerCase().match(/[a-z0-9]+/g)||[];w.length=Math.min(w.length,256);const ids=new Set([0]);for(const word of w){ids.add(hash('w:'+word));const bounded='^'+word.slice(0,48)+'$';for(let i=0;i<bounded.length-2;i++)ids.add(hash(bounded.slice(i,i+3)));}for(let i=1;i<w.length;i++)ids.add(hash(w[i-1]+' '+w[i]));return [...ids].sort((a,b)=>a-b);}
function normalize(values){const norm=Math.max(1e-12,Math.hypot(...values));return Float32Array.from(values,x=>x/norm);}
function roundEven(value){const floor=Math.floor(value);return value-floor===0.5?floor+floor%2:Math.round(value);}
const sliceChars=(text,max)=>Array.from(text).slice(0,max).join('');

export {normalize,roundEven};

export async function loadFeatures(base){
  const get=async name=>{const response=await fetch(base+name);if(!response.ok)throw Error('Asset unavailable: '+name);return response;};
  const manifest=await (await get('manifest.json')).json();
  const [buffer,contextJSON,semanticJSON]=await Promise.all(['tables.bin','context_tokenizer.json','semantic_tokenizer.json'].map(async name=>{const response=await get(name);return name.endsWith('.bin')?response.arrayBuffer():response.json();}));
  const tables={};for(const [name,t] of Object.entries(manifest.tensors)){const Type=t.dtype==='int8'?Int8Array:Float32Array;tables[name]=new Type(buffer,t.offset,t.bytes/Type.BYTES_PER_ELEMENT);}
  return {manifest,tables,contextTokenizer:new Tokenizer(contextJSON,{}),semanticTokenizer:new Tokenizer(semanticJSON,{})};
}

export class Features {
  tokenize(row){const encode=(t,s)=>t.encode(s,{add_special_tokens:false}).ids,baseline={...row,body:row.baselineBody??row.body},semantic=row.baselineUrlView==='hashed_text_only_v1'?row:baseline;return {context_ids:encode(this.contextTokenizer,`From: ${row.sender}\nSubject: ${row.subject}\n\n${row.contextBody??row.body}`),subject_ids:encode(this.semanticTokenizer,sliceChars(semantic.subject,1024)).slice(0,256),body_ids:encode(this.semanticTokenizer,sliceChars(semantic.body,5000)).slice(0,256),lexical_ids:lexicalIds(baseline),subword_ids:subwordIds(baseline)};}
  bag(ids,name,sum=false){const weights=this.tables[name+'.weights.weight'];const out=new Float32Array(3);for(const id of ids)for(let j=0;j<3;j++)out[j]+=weights[id*3+j];const denominator=sum?Math.sqrt(ids.length):ids.length;for(let j=0;j<3;j++)out[j]=out[j]/denominator+this.tables[name+'.bias'][j];return out;}
  staticVector(ids){const out=new Float32Array(256);const table=this.tables['potion.weights'],scale=this.tables['potion.scale'];for(const id of ids)for(let j=0;j<256;j++)out[j]+=Math.fround(table[id*256+j]*scale[id]);if(ids.length)for(let j=0;j<256;j++)out[j]/=ids.length;return normalize(out);}
}
