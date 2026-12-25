'use strict';
// Parse submitted text without resolving any repository imports or evaluating source.
const {parse}=require('./vendor/babel-parser-7.28.5.cjs');
const rows=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
for(const {path,source} of rows){
  try{
    if(/\.json$/i.test(path)){JSON.parse(source);continue}
    const plugins=['decorators-legacy','importAttributes'];
    if(/\.(?:tsx?|[cm]ts)$/i.test(path))plugins.push(['typescript',{dts:/\.d\.ts$/i.test(path)}]);
    if(!/\.(?:ts|[cm]ts)$/i.test(path))plugins.push('jsx');
    parse(source,{sourceType:'unambiguous',allowReturnOutsideFunction:/\.cjs$/i.test(path),plugins});
  }catch(error){
    process.stdout.write(JSON.stringify({path,message:String(error.reasonCode||error.name),line:error.loc?.line,column:error.loc?.column}));
    process.exitCode=1;break;
  }
}
