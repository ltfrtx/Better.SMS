/* Authenticated read-only GET; only parsed calendar data leave this function. */
(function attachBetterSMSCalendarClient(root) {
    'use strict';
    const parser = root.BetterSMSCalendarParser || (typeof require === 'function' ? require('./calendar-parser.js') : null);
    const ORIGIN = 'https://sms.twghlkss.edu.hk';
    const PATHS = Object.freeze({ detention: '/student/detention-calendar.php', quiz: '/student/exam-calendar.php' });
    function buildUrl(kind, month) {
        if (!Object.prototype.hasOwnProperty.call(PATHS, kind) || !parser.validMonth(month)) throw new Error('月曆類別或月份無效。');
        const url = new URL(PATHS[kind], ORIGIN); url.searchParams.set('month', month); return url.href;
    }
    function withoutResources(html) {
        return String(html).replace(/<(script|style|iframe|object|embed|video|audio|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
            .replace(/<(?:img|image|link|source|iframe|object|embed|video|audio)\b[^>]*\/?\s*>/gi, '')
            .replace(/\s(?:src|srcset|poster|background)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    }
    async function fetchCalendar(kind, month, options = {}) {
        const url = buildUrl(kind, month);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), options.timeoutMs || 15000);
        const externalSignal = options.signal;
        const abortFromOutside = () => controller.abort();
        if (externalSignal) {
            if (externalSignal.aborted) controller.abort();
            else externalSignal.addEventListener('abort', abortFromOutside, { once: true });
        }
        try {
            const response = await fetch(url, { method: 'GET', credentials: 'include', cache: 'no-store', redirect: 'follow', signal: controller.signal });
            if (!response.ok) throw new Error(`SMS 回應 HTTP ${response.status}；請確認已登入。`);
            const finalUrl = new URL(response.url || url);
            if (finalUrl.origin !== ORIGIN || finalUrl.pathname !== PATHS[kind]) throw new Error('SMS 要求重新登入或轉到其他頁面，請先登入。');
            const html = await response.text();
            const doc = new DOMParser().parseFromString(withoutResources(html), 'text/html');
            return parser.parseDocument(doc, kind, month);
        } catch (error) {
            if (error && error.name === 'AbortError' && !(externalSignal && externalSignal.aborted)) throw new Error('載入月曆逾時；請檢查網絡或登入狀態。');
            throw error;
        } finally {
            clearTimeout(timer);
            if (externalSignal) externalSignal.removeEventListener('abort', abortFromOutside);
        }
    }
    const api = { ORIGIN, PATHS, buildUrl, fetchCalendar, withoutResources };
    root.BetterSMSCalendarClient = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
