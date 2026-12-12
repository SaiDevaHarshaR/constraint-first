import {createEngineRunner} from './job.js';
const run=createEngineRunner();
self.addEventListener('message',event=>{
  const {jobId,payload}=event.data||{};
  try{self.postMessage({jobId,ok:true,result:run(payload)});}
  catch(error){self.postMessage({jobId,ok:false,error:{name:error?.name||'Error',message:error?.message||'Engine analysis failed.'}});}
});
