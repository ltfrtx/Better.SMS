/* Current 1.19 Chromium suite, fictional fixtures only; run under xvfb if needed. */
'use strict';
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const scripts = ['quick-filter-1182-smoke.cjs', 'sync-119-smoke.cjs', 'native-119-smoke.cjs'];
if (process.env.BETTERSMS_ALPHA) scripts.push('upgrade-119-smoke.cjs');
else console.log('SKIP: same-ID upgrade (set BETTERSMS_ALPHA to the 1.18.2 Alpha directory).');
for (const script of scripts) {
    console.log(`--- ${script} ---`);
    const result = spawnSync(process.execPath, [path.join(__dirname, script)], { stdio:'inherit', env:process.env });
    if (result.error) { console.error(result.error.message); process.exitCode = 1; break; }
    if (result.status !== 0) { process.exitCode = result.status || 1; break; }
}
if (!process.exitCode) console.log(`PASS: ${scripts.length} Chromium smoke scripts completed with fictional fixtures.`);
