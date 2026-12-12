"""Actual V12 browser DOM, styles and modules, with an offline fetch fixture.
No HTTP navigation or inference. Requires an installed Playwright Chromium.
"""
from pathlib import Path
import re, os, json, hashlib
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
html=(ROOT/'index.html').read_text()
html=re.sub(r'<link rel="stylesheet" href="([^"?]+)(?:\?[^" ]+)?">',lambda m:'<style>'+(ROOT/m[1]).read_text()+'</style>',html)
html=re.sub(r'<script[^>]*src="[^"]+"[^>]*></script>','',html)
html=html.replace('</head>','<meta name="workspace-mode" content="guest"></head>')
modules={}
pattern=re.compile(r'^import\s+(\{[\s\S]*?\})\s+from\s+[\'"]([^\'"]+)[\'"];?\s*$',re.M)
def bundle(file):
    file=file.resolve();name=file.relative_to(ROOT).as_posix()
    if name in modules:return name
    modules[name]=None
    code=file.read_text()
    def resolve(match):
        dep=bundle((file.parent/match[2].split('?')[0]).resolve())
        return 'const '+match[1]+'=window.__fixtureModules['+json.dumps(dep)+'];'
    code=pattern.sub(resolve,code)
    exports=re.findall(r'^export (?:async )?(?:const|let|var|function|class)\s+(\w+)',code,re.M)
    code=re.sub(r'^export ','',code,flags=re.M)
    modules.pop(name)
    modules[name]='window.__fixtureModules['+json.dumps(name)+']=(()=>{\n'+code+'\nreturn {'+','.join(exports)+'};})();'
    return name
bundle(ROOT/'app.js')
fixture='''
const fixtureMemory=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>fixtureMemory.get(k)??null,setItem:(k,v)=>fixtureMemory.set(k,String(v)),removeItem:k=>fixtureMemory.delete(k)}});
window.__fixtureCalls=[];window.fetch=async(url,options={})=>{const path=new URL(url,'http://localhost:8000').pathname;window.__fixtureCalls.push(path);if(path==='/health')return new Response(JSON.stringify({status:'running',version:'12.0',account_mode:'multi',guest:true,key_configured:false,guest_live_enabled:false}));if(path==='/models')return new Response(JSON.stringify({count:1,stale:false,fetched_at:'2026-12-12T00:00:00Z',models:[{id:'fixture/catalog:free',name:'Catalog endpoint (test fixture)',provider:'Fixture',context_window:128000,input_price_per_million:0,output_price_per_million:0,quality_score:null,ttft_ms:null,output_tokens_per_second:null,open_weights:null,demo:false,executable:true,free_to_run:true,pricing_source:'Test fixture, not real pricing',observed_at:'2026-12-12T00:00:00Z'}]}));throw Error('Offline fixture blocked '+path);};window.confirm=()=>true;
'''
with sync_playwright() as p:
    args={'args':['--no-sandbox','--disable-dev-shm-usage']}
    if os.getenv('CHROMIUM_PATH'):args['executable_path']=os.environ['CHROMIUM_PATH']
    browser=p.chromium.launch(**args)
    page=browser.new_page(viewport={'width':1440,'height':1000},reduced_motion='reduce');page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.expose_function('__fixtureSHA256',lambda values:list(hashlib.sha256(bytes(values)).digest()))
    page.set_content(html,wait_until='domcontentloaded');page.add_script_tag(content=fixture);
    # about:blank is an opaque origin. If native SubtleCrypto is unavailable, bridge only
    # SHA-256 to Python hashlib; this tests snapshot integration, not HTTPS deployment.
    page.add_script_tag(content="if(!crypto.subtle)Object.defineProperty(crypto,'subtle',{value:{digest:async(name,buffer)=>{if(name!=='SHA-256')throw Error('Fixture supports SHA-256 only');return Uint8Array.from(await window.__fixtureSHA256([...new Uint8Array(buffer)])).buffer;}}});");page.add_script_tag(content=(ROOT/'assets/theme.js').read_text());page.add_script_tag(content='window.__fixtureModules={};\n'+'\n'.join(modules.values()));q=page.locator
    expect(q('#candidate-rows tr')).to_have_count(0);expect(q('#recommendation-content')).to_contain_text('Add your first model')
    q('#restore-demos').click();expect(q('.recommendation-title')).to_contain_text('Atlas');q('#budget').fill('40');expect(q('.recommendation-title')).to_contain_text('Nova');expect(q('tr[data-model-id="demo/atlas"]')).to_contain_text('Budget: $5 over')
    expect(q('#assume-p95ResponseTokens')).to_have_value('');expect(q('#input-errors')).to_be_hidden()
    q('#chart-host .chart-point[aria-label^="Atlas"]').hover();expect(q('.chart-tooltip')).to_contain_text('Budget');page.mouse.move(1,1)
    q('#apply-support-example').click();expect(q('#inputTokens')).to_have_value('15000000');expect(q('#avgRespTokens')).to_have_value('100');expect(q('.recommendation-title')).to_contain_text('Nova')
    for mode in ['sensitivity','uncertainty','gaps','portfolio','score']:
        q('#diagnostic-tab-'+mode).click();expect(q('#diagnostic-tab-'+mode)).to_have_attribute('aria-selected','true');expect(q('#diagnostic-'+mode)).to_be_visible()
    q('[data-view="evaluations"]').first.click();q('#review-fixture').click();expect(q('#review-statistics')).to_contain_text('Paired win-rate matrix');expect(q('#review-run-header')).to_contain_text('Fictional review exercise')
    q('#eval-name').fill('Offline golden set');q('[data-case-field="prompt"]').fill('2+2?');q('[data-case-field="reference"]').fill('4');q('[data-case-field="grading"]').select_option('exact');q('#eval-save').click();expect(q('#eval-status')).to_contain_text('v1 in this browser')
    q('[data-view="decisions"]').first.click();q('#decisions-view button').filter(has_text='Capture current decision').click();expect(q('.review-detail')).to_contain_text('HASH VERIFIED');q('.review-detail button').filter(has_text='Open locked snapshot').click();expect(q('#budget')).to_be_disabled();expect(q('#shared-scenario-banner')).to_contain_text('exact evidence');q('#shared-scenario-banner button').click();expect(q('#budget')).to_be_enabled()
    q('#theme-toggle').click();expect(q('html')).to_have_attribute('data-theme','light')
    page.set_viewport_size({'width':390,'height':844})
    for view in ['select','compare','playground','evaluations','decisions']:
        q('[data-view="'+view+'"]').first.click();assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+2'),(view,page.evaluate('document.documentElement.scrollWidth'))
    assert page.evaluate('(()=>{const ids=[...document.querySelectorAll("[id]")].map(x=>x.id);return new Set(ids).size===ids.length;})()'),'Duplicate runtime DOM IDs'
    assert page.evaluate('!window.__fixtureCalls.includes("/jobs")'),'No inference should run automatically'
    assert not errors,errors
    if os.getenv('UI_QA_OUTPUT'):
        out=Path(os.environ['UI_QA_OUTPUT']);out.mkdir(parents=True,exist_ok=True);page.screenshot(path=str(out/'v12-mobile.png'),full_page=True)
    browser.close();print('PASS: actual V12 frontend, offline mocked API, empty-first, live constraints, optional blanks, charts, diagnostics, local golden sets/reviews, immutable decision lock, light theme and five-view mobile overflow.')
