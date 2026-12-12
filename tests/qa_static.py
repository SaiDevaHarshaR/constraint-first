"""Structural frontend checks. This is NOT a browser-rendering test.
Run from the project root: python tests/qa_static.py
"""
from html.parser import HTMLParser
from pathlib import Path
from decimal import Decimal
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = {}
        self.labels = []
        self.refs = []
        self.numbers = []
        self.aria_refs = []
        self.duplicate_ids = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        identifier = attrs.get('id')
        if identifier:
            if identifier in self.ids:
                self.duplicate_ids.append(identifier)
            self.ids[identifier] = tag
        if tag == 'label' and 'for' in attrs:
            self.labels.append(attrs['for'])
        if tag in ('script', 'link', 'img'):
            value = attrs.get('src') or attrs.get('href')
            if value:
                self.refs.append(value)
        if tag == 'input' and attrs.get('type') == 'number' and attrs.get('value'):
            self.numbers.append(attrs)
        for attr in ('aria-labelledby', 'aria-describedby', 'aria-controls'):
            self.aria_refs.extend(attrs.get(attr, '').split())

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)


page = Page()
page.feed((ROOT / 'index.html').read_text())
failures = []
if page.duplicate_ids:
    failures.append('Duplicate HTML IDs: ' + ', '.join(page.duplicate_ids))
for identifier in page.labels + page.aria_refs:
    if identifier not in page.ids:
        failures.append('Missing label/ARIA target: ' + identifier)
for reference in page.refs:
    if reference.startswith(('http:', 'https:', 'data:', '#')):
        continue
    target = ROOT / reference.split('?', 1)[0].split('#', 1)[0]
    if not target.is_file():
        failures.append('Missing linked asset: ' + reference)
for number in page.numbers:
    value = Decimal(number['value'])
    if 'min' in number and value < Decimal(number['min']):
        failures.append(f"{number.get('id')}: default is below min")
    if 'max' in number and value > Decimal(number['max']):
        failures.append(f"{number.get('id')}: default is above max")
    if number.get('step', '1') != 'any':
        step = Decimal(number.get('step', '1'))
        base = Decimal(number.get('min', number.get('value', '0')))
        if step <= 0 or (value - base) % step:
            failures.append(f"{number.get('id')}: default has a native HTML step mismatch")
for script in ROOT.rglob('*.js'):
    if 'node_modules' in script.parts:
        continue
    for reference in re.findall(r"(?:from\s*|import\s*)['\"](\.[^'\"]+)['\"]", script.read_text()):
        target = script.parent / reference.split('?', 1)[0]
        if not target.is_file():
            failures.append(f'Missing import in {script.relative_to(ROOT)}: {reference}')
    checked = subprocess.run(['node', '--check', str(script)], capture_output=True, text=True)
    if checked.returncode:
        failures.append(str(script.relative_to(ROOT)) + ': ' + checked.stderr.strip())
for view in ('select', 'compare', 'playground', 'evaluations', 'decisions'):
    if view + '-view' not in page.ids:
        failures.append('Missing primary view: ' + view)
for stylesheet in ('style.css', 'lab.css'):
    path = ROOT / stylesheet
    if path.exists():
        css = path.read_text()
        if '@media' not in css:
            failures.append(stylesheet + ': no responsive/media rules found')
if failures:
    print('FAILED STRUCTURAL CHECKS:')
    print('\n'.join('- ' + failure for failure in failures))
    sys.exit(1)
print(f'PASS: {len(page.ids)} unique HTML IDs; labels and ARIA targets; linked assets and imports; native numeric defaults; JS syntax; five view containers; responsive CSS declarations.')
print('These checks do not establish rendered layout, contrast or absence of visual overlap.')
