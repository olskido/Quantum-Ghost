import {generateSealKeyPair,sealOrder,openOrder} from '../src/index.js';
const {publicKey,privateKey}=generateSealKeyPair();
const payload=Buffer.from(JSON.stringify({example:true,side:'buy',amount:'1000000'}));
const envelope=sealOrder(payload,publicKey);
if(!openOrder(envelope,privateKey).equals(payload))throw Error('Round trip failed');
console.log('Local ML-KEM envelope round trip passed; no network used.');
