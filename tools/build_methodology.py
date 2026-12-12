"""Build the bundled methodology page from our limited Markdown subset; no dependencies."""
from html import escape
from pathlib import Path
import re

ROOT=Path(__file__).resolve().parents[1]

def inline(text):
    out=[];start=0
    pattern=re.compile(r'`([^`]+)`|\[([^\]]+)\]\((https?://[^\s)]+)\)|\*\*([^*]+)\*\*')
    for m in pattern.finditer(text):
        out.append(escape(text[start:m.start()]))
        if m.group(1):out.append('<code>'+escape(m.group(1))+'</code>')
        elif m.group(2):out.append('<a href="'+escape(m.group(3),quote=True)+'" rel="noopener noreferrer" target="_blank">'+escape(m.group(2))+'</a>')
        else:out.append('<strong>'+escape(m.group(4))+'</strong>')
        start=m.end()
    out.append(escape(text[start:]));return ''.join(out)

def build():
    current=(ROOT/'methodology.html').read_text()
    style=re.search(r'<style>([\s\S]*?)</style>',current).group(1)
    lines=(ROOT/'METHODOLOGY.md').read_text().splitlines();blocks=[];nav=[];paragraph=[];listing=False;code=None
    def flush():
        if paragraph:blocks.append('<p>'+inline(' '.join(paragraph))+'</p>');paragraph.clear()
    for line in lines:
        if line.startswith('```'):
            flush()
            if code is None:code=[]
            else:blocks.append('<pre><code>'+escape('\n'.join(code))+'</code></pre>');code=None
            continue
        if code is not None:code.append(line);continue
        if listing and not line.startswith('- '):blocks.append('</ul>');listing=False
        if not line.strip():flush();continue
        heading=re.match(r'^(#{1,3}) (.+)$',line)
        if heading:
            flush();level=len(heading.group(1));title=heading.group(2);identifier=re.sub(r'[^a-z0-9]+','-',title.lower()).strip('-')
            blocks.append(f'<h{level} id="{identifier}">{inline(title)}</h{level}>')
            if level==2:nav.append(f'<a href="#{identifier}">{escape(title)}</a>')
        elif line.startswith('- '):
            flush()
            if not listing:blocks.append('<ul>');listing=True
            blocks.append('<li>'+inline(line[2:])+'</li>')
        else:paragraph.append(line)
    flush()
    if listing:blocks.append('</ul>')
    document='<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Constraint First V14: evidence, assumptions, measured latency, ranking, statistical methods and operational review."><title>Methodology · Constraint First</title><link rel="stylesheet" href="style.css?v=14.0"><script src="assets/theme.js"></script><style>'+style+'</style></head><body><a class="skip-link" href="#method">Skip to methodology</a><header class="doc-top"><a class="brand" href="./">constraint.</a><a href="./#select">← Back to workspace</a></header><main class="doc-shell"><nav class="doc-nav" aria-label="Methodology sections"><p>METHODS / VERSION 14</p>'+''.join(nav)+'</nav><article id="method">'+''.join(blocks)+'<p class="doc-footer">Engine 14.0.0 · Documentation reviewed 12 December 2026. Rebuild with python tools/build_methodology.py.</p></article></main></body></html>'
    (ROOT/'methodology.html').write_text(document)
    print('Built methodology.html from METHODOLOGY.md')

if __name__=='__main__':build()
