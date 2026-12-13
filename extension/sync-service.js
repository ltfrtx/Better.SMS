/* Source selection and safe fallback; detention always stays on SMS HTML. */
(function attachBetterSMSSyncService(root) {
    'use strict';
    const API = root.BetterSMSApiClient || (typeof require === 'function' ? require('./api-client.js') : null);
    const Bridge = root.BetterSMSCompletionBridge || (typeof require === 'function' ? require('./completion-bridge.js') : null);
    const dates = root.BetterSMSDateUtils || (typeof require === 'function' ? require('./date-utils.js') : null);
    function failure(code, message) { const e = new Error(message); e.code = code; return e; }
    function aborted(signal, error) { return Boolean((signal && signal.aborted) || (error && error.name === 'AbortError')); }
    function safeMessage(error) {
        // All API error messages come from our own fixed strings, never from the
        // response body, token or an exception containing a URL/header.
        if (error && ['TOKEN','AUTH','RATE_LIMIT','HTTP','NETWORK','STRUCTURE','COVERAGE','PAGINATION','COMPLETION'].includes(error.code)) return error.message;
        return '同步來源暫時不可用。';
    }
    function classKey(value) { return String(value || '').trim().normalize('NFKC').toUpperCase(); }
    function makeHtmlReference(data, assumedClass = '') {
        // HTML does not prove the class. This is only an association based on
        // the user's stated same-account assumption, never verification.
        return { from: data.sourceStartDate, assumedApiClassName: assumedClass || '',
            homework: data.homeworkList.map(row => ({ ...row })),
            reminders: data.reminderList.map(row => ({ ...row })) };
    }
    function makeApiReference(data, prior, completed, decisions) {
        const sameClass = prior && classKey(prior.className) === classKey(data.apiClassName);
        function merge(kind, rows, old) {
            const result = new Map();
            if (sameClass && Array.isArray(old)) for (const row of old) {
                const key = Bridge.apiKey(row, kind);
                // Keep records with a past explicit decision, even when the
                // school stops returning or edits them. Their keys remain local.
                const touched = Bridge.aliases(row, kind).some(alias => Boolean(completed[alias]) || Object.hasOwn(decisions, alias));
                if (key && touched) result.set(key, { ...row });
            }
            for (const row of rows) {
                const key = Bridge.apiKey(row, kind);
                if (key) result.set(key, { ...row });
            }
            return [...result.values()];
        }
        return { className: data.apiClassName,
            homework: merge('homework', data.homeworkList, prior && prior.homework),
            reminders: merge('reminders', data.reminderList, prior && prior.reminders) };
    }
    function create(options) {
        const apiClient = options.apiClient;
        const preference = () => options.getPreference && options.getPreference() === 'api' ? 'api' : 'html';
        const current = () => options.getState ? options.getState() : {};
        async function apiRecords(from, signal, requiredThrough) {
            const body = await apiClient.fetchJson('homework', { signal });
            const data = API.homework(body, from);
            if (requiredThrough && (!dates.fromDateKey(requiredThrough) || requiredThrough > data.sourceEndDate)) {
                throw failure('COVERAGE', 'API 未涵蓋所選日期的完整範圍。');
            }
            const state = current(), reference = state.htmlReference, prior = state.apiReference;
            const completed = state.completed || {}, decisions = state.decisions || {};
            const oldClass = classKey(prior && prior.className), newClass = classKey(data.apiClassName);
            const refClass = classKey(reference && reference.assumedApiClassName);
            const classChanged = Boolean(oldClass && oldClass !== newClass);
            const classConflict = classChanged || Boolean(refClass && refClass !== newClass);
            const usable = !classConflict && reference && dates.fromDateKey(reference.from) && reference.from <= from &&
                Array.isArray(reference.homework) && Array.isArray(reference.reminders);
            const relevantLegacy = Bridge.relevantLegacyTrue(completed, from, data.sourceEndDate);
            if (relevantLegacy && !usable) {
                const error = failure('COMPLETION', classConflict
                    ? 'API 班別與舊對照不同，為保護舊勾選，請先確認帳戶並使用網頁。'
                    : '未有足夠網頁快取對照舊勾選，請先用網頁同步。');
                error.skipPriorApiBridge = classConflict;
                throw error;
            }
            if (usable && Bridge.missingCompletedLegacy(reference, completed, from, data.sourceEndDate)) {
                throw failure('COMPLETION', '部分舊勾選不在網頁快取中，未能安全對照 API；請先用網頁同步並核對。');
            }
            const homework = Bridge.pair(data.homeworkList, usable ? reference.homework : [], 'homework');
            const reminders = Bridge.pair(data.reminderList, usable ? reference.reminders : [], 'reminders');
            if (usable && (Bridge.unmatchedCompletedHtml(homework, 'homework', completed, decisions, from, data.sourceEndDate) ||
                           Bridge.unmatchedCompletedHtml(reminders, 'reminders', completed, decisions, from, data.sourceEndDate))) {
                throw failure('COMPLETION', '部分舊勾選未能唯一對照 API，為保護記錄請先用網頁同步。');
            }
            data.homeworkList = homework.api; data.reminderList = reminders.api;
            const changed = !classChanged && prior && (
                Bridge.changedCompletedApi(prior.homework, data.homeworkList, 'homework', completed, decisions, from, data.sourceEndDate) ||
                Bridge.changedCompletedApi(prior.reminders, data.reminderList, 'reminders', completed, decisions, from, data.sourceEndDate));
            const notice = classConflict ? 'API 班別與舊對照不同；舊勾選未自動對照，請確認帳戶。' :
                changed ? '部分已勾選的 API 記錄已變更或未再回傳；舊勾選仍保留，請核對 SMS。' :
                    'API 及網頁帳號是否屬同一班別未能自動確認，請自行核對。';
            const result = { data, source: 'api', apiReference: makeApiReference(data, prior, completed, decisions), notice };
            if (reference && Array.isArray(reference.homework) && Array.isArray(reference.reminders)) {
                // Once associated with a prior class, do not silently re-use a
                // cached HTML reference after a later API class change.
                result.htmlReference = { ...reference, assumedApiClassName: reference.assumedApiClassName || (classChanged ? prior.className : data.apiClassName) };
            }
            return result;
        }
        async function htmlRecords(from, signal, _requiredThrough, context = {}) {
            const got = await options.fetchHtmlRecords(from, signal);
            const data = got && got.data ? got.data : got;
            if (!data || !Array.isArray(data.homeworkList) || !Array.isArray(data.reminderList) ||
                !dates.fromDateKey(data.sourceStartDate) || data.sourceStartDate > from) {
                throw failure('STRUCTURE', 'SMS 網頁資料或日期範圍不完整。');
            }
            const state = current(), prior = state.apiReference;
            const assumed = state.htmlReference && state.htmlReference.assumedApiClassName || prior && prior.className || '';
            const classConflict = Boolean(context.skipPriorApiBridge || (classKey(assumed) && prior && classKey(prior.className) &&
                classKey(assumed) !== classKey(prior.className)));
            const reference = !classConflict && prior && Array.isArray(prior.homework) && Array.isArray(prior.reminders) ? prior : null;
            const homework = Bridge.pair(reference ? reference.homework : [], data.homeworkList, 'homework');
            const reminders = Bridge.pair(reference ? reference.reminders : [], data.reminderList, 'reminders');
            const unmatched = reference && (
                Bridge.unmatchedCompletedApi(homework, 'homework', state.completed, state.decisions, from) ||
                Bridge.unmatchedCompletedApi(reminders, 'reminders', state.completed, state.decisions, from));
            data.homeworkList = homework.html; data.reminderList = reminders.html;
            data.sourceEndDate = ''; data.sourceKind = 'html';
            const notice = classConflict ? '已停止跨班別自動對照勾選；原有勾選仍保留，請確認帳戶。' :
                unmatched ? '部分 API 勾選未能唯一對照網頁；原有勾選仍保留，請核對。' : '';
            return { data, source: got && got.source || 'html', htmlReference: makeHtmlReference(data, assumed), notice };
        }
        async function records(from, signal, requiredThrough = '') {
            const primary = preference(), order = primary === 'api' ? [apiRecords, htmlRecords] : [htmlRecords, apiRecords];
            let firstError;
            try { return { ...(await order[0](from, signal, requiredThrough)), fallback: false }; }
            catch (error) { if (aborted(signal, error)) throw error; firstError = error; }
            try {
                const result = await order[1](from, signal, requiredThrough, { skipPriorApiBridge: Boolean(firstError && firstError.skipPriorApiBridge) });
                const reason = primary === 'api' ? safeMessage(firstError) : 'SMS 網頁同步失敗，請確認已登入。';
                return { ...result, fallback: true, fallbackFrom: primary, fallbackReason: reason };
            } catch (error) {
                if (aborted(signal, error)) throw error;
                const first = primary === 'api' ? safeMessage(firstError) : 'SMS 網頁同步失敗，請確認已登入。';
                const second = primary === 'api' ? 'SMS 網頁亦無法同步，請確認已登入。' : safeMessage(error);
                const combined = failure('BOTH_FAILED', `${first} ${second}`);
                if (primary === 'html' && firstError && firstError.diagnostics) combined.diagnostics = firstError.diagnostics;
                throw combined;
            }
        }
        async function apiCalendar(month, signal) {
            const body = await apiClient.fetchJson('quiz', { signal });
            return { data: API.quiz(body, month), source: 'api' };
        }
        async function htmlCalendar(kind, month, signal) {
            const got = await options.fetchHtmlCalendar(kind, month, signal);
            const data = got && got.data ? got.data : got;
            if (!data || data.kind !== kind || data.month !== month || !Array.isArray(data.days) ||
                (kind === 'quiz' && !Array.isArray(data.events))) throw failure('STRUCTURE', 'SMS 月曆資料不完整。');
            return { data, source: got && got.source || 'html' };
        }
        async function calendar(kind, month, signal) {
            if (kind === 'detention') return { ...(await htmlCalendar(kind, month, signal)), fallback: false };
            if (kind !== 'quiz') throw failure('STRUCTURE', '月曆類別無效。');
            const primary = preference();
            let firstError;
            try {
                const result = primary === 'api' ? await apiCalendar(month, signal) : await htmlCalendar(kind, month, signal);
                return { ...result, fallback: false };
            } catch (error) { if (aborted(signal, error)) throw error; firstError = error; }
            try {
                const result = primary === 'api' ? await htmlCalendar(kind, month, signal) : await apiCalendar(month, signal);
                return { ...result, fallback: true, fallbackFrom: primary,
                    fallbackReason: primary === 'api' ? safeMessage(firstError) : 'SMS 小測網頁未能載入。' };
            } catch (error) {
                if (aborted(signal, error)) throw error;
                const first = primary === 'api' ? safeMessage(firstError) : 'SMS 小測網頁未能載入。';
                const second = primary === 'api' ? 'SMS 網頁亦無法載入，請確認已登入。' : safeMessage(error);
                throw failure('BOTH_FAILED', `${first} ${second}`);
            }
        }
        return { records, calendar };
    }
    const api = { create, safeMessage };
    root.BetterSMSSyncService = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
