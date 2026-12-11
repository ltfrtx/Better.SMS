'use strict';
const fs=require('fs');const terser=require('terser');
(async()=>{const code=fs.readFileSync(process.argv[2],'utf8');const result=await terser.minify(code,{ecma:2020,compress:{passes:2},mangle:true,format:{comments:false,ascii_only:true}});if(!result.code||!result.code.includes('__BSMS_APP_ORIGIN__'))throw Error('bookmark template missing origin placeholder');fs.writeFileSync(process.argv[3],result.code,'utf8');})().catch(e=>{console.error(e);process.exit(1);});
