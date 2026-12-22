// Avoid property mangling. HTML data attributes and RPC keys are shared with older clients.
const {minify} = require('terser');
const source = require('node:fs').readFileSync(0,'utf8');
minify(source, {compress:{passes:2},mangle:{reserved:['submissionToken']}})
  .then(({code})=>process.stdout.write(code))
  .catch(error=>{console.error(error);process.exitCode=1});
