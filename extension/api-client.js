/* School's read-only API: fixed endpoints, conservative coverage and no secret logging. */
(function attachBetterSMSApiClient(root) {
    'use strict';
    const dates = root.BetterSMSDateUtils || (typeof require === 'function' ? require('./date-utils.js') : null);
    const ORIGIN = 'https://sms.twghlkss.edu.hk';
    const PATHS = Object.freeze({ homework: '/api/v1/homework.php', quiz: '/api/v1/quizzes.php' });
    const MINUTE = 60000, HOUR = 60 * MINUTE;
    const MAX_MINUTES = 100 * 366 * 24 * 60;

    function failure(code, message) {
        const error = new Error(message); error.code = code; return error;
    }
    function aborted() {
        const error = new Error('同步已取消。'); error.name = 'AbortError'; return error;
    }
    function dateKey(value) {
        if (typeof value !== 'string') return '';
        const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})(?=$|[ T])/);
        return match && dates.fromDateKey(match[1]) ? match[1] : '';
    }
    function moveDay(value, offset) {
        const date = dates.fromDateKey(value);
        if (!date) return '';
        date.setDate(date.getDate() + offset);
        return dates.toDateKey(date);
    }
    function rangeOf(body) {
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw failure('STRUCTURE', 'API 回應格式未能確認。');
        for (const key of ['api_version', 'scope', 'mode', 'class_name']) {
            if (typeof body[key] !== 'string' || !body[key].trim()) throw failure('STRUCTURE', 'API 回應資料範圍未能確認。');
        }
        // Refuse explicit or ambiguous pagination indicators; absence of such
        // indicators still cannot prove that the response is complete.
        function maybeMore(value) {
            return value != null && value !== false && value !== 0 && value !== '0' && value !== 'false' && value !== '';
        }
        function pageIncomplete(info) {
            if (!info || typeof info !== 'object' || Array.isArray(info)) return Boolean(info);
            if (maybeMore(info.has_more) || maybeMore(info.hasMore) || maybeMore(info.next_page) ||
                maybeMore(info.nextPage) || maybeMore(info.next) || maybeMore(info.next_cursor)) return true;
            const pages = Number(info.total_pages ?? info.totalPages ?? info.page_count ?? 0);
            const current = Number(info.current_page ?? info.currentPage ?? info.page ?? 0);
            return Number.isFinite(pages) && pages > 1 && (!Number.isFinite(current) || current < pages);
        }
        if (pageIncomplete(body) || pageIncomplete(body.pagination)) {
            throw failure('PAGINATION', 'API 表示可能還有其他頁，未能確認資料完整。');
        }
        const from = dateKey(body.from), to = dateKey(body.to);
        if (!from || !to || from >= to) throw failure('COVERAGE', 'API 日期範圍未能確認。');
        // Inclusive/exclusive semantics are not documented. Never assert that
        // either boundary day is complete until the school confirms them.
        const first = moveDay(from, 1), last = moveDay(to, -1);
        if (!first || !last || first > last) throw failure('COVERAGE', 'API 日期範圍沒有可確認的完整日期。');
        return { from, to, first, last };
    }
    function sameText(a, b) {
        return String(a || '').normalize('NFKC').trim().toUpperCase() === String(b || '').normalize('NFKC').trim().toUpperCase();
    }
    function requiredText(value) { return typeof value === 'string' && Boolean(value.trim()); }
    function optionalText(value) { return value == null || typeof value === 'string'; }
    function validateRows(rows, body, dateField) {
        if (!Array.isArray(rows)) throw failure('STRUCTURE', 'API 清單格式未能確認。');
        const seen = new Set();
        const range = rangeOf(body);
        return rows.map(row => {
            if (!row || typeof row !== 'object' || Array.isArray(row) || !Number.isSafeInteger(row.id) || seen.has(row.id)) {
                throw failure('STRUCTURE', 'API 記錄 ID 缺少、重複或格式不符。');
            }
            seen.add(row.id);
            const date = dateKey(row[dateField]);
            if (!date || date < range.from || date > range.to || !requiredText(row.subject) ||
                !requiredText(row.class_name) || !sameText(row.class_name, body.class_name)) {
                throw failure('STRUCTURE', 'API 記錄的日期、科目或班別未能確認。');
            }
            return { row, date };
        });
    }
    function duration(value) {
        if (value == null) return '時間未明';
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_MINUTES) {
            throw failure('STRUCTURE', 'API 預計時間格式未能確認。');
        }
        return `${value} 分鐘`;
    }
    function homework(body, requestedFrom) {
        const range = rangeOf(body);
        const from = dates.fromDateKey(requestedFrom) ? requestedFrom : '';
        // Homework and reminders may now include the API's first day, as an
        // explicitly unverified boundary. Quiz coverage remains conservative.
        // Never accept a date before the reported range or its unverified end.
        if (!from || from < range.from || from > range.last) {
            throw failure('COVERAGE', 'API 未涵蓋要求的起始日期。');
        }
        const unverifiedFirstDay = from === range.from;
        function convert(rows) {
            return validateRows(rows, body, 'handin_date').filter(item => item.date >= from && item.date <= range.last).map(({row, date}) => {
                if (typeof row.details !== 'string' || !optionalText(row.teacher_code)) {
                    throw failure('STRUCTURE', 'API 功課或提醒欄位未能確認。');
                }
                return {
                    date, dateISO: date, subject: row.subject.trim(), content: row.details,
                    teacher: typeof row.teacher_code === 'string' && row.teacher_code.trim() ? row.teacher_code.trim() : '無',
                    time: duration(row.estimated_completion_minutes),
                    apiId: row.id, apiClassName: body.class_name.trim(), apiSource: true
                };
            });
        }
        return {
            homeworkList: convert(body.homework), reminderList: convert(body.reminders),
            sourceStartDate: from, sourceEndDate: range.last, unverifiedFirstDay,
            apiClassName: body.class_name.trim(), sourceKind: 'api'
        };
    }
    function quiz(body, month) {
        const range = rangeOf(body);
        if (!/^(?:1\d{3}|2\d{3})-(?:0[1-9]|1[0-2])$/.test(String(month || ''))) {
            throw failure('COVERAGE', '小測月份無效。');
        }
        const [year, part] = month.split('-').map(Number);
        const count = new Date(Date.UTC(year, part, 0)).getUTCDate();
        const first = `${month}-01`, last = `${month}-${String(count).padStart(2, '0')}`;
        if (first < range.first || last > range.last) throw failure('COVERAGE', 'API 未涵蓋整個小測月份。');
        const rows = validateRows(body.quizzes, body, 'exam_date');
        const events = rows.filter(item => item.date >= first && item.date <= last).map(({row, date}) => {
            if (!requiredText(row.title) || !optionalText(row.notes) || !optionalText(row.quiz_group) ||
                !optionalText(row.event_type) || !optionalText(row.teacher_code)) {
                throw failure('STRUCTURE', 'API 小測欄位未能確認。');
            }
            return {
                date, subject: row.subject.trim(), title: row.title.trim(),
                category: 'API 測驗項目（類型未核實）', notes: typeof row.notes === 'string' ? row.notes : '', author: '',
                apiGroup: typeof row.quiz_group === 'string' ? row.quiz_group : '',
                apiType: typeof row.event_type === 'string' ? row.event_type : '',
                apiTeacherCode: typeof row.teacher_code === 'string' ? row.teacher_code : '',
                apiId: row.id, apiSource: true
            };
        });
        const today = dates.toDateKey(new Date());
        const days = Array.from({ length: count }, (_, index) => {
            const date = `${month}-${String(index + 1).padStart(2, '0')}`;
            return { date, today: date === today, holiday: null, schoolDay: '', closure: '' };
        });
        return { kind: 'quiz', month, days, events, sourceKind: 'api', apiClassName: body.class_name.trim(),
            notice: 'API 完整性、測驗類型及組別尚未核實，未列出不代表沒有；按科目篩選，但不按未確認的組別隱藏。API 沒有可確認的上學日及假期標記，請核對 SMS。' };
    }
    function retryMilliseconds(value, now) {
        if (!value) return MINUTE;
        const number = Number(value);
        const largestSafeWait = Math.max(MINUTE, Number.MAX_SAFE_INTEGER - Math.max(0, now));
        if (Number.isFinite(number) && number >= 0) return Math.max(MINUTE, Math.min(largestSafeWait, number * 1000));
        const date = Date.parse(value);
        return Number.isFinite(date) ? Math.max(MINUTE, Math.min(largestSafeWait, date - now)) : MINUTE;
    }
    function create(options = {}) {
        const getToken = options.getToken || (async () => '');
        const fetcher = options.fetch || ((...args) => fetch(...args));
        const rateStore = options.rateStore || null;
        const now = options.now || (() => Date.now());
        let state = { times: [], blockedUntil: 0 };
        let queue = Promise.resolve();
        // Web Locks serializes the session-backed budget across multiple
        // extension pages. On browsers without it the per-client queue and the
        // school's own server-side limit still apply.
        const locks = options.locks || (typeof navigator !== 'undefined' && navigator.locks);
        function withRateLock(operation) {
            return locks && typeof locks.request === 'function'
                ? locks.request('bettersms-api-rate-119', { mode: 'exclusive' }, operation)
                : operation();
        }
        async function readRate() {
            if (!rateStore || !rateStore.read) return state;
            try {
                const saved = await rateStore.read();
                if (saved && typeof saved === 'object') state = saved;
            } catch (_error) { /* Conservative in-memory limit if session storage is unavailable. */ }
            return state;
        }
        async function saveRate(value) {
            state = value;
            if (rateStore && rateStore.write) {
                try { await rateStore.write(value); } catch (_error) { /* The server still enforces its limit. */ }
            }
        }
        async function reserve() {
            return withRateLock(async () => {
                const current = now(), saved = await readRate();
                const times = Array.isArray(saved.times) ? saved.times.filter(t => Number.isFinite(t) && t <= current && t > current - HOUR) : [];
                const blockedUntil = Number.isFinite(saved.blockedUntil) ? saved.blockedUntil : 0;
                if (current < blockedUntil || times.length >= 60 || times.filter(t => t > current - MINUTE).length >= 15) {
                    throw failure('RATE_LIMIT', 'API 暫時受頻率限制，請稍後再試。');
                }
                times.push(current);
                await saveRate({ times, blockedUntil });
            });
        }
        async function pauseAfter429(response) {
            return withRateLock(async () => {
                const current = now(), saved = await readRate();
                let retry = '';
                try { retry = response.headers && response.headers.get('Retry-After'); } catch (_error) { /* ignore */ }
                const blockedUntil = Math.max(Number(saved.blockedUntil) || 0, current + retryMilliseconds(retry, current));
                await saveRate({ times: Array.isArray(saved.times) ? saved.times : [], blockedUntil });
            });
        }
        async function one(kind, signal) {
            if (!Object.prototype.hasOwnProperty.call(PATHS, kind)) throw failure('STRUCTURE', 'API 類別無效。');
            if (signal && signal.aborted) throw aborted();
            let token;
            try { token = await getToken(); } catch (_error) { throw failure('TOKEN', '無法讀取 API 權杖。'); }
            if (typeof token !== 'string' || !token.trim()) throw failure('TOKEN', '尚未設定 API 權杖。');
            if (signal && signal.aborted) throw aborted();
            await reserve();
            if (signal && signal.aborted) throw aborted();
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), options.timeoutMs || 15000);
            const onAbort = () => controller.abort();
            if (signal) signal.addEventListener('abort', onAbort, { once: true });
            try {
                const url = ORIGIN + PATHS[kind];
                let response;
                try {
                    response = await fetcher(url, { method: 'GET', headers: { Authorization: `Bearer ${token.trim()}` },
                        credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal });
                } catch (_error) {
                    if (signal && signal.aborted) throw aborted();
                    throw failure('NETWORK', 'API 連線失敗、逾時或重新導向被阻擋。');
                }
                let final;
                try { final = new URL(response.url || url); } catch (_error) { throw failure('NETWORK', 'API 回應位置不符。'); }
                if (final.origin !== ORIGIN || final.pathname !== PATHS[kind] || final.search) throw failure('NETWORK', 'API 回應位置不符。');
                if (response.status === 429) { await pauseAfter429(response); throw failure('RATE_LIMIT', 'API 暫時受頻率限制，請稍後再試。'); }
                if (response.status === 401 || response.status === 403) throw failure('AUTH', 'API 權杖無效、已過期或沒有存取權限。');
                if (!response.ok) throw failure('HTTP', `API 回應 HTTP ${Number(response.status) || 0}。`);
                let body;
                try { body = await response.json(); } catch (_error) { throw failure('STRUCTURE', 'API 回應不是有效 JSON。'); }
                if (signal && signal.aborted) throw aborted();
                return body;
            } finally {
                clearTimeout(timer);
                if (signal) signal.removeEventListener('abort', onAbort);
                token = '';
            }
        }
        function fetchJson(kind, options = {}) {
            const pending = queue.catch(() => {}).then(() => one(kind, options.signal));
            queue = pending.catch(() => {});
            return pending;
        }
        return { fetchJson };
    }
    const api = { ORIGIN, PATHS, create, homework, quiz, dateKey, rangeOf, retryMilliseconds };
    root.BetterSMSApiClient = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
