import {rehearseLocal} from '../src/local-rehearsal.js';
const args=process.argv.slice(2);
if(args.length!==2||args[0]!=='--execute-local')throw Error('Usage: npm run rehearse:local -- --execute-local <local-genesis-hash>');
const evidence=await rehearseLocal({expectedGenesis:args[1],executeLocal:true});
console.log(JSON.stringify(evidence,null,2));
