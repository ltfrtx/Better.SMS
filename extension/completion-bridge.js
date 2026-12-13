/* Conservative local bridge between old HTML completion keys and API records. */
(function attachBetterSMSCompletionBridge(root) {
    'use strict';
    const dates = root.BetterSMSDateUtils || (typeof require === 'function' ? require('./date-utils.js') : null);
    const API_PREFIX = 'api119:';
    function legacyKey(item, kind) {
        const old = `${item.date || ''}_${item.subject || ''}_${item.content || ''}_${item.teacher || ''}`;
        return kind === 'homework' ? old : `reminder:${old}`;
    }
    function normalize(value, upper = false) {
        const text = String(value == null ? '' : value).normalize('NFKC').replace(/\s+/g, ' ').trim();
        return upper ? text.toUpperCase() : text;
    }
    function confirmedDate(item) {
        const iso = item && dates.fromDateKey(item.dateISO) ? item.dateISO : '';
        if (!iso) return '';
        if (item.apiSource) return iso;
        // A year inferred from today's date is not sufficient to transfer an
        // existing tick across sources; check that the year is explicit.
        const first = dates.toDateKey(dates.parseHomeworkDate(item.date, new Date(2000, 0, 1)));
        const second = dates.toDateKey(dates.parseHomeworkDate(item.date, new Date(2001, 0, 1)));
        return first && first === second && first === iso ? iso : '';
    }
    function fingerprint(item) {
        if (!item || typeof item !== 'object') return '';
        const date = confirmedDate(item), subject = normalize(item.subject, true);
        const content = normalize(item.content), teacher = normalize(item.teacher, true);
        // Avoid inferring a teacher, a subject or an empty description.
        if (!date || !subject || !content || !teacher || teacher === '無') return '';
        return JSON.stringify([date, subject, content, teacher]);
    }
    function apiKey(item, kind) {
        if (!item || !item.apiSource || !Number.isSafeInteger(item.apiId) ||
            typeof item.apiClassName !== 'string' || !item.apiClassName.trim()) return '';
        // Include the selected natural fields as well as the API ID. If a
        // school reuses an ID for different data, do not attach the old tick.
        const fp = fingerprint(item) || JSON.stringify([item.dateISO || '', normalize(item.subject, true),
            normalize(item.content), normalize(item.teacher, true)]);
        return API_PREFIX + JSON.stringify([kind, item.apiClassName.trim().normalize('NFKC').toUpperCase(), item.apiId, fp]);
    }
    function clean(item) {
        const copy = { ...(item || {}) };
        delete copy.completionAliases119;
        return copy;
    }
    function aliases(item, kind) {
        if (item && Array.isArray(item.completionAliases119)) {
            const values = [...new Set(item.completionAliases119.filter(x => typeof x === 'string' && x.length > 0))];
            if (values.length) return values;
        }
        const own = item && item.apiSource ? apiKey(item, kind) : legacyKey(item || {}, kind);
        return own ? [own] : [];
    }
    function groups(rows) {
        const map = new Map();
        rows.forEach((row, index) => {
            const fp = fingerprint(row);
            if (!fp) return;
            if (!map.has(fp)) map.set(fp, []);
            map.get(fp).push(index);
        });
        return map;
    }
    function pair(apiRows, htmlRows, kind) {
        const api = (Array.isArray(apiRows) ? apiRows : []).map(clean);
        const html = (Array.isArray(htmlRows) ? htmlRows : []).map(clean);
        const aa = groups(api), hh = groups(html), matchedHtml = new Set(), matchedApi = new Set();
        let ambiguous = 0;
        for (const [fp, ai] of aa) {
            const hi = hh.get(fp);
            if (!hi) continue;
            if (ai.length !== 1 || hi.length !== 1) { ambiguous++; continue; }
            const a = api[ai[0]], h = html[hi[0]], apiId = apiKey(a, kind), oldId = legacyKey(h, kind);
            if (!apiId || !oldId) continue;
            a.completionAliases119 = [oldId, apiId];
            h.completionAliases119 = [oldId, apiId];
            matchedApi.add(ai[0]); matchedHtml.add(hi[0]);
        }
        api.forEach((item, i) => { if (!matchedApi.has(i)) item.completionAliases119 = aliases(item, kind); });
        html.forEach((item, i) => { if (!matchedHtml.has(i)) item.completionAliases119 = aliases(item, kind); });
        return { api, html, matchedApi, matchedHtml, ambiguous };
    }
    function isCompleted(item, kind, completed, decisions) {
        const values = completed && typeof completed === 'object' ? completed : {};
        const history = decisions && typeof decisions === 'object' ? decisions : {};
        const keys = aliases(item, kind);
        const dated = [];
        for (const key of keys) {
            const actual = Boolean(values[key]);
            const entry = history[key];
            if (!entry || typeof entry !== 'object' || typeof entry.value !== 'boolean' || !Number.isFinite(entry.at)) continue;
            // If an older extension changed the stored checkbox outside this
            // version, prefer the actual value over stale metadata.
            if (entry.value !== actual) dated.push({ value: actual, at: Number.MAX_SAFE_INTEGER });
            else dated.push({ value: actual, at: entry.at });
        }
        if (dated.length) {
            dated.sort((a, b) => b.at - a.at || Number(b.value) - Number(a.value));
            return dated[0].value;
        }
        return keys.some(key => Boolean(values[key]));
    }
    function setCompleted(item, kind, value, completed, decisions, at = Date.now()) {
        const flag = Boolean(value), stamp = Number.isFinite(at) ? at : Date.now();
        for (const key of aliases(item, kind)) {
            if (flag) completed[key] = true; else delete completed[key];
            // An explicit false remembers an intentional uncheck even when a
            // previously unlinked legacy key is discovered later.
            decisions[key] = { value: flag, at: stamp };
        }
    }
    function hasLegacyTrue(completed) {
        return Object.entries(completed || {}).some(([key, value]) => Boolean(value) && !key.startsWith(API_PREFIX));
    }
    function legacyDate(key) {
        const raw = String(key || '').replace(/^reminder:/, '').split('_', 1)[0];
        const first = dates.toDateKey(dates.parseHomeworkDate(raw, new Date(2000, 0, 1)));
        const second = dates.toDateKey(dates.parseHomeworkDate(raw, new Date(2001, 0, 1)));
        // An unknown or yearless date could belong to this range: fail safe.
        return first && first === second ? first : '';
    }
    function relevantLegacyTrue(completed, from, to) {
        return Object.entries(completed || {}).some(([key, value]) => {
            if (!value || key.startsWith(API_PREFIX)) return false;
            const date = legacyDate(key);
            return !date || ((!from || date >= from) && (!to || date <= to));
        });
    }
    function missingCompletedLegacy(reference, completed, from, to) {
        const known = new Set();
        for (const row of (reference && Array.isArray(reference.homework) ? reference.homework : [])) known.add(legacyKey(row, 'homework'));
        for (const row of (reference && Array.isArray(reference.reminders) ? reference.reminders : [])) known.add(legacyKey(row, 'reminders'));
        return Object.entries(completed || {}).some(([key, value]) => {
            if (!value || key.startsWith(API_PREFIX) || known.has(key)) return false;
            const date = legacyDate(key);
            return !date || ((!from || date >= from) && (!to || date <= to));
        });
    }
    function unmatchedCompletedHtml(paired, kind, completed, decisions, from, to) {
        let count = 0;
        paired.html.forEach((row, index) => {
            if (paired.matchedHtml.has(index)) return;
            const date = confirmedDate(row);
            // An unparseable year inside the reference could be relevant; do
            // not silently lose an existing tick because of inferred dates.
            if (date && (date < from || date > to)) return;
            if (isCompleted(row, kind, completed, decisions)) count++;
        });
        return count;
    }
    function unmatchedCompletedApi(paired, kind, completed, decisions, from, to = '') {
        return paired.api.some((row, index) => {
            if (paired.matchedApi.has(index)) return false;
            const date = confirmedDate(row);
            if (date && ((from && date < from) || (to && date > to))) return false;
            return isCompleted(row, kind, completed, decisions);
        });
    }
    function changedCompletedApi(previous, current, kind, completed, decisions, from, to) {
        const present = new Set((Array.isArray(current) ? current : []).map(row => apiKey(row, kind)).filter(Boolean));
        return (Array.isArray(previous) ? previous : []).some(row => {
            const date = confirmedDate(row);
            if (date && ((from && date < from) || (to && date > to))) return false;
            return !present.has(apiKey(row, kind)) && isCompleted(row, kind, completed, decisions);
        });
    }
    const api = { API_PREFIX, legacyKey, fingerprint, apiKey, aliases, pair, isCompleted, setCompleted, hasLegacyTrue,
        legacyDate, relevantLegacyTrue, missingCompletedLegacy, unmatchedCompletedHtml, unmatchedCompletedApi, changedCompletedApi };
    root.BetterSMSCompletionBridge = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
