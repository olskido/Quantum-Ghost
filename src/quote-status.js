/** Classify simulation outcomes without authorizing a replacement transaction. */
export function classifyReservedQuote(result){
 if(!result||!Object.hasOwn(result,'err'))return 'invalid-response';
 if(result.err===null)return 'success';
 if(result.err==='BlockhashNotFound')return 'blockhash-unavailable';
 const e=result.err?.InstructionError;
 if(Array.isArray(e)&&e[0]===2&&e[1]?.Custom===6005)return 'minimum-output-rejected';
 return 'unexpected-error';
}
