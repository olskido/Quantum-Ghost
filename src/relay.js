/** Historical endpoint identifier only. The research SDK never calls this endpoint. */
export const JITO_ENDPOINT='https://mainnet.block-engine.jito.wtf/api/v1/transactions?bundleOnly=true';
/** Retained as a fail-closed compatibility stub. No transport, signing, or network I/O. */
export async function submitProtected(){
 throw Error('Mainnet relay disabled in research SDK; no protected production landing path verified');
}
