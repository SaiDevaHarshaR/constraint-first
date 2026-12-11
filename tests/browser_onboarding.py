"""Chromium checks for the V11.4 guest guide. Catalog response is mocked."""
import json, os, socket, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
base=f'http://127.0.0.1:{port}'
with tempfile.TemporaryDirectory() as store:
    env={**os.environ,'ACCOUNT_MODE':'multi','CONSTRAINT_DEPLOYMENT':'0','CONSTRAINT_STORAGE_DIR':store,'BOOTSTRAP_INVITE':'','PORT':str(port),'OPENROUTER_API_KEY':'','WORKSPACE_ORIGIN':base,'WORKSPACE_PASSWORD':''}
    server=subprocess.Popen([sys.executable,'run.py'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(60):
            try: urllib.request.urlopen(base+'/health',timeout=1).close();break
            except OSError:time.sleep(.2)
        else:raise RuntimeError('Local server did not start')
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
            page=browser.new_page(viewport={'width':1440,'height':1000},reduced_motion='reduce');errors=[]
            page.on('pageerror',lambda err:errors.append(str(err)))
            catalog={'count':1,'models':[{'id':'test/example:free','name':'Test provider model','provider':'Test','context_window':64000,'input_price_per_million':0,'output_price_per_million':0,'quality_score':None,'ttft_ms':None,'output_tokens_per_second':None,'open_weights':None,'demo':False,'free_to_run':True,'executable':True}],'stale':False}
            def route(r):
                if r.request.url==base+'/models':r.fulfill(json=catalog)
                elif r.request.url.startswith(base+'/'):r.continue_()
                else:r.abort()
            page.route('**/*',route)
            page.goto(base);page.locator('#welcome-tip').wait_for(state='visible');assert not page.locator('#tour-dialog').is_visible();page.locator('#welcome-tour').click();page.locator('#tour-dialog').wait_for(state='visible');assert page.evaluate("!document.querySelector('#tour-dialog').matches(':modal')");assert page.locator('#budget').input_value()=='100';page.locator('#tour-next').click()
            assert 'practice models' in page.locator('#tour-title').inner_text()
            page.locator('#tour-spotlight').wait_for(state='visible')
            preview=Path(os.getenv('UI_QA_OUTPUT',str(ROOT/'qa-previews')));preview.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=str(preview/'tour-desktop.png'))
            for _ in range(11):
                page.locator('#tour-next').click()
                assert page.locator('#tour-dialog').is_visible()
                bounds=page.locator('#tour-card').bounding_box();assert bounds['x']>=0 and bounds['y']>=0 and bounds['x']+bounds['width']<=1441 and bounds['y']+bounds['height']<=1001,bounds
            page.locator('#tour-next').click();assert not page.locator('#tour-dialog').is_visible()
            assert page.locator('#candidate-rows tr').count()==4
            assert page.locator('.guide-demo-tag').count()==4
            page.locator('#add-model').click();page.locator('#model-name').fill('Local custom model');page.locator('#model-form button[type=submit]').click();assert page.locator('#candidate-rows tr').count()==5
            page.locator('#remove-demos').click();assert page.locator('#candidate-rows tr').count()==1;assert 'Local custom model' in page.locator('#candidate-rows').inner_text()
            page.reload();assert not page.locator('#tour-dialog').is_visible();assert page.locator('#candidate-rows tr').count()==1
            page.locator('#restore-demos').click();assert page.locator('#candidate-rows tr').count()==5
            page.locator('#theme-toggle').click();assert page.locator('html').get_attribute('data-theme')=='light'
            page.screenshot(path=str(preview/'onboarding-light.png'))
            page.locator('#help-open').click();page.locator('#tour-replay').click();page.locator('#tour-next').click();page.locator('#tour-try').click();page.locator('#compare-view').wait_for(state='visible');page.get_by_text('Test provider model',exact=True).first.wait_for()
            page.locator('[data-view="select"]').first.click();page.set_viewport_size({'width':390,'height':844});page.locator('#help-open').click();page.locator('#tour-replay').click();page.locator('#tour-next').click();page.locator('#tour-next').click();page.screenshot(path=str(preview/'tour-mobile.png'));bounds=page.locator('#tour-card').bounding_box();assert bounds['x']>=0 and bounds['x']+bounds['width']<=391,bounds
            page.keyboard.press('Escape');assert not page.locator('#tour-dialog').is_visible();assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+2')
            page.locator('#guest-signin').click();page.get_by_role('link',name='Continue as guest').click();page.wait_for_url(base+'/');assert not page.locator('#tour-dialog').is_visible()
            assert not errors,errors
            browser.close();print('PASS: Chromium first-visit tour, all steps, desktop/mobile bounds, skip/replay, demo removal/restoration and persistence, custom model preservation, mocked catalog navigation, light mode and guest re-entry.')
    finally:
        server.terminate();server.wait(timeout=10)
