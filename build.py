#!/usr/bin/env python3
"""Reproducible public-only Hybrid build. Does not connect to or modify cloud.

Uses the pinned fictional pages, explicitly enumerated public source, icons and
MIT license. Never package the original 1.10.1 development copy, private SMS
pages, real records, sessions, passwords, or local backups.
"""
from pathlib import Path
import hashlib,json,re,shutil,subprocess,tempfile,urllib.parse,zipfile
R=Path(__file__).resolve().parent
S=R/'src';A=R/'assets';OUT=R/'release';SITE=OUT/'site';EXT=OUT/'extension'
expected={
 'index.html':'2e084effc8bce6b614d2292a60373b1e48f5a1ff824e52a3b2966d9a3ec4beed',
 'mock-sms.html':'38ad54ec287da02558ffa5755101fecbdc6def6ae09427822c03c6d437080476',
 'hybrid.html':'fb48a640f1966dbff60ca0451010aa7246ac3c1dbd772a49f03510976100468d',
 'hybrid-fixture.html':'9d4f97ea378961cf538c6e809bdad3eb352f7d71dd37a5d286aea89c2b13ad39',
 'hybrid-extension.zip':'8d016160441f7696eaf50238324e7619c0b555805a04233f4c9472055305108d',
}
sha=lambda b:hashlib.sha256(b).hexdigest()
if OUT.exists():shutil.rmtree(OUT)
SITE.mkdir(parents=True);EXT.mkdir(parents=True);(SITE/'real').mkdir()
for name,digest in expected.items():
 data=(A/'legacy'/name).read_bytes()
 if sha(data)!=digest:raise RuntimeError('previous fictional page changed: '+name)
 (SITE/name).write_bytes(data)
# Build a self-contained bookmark; the source is visible and only the
# locally selected app origin is substituted. No remote script loader.
parsers=['date-utils.js','homework-parser.js','sms-document.js','calendar-parser.js']
parts=[]
for name in parsers:
 src=(S/'common'/name).read_text(encoding='utf-8')
 if src.count('})(globalThis);')!=1:raise RuntimeError('unexpected parser wrapper '+name)
 parts.append(src.replace('})(globalThis);','})(p);'))
template=(S/'web'/'bookmark-capture.js').read_text(encoding='utf-8')
assert template.count('/* BSMS_PARSERS */')==1
template=template.replace('/* BSMS_PARSERS */','\n'.join(parts))
with tempfile.TemporaryDirectory() as td:
 inp=Path(td)/'in.js';out=Path(td)/'out.js';inp.write_text(template,encoding='utf-8')
 subprocess.run(['node',str(R/'tools'/'minify.cjs'),str(inp),str(out)],check=True,cwd=R)
 code=out.read_text(encoding='utf-8')
if code.count('__BSMS_APP_ORIGIN__')!=1:raise RuntimeError('bookmark origin placeholder wrong')
bookmark='/* Embedded source-built bookmark, no external script request. */\nglobalThis.BSMS_BOOKMARK_TEMPLATE='+json.dumps(code,ensure_ascii=True)+';\n'
(SITE/'real'/'bookmark-data.js').write_text(bookmark,encoding='utf-8')
(SITE/'real'/'bookmark-capture.source.js').write_text((S/'web'/'bookmark-capture.js').read_text(encoding='utf-8'),encoding='utf-8')
web_common=['date-utils.js','analysis-utils.js','analysis-ui.js','subject-filter.js','model.js','cloud.js','pair-cloud.js','pair-manager.js','homework-parser.js','sms-document.js','calendar-parser.js']
for name in web_common:shutil.copy2(S/'common'/name,SITE/'real'/name)
for name in ['index.html','app.css','app.js']:shutil.copy2(S/'web'/name,SITE/'real'/name)
shutil.copy2(R/'LICENSE',SITE/'real'/'LICENSE.txt')
# Extension is separate, with its own storage and permissions. It does not
# contain the original private teacher mapping or the web bookmark payload.
for name in ['manifest.json','background.js','content.js','popup.css','popup-fit.js','README.txt']:shutil.copy2(S/'extension'/name,EXT/name)
for name in web_common:shutil.copy2(S/'common'/name,EXT/name)
for name in ['app.css','app.js']:shutil.copy2(S/'web'/name,EXT/name)
html=(S/'web'/'index.html').read_text(encoding='utf-8')
needle='<script defer src="bookmark-data.js"></script>\n';assert html.count(needle)==1
root='<html lang="zh-Hant">';assert html.count(root)==1
css='<link rel="stylesheet" href="app.css">\n';assert html.count(css)==1
# Unlike the ordinary web page, mark the extension root before CSS loads so
# Chrome can measure a fixed action-popup width on its first sizing pass.
html=html.replace(needle,'').replace(root,'<html lang="zh-Hant" class="extension">').replace(css,css+'<link rel="stylesheet" href="popup.css">\n<script defer src="popup-fit.js"></script>\n')
(EXT/'popup.html').write_text(html,encoding='utf-8')
for name in ['icon16.png','icon48.png','icon128.png']:shutil.copy2(A/'icons'/name,EXT/name)
shutil.copy2(R/'LICENSE',EXT/'LICENSE.txt')
files=sorted(p for p in EXT.iterdir() if p.is_file())
with zipfile.ZipFile(SITE/'real-extension.zip','w',compression=zipfile.ZIP_STORED) as z:
 for p in files:
  info=zipfile.ZipInfo(p.name,(2024,1,1,0,0,0));info.compress_type=zipfile.ZIP_STORED;info.external_attr=0o644<<16;z.writestr(info,p.read_bytes())
with zipfile.ZipFile(SITE/'real-extension.zip') as z:
 if z.testzip() is not None:raise RuntimeError('extension ZIP corrupt')
 for p in files:
  if z.read(p.name)!=p.read_bytes():raise RuntimeError('extension entry mismatch')
conf=json.loads((A/'legacy'/'headers.json').read_text(encoding='utf-8'))
common=[{'key':'Referrer-Policy','value':'no-referrer'},{'key':'X-Content-Type-Options','value':'nosniff'},{'key':'X-Robots-Tag','value':'noindex, nofollow, noarchive'},{'key':'Cache-Control','value':'no-store'}]
csp="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src https://vatezubbamkrilnuuxqq.supabase.co; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
conf['headers'].append({'source':'/real/:path*','headers':[{'key':'Content-Security-Policy','value':csp},{'key':'X-Frame-Options','value':'DENY'},*common]})
conf['headers'].append({'source':'/real-extension.zip','headers':common})
(OUT/'vercel-headers.json').write_text(json.dumps(conf,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
# High-confidence secret markers only; publishable Supabase key is intentional.
secret=re.compile(rb'(?:sb_secret_[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,})')
for p in list((SITE/'real').glob('*'))+files:
 if p.is_file() and secret.search(p.read_bytes()):raise RuntimeError('possible secret marker: '+str(p))
print('Pinned fictional assets: PASS; new site & independent extension built locally.')
print('Bookmark JS characters:',len(code),'encoded URL characters:',len('javascript:'+urllib.parse.quote(code.replace('__BSMS_APP_ORIGIN__','"https://bettersms-ipad-demo.vercel.app"'),safe='')))
print('Extension files:',len(files),'ZIP bytes:',(SITE/'real-extension.zip').stat().st_size,'SHA-256:',sha((SITE/'real-extension.zip').read_bytes()))
print('Output:',SITE)
