"""Retain native assertion evidence without hiding the original failure."""
from contextlib import contextmanager
from pathlib import Path
import json
import os


def overflow_elements(page):
    return page.evaluate('''() => [...document.querySelectorAll('body *')].map(el => {
      const r=el.getBoundingClientRect(),s=getComputedStyle(el);
      return {tag:el.tagName,id:el.id,classes:typeof el.className==='string'?el.className:'',
        text:(el.textContent||'').trim().slice(0,100),left:r.left,right:r.right,width:r.width,
        minWidth:s.minWidth,whiteSpace:s.whiteSpace,overflowX:s.overflowX,display:s.display,
        visible:r.width>0&&r.height>0&&s.visibility!=='hidden'};
    }).filter(el=>el.visible&&(el.right>innerWidth+2||el.left< -2)).sort((a,b)=>b.right-a.right).slice(0,30)''')


def assert_mobile_width(page, label):
    measured = page.evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth})')
    assert measured['scroll'] <= measured['width'] + 2, {
        'scenario': label, **measured, 'overflow_elements': overflow_elements(page)}


@contextmanager
def capture_failure(page, label='v15'):
    try:
        yield
    except BaseException:
        if os.getenv('UI_QA_OUTPUT'):
            try:
                out=Path(os.environ['UI_QA_OUTPUT']);out.mkdir(parents=True,exist_ok=True)
                (out / (label + '-overflow.json')).write_text(json.dumps(overflow_elements(page), indent=2) + '\n')
                page.screenshot(path=str(out/(label+'-failure.png')),full_page=True,timeout=5000)
            except Exception as error:
                print('Failure screenshot unavailable:', error)
        raise
