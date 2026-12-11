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
# Vercel may let its generated static cache header override a path-specific
# Cache-Control for a legacy fixture. Apply the shared headers globally, then
# layer each page's distinct CSP (and the real app's frame protection) on top.
expected=json.loads((root/'release/vercel-headers.json').read_text())
by_path={rule['source']:rule['headers'] for rule in expected['headers']}
common_keys=['Referrer-Policy','X-Content-Type-Options','X-Robots-Tag','Cache-Control']
def pick(path,keys):
    headers=[h for h in by_path[path] if h['key'] in keys]
    if {h['key'] for h in headers}!=set(keys):raise RuntimeError('Missing header: '+path)
    return headers
common=pick('/',common_keys)
for path in by_path:
    if pick(path,common_keys)!=common:raise RuntimeError('Inconsistent shared headers: '+path)
headers=[{'source':'/:path*','headers':common}]
for path in ['/','/index.html','/mock-sms.html','/hybrid.html','/hybrid-fixture.html']:
    headers.append({'source':path,'headers':pick(path,['Content-Security-Policy'])})
headers.append({'source':'/real/:path*','headers':pick('/real/:path*',['Content-Security-Policy','X-Frame-Options'])})
conf={'headers':headers,'buildCommand':'node build.cjs','outputDirectory':'public','installCommand':'','framework':None}
(out/'vercel.json').write_text(json.dumps(conf,ensure_ascii=True,separators=(',',':')))
subprocess.run(['node','build.cjs'],cwd=out,check=True)
print('Self-contained candidate:',out,'; nothing deployed.')
