// Avoid property mangling. HTML data attributes and RPC keys are shared with older clients.
const {minify} = require('terser');
const source = require('node:fs').readFileSync(0,'utf8');
minify(source, {module:process.argv.includes("--module"),toplevel:true,compress:{passes:3},mangle:{reserved:['submissionToken']}})
  .then(({code})=>process.stdout.write(code))
  .catch(error=>{console.error(error);process.exitCode=1});
