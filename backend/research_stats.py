"""Small-sample descriptive inference on paired test cases, with explicit limits.

Resampling is over independent cases, not tokens, judges or repeated answers.
It describes this supplied set, not population accuracy or benchmark validity.
"""
import math
import random
from itertools import combinations
from statistics import mean


def numeric(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def percentile(values, p):
    values = sorted(values)
    index = (len(values) - 1) * p
    lower = int(index)
    return values[lower] + (values[min(lower + 1, len(values) - 1)] - values[lower]) * (index - lower)


def bootstrap(values, iterations=2000, seed=417):
    if len(values) < 2:
        return None
    rng = random.Random(seed)
    estimates = [mean(rng.choices(values, k=len(values))) for _ in range(iterations)]
    return {'low': percentile(estimates, .025), 'high': percentile(estimates, .975),
            'confidence': .95, 'method': 'seeded percentile bootstrap over cases',
            'iterations': iterations, 'seed': seed, 'n': len(values),
            'small_sample': len(values) < 30}


def wilson(correct, total):
    if not total:
        return None
    z = 1.959963984540054
    p = correct / total
    d = 1 + z * z / total
    mid = (p + z*z/(2*total))/d
    margin = z * math.sqrt(p*(1-p)/total + z*z/(4*total*total))/d
    return {'low': max(0, mid-margin)*100, 'high': min(1, mid+margin)*100,
            'confidence': .95, 'method': 'Wilson score interval', 'n': total}


def paired_exact_p(wins, losses):
    """Two-sided exact McNemar/binomial discordance test under p=1/2."""
    count = wins + losses
    if not count:
        return 1.0
    return min(1.0, 2 * sum(math.comb(count, k) for k in range(min(wins, losses)+1)) / 2**count)


def statistics_for(result, reviews=None):
    cases = result.get('cases') or []
    models = sorted({r.get('requested_model') for c in cases for r in c.get('results', []) if isinstance(r.get('requested_model'), str)})
    scores = {m: {} for m in models}
    exact = {m: {} for m in models}
    annotations = {}
    for review in latest_reviews(reviews or []):
        annotations.setdefault((review['case_index'], review['model_id']), []).append(review['score'])
    for index, case in enumerate(cases):
        for row in case.get('results', []):
            mid = row.get('requested_model')
            if mid not in scores:
                continue
            human = annotations.get((index, mid))
            value = mean(human) if human else row.get('quality_score')
            if row.get('success') and numeric(value) and (human or row.get('evaluation_status') == 'completed'):
                scores[mid][index] = value
            if case.get('grading') == 'exact' and row.get('success') and isinstance(row.get('exact_correct'), bool):
                exact[mid][index] = row['exact_correct']
    summaries = []
    for mid in models:
        values = list(scores[mid].values())
        ex = exact[mid]
        summaries.append({'model': mid, 'n': len(values), 'total_cases': len(cases),
                          'mean': mean(values) if values else None, 'bootstrap_ci': bootstrap(values),
                          'exact_accuracy': 100*sum(ex.values())/len(ex) if ex else None,
                          'exact_ci': wilson(sum(ex.values()), len(ex)),
                          'missing_cases': len(cases)-len(values)})
    pairs = []
    for a, b in combinations(models, 2):
        common = sorted(set(scores[a]) & set(scores[b]))
        deltas = [scores[a][i]-scores[b][i] for i in common]
        wins, losses = sum(x > 0 for x in deltas), sum(x < 0 for x in deltas)
        common_exact = sorted(set(exact[a]) & set(exact[b]))
        ew = sum(exact[a][i] and not exact[b][i] for i in common_exact)
        el = sum(exact[b][i] and not exact[a][i] for i in common_exact)
        pairs.append({'a': a, 'b': b, 'paired_n': len(common), 'wins': wins, 'losses': losses,
                      'ties': len(common)-wins-losses, 'win_rate_with_half_ties': (wins + (len(common)-wins-losses)*.5)/len(common) if common else None,
                      'mean_difference': mean(deltas) if deltas else None,
                      'difference_ci': bootstrap(deltas), 'exact_paired_n': len(common_exact),
                      'exact_p_value': paired_exact_p(ew, el) if common_exact else None})
    # Holm family-wise correction across exact-match pairwise tests only.
    available = sorted([p for p in pairs if p['exact_p_value'] is not None], key=lambda p: p['exact_p_value'])
    previous = 0.0
    for index, pair in enumerate(available):
        corrected = min(1.0, max(previous, pair['exact_p_value'] * (len(available)-index)))
        pair['exact_p_value_holm'] = corrected
        pair['exact_difference_detected_05'] = corrected < .05
        previous = corrected
    return {'models': summaries, 'pairs': pairs, 'methodology_version': '12.0-case-statistics-v1',
            'confidence': .95, 'resampling_unit': 'case', 'seed': 417,
            'note': 'Paired comparisons use only common successful graded cases. Missing results are excluded, not scored zero. Wilson intervals use successful exact-match cases; report completion separately. Bootstrap intervals assume independent representative cases and can collapse on tiny uniform samples. Exact p-values use McNemar/binomial discordance with Holm correction. No significance test is asserted for subjective judge means.',
            'small_sample_warning': len(cases) < 30, 'human_reviews_applied': bool(annotations)}


def latest_reviews(reviews):
    latest = {}
    for row in reviews:
        key = (row['rater_id'], row['case_index'], row['model_id'])
        if key not in latest or row['revision'] > latest[key]['revision']:
            latest[key] = row
    return list(latest.values())


def agreement(reviews, result):
    latest = latest_reviews(reviews)
    by_rater = {}
    for row in latest:
        by_rater.setdefault(row['rater_id'], {})[(row['case_index'], row['model_id'])] = row
    pairs = []
    for a, b in combinations(sorted(by_rater), 2):
        common = [k for k in set(by_rater[a]) & set(by_rater[b]) if by_rater[a][k].get('label') in ('pass', 'fail') and by_rater[b][k].get('label') in ('pass', 'fail')]
        if len(common) < 2:
            continue
        same = sum(by_rater[a][k]['label'] == by_rater[b][k]['label'] for k in common)/len(common)
        pa = sum(by_rater[a][k]['label'] == 'pass' for k in common)/len(common)
        pb = sum(by_rater[b][k]['label'] == 'pass' for k in common)/len(common)
        chance = pa*pb+(1-pa)*(1-pb)
        pairs.append({'rater_a': a, 'rater_b': b, 'n': len(common), 'agreement_rate': same,
                      'cohen_kappa': (same-chance)/(1-chance) if chance < 1 else None,
                      'note': 'Descriptive Cohen kappa on paired binary labels. Undefined when both raters use one constant label.'})
    calibration = []
    cases = result.get('cases') or []
    for mid in sorted({r['model_id'] for r in latest}):
        grouped = {}
        for r in latest:
            if r['model_id'] == mid:
                grouped.setdefault(r['case_index'], []).append(r['score'])
        deltas = []
        for idx, values in grouped.items():
            row = next((r for r in cases[idx].get('results', []) if r.get('requested_model') == mid), None) if 0 <= idx < len(cases) else None
            if row and numeric(row.get('quality_score')) and cases[idx].get('grading') == 'judge':
                deltas.append(row['quality_score'] - mean(values))
        if deltas:
            calibration.append({'model': mid, 'n': len(deltas), 'judge_minus_human': mean(deltas),
                                'mean_absolute_difference': mean(abs(x) for x in deltas), 'difference_ci': bootstrap(deltas)})
    return {'pairs': pairs, 'distinct_raters': len(by_rater), 'calibration': calibration,
            'note': 'Agreement needs two distinct signed-in raters with common pass/fail labels. Human scores do not establish objective truth; calibration reports deviations, not a corrected model score.'}
