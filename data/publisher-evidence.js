/* Historical publisher results, deliberately distinct from hosted endpoint measurements. */
export const PUBLISHER_EVIDENCE={
  version:'qwen-report-2024-09-19/review-2026-12-12',
  source:'https://qwenlm.github.io/blog/qwen2.5-llm/#qwen25-7b-instruct-performance',
  publisher:'Qwen Team',published_at:'2024-09-19',checked_at:'2026-12-12',
  note:'Historical publisher comparison. Hosted quantization, provider settings and current availability are not established by this report. No independent replication, evaluation timestamp, sample count or confidence interval is supplied here.',
  metrics:{
    HumanEval:{dimension:'coding',scale:'qwen-report-2024-09-19/HumanEval/instruct',description:'Coding benchmark score reported in one shared instruction-model comparison.'},
    MATH:{dimension:'reasoning',scale:'qwen-report-2024-09-19/MATH/instruct',description:'Mathematics task score; it does not represent all reasoning tasks.'},
    IFEval:{dimension:'instruction_following',scale:'qwen-report-2024-09-19/IFeval-strict-prompt/instruct',description:'Strict prompt instruction-following benchmark.'},
    'MMLU-Pro':{dimension:'overall',scale:'qwen-report-2024-09-19/MMLU-Pro/instruct',description:'A named knowledge/reasoning benchmark, not an overall universal quality index.'}
  },
  models:[
    {name:'Qwen2.5-7B-Instruct',aliases:['qwen/qwen-2.5-7b-instruct','qwen/qwen2.5-7b-instruct'],card:'https://huggingface.co/Qwen/Qwen2.5-7B-Instruct',scores:{HumanEval:84.8,MATH:75.5,IFEval:71.2,'MMLU-Pro':56.3}},
    {name:'Meta Llama 3.1 8B Instruct',aliases:['meta-llama/llama-3.1-8b-instruct'],card:'https://huggingface.co/meta-llama/Llama-3.1-8B-Instruct',scores:{HumanEval:72.6,MATH:51.9,IFEval:75.9,'MMLU-Pro':48.3}},
    {name:'Gemma 2 9B IT',aliases:['google/gemma-2-9b-it'],card:'https://huggingface.co/google/gemma-2-9b-it',scores:{HumanEval:68.9,MATH:44.3,IFEval:70.1,'MMLU-Pro':52.1}},
    {name:'Qwen2-7B-Instruct',aliases:['qwen/qwen-2-7b-instruct','qwen/qwen2-7b-instruct'],card:'https://huggingface.co/Qwen/Qwen2-7B-Instruct',scores:{HumanEval:79.9,MATH:52.9,IFEval:54.7,'MMLU-Pro':44.1}}
  ]
};
export function publisherMatch(id){const key=String(id||'').replace(/:free$/,'');return PUBLISHER_EVIDENCE.models.find(m=>m.aliases.includes(key))||null;}
export function publisherQuality(id,metric='HumanEval'){
  const record=publisherMatch(id),spec=PUBLISHER_EVIDENCE.metrics[metric];if(!record||!spec)return null;
  return {score:record.scores[metric],dimension:spec.dimension,evidence:{kind:'public_benchmark',scale:spec.scale,source:PUBLISHER_EVIDENCE.source,source_url:PUBLISHER_EVIDENCE.source,method:spec.description+' '+PUBLISHER_EVIDENCE.note,date:null,n:null,ci_low:null,ci_high:null,ci_method:null,published_at:PUBLISHER_EVIDENCE.published_at,checked_at:PUBLISHER_EVIDENCE.checked_at,publisher:PUBLISHER_EVIDENCE.publisher,checkpoint:record.name,endpoint_verified:false}};
}
