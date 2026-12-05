import {guard} from './guard.js';
export const JITO_ENDPOINT='https://mainnet.block-engine.jito.wtf/api/v1/transactions?bundleOnly=true';
/** Strict, single-shot relay. Never auto-broadcast or fall back to ordinary RPC. */
export async function submitProtected(input,options={}){
  const bytes=Buffer.from(input);
  const checked=guard(bytes,options);
  if(options.allowMainnet!==true)throw Error('Mainnet submission requires explicit opt-in');
  const transport=options.transport??globalThis.fetch;
  const timeout=options.timeoutMs??5000;
  if(!Number.isSafeInteger(timeout)||timeout<100||timeout>30000)throw Error('Invalid timeout');
  let response;
  try{
    response=await transport(JITO_ENDPOINT,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(timeout),body:JSON.stringify({jsonrpc:'2.0',id:1,method:'sendTransaction',params:[bytes.toString('base64'),{encoding:'base64'}]})});
    if(!response.ok)throw Error('HTTP rejection');
    const result=await response.json();
    if(result.jsonrpc!=='2.0'||result.id!==1||result.error||result.result!==checked.signature)throw Error('Invalid relay response');
    return {state:'acknowledged-not-confirmed',signature:checked.signature,bundleId:response.headers.get('x-bundle-id')??null};
  }catch{
    // Transmission may already have happened. Caller must reconcile by signature.
    return {state:'unknown-reconcile-before-retry',signature:checked.signature,bundleId:null};
  }
}
