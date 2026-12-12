/* Describe the recorded grading method without inferring it from a missing judge. */
export function benchmarkGradingMethod(row, run) {
  const total = row.total;
  const records = (Array.isArray(run.cases) ? run.cases : []).map(c =>
    (Array.isArray(c.results) ? c.results : []).find(r => (r.requested_model || r.model) === row.model)
  ).filter(r => r?.success && r.evaluation_status === 'completed');
  const complete = Number.isInteger(total) && total > 0 && row.completed === total;
  const methods = records.map(r => r.evaluation?.method);
  const external = Boolean(run.import_adapter) || methods.some(m => m === 'imported_score');
  const exact = complete && row.exact_cases === total && !external;
  const human = complete && !external && (row.human_cases === total ||
    (records.length === total && methods.every(m => m === 'human')));
  const type = external ? 'imported' : exact ? 'exact' : human ? 'human' : 'mixed';
  const label = {imported: 'imported grades', exact: 'exact match', human: 'human review', mixed: 'mixed / judge or unspecified grades'}[type];
  const judges = [...new Set([
    ...(Array.isArray(row.judge_models) ? row.judge_models : []),
    ...records.map(r => r.evaluation?.judge_model)
  ].filter(v => typeof v === 'string' && v.trim()))];
  return {
    type, label, exactOnly: type === 'exact',
    kind: {imported: 'user_estimate', exact: 'exact_match', human: 'human', mixed: 'golden_set'}[type],
    note: type === 'imported' ? 'Imported external grades; methodology is not independently verified.' :
      type === 'human' ? 'Human-supplied grades; reviewer identity and rubric require review.' :
      type === 'exact' ? 'Exact-match grading of the supplied answers against the recorded references.' :
      'Mixed, judge-based or unspecified grading; inspect each case before comparing scores.',
    judges
  };
}
