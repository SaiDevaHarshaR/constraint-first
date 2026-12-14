import {verifyDecision,canonicalJSON,decisionMarkdown} from './decision-artifact.js';
import {intervalRanking} from '../engine/score-uncertainty.js';
import {modelQuality} from '../engine/index.js';
const encoder=new TextEncoder();
const PATHS=Object.freeze(['engine/index.js','engine/latency.js','engine/evidence.js','engine/decision-science.js','engine/tariffs.js','engine/insights.js','engine/score-uncertainty.js','engine/v12/index.js','engine/v12/insights.js','engine/v13/index.js','engine/v13/insights.js','engine/v13/latency.js','assets/decision-artifact.js','assets/decision-artifact-v12.js','assets/decision-artifact-v13.js']);
const SOURCE_PATHS=['data/aider-evidence.json','data/livebench-evidence.json','data/publisher-cohort.json'];
export async function hashBytes(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
const crcTable=Array.from({length:256},(_,i)=>{for(let k=0;k<8;k++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
// Portable ZIP STORE format; filenames are fixed, never user-controlled.
export function zipStore(files){const entries=Object.entries(files).map(([name,data])=>({name:encoder.encode(name),data:typeof data==='string'?encoder.encode(data):data}));if(entries.length>100||entries.some(e=>!(e.data instanceof Uint8Array)))throw Error('Invalid archive files.');const local=entries.reduce((n,e)=>n+30+e.name.length+e.data.length,0),central=entries.reduce((n,e)=>n+46+e.name.length,0);if(local+central+22>20_000_000)throw Error('Archive exceeds 20 MB. Export a smaller reviewed workspace.');const bytes=new Uint8Array(local+central+22),v=new DataView(bytes.buffer);let a=0,b=local;const u16=(p,x)=>v.setUint16(p,x,true),u32=(p,x)=>v.setUint32(p,x,true);for(const e of entries){const n=e.name.length,z=e.data.length,crc=crc32(e.data);u32(a,0x04034b50);u16(a+4,20);u16(a+6,0x800);u16(a+12,33);u32(a+14,crc);u32(a+18,z);u32(a+22,z);u16(a+26,n);bytes.set(e.name,a+30);bytes.set(e.data,a+30+n);u32(b,0x02014b50);u16(b+4,20);u16(b+6,20);u16(b+8,0x800);u16(b+14,33);u32(b+16,crc);u32(b+20,z);u32(b+24,z);u16(b+28,n);u32(b+42,a);bytes.set(e.name,b+46);a+=30+n+z;b+=46+n;}u32(b,0x06054b50);u16(b+8,entries.length);u16(b+10,entries.length);u32(b+12,central);u32(b+16,local);return bytes;}
const VERIFY="import {readFile} from 'node:fs/promises';\nimport {createHash,webcrypto} from 'node:crypto';\n"+`
if (!globalThis.crypto) globalThis.crypto=webcrypto;
const root=new URL('./',import.meta.url),read=name=>readFile(new URL(name,root));
const m=JSON.parse(await read('manifest.json'));
if(m.schema!=='constraint-reproduction/v1'||!m.files||!m.files['decision.json'])throw Error('Unsupported manifest');
for(const [name,meta] of Object.entries(m.files)){
 if(!/^[A-Za-z0-9_.-]+(?:\\/[A-Za-z0-9_.-]+)*$/.test(name)||name.split('/').some(x=>x==='.'||x==='..'))throw Error('Unsafe path');
 const content=await read(name);if(content.length!==meta.bytes||createHash('sha256').update(content).digest('hex')!==meta.sha256)throw Error('Hash mismatch: '+name);
}
const e=JSON.parse(await read('decision.json'));
if(e.sha256!==m.decision_sha256||e.snapshot.engine_version!==m.engine_version)throw Error('Decision identity mismatch');
const {verifyDecision}=await import('./assets/decision-artifact.js');
const result=await verifyDecision(e);
console.log('PASS: all listed files and exact decision replay verified. '+result.sha256);
console.log('Winner: '+(result.snapshot.result.recommended_model_id??'none')+' | engine '+result.snapshot.engine_version);
`;
function provenance(s){const dimension=s.inputs.constraints.qualityDimension||'overall';return s.models.map(m=>{const q=modelQuality(m,{qualityDimension:dimension});return {id:m.id,model_version:m.model_version||null,catalog_record_sha256:m.provider_record_sha256||null,pricing:{source:m.pricing_source_url||m.pricing_source||null,observed_at:m.observed_at||null,region:m.pricing_region||null,rates:m.raw_pricing||null,evidence:m.pricing_evidence||null,tariff:m.volume_tariff||null},quality:{dimension,score:q.score,evidence:q.evidence,all_dimensions:m.quality_dimensions||{}},latency:{mode:m.latency_mode||null,evidence:m.latency_evidence||null,profiles:m.latency_profiles||[]}};});}
export async function buildAuditPackage(envelope,{read=async name=>{const r=await fetch(name,{cache:'no-cache'});if(!r.ok)throw Error('Cannot fetch reproduction source '+name);return new Uint8Array(await r.arrayBuffer());}}={}){
 const verified=await verifyDecision(envelope),s=verified.snapshot,e={snapshot:s,sha256:verified.sha256};const json=x=>canonicalJSON(x);const report=intervalRanking(verified.analysis.evaluatedModels,s.inputs.constraints,s.inputs.weights);const files={'decision.json':json(e),'decision.md':decisionMarkdown(e),'provenance.json':json(provenance(s)),'uncertainty.json':json(report),'package.json':'{"type":"module","private":true}', 'verify.mjs':VERIFY,'README.txt':'Offline decision reproduction. Node.js 22+; no dependencies or network required. Run: node verify.mjs\nVerify hashes before trusting the results. Hashes detect changes but do not authenticate the publisher or constitute an approval. Only run code from a trusted release. Historical source records included where exact record ID and hash match; no raw private prompts or credentials are included. Card-supplied evidence is not independent source verification.\n'};
 // Each source record is attached only if the stored record hash matches the frozen card.
 const claims=new Map();for(const m of s.models){for(const q of [m.quality_evidence,...Object.values(m.quality_dimensions||{}).map(x=>x.evidence)])if(q?.record_id&&q.source_record_sha256)claims.set(q.record_id,q.source_record_sha256);}
 const found=new Set();if(claims.size){for(const path of SOURCE_PATHS){try{const raw=await read(path),p=JSON.parse(new TextDecoder().decode(raw));const records=(p.records||[]).filter(r=>claims.has(r.id)&&claims.get(r.id)===r.quality?.evidence?.source_record_sha256);if(records.length){for(const r of records)found.add(r.id);files['sources/'+path.split('/').pop()]=json({source:p.source,snapshot:p.snapshot,records,original_file_sha256:await hashBytes(raw)});}}catch{/* Frozen card evidence still preserved; unmatched sources are recorded. */}}}
 files['source-coverage.json']=json({matched_record_ids:[...found].sort(),unbundled_record_ids:[...claims.keys()].filter(id=>!found.has(id)).sort(),note:'Historical claims not matched to the shipped record hash remain frozen in decision.json. This archive does not certify their truth.'});
 const fetched=await Promise.all(PATHS.map(async name=>[name,await read(name)]));for(const [name,data] of fetched)files[name]=data;
 const hashes={};for(const [name,content] of Object.entries(files)){const bytes=typeof content==='string'?encoder.encode(content):content;hashes[name]={bytes:bytes.length,sha256:await hashBytes(bytes)};}
 files['manifest.json']=json({schema:'constraint-reproduction/v1',engine_version:s.engine_version,decision_sha256:e.sha256,files:hashes});return {bytes:zipStore(files),sha256:e.sha256,files:Object.keys(files)};
}
export async function exportAuditPackage(envelope,download){const result=await buildAuditPackage(envelope);download('constraint-decision-'+result.sha256.slice(0,12)+'.zip',result.bytes,'application/zip');return result;}
