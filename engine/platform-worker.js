import {jointBootstrap,hierarchicalBetaBinomial} from './uncertainty.js';
self.onmessage=e=>{try{const {input,constraints,weights,options}=e.data;const result=input.schema==='constraint-joint-blocks/v1'?jointBootstrap(input,constraints,weights,options):hierarchicalBetaBinomial(input,options);self.postMessage({result});}catch(error){self.postMessage({error:String(error.message||error)});}};
