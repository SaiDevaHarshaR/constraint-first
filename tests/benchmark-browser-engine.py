"""Actual Chromium module-worker responsiveness fixture, served entirely from local
Playwright routes. No live catalog, inference, external requests or app rendering.
Run: python tests/benchmark-browser-engine.py [output.json]
"""
from pathlib import Path
import json, os, sys, platform
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
HTML='''<!doctype html><html><head><title>Engine worker benchmark</title></head>
<body><button id="input">Responsiveness probe</button><output id="counter">0</output>
<script>document.querySelector('#input').onclick=()=>{document.querySelector('#counter').textContent=String(Number(document.querySelector('#counter').textContent)+1)};</script></body></html>'''

with sync_playwright() as p:
    args={'args':['--no-sandbox','--disable-dev-shm-usage']}
    if os.getenv('CHROMIUM_PATH'):args['executable_path']=os.environ['CHROMIUM_PATH']
    browser=p.chromium.launch(**args)
    context=browser.new_context(viewport={'width':1440,'height':900})
    def route(request):
        path=unquote(urlparse(request.request.url).path)
        if path=='/':request.fulfill(status=200,content_type='text/html',body=HTML);return
        file=(ROOT/path.lstrip('/')).resolve()
        if ROOT in file.parents and file.is_file() and file.suffix=='.js':request.fulfill(status=200,content_type='text/javascript',body=file.read_text());return
        request.fulfill(status=404,body='Local fixture only')
    context.route('http://constraint-worker.test/**',route)
    page=context.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto('http://constraint-worker.test/',wait_until='domcontentloaded')
    report=page.evaluate('''async()=>{
      const {EngineClient}=await import('/engine/client.js');
      const models=Array.from({length:5000},(_,i)=>({id:'perf/'+i,name:'Synthetic performance fixture '+i,input_price_per_million:1+i/5000*9,output_price_per_million:2,quality_score:80+i/5000*20,quality_evidence:{scale:'synthetic',ci_low:79+i/5000*20,ci_high:Math.min(100,81+i/5000*20)},ttft_ms:100,output_tokens_per_second:50,context_window:128000,open_weights:true,quality_dimensions:{reasoning:{score:95,evidence:{scale:'reasoning'}},coding:{score:95,evidence:{scale:'coding'}},safety:{score:99,evidence:{scale:'safety'}}}}));
      const constraints={budget:1000,minQuality:0,maxLatency:100,requiredContext:100,requiresOpenWeights:false,qualityScale:'synthetic',qualityMinimums:{reasoning:{min:75,scale:'reasoning'},coding:{min:75,scale:'coding'},safety:{min:90,scale:'safety'}}};
      const base={models,constraints,workload:{inputTokens:10000000,outputTokens:1000000,avgResponseTokens:200},diagnostics:true,portfolio:{candidateIds:models.slice(0,40).map(m=>m.id),classes:[{id:'routine',share:.7,minQuality:65,qualityScale:'synthetic'},{id:'complex',share:.3,minQuality:80,qualityScale:'synthetic'}],fallbackRate:.1,gridStep:.1}};
      const client=new EngineClient({debounceMs:0,allowMainThreadFallback:false});
      await client.analyze(base);
      const records=[];
      for(let run=0;run<8;run++){
        const frames=[];let previous=performance.now(),running=true,raf;
        const tick=timestamp=>{if(!running)return;frames.push(timestamp-previous);previous=timestamp;raf=requestAnimationFrame(tick);};
        raf=requestAnimationFrame(tick);
        const scheduled=performance.now();let timerDelay=null;
        setTimeout(()=>{timerDelay=performance.now()-scheduled;document.querySelector('#input').click();},0);
        const result=await client.analyze({...base,workload:{...base.workload,inputTokens:base.workload.inputTokens+run+1}});
        running=false;cancelAnimationFrame(raf);
        const positiveFrames=frames.filter(x=>x>=0).sort((a,b)=>a-b);
        records.push({...result.timing,timerCallbackDelayMs:timerDelay,animationFramesDuringWork:frames.length,frameP95Ms:positiveFrames.length?positiveFrames[Math.ceil(positiveFrames.length*.95)-1]:null,maxFrameGapMs:positiveFrames.at(-1)??null,qualified:result.analysis.qualifiedModels.length,portfolioAllocations:result.portfolio.search.evaluatedAllocations});
        await new Promise(resolve=>setTimeout(resolve,30));
      }
      client.dispose();
      const summary={};
      for(const key of ['engineMs','diagnosticsMs','portfolioMs','computeMs','cloneMs','roundTripMs','timerCallbackDelayMs','frameP95Ms','maxFrameGapMs']){const values=records.map(r=>r[key]).filter(v=>v!==null).sort((a,b)=>a-b);summary[key]={median:values[Math.floor(values.length/2)],p95:values[Math.ceil(values.length*.95)-1],max:values.at(-1)};}
      return {method:'Eight full jobs after a warm-up, actual Chromium module worker. 5000 synthetic candidates, 3 dimension minima, all-Pareto frontier, 18 weight scenarios, ablations, interval coverage/gaps, and exhaustive pair/allocation search of an explicit40-model shortlist. Local HTTP routes contain no network or inference. RAF and a queued input callback observe the main thread during each request.',objective:'Keep controls responsive while the worker computes; report observed costs rather than claim universal sub100ms completion.',exclusions:'Does not render the production chart/table or measure provider/cold-network latency. Worker message serialization/deserialization and main-thread snapshot copy are included in round-trip. RAF timing includes headless-browser scheduling noise.',browser:navigator.userAgent,records,summary,inputCallbacks:Number(document.querySelector('#counter').textContent)};
    }''')
    report['browserVersion']=browser.version;report['host']=platform.platform();report['measuredOn']='2026-12-12'
    assert not errors,errors
    assert report['inputCallbacks']==8,report
    assert all(row['execution']=='worker' and row['animationFramesDuringWork']>0 for row in report['records']),report
    browser.close()
    if len(sys.argv)>1:Path(sys.argv[1]).write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report,indent=2))
