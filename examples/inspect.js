import {readFile} from 'node:fs/promises';
import {inspectSignedTransaction} from '../src/index.js';
// Offline only; never prints raw signed transaction bytes.
const path=process.argv[2];
if(!path)throw Error('Usage: node examples/inspect.js transaction.bin');
const bytes=await readFile(path);
console.log(JSON.stringify(inspectSignedTransaction(bytes),null,2));
