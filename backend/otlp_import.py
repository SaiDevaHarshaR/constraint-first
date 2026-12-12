"""Bounded OTLP/HTTP JSON trace-to-observation adapter, not a full collector.

Only numeric measurements and a small identity allowlist leave this parser.
Prompt/response contents, events, links, span names and arbitrary resource
attributes are discarded. No call to an inference service is made.
"""
import math
import re
from datetime import datetime, timezone

from errors import ServiceError

ATTRS = {'service.name', 'gen_ai.request.model', 'gen_ai.response.model',
         'constraint.source', 'constraint.cost.usd', 'constraint.quality.score', 'constraint.quality.scale'}


def invalid(message):
    raise ServiceError('invalid_otlp_trace', message, http_status=400)


def items(value, name, limit):
    if value is None:
        return []
    if not isinstance(value, list) or len(value) > limit:
        invalid(f'{name} must be an array with at most {limit} entries.')
    return value


def attributes(value):
    output = {}
    for entry in items(value, 'attributes', 128):
        if not isinstance(entry, dict):
            invalid('Attributes must use OTLP key/value objects.')
        key = entry.get('key')
        if key not in ATTRS:
            continue
        if key in output:
            invalid('Duplicate recognized attribute keys are ambiguous.')
        val = entry.get('value')
        if not isinstance(val, dict) or len(val) != 1:
            invalid('Recognized attributes need one typed OTLP value.')
        kind, raw = next(iter(val.items()))
        if key in ('constraint.cost.usd', 'constraint.quality.score'):
            if kind not in ('doubleValue', 'intValue') or isinstance(raw, bool):
                invalid('Cost and quality attributes must be numeric typed values.')
            try:
                number = float(raw)
            except (TypeError, ValueError, OverflowError):
                invalid('Cost and quality attributes must be finite numbers.')
            if not math.isfinite(number) or number < 0 or (key == 'constraint.quality.score' and number > 100):
                invalid('Cost must be nonnegative and quality must be between zero and one hundred.')
            output[key] = number
        else:
            if kind != 'stringValue' or not isinstance(raw, str) or not raw.strip() or len(raw) > 200:
                invalid('Recognized identity attributes must be nonempty strings of at most 200 characters.')
            output[key] = raw.strip()
    return output


def nanos(value):
    if isinstance(value, bool) or not isinstance(value, (str, int)) or not re.fullmatch(r'\d{1,20}', str(value)):
        invalid('Span timestamps must be unsigned integer nanoseconds.')
    return int(value)


def convert(payload):
    if not isinstance(payload, dict):
        invalid('Supply an OTLP JSON ExportTraceServiceRequest object.')
    rows = []
    seen = 0
    rejected = 0
    failed = 0
    for resource in items(payload.get('resourceSpans'), 'resourceSpans', 100):
        if not isinstance(resource, dict):
            invalid('Each resourceSpans entry must be an object.')
        resource_data = resource.get('resource') or {}
        if not isinstance(resource_data, dict):
            invalid('Each resource must be an object.')
        inherited = attributes(resource_data.get('attributes'))
        for scope in items(resource.get('scopeSpans'), 'scopeSpans', 100):
            if not isinstance(scope, dict):
                invalid('Each scopeSpans entry must be an object.')
            for span in items(scope.get('spans'), 'spans', 100):
                seen += 1
                if seen > 100:
                    invalid('Submit no more than 100 total spans per request.')
                if not isinstance(span, dict):
                    invalid('Each span must be an object.')
                attr = {**inherited, **attributes(span.get('attributes'))}
                model = attr.get('gen_ai.response.model') or attr.get('gen_ai.request.model')
                if not model:
                    rejected += 1
                    continue
                trace = span.get('traceId', '')
                sid = span.get('spanId', '')
                if not isinstance(trace, str) or not re.fullmatch(r'[0-9a-fA-F]{32}', trace) or int(trace, 16) == 0:
                    invalid('Gen-AI spans require a nonzero 32-hex traceId.')
                if not isinstance(sid, str) or not re.fullmatch(r'[0-9a-fA-F]{16}', sid) or int(sid, 16) == 0:
                    invalid('Gen-AI spans require a nonzero 16-hex spanId.')
                start, end = nanos(span.get('startTimeUnixNano')), nanos(span.get('endTimeUnixNano'))
                if not start or end < start or end - start > 86400 * 1_000_000_000:
                    invalid('Gen-AI spans require ordered timestamps and duration no longer than one day.')
                try:
                    stamp = datetime.fromtimestamp(end // 1_000_000_000, timezone.utc).replace(microsecond=(end % 1_000_000_000)//1000)
                except (ValueError, OverflowError, OSError):
                    invalid('The observed timestamp is outside the supported range.')
                if (stamp - datetime.now(timezone.utc)).total_seconds() > 300:
                    invalid('The measurement timestamp cannot be more than five minutes in the future.')
                status = span.get('status') or {}
                if not isinstance(status, dict) or type(status.get('code', 0)) is not int or status.get('code', 0) not in (0, 1, 2):
                    invalid('Span status.code must be the OTLP integer zero, one or two.')
                errored = status.get('code', 0) == 2
                failed += int(errored)
                quality = None if errored else attr.get('constraint.quality.score')
                scale = attr.get('constraint.quality.scale')
                if quality is not None and (not scale or len(scale) > 160):
                    invalid('Quality scores require a named constraint.quality.scale of at most 160 characters.')
                cost = attr.get('constraint.cost.usd')
                # Failed attempts remain ledger coverage even when their cost
                # is unknown. They never become successful latency samples.
                source = attr.get('constraint.source') or attr.get('service.name')
                if not source:
                    invalid('Gen-AI spans require service.name or an explicit constraint.source.')
                rows.append({'model_id': model, 'source': 'otlp:' + source,
                             'observed_at': stamp.isoformat(), 'quality': quality,
                             'quality_scale': scale if quality is not None else None,
                             'latency_seconds': None if errored else (end - start) / 1_000_000_000,
                             'cost_usd': cost, 'external_id': 'span:' + trace.lower() + ':' + sid.lower()})
    return rows, {'received_spans': seen, 'accepted_observations': len(rows), 'rejected_spans': rejected,
                  'failed_spans': failed, 'discarded_fields': 'All non-allowlisted attributes, events, links, span names and prompt/answer content.'}
