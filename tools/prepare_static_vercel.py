#!/usr/bin/env python3
"""Prepare a self-contained static Vercel source folder. Does not deploy."""
from pathlib import Path
import hashlib,json,shutil,subprocess
root=Path(__file__).resolve().parents[1]
subprocess.run(['python3',str(root/'build.py')],cwd=root,check=True)
site=root/'release/site';out=root/'release/vercel-self-contained';public=out/'public'
if out.exists():shutil.rmtree(out)
shutil.copytree(site,public)
manifest=[[p.relative_to(site).as_posix(),hashlib.sha256(p.read_bytes()).hexdigest(),p.stat().st_size] for p in sorted(site.rglob('*')) if p.is_file()]
script='''// Refuse to deploy altered or missing files. Generated locally; no downloads.
const fs=require('node:fs'),crypto=require('node:crypto');
const manifest=MANIFEST;
for(const [name,hash,size] of manifest){
  const b=fs.readFileSync('public/'+name);
  if(b.length!==size||crypto.createHash('sha256').update(b).digest('hex')!==hash)throw Error('Static file mismatch: '+name);
}
console.log('Pinned public static files verified:',manifest.length);
'''.replace('MANIFEST',json.dumps(manifest,separators=(',',':')))
(out/'build.cjs').write_text(script)
conf=json.loads((root/'release/vercel-headers.json').read_text());conf.update({'buildCommand':'node build.cjs','outputDirectory':'public','framework':None})
(out/'vercel.json').write_text(json.dumps(conf,ensure_ascii=True,separators=(',',':')))
subprocess.run(['node','build.cjs'],cwd=out,check=True)
print('Self-contained candidate:',out,'; nothing deployed.')
