#!/usr/bin/env python3
"""Scan release artifacts (including nested ZIP entries) for likely secrets.

Optional --legacy-map reads an original Better.SMS subject-filter.js ONLY in a
local subprocess and tests for its teacher-code values without printing them.
This heuristic is a release check, not a proof that all private data is absent.
"""
from pathlib import Path
import argparse, io, json, re, subprocess, zipfile

parser=argparse.ArgumentParser()
parser.add_argument('--legacy-map',type=Path)
parser.add_argument('paths',nargs='+',type=Path)
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
codes=[]
if args.legacy_map:
    js='''const f=require('fs'),S=require('./src/common/subject-filter.js');
      const m=S.importLegacyMap(f.readFileSync(process.argv[1],'utf8'));
      process.stdout.write(JSON.stringify([...new Set([...Object.values(m.math),...Object.values(m.electives).flatMap(x=>Object.values(x))])]));'''
    result=subprocess.run(['node','-e',js,str(args.legacy_map.resolve())],cwd=root,check=True,capture_output=True)
    codes=json.loads(result.stdout)
patterns=[re.compile(rb'(?<![A-Za-z])'+re.escape(c.encode())+rb'(?![A-Za-z])') for c in codes]
secrets=[
    re.compile(rb'sb_secret_[A-Za-z0-9_-]{16,}'),
    re.compile(rb'eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}'),
    re.compile(rb'-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----'),
    re.compile(rb'AKIA[0-9A-Z]{16}'),
]
files=0; archives=0; problems=[]
def inspect(label,data,depth=0):
    global files,archives
    if depth>4:raise RuntimeError('Nested archive depth exceeds limit: '+label)
    if zipfile.is_zipfile(io.BytesIO(data)):
        archives+=1
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if z.testzip() is not None:raise RuntimeError('Corrupt zip: '+label)
            if len(z.infolist())>1000:raise RuntimeError('Too many entries: '+label)
            if sum(i.file_size for i in z.infolist())>20_000_000:raise RuntimeError('Archive too large: '+label)
            names=set()
            for entry in z.infolist():
                if entry.is_dir():continue
                name=entry.filename
                if name in names or name.startswith('/') or '..' in Path(name).parts:raise RuntimeError('Unsafe archive entry: '+label)
                names.add(name);inspect(label+'!'+name,z.read(entry),depth+1)
        return
    files+=1
    n=sum(bool(p.search(data)) for p in patterns)
    s=sum(bool(p.search(data)) for p in secrets)
    if n or s:problems.append((label,n,s))
for p in args.paths:
    if not p.exists():raise SystemExit('Missing input: '+str(p))
    if p.is_dir():
        for f in sorted(p.rglob('*')):
            if f.is_symlink():raise RuntimeError('Symlink not permitted: '+str(f))
            if f.is_file():inspect(str(f),f.read_bytes())
    else:inspect(str(p),p.read_bytes())
if problems:
    for label,n,s in problems:print('REVIEW',label,'private-code candidates',n,'secret-pattern candidates',s)
    raise SystemExit('Privacy scan failed; values intentionally not printed.')
print('PASS:',files,'files and',archives,'ZIPs recursively scanned;',len(codes),'private-code patterns checked (values not printed).')
print('Heuristic only; no proof against every possible private value or encoding.')
