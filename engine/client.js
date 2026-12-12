/* Latest-job-wins client. Terminating a superseded running worker also stops its CPU
 * work; merely discarding its eventual result would leave an ever-growing queue. */
import {createEngineRunner} from './job.js';
const now=()=>globalThis.performance?.now?.()??Date.now();
const abortError=()=>typeof DOMException==='function'?new DOMException('Superseded by a newer analysis.','AbortError'):Object.assign(new Error('Superseded by a newer analysis.'),{name:'AbortError'});

export class EngineClient {
  constructor({workerFactory,debounceMs=24,allowMainThreadFallback=true}={}){
    if(typeof debounceMs!=='number'||!Number.isFinite(debounceMs)||debounceMs<0||debounceMs>1000)throw new TypeError('Worker debounce must be between 0 and 1000 ms.');
    this.factory=workerFactory||(typeof Worker==='function'?()=>new Worker(new URL('./worker.js',import.meta.url),{type:'module'}):null);
    this.allowFallback=allowMainThreadFallback;this.debounceMs=debounceMs;this.counter=0;this.pending=null;this.worker=null;this.timer=null;this.disposed=false;this.fallback=createEngineRunner();
  }
  _dropWorker(){if(this.worker){this.worker.terminate();this.worker=null;}}
  cancel(){
    clearTimeout(this.timer);this.timer=null;
    if(this.pending){const pending=this.pending;this.pending=null;if(pending.running)this._dropWorker();pending.reject(abortError());}
  }
  dispose(){this.cancel();this._dropWorker();this.disposed=true;}
  analyze(payload){
    if(this.disposed)return Promise.reject(new Error('This engine client has been disposed.'));
    this.cancel();
    const jobId=++this.counter,requestedAt=now();
    let snapshot;
    try{snapshot=structuredClone(payload);}catch(error){return Promise.reject(error);}
    const cloneMs=now()-requestedAt;
    return new Promise((resolve,reject)=>{
      const pending={jobId,resolve,reject,requestedAt,cloneMs,running:false};this.pending=pending;
      const complete=(result,execution)=>{
        if(this.pending!==pending)return;
        this.pending=null;
        resolve({...result,jobId,timing:{...result.timing,execution,cloneMs,roundTripMs:now()-requestedAt}});
      };
      const failed=error=>{if(this.pending!==pending)return;this.pending=null;this._dropWorker();reject(error);};
      this.timer=setTimeout(()=>{
        this.timer=null;if(this.pending!==pending)return;pending.running=true;
        if(!this.factory){
          if(!this.allowFallback){failed(new Error('Module workers are unavailable; run on a browser that supports them or explicitly allow a main-thread fallback.'));return;}
          try{complete(this.fallback(snapshot),'main-thread-fallback');}catch(error){failed(error);}return;
        }
        try{
          if(!this.worker)this.worker=this.factory();
          this.worker.onmessage=event=>{
            const message=event.data;
            if(this.pending!==pending||message?.jobId!==jobId)return;
            if(!message.ok){failed(Object.assign(new Error(message.error?.message||'Engine worker failed.'),{name:message.error?.name||'Error'}));return;}
            complete(message.result,'worker');
          };
          this.worker.onerror=event=>failed(new Error(event.message||'Engine worker could not load. Serve the app over HTTP(S), and allow module workers from this origin.'));
          this.worker.postMessage({jobId,payload:snapshot});
        }catch(error){failed(error);}
      },this.debounceMs);
    });
  }
}
