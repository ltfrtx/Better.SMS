#!/usr/bin/env python3
"""Read-only verification of the approved public release; no school data."""
from pathlib import Path
import hashlib,json,urllib.request,urllib.error
root=Path(__file__).resolve().parents[1];site=root/'release/site'
conf=json.loads((root/'release/vercel-headers.json').read_text())
origins=['https://bettersms-ipad-demo.vercel.app','https://bettersms-ipad-demo-ltf306s-projects.vercel.app']
files=sorted(p for p in site.rglob('*') if p.is_file())
def rule(name):
    if name.startswith('real/'):return '/real/:path*'
    return '/'+name
rules={r['source']:{h['key'].lower():h['value'] for h in r['headers']} for r in conf['headers']}
for base in origins:
    for p in files:
        name=p.relative_to(site).as_posix();req=urllib.request.Request(base+'/'+name,headers={'Accept-Encoding':'identity','User-Agent':'BetterSMS-Release-Check/1'})
        with urllib.request.urlopen(req,timeout=25) as r:
            data=r.read(400000)
            if r.status!=200 or data!=p.read_bytes():raise RuntimeError('HTTP/bytes mismatch: '+base+'/'+name)
            headers={k.lower():v for k,v in r.headers.items()}
            for key,value in rules.get(rule(name),{}).items():
                if headers.get(key)!=value:raise RuntimeError('Header mismatch '+key+': '+base+'/'+name+' received '+str(headers.get(key)))
            typ=headers.get('content-type','')
            if name.endswith('.js') and not ('javascript' in typ):raise RuntimeError('Wrong JS MIME: '+name+' '+typ)
            if name.endswith('.css') and not ('text/css' in typ):raise RuntimeError('Wrong CSS MIME: '+name+' '+typ)
            if name.endswith('.html') and not ('text/html' in typ):raise RuntimeError('Wrong HTML MIME: '+name+' '+typ)
    for endpoint,expected in [('/',site/'index.html'),('/real/',site/'real/index.html')]:
        with urllib.request.urlopen(base+endpoint,timeout=25) as r:
            if r.status!=200 or r.read(400000)!=expected.read_bytes():raise RuntimeError('Directory index mismatch: '+base+endpoint)
    print(base,':',len(files),'exact files, configured headers, MIME types and both directory indexes PASS')
print('Live extension SHA-256:',hashlib.sha256((site/'real-extension.zip').read_bytes()).hexdigest())
