/* global chrome, BetterSMSDateUtils, BetterSMSSubjectFilter, BetterSMSSmsClient */
(function runBetterSMSPopup() {
    'use strict';

    const DATE = BetterSMSDateUtils;
    const SUBJECT = BetterSMSSubjectFilter;
    const CLIENT = BetterSMSSmsClient;
    const BRIDGE = globalThis.BetterSMSCompletionBridge;
    const VERSION = '1.19.1';

    // A fixed 800×600 root lets Chrome's action popup open at its maximum size.
    // If Chrome clamps the popup on a smaller/zoomed screen, fit the available
    // viewport after the initial sizing pass instead of creating scrollbars on
    // the outer viewport. The body remains the only vertical scroll container.
    function fitAvailablePopupSpace() {
        const html = document.documentElement;
        if (html.classList.contains('constrained-screen') || (window.innerWidth >= 800 && window.innerHeight >= 600)) return;
        // Preserve the available width, and temporarily subtract any browser
        // scrollbar gutter from the height. Concrete values prevent Chrome's
        // popup auto-sizer from shrinking indefinitely on percentage dimensions.
        const width = window.innerWidth;
        const height = Math.min(window.innerHeight, html.clientHeight);
        if (width < 240 || height < 200) return;
        html.style.setProperty('--fit-width', `${width}px`);
        html.style.setProperty('--fit-height', `${height}px`);
        html.classList.add('constrained-screen');
        const desiredHeight = window.innerHeight;
        // Once the outer scrollbars clear, restore the available height.
        if (desiredHeight > height) setTimeout(() => html.style.setProperty('--fit-height', `${desiredHeight}px`), 120);
    }
    setTimeout(() => {
        fitAvailablePopupSpace();
        window.addEventListener('resize', fitAvailablePopupSpace);
    }, 120);
    const SCHEMA_VERSION = 2; // Existing HTML cache; retained for compatible updates.
    const API_SCHEMA_VERSION = 3; // API cache that excludes both boundary days.
    // A distinct cache marker keeps 1.19.0 from displaying first-day records
    // without the explicit warning introduced in 1.19.1 after a downgrade.
    const API_FIRST_DAY_SCHEMA_VERSION = 4;
    const MOTION_SPEEDS = Object.freeze(['slow', 'normal', 'fast']);
    const MOTION_SPEED_LABELS = Object.freeze({ slow: '慢', normal: '中', fast: '快' });
    const DEFAULT_STATE = {
        dateFilter: 'ALL', customDate: '', fromDate: '',
        mathGroup: 'ALL', x1: 'ALL', x2: 'ALL', x3: 'ALL',
        viewMode: 'tabs', activeTab: 'homework', theme: 'light',
        motionStyle: 'slide', motionSpeed: 'normal', lowPerformance: false
    };

    let state = { ...DEFAULT_STATE };
    let homework = [];
    let reminders = [];
    let completed = {};
    let completionDecisions = {};
    let lastCompletionStamp = 0;
    let cacheUsable = false;
    let lastUpdated = '';
    let sourceStartDate = '';
    let sourceEndDate = '';
    let apiFirstDayUnverified = false;
    let syncPreference = 'html';
    let htmlReference = null;
    let apiReference = null;
    let vault = null;
    let syncService = null;
    let isSynced = null;
    let lastSyncError = '';
    let diagnostics = null;
    let developerMode = false;
    let isFetching = false;
    let uiMessage = '';
    let requestNumber = 0;
    let requestController = null;
    let requestFromDate = '';
    let stateSaveQueue = Promise.resolve();
    let completedSaveQueue = Promise.resolve();
    let pendingCompletionChanges = 0;
    let completionReloadSerial = 0;
    let preferenceSaveQueue = Promise.resolve();
    let commitQueue = Promise.resolve();
    let analysisTimer = null;
    const $ = id => document.getElementById(id);
    let calendarUI = null;
    let glassNavigation = null;
    let datePicker = null;
    let subjectPicker = null;
    let globalMotion = null;
    let headerResizeObserver = null;

    function trackHeaderSize() {
        const header = document.querySelector('.header');
        if (!header) return;
        const update = () => {
            const height = header.offsetHeight;
            if (height > 0) document.documentElement.style.setProperty('--sticky-header-height', `${height}px`);
        };
        update();
        if (typeof ResizeObserver === 'function') {
            headerResizeObserver = new ResizeObserver(update);
            headerResizeObserver.observe(header);
        }
        window.addEventListener('resize', update);
    }

    function normalizeState(input) {
        const value = { ...DEFAULT_STATE, ...(input || {}) };
        if (!['ALL', 'TODAY', 'TOMORROW', 'NEXT_SCHOOL_DAY', 'NEXT_7_DAYS', 'NEXT_WEEK', 'CUSTOM'].includes(value.dateFilter)) value.dateFilter = 'ALL';
        if (!DATE.fromDateKey(value.customDate)) value.customDate = '';
        if (value.dateFilter === 'CUSTOM' && !value.customDate) value.dateFilter = 'ALL';
        if (!DATE.fromDateKey(value.fromDate)) value.fromDate = '';
        if (!Object.prototype.hasOwnProperty.call(SUBJECT.MATH, value.mathGroup)) value.mathGroup = 'ALL';
        for (const block of ['x1', 'x2', 'x3']) {
            if (!Object.prototype.hasOwnProperty.call(SUBJECT.ELECTIVES[block], value[block])) value[block] = 'ALL';
        }
        // A previous beta stored modules separately. The selected Math Group
        // is now the sole source of M1/M2; never carry the old override forward.
        delete value.modules;
        if (!['tabs', 'stacked'].includes(value.viewMode)) value.viewMode = 'tabs';
        if (!['homework', 'reminders', 'analysis', 'calendar'].includes(value.activeTab)) value.activeTab = 'homework';
        if (value.viewMode === 'stacked' && value.activeTab === 'reminders') value.activeTab = 'homework';
        // Names are no longer offered or retained; existing Math/X choices remain intact.
        delete value.student;
        if (!['light', 'dark'].includes(value.theme)) value.theme = 'light';
        if (value.motionStyle === 'book') value.motionStyle = 'glass'; // Retired effect; preserve speed and other settings.
        if (!['glass', 'slide', 'fade', 'off'].includes(value.motionStyle)) value.motionStyle = 'slide';
        if (!['fast', 'normal', 'slow'].includes(value.motionSpeed)) value.motionSpeed = 'normal';
        value.lowPerformance = value.lowPerformance === true;
        return value;
    }

    function storageGet(keys) {
        return new Promise((resolve, reject) => chrome.storage.local.get(keys, result => {
            const error = chrome.runtime.lastError;
            if (error) reject(new Error(error.message)); else resolve(result || {});
        }));
    }
    function storageSet(values) {
        return new Promise((resolve, reject) => chrome.storage.local.set(values, () => {
            const error = chrome.runtime.lastError;
            if (error) reject(new Error(error.message)); else resolve();
        }));
    }
    function saveState() {
        const copy = { ...state };
        stateSaveQueue = stateSaveQueue.catch(() => {}).then(() => storageSet({ savedState: copy })).catch(error => {
            uiMessage = `設定未能儲存：${error.message}`;
            renderStatus();
        });
    }
    function completionStamp() {
        lastCompletionStamp = Math.max(Date.now(), lastCompletionStamp + 1);
        return lastCompletionStamp;
    }
    function isCompleted(item, kind) {
        return BRIDGE.isCompleted(item, kind, completed, completionDecisions);
    }
    function withCompletionLock(operation) {
        const locks = globalThis.navigator && globalThis.navigator.locks;
        return locks && typeof locks.request === 'function'
            ? locks.request('bettersms-completion-119', { mode: 'exclusive' }, operation) : operation();
    }
    async function reloadCompletion() {
        const serial = ++completionReloadSerial;
        try {
            const values = await storageGet(['completedHomeworkMap', 'betterSmsCompletionDecisions119']);
            if (serial !== completionReloadSerial || pendingCompletionChanges) return;
            const next = values.completedHomeworkMap && typeof values.completedHomeworkMap === 'object' ? values.completedHomeworkMap : {};
            const decisions = values.betterSmsCompletionDecisions119 && typeof values.betterSmsCompletionDecisions119 === 'object'
                ? values.betterSmsCompletionDecisions119 : {};
            if (JSON.stringify(next) === JSON.stringify(completed) && JSON.stringify(decisions) === JSON.stringify(completionDecisions)) return;
            completed = next; completionDecisions = decisions;
            for (const entry of Object.values(decisions)) {
                if (entry && Number.isSafeInteger(entry.at) && entry.at >= 0 && entry.at < Number.MAX_SAFE_INTEGER - 1) {
                    lastCompletionStamp = Math.max(lastCompletionStamp, entry.at);
                }
            }
            renderRecords();
        } catch (_error) { /* The next explicit save will report storage failures. */ }
    }
    function saveCompleted(item, kind, checked, stamp) {
        const keys = BRIDGE.aliases(item, kind).slice();
        pendingCompletionChanges++;
        completedSaveQueue = completedSaveQueue.catch(() => {}).then(() => withCompletionLock(async () => {
            const saved = await storageGet(['completedHomeworkMap', 'betterSmsCompletionDecisions119']);
            const next = saved.completedHomeworkMap && typeof saved.completedHomeworkMap === 'object' ? { ...saved.completedHomeworkMap } : {};
            const decisions = saved.betterSmsCompletionDecisions119 && typeof saved.betterSmsCompletionDecisions119 === 'object'
                ? { ...saved.betterSmsCompletionDecisions119 } : {};
            let actualStamp = stamp;
            for (const key of keys) {
                const previous = decisions[key];
                if (previous && Number.isSafeInteger(previous.at) && previous.at >= 0 && previous.at < Number.MAX_SAFE_INTEGER - 1) {
                    actualStamp = Math.max(actualStamp, previous.at + 1);
                }
            }
            for (const key of keys) {
                if (checked) next[key] = true; else delete next[key];
                decisions[key] = { value: checked, at: actualStamp };
            }
            await storageSet({ completedHomeworkMap: next, betterSmsCompletionDecisions119: decisions });
        })).catch(error => {
            uiMessage = `完成狀態未能儲存：${error.message}`;
            renderStatus();
        }).finally(() => {
            pendingCompletionChanges--;
            if (!pendingCompletionChanges) void reloadCompletion();
        });
    }

    function todayKey() { return DATE.toDateKey(new Date()); }

    function expandForCurrentFilter() {
        const range = DATE.getFilterRange(state.dateFilter, new Date(), state.customDate);
        const earliestNeeded = range && range.start ? DATE.toDateKey(range.start) : '';
        const preferred = state.fromDate || todayKey();
        if (earliestNeeded && earliestNeeded < preferred) {
            state.fromDate = earliestNeeded;
            saveState();
        }
    }
    function requestedFromDate() {
        const preferred = DATE.fromDateKey(state.fromDate) ? state.fromDate : todayKey();
        const range = DATE.getFilterRange(state.dateFilter, new Date(), state.customDate);
        const required = range && range.start ? DATE.toDateKey(range.start) : '';
        return required && required < preferred ? required : preferred;
    }
    function maybeFetchEarlier() {
        expandForCurrentFilter();
        $('fetch-from-date').value = state.fromDate || todayKey();
        if (datePicker) datePicker.refresh($('fetch-from-date'));
        const required = requestedFromDate();
        const range = DATE.getFilterRange(state.dateFilter, new Date(), state.customDate);
        const through = range && range.end ? DATE.toDateKey(range.end) : '';
        // Fetch again when either end of the selected range is not covered.
        if (!cacheUsable || !sourceStartDate || required < sourceStartDate ||
            (sourceEndDate && through && through > sourceEndDate) ||
            (isFetching && requestFromDate && required < requestFromDate)) {
            void syncRecords();
        }
    }

    function escapeHtml(text) {
        return String(text == null ? '' : text).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function uniqueId(item, kind) {
        return BRIDGE.aliases(item, kind)[0] || BRIDGE.legacyKey(item, kind);
    }
    function selectedCoverageMissing() {
        if (!cacheUsable) return false;
        const range = DATE.getFilterRange(state.dateFilter, new Date(), state.customDate);
        if (!range) return true;
        return Boolean((sourceStartDate && range.start && DATE.toDateKey(range.start) < sourceStartDate) ||
            (sourceEndDate && range.end && DATE.toDateKey(range.end) > sourceEndDate));
    }

    function visibleRecords(records) {
        return records.reduce((all, item) => {
            if (!DATE.matchesDateFilter(item, state.dateFilter, new Date(), state.customDate)) return all;
            const decision = SUBJECT.evaluate(item, state);
            if (decision.visible) all.push({ item, warning: decision.warning });
            return all;
        }, []);
    }

    function renderList(id, records, kind) {
        const container = $(id);
        container.replaceChildren();
        if (!records.length) {
            const empty = document.createElement('div');
            empty.className = 'empty';
            const label = kind === 'homework' ? '功課' : '提醒';
            if (!cacheUsable) empty.textContent = '尚未成功載入資料；請檢查同步設定或登入 SMS 後重新整理。';
            else if (selectedCoverageMissing()) empty.textContent = '所選日期尚未完整載入，請稍候或重新整理。';
            else if (sourceEndDate) {
                // A range in the response is not proof the API returned every
                // record. Never present an unverified API empty as a green zero.
                empty.textContent = `API 已回傳資料中沒有找到符合條件的${label}；完整性未核實，請以 SMS 為準。`;
            } else if (kind === 'reminders') {
                if (isFetching) empty.textContent = '正在同步，上次資料中沒有符合條件的提醒。';
                else if (lastSyncError) empty.textContent = '同步未成功，上次資料中沒有符合條件的提醒。';
                else if (isSynced) {
                    empty.classList.add('reminder-empty-success');
                    // Original HTML success mark; never use for an API empty.
                    empty.innerHTML = '<svg class="empty-reminder-icon" viewBox="0 0 64 64" fill="none" aria-hidden="true"><circle cx="32" cy="32" r="27" fill="currentColor" opacity=".12"></circle><circle cx="32" cy="32" r="21" stroke="currentColor" stroke-width="2.5"></circle><path d="m22 32 7 7 14-15" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"></path></svg><span>目前沒有符合條件的提醒。</span>';
                } else empty.textContent = '目前快取中沒有符合條件的提醒。';
            } else empty.textContent = `沒有符合條件的${label}。`;
            container.appendChild(empty);
            return;
        }
        const rows = records.map(({ item, warning }, originalIndex) => ({ item, warning, originalIndex,
            id: uniqueId(item, kind) }));
        if (kind === 'homework') rows.sort((a, b) => Number(isCompleted(a.item, kind)) - Number(isCompleted(b.item, kind)) ||
            a.originalIndex - b.originalIndex);
        const rendered = [];
        rows.forEach(({ item, warning, originalIndex, id }) => {
            const done = isCompleted(item, kind);
            const card = document.createElement('div');
            card.className = `hw-card${done ? ' completed' : ''}`;
            card.innerHTML = `
                <div class="hw-header">
                    <label class="hw-check-title">
                        <input type="checkbox" class="hw-checkbox" ${done ? 'checked' : ''}>
                        <span class="subject">${escapeHtml(item.subject)}</span>
                    </label>
                    <span class="completion-badge" ${done ? '' : 'hidden'}><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 10 4 4 8-8"></path></svg>已完成</span>
                    <span class="date-badge"><svg class="card-line-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="14" height="12.5" rx="2.3"></rect><path d="M6.5 2.8v3.3M13.5 2.8v3.3M3 8.3h14"></path></svg><span>${escapeHtml(item.date)}</span></span>
                </div>
                <div class="content">${escapeHtml(item.content)}</div>
                ${warning ? `<div class="verify-note">⚠ ${escapeHtml(warning)}</div>` : ''}
                <div class="footer"><span class="card-meta"><svg class="card-line-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7"></circle><path d="M10 6v4.2l2.8 1.8"></path></svg><span>${escapeHtml(item.time || '未指定時間')}</span></span><span class="card-meta card-teacher"><svg class="card-line-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="6.5" r="3"></circle><path d="M4.3 16.5c.4-3.1 2.4-4.8 5.7-4.8s5.3 1.7 5.7 4.8"></path></svg><span>老師：${escapeHtml(item.teacher || '無')}</span></span></div>`;
            const checkbox = card.querySelector('.hw-checkbox');
            checkbox.setAttribute('aria-label', `標記${kind === 'homework' ? '功課' : '提醒'}完成：${item.subject || ''} ${item.date || ''}`);
            rendered.push({ id, item, originalIndex, card, checkbox });
            checkbox.addEventListener('change', () => {
                const motion = globalThis.BetterSMSMotion;
                let positions = null;
                if (kind === 'homework' && motion && motion.validStyle(state.motionStyle) !== 'off' && !motion.reducedMotion()) {
                    positions = new Map();
                    // Read all current visual positions before cancelling an interrupted
                    // move, so a rapid second click continues from where it is now.
                    for (const row of rendered) {
                        const rect = row.card.getBoundingClientRect();
                        positions.set(row.card, { left:rect.left, top:rect.top, right:rect.right, bottom:rect.bottom });
                    }
                    for (const row of rendered) motion.cancel(row.card, 'better-sms-ui-homework-reorder');
                }
                const stamp = completionStamp();
                BRIDGE.setCompleted(item, kind, checkbox.checked, completed, completionDecisions, stamp);
                // Legacy aliases and API aliases share the same explicit choice.
                for (const row of rendered) {
                    const checked = isCompleted(row.item, kind);
                    row.checkbox.checked = checked;
                    row.card.classList.toggle('completed', checked);
                    row.card.querySelector('.completion-badge').hidden = !checked;
                }
                if (kind === 'homework') {
                    const focused = container.contains(document.activeElement) ? document.activeElement : null;
                    const scrollTop = document.body.scrollTop;
                    const sorted = rendered.slice().sort((a, b) => Number(isCompleted(a.item, kind)) - Number(isCompleted(b.item, kind)) ||
                        a.originalIndex - b.originalIndex);
                    // Reuse the live cards rather than rebuilding the list; keep
                    // keyboard focus and the reader's scroll position stable.
                    sorted.forEach((row, index) => {
                        const current = container.children[index];
                        if (current !== row.card) container.insertBefore(row.card, current || null);
                    });
                    if (focused && document.activeElement !== focused && focused.isConnected) focused.focus({ preventScroll:true });
                    document.body.scrollTop = scrollTop;
                    if (positions) {
                        const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
                        const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
                        // Animate only cards which start or end near the viewport. This
                        // avoids promoting hundreds of off-screen cards into layers.
                        const nearViewport = rect => rect.bottom > -viewportHeight && rect.top < viewportHeight * 2 &&
                            rect.right > -viewportWidth && rect.left < viewportWidth * 2;
                        const moves = [];
                        for (const row of rendered) {
                            const first = positions.get(row.card), last = row.card.getBoundingClientRect();
                            if (!first || (!nearViewport(first) && !nearViewport(last))) continue;
                            const dx = first.left - last.left, dy = first.top - last.top;
                            if (Math.abs(dx) > .5 || Math.abs(dy) > .5) moves.push({card:row.card, dx, dy});
                        }
                        for (const move of moves) motion.playUI(move.card, {
                            id:'homework-reorder', frames:[
                                { transform:`translate(${move.dx}px, ${move.dy}px)` },
                                { transform:'translate(0px, 0px)' }
                            ]
                        });
                    }
                    $('homework-sort-status').textContent = checkbox.checked ? '已完成功課已移至列表後方。' : '功課已移回未完成區。';
                }
                saveCompleted(item, kind, checkbox.checked, stamp);
                renderAnalysis();
            });
            container.appendChild(card);
        });
    }

    function renderHeader(hw = visibleRecords(homework), rem = visibleRecords(reminders)) {
        const pendingCount = hw.filter(({ item }) => !isCompleted(item, 'homework')).length;
        let page, count, detail;
        if (state.activeTab === 'calendar') {
            const info = calendarUI ? calendarUI.headerSummary() : { kind:'detention', count:null };
            page = `月曆・${info.kind === 'quiz' ? '小測' : '留堂'}`;
            count = info.count;
            detail = count === null ? '月曆尚未載入或資料不完整，無法確認數量' :
                info.sourceKind === 'api' ? `API 已回傳 ${count} 項符合科目的紀錄，完整性尚未核實` : `目前月份可辨識紀錄 ${count} 項`;
        } else if (state.activeTab === 'analysis') {
            page = '時間分析'; count = pendingCount; detail = `目前篩選內未完成功課 ${count} 項`;
        } else if (state.activeTab === 'reminders') {
            page = '提醒'; count = rem.length; detail = `目前篩選內提醒 ${count} 項`;
        } else if (state.viewMode === 'stacked') {
            page = '功課＋提醒'; count = hw.length + rem.length; detail = `目前篩選內功課及提醒合共 ${count} 項`;
        } else {
            page = '功課'; count = hw.length; detail = `目前篩選內功課 ${count} 項`;
        }
        const pageNode = $('breadcrumb-page'), countNode = $('total-count');
        const countText = count === null ? '--' : `${count} 項`;
        if (pageNode.textContent !== page) pageNode.textContent = page;
        if (countNode.textContent !== countText) countNode.textContent = countText;
        countNode.dataset.known = String(count !== null);
        countNode.setAttribute('aria-label', detail);
        $('header-breadcrumb').setAttribute('aria-label', `BetterSMS，${page}，${detail}`);
    }

    function renderRecords() {
        const hw = visibleRecords(homework);
        const rem = visibleRecords(reminders);
        renderList('hw-list', hw, 'homework');
        renderList('reminder-list', rem, 'reminders');
        $('tab-homework-count').textContent = state.viewMode === 'stacked' ? `${hw.length}+${rem.length}` : String(hw.length);
        $('tab-reminders-count').textContent = String(rem.length);
        $('homework-section-count').textContent = `${hw.length} 項`;
        $('reminders-section-count').textContent = `${rem.length} 項`;
        renderHeader(hw, rem);
        renderLayout();
        renderAnalysis();
    }

    function animateResults() {
        const motion = globalThis.BetterSMSMotion;
        if (!motion) return;
        const ids = state.activeTab === 'analysis' ? ['analysis-content'] :
            state.activeTab === 'homework' && state.viewMode === 'stacked' ? ['hw-list', 'reminder-list'] :
            state.activeTab === 'homework' ? ['hw-list'] : state.activeTab === 'reminders' ? ['reminder-list'] : [];
        for (const id of ids) motion.playUI($(id), { id:'results', factor:.8, frames:[
            { opacity:.7, transform:'translateY(4px)' }, { opacity:1, transform:'translateY(0)' }
        ] });
    }

    function renderAnalysis() {
        if (state.activeTab !== 'analysis' || !globalThis.BetterSMSAnalysisUI) return;
        // Exactly the same date and subject selection as the homework list;
        // reminders and completed homework never enter this calculation.
        const pending = visibleRecords(homework)
            .filter(({ item }) => !isCompleted(item, 'homework'))
            .map(({ item, warning }) => ({ ...item, analysisWarning: warning }));
        const missing = selectedCoverageMissing();
        const syncMessage = missing
            ? (isFetching ? '正在載入所選日期；現有快取未涵蓋完整範圍。' : '現有快取未涵蓋所選日期，請重新整理。')
            : isFetching ? '正在同步，暫時使用上次成功資料。' :
                lastSyncError ? '同步未成功，以下使用上次成功資料。' :
                    sourceEndDate ? `API 只列出已回傳的 ${sourceStartDate} 至 ${sourceEndDate} 資料，完整性尚未核實。` : '';
        const firstDayWarning = cacheUsable && sourceEndDate && apiFirstDayUnverified
            ? ' API 首日資料可能不完整，請與 SMS 網頁核對。' : '';
        globalThis.BetterSMSAnalysisUI.render($('analysis-content'), pending, {
            dataAvailable: cacheUsable,
            dataIncomplete: Boolean(sourceEndDate || missing),
            filterLabel: $('date-filter-summary').textContent,
            syncMessage: syncMessage + firstDayWarning,
            now: new Date()
        });
    }

    function updateAnalysisTimer() {
        if (analysisTimer) clearInterval(analysisTimer);
        analysisTimer = null;
        if (state.activeTab === 'analysis') {
            let clockDay = todayKey();
            analysisTimer = setInterval(() => {
                const currentDay = todayKey();
                const dayChanged = currentDay !== clockDay;
                clockDay = currentDay;
                // A relative date filter changes meaning after midnight. Rerender
                // only then; ordinary minute updates preserve expanded days/focus.
                if (dayChanged && !['ALL', 'CUSTOM'].includes(state.dateFilter)) {
                    renderControls(); renderRecords(); maybeFetchEarlier();
                } else if (globalThis.BetterSMSAnalysisUI) {
                    globalThis.BetterSMSAnalysisUI.updateClock($('analysis-content'), new Date());
                }
            }, 60000);
        }
    }

    function renderLayout() {
        const stacked = state.viewMode === 'stacked';
        const showAnalysis = state.activeTab === 'analysis';
        const showCalendar = state.activeTab === 'calendar';
        $('homework-tab-label').textContent = stacked ? '功課＋提醒' : '功課';
        $('tab-homework').setAttribute('aria-controls', stacked ? 'lists-panel' : 'homework-section');
        $('tab-reminders').hidden = stacked;
        const listsPanel = $('lists-panel');
        listsPanel.hidden = showAnalysis || showCalendar;
        listsPanel.setAttribute('role', stacked ? 'tabpanel' : 'presentation');
        if (stacked) listsPanel.setAttribute('aria-labelledby', 'tab-homework');
        else listsPanel.removeAttribute('aria-labelledby');
        for (const name of ['homework', 'reminders', 'analysis', 'calendar']) {
            const selected = name === state.activeTab;
            const tab = $(`tab-${name}`);
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            if (name === 'analysis' || name === 'calendar') {
                $(`${name}-section`).hidden = !selected;
                continue;
            }
            const section = $(`${name}-section`);
            const heading = $(`${name}-heading`);
            section.hidden = !stacked && !selected;
            heading.hidden = !stacked;
            section.setAttribute('role', stacked ? 'region' : 'tabpanel');
            section.setAttribute('aria-labelledby', stacked ? `${name}-heading` : `tab-${name}`);
        }
        document.querySelectorAll('input[name="view-mode"]').forEach(radio => { radio.checked = radio.value === state.viewMode; });
        if (glassNavigation) glassNavigation.refresh();
    }

    function renderTheme() {
        document.documentElement.dataset.theme = state.theme;
        document.querySelectorAll('input[name="theme"]').forEach(radio => { radio.checked = radio.value === state.theme; });
    }

    function renderMotionControls() {
        document.documentElement.dataset.lowPerformance = String(state.lowPerformance);
        $('low-performance').checked = state.lowPerformance;
        $('motion-style').value = state.motionStyle;
        if (subjectPicker) subjectPicker.refresh($('motion-style'));
        document.documentElement.dataset.motionStyle = state.motionStyle;
        document.documentElement.dataset.motionSpeed = state.motionSpeed;
        $('motion-preview-frame').dataset.motionStyle = state.motionStyle;
        if (glassNavigation) glassNavigation.refresh();
        const slider = $('motion-speed');
        const position = MOTION_SPEEDS.indexOf(state.motionSpeed);
        slider.value = String(position);
        slider.setAttribute('aria-valuetext', MOTION_SPEED_LABELS[state.motionSpeed]);
        slider.style.setProperty('--motion-progress', `${position * 50}%`);
        slider.disabled = state.motionStyle === 'off';
        $('motion-speed-value').textContent = MOTION_SPEED_LABELS[state.motionSpeed];
        $('motion-speed-control').classList.toggle('is-disabled', slider.disabled);
        const reduced = globalThis.BetterSMSMotion && globalThis.BetterSMSMotion.reducedMotion();
        $('motion-status').textContent = state.lowPerformance ? '低性能模式已開啟：動態暫停，玻璃外觀及原有設定保留。' :
            state.motionStyle === 'off' ? '已關閉分頁、選單及新增介面動態。' :
            reduced ? '系統已設定減少動態效果。' : state.motionStyle === 'glass' ?
                '介面動態共用速度；可拖動分頁或左右滑動內容。' : '分頁及介面動態共用速度，並跟隨系統的減少動態設定。';
    }

    function previewMotion() {
        if (!globalThis.BetterSMSMotion) return;
        const result = globalThis.BetterSMSMotion.play($('motion-preview-card'), {
            style: state.motionStyle, speed: state.motionSpeed,
            direction: 1, id: 'better-sms-motion-preview'
        });
        const labels = { glass: '液態玻璃', slide: '左右滑動', fade: '柔和淡入' };
        $('motion-status').textContent = state.lowPerformance ? '低性能模式已開啟：動態暫停，玻璃外觀及原有設定保留。' :
            result.played ? `預覽：${labels[state.motionStyle]}。` :
            result.reason === 'off' ? '已關閉分頁、選單及新增介面動態。' :
            result.reason === 'reduced' ? '系統已設定減少動態效果。' : '這個瀏覽器未能播放預覽。';
    }

    function renderControls() {
        renderMotionControls();
        $('profile-math').value = state.mathGroup;
        $('profile-x1').value = state.x1;
        $('profile-x2').value = state.x2;
        $('profile-x3').value = state.x3;
        if (subjectPicker) subjectPicker.refreshAll();
        // Display labels change, but the saved Gp1–Gp6 and subject codes do not.
        const selectedLabel = id => { const input = $(id); return input.options[input.selectedIndex]?.textContent || ''; };
        const selections = [state.mathGroup !== 'ALL' ? `Math ${selectedLabel('profile-math')}` : '',
            ...['x1', 'x2', 'x3'].map(key => state[key] !== 'ALL' ? `${key.toUpperCase()} ${selectedLabel(`profile-${key}`)}` : '')].filter(Boolean);
        $('profile-summary-tag').textContent = selections.length ? selections.join(' · ') : '全部組別（未設定）';
        document.querySelectorAll('.date-btn').forEach(button => {
            const active = button.dataset.dateFilter === state.dateFilter;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
        });
        const dateLabels = {
            ALL: '全部已載入', TODAY: '今天', TOMORROW: '明天', NEXT_SCHOOL_DAY: '下個上學天',
            NEXT_7_DAYS: '未來 7 天', NEXT_WEEK: '下星期'
        };
        const selectedDateLabel = state.dateFilter === 'CUSTOM'
            ? `指定：${state.customDate}` : dateLabels[state.dateFilter] || dateLabels.ALL;
        $('date-filter-summary').textContent = selectedDateLabel;
        $('analysis-date-summary').textContent = selectedDateLabel;
        renderTheme();
        $('custom-date').value = state.customDate;
        $('analysis-custom-date').value = state.customDate;
        $('fetch-from-date').value = state.fromDate || todayKey();
        if (datePicker) datePicker.refreshAll();
        renderLayout();
    }

    function renderStatus() {
        const badge = $('sync-status');
        const source = diagnostics && diagnostics.source === 'api' ? 'API' : 'SMS 網頁';
        $('last-updated').textContent = `最後更新：${lastUpdated || '尚未同步'}`;
        $('source-date').textContent = cacheUsable && sourceStartDate
            ? sourceEndDate ? `API 顯示日期：${sourceStartDate} 至 ${sourceEndDate}（完整性未核實）`
                : `載入範圍：${sourceStartDate} 起` : '尚未載入資料';
        $('refresh').disabled = isFetching;
        if (isFetching) {
            badge.className = 'sync-badge syncing'; badge.textContent = '同步中…';
        } else if (lastSyncError) {
            badge.className = 'sync-badge error'; badge.textContent = '同步異常';
        } else if (isSynced && cacheUsable) {
            badge.className = 'sync-badge synced'; badge.textContent = `已同步・${source}${diagnostics && diagnostics.fallback ? '備援' : ''}`;
        } else {
            badge.className = 'sync-badge pending'; badge.textContent = '等待同步';
        }
        $('sync-info-button').dataset.status = isFetching ? 'syncing' : lastSyncError ? 'error' : isSynced && cacheUsable ? 'synced' : 'pending';
        const syncFailure = !isFetching && lastSyncError ? `${lastSyncError}${cacheUsable ? ' 下方顯示上次成功資料。' : ''}` : '';
        const fallback = !isFetching && !lastSyncError && diagnostics && diagnostics.fallback
            ? `${diagnostics.fallbackReason || '優先來源未能使用。'} 已改用 ${source}。` : '';
        const coverage = cacheUsable && selectedCoverageMissing() ? '目前資料未涵蓋完整所選日期。' : '';
        const firstDayCaveat = cacheUsable && sourceEndDate && apiFirstDayUnverified
            ? 'API 首日資料可能不完整，未列出不代表沒有；請與 SMS 網頁核對。' : '';
        const apiCaveat = cacheUsable && sourceEndDate
            ? `API 僅顯示 ${sourceStartDate} 至 ${sourceEndDate} 內已回傳的資料；完整性尚未核實，未列出不代表沒有。` : '';
        const bridgeNotice = !isFetching && !lastSyncError && diagnostics && diagnostics.notice || '';
        // First-day caveat follows the cached data, including while syncing or
        // after a failure; it must not disappear with the latest diagnostics.
        const message = [uiMessage, syncFailure, fallback, coverage, firstDayCaveat, apiCaveat, bridgeNotice].filter(Boolean).join(' ');
        $('sync-message').textContent = message;
        $('sync-message').hidden = !message;
        $('sync-detail-status').textContent = message || (isFetching ? '正在同步資料。' :
            isSynced && cacheUsable ? `已使用 ${source} 同步；顯示目前載入範圍的資料。` : '尚未成功同步；網頁同步需要先登入 SMS。');
    }

    function renderDeveloper() {
        $('dev-mode-toggle').checked = developerMode;
        $('dev-mode-state').textContent = developerMode ? '已啟用' : '關閉';
        $('dev-panel').hidden = !developerMode;
        $('dev-diagnostics').textContent = diagnostics ? JSON.stringify(diagnostics, null, 2) : '尚未收到同步診斷資料。';
    }

    function applyStored(values, initial = false) {
        if (values.savedState) state = normalizeState(values.savedState);
        if (values.completedHomeworkMap && typeof values.completedHomeworkMap === 'object') completed = values.completedHomeworkMap;
        if (values.betterSmsCompletionDecisions119 && typeof values.betterSmsCompletionDecisions119 === 'object') {
            completionDecisions = values.betterSmsCompletionDecisions119;
            // Preserve ordering even if the system clock moved backwards since
            // the previous popup session. Corrupt values cannot force infinity.
            for (const entry of Object.values(completionDecisions)) {
                if (entry && Number.isSafeInteger(entry.at) && entry.at >= 0 && entry.at < Number.MAX_SAFE_INTEGER - 1) {
                    lastCompletionStamp = Math.max(lastCompletionStamp, entry.at);
                }
            }
        }
        if (Object.prototype.hasOwnProperty.call(values, 'betterSmsHtmlReference119')) htmlReference = values.betterSmsHtmlReference119 || null;
        if (Object.prototype.hasOwnProperty.call(values, 'betterSmsApiReference119')) apiReference = values.betterSmsApiReference119 || null;
        if (Object.prototype.hasOwnProperty.call(values, 'recordsSchemaVersion')) {
            apiFirstDayUnverified = values.recordsSchemaVersion === API_FIRST_DAY_SCHEMA_VERSION;
            cacheUsable = values.recordsSchemaVersion === SCHEMA_VERSION || values.recordsSchemaVersion === API_SCHEMA_VERSION || apiFirstDayUnverified;
        }
        if (cacheUsable) {
            if (Array.isArray(values.homeworkList)) homework = values.homeworkList;
            if (Array.isArray(values.reminderList)) reminders = values.reminderList;
            if (Object.prototype.hasOwnProperty.call(values, 'sourceStartDate')) sourceStartDate = values.sourceStartDate || '';
            if (Object.prototype.hasOwnProperty.call(values, 'sourceEndDate119')) sourceEndDate = values.sourceEndDate119 || '';
            if (Object.prototype.hasOwnProperty.call(values, 'lastUpdated')) lastUpdated = values.lastUpdated || '';
            if (Object.prototype.hasOwnProperty.call(values, 'isSynced')) isSynced = values.isSynced;
            if (Object.prototype.hasOwnProperty.call(values, 'lastSyncError')) lastSyncError = values.lastSyncError || '';
            if (Object.prototype.hasOwnProperty.call(values, 'syncDiagnostics')) diagnostics = values.syncDiagnostics || null;
        } else if (initial && Array.isArray(values.homeworkList) && values.homeworkList.length) {
            // Old versions merged the two sections, so those rows cannot safely
            // be presented as homework after the upgrade. Completion ticks stay.
            lastSyncError = '舊版資料無法分辨功課和提醒，請登入 SMS 並重新整理。';
        }
        if (Object.prototype.hasOwnProperty.call(values, 'developerMode')) developerMode = Boolean(values.developerMode);
        if (initial || values.savedState) renderControls();
        renderRecords(); renderStatus(); renderDeveloper();
    }

    function formatTime(date) {
        return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    }

    function querySmsTabs() {
        return new Promise(resolve => chrome.tabs.query({ url: 'https://sms.twghlkss.edu.hk/student/*' }, tabs => {
            if (chrome.runtime.lastError) resolve([]); else resolve(tabs || []);
        }));
    }
    function askTab(tabId, fromDate) {
        return new Promise((resolve, reject) => {
            let settled = false;
            const timer = setTimeout(() => {
                if (!settled) { settled = true; reject(new Error('SMS 分頁沒有回應。')); }
            }, 17000);
            chrome.tabs.sendMessage(tabId, { type: 'BETTER_SMS_FETCH_RECORDS', fromDate }, response => {
                if (settled) return;
                settled = true; clearTimeout(timer);
                const error = chrome.runtime.lastError;
                if (error || !response) reject(new Error('找不到 SMS 分頁的抓取程式。'));
                else if (!response.ok) {
                    const failure = new Error(response.error || 'SMS 分頁未能抓取資料。');
                    failure.diagnostics = response.diagnostics || null;
                    reject(failure);
                } else resolve(response.data);
            });
        });
    }
    async function fetchViaTab(fromDate) {
        const tabs = await querySmsTabs();
        tabs.sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)));
        let lastError = null;
        for (const tab of tabs) {
            if (tab.id == null) continue;
            try { return await askTab(tab.id, fromDate); } catch (error) { lastError = error; }
        }
        throw lastError || new Error('沒有已開啟的 SMS 學生分頁。');
    }

    function askCalendarTab(tabId, kind, month) {
        return new Promise((resolve, reject) => {
            let settled = false;
            const timer = setTimeout(() => {
                if (!settled) { settled = true; reject(new Error('SMS 分頁沒有回應。')); }
            }, 17000);
            chrome.tabs.sendMessage(tabId, { type: 'BETTER_SMS_FETCH_CALENDAR', kind, month }, response => {
                if (settled) return;
                settled = true; clearTimeout(timer);
                const error = chrome.runtime.lastError;
                if (error || !response) reject(new Error('找不到 SMS 分頁的月曆抓取程式。'));
                else if (!response.ok) reject(new Error(response.error || 'SMS 分頁未能載入月曆。'));
                else resolve(response.data);
            });
        });
    }
    async function fetchCalendarViaTab(kind, month) {
        const tabs = await querySmsTabs();
        tabs.sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)));
        let lastError = null;
        for (const tab of tabs) {
            if (tab.id == null) continue;
            try { return await askCalendarTab(tab.id, kind, month); } catch (error) { lastError = error; }
        }
        throw lastError || new Error('沒有已開啟的 SMS 學生分頁。');
    }

    function commitLatest(number, values) {
        const pending = commitQueue.catch(() => {}).then(async () => {
            if (number !== requestNumber) return false;
            await storageSet(values);
            if (number !== requestNumber) return false;
            applyStored(values);
            return true;
        });
        commitQueue = pending.catch(() => {});
        return pending;
    }

    async function fetchHtmlRecords(from, signal) {
        let directError = null;
        try { return { data: await CLIENT.fetchRecords(from, { signal }), source: 'extension' }; }
        catch (error) {
            if (signal && signal.aborted) throw error;
            directError = error;
        }
        try { return { data: await fetchViaTab(from), source: 'sms-tab' }; }
        catch (fallbackError) {
            if (signal && signal.aborted) throw fallbackError;
            if (directError && directError.diagnostics) throw directError;
            if (fallbackError && fallbackError.diagnostics) throw fallbackError;
            throw new Error('請先登入 SMS，開啟並重新載入學生頁面，再按「重新整理」。');
        }
    }
    async function fetchHtmlCalendar(kind, month, signal) {
        let directError = null;
        try { return { data: await globalThis.BetterSMSCalendarClient.fetchCalendar(kind, month, { signal }), source: 'extension' }; }
        catch (error) { if (signal && signal.aborted) throw error; directError = error; }
        try { return { data: await fetchCalendarViaTab(kind, month), source: 'sms-tab' }; }
        catch (error) { if (signal && signal.aborted) throw error; throw directError || error; }
    }
    async function syncRecords() {
        const number = ++requestNumber;
        if (requestController) requestController.abort();
        requestController = new AbortController();
        const controller = requestController;
        const from = requestedFromDate();
        const range = DATE.getFilterRange(state.dateFilter, new Date(), state.customDate);
        const through = range && range.end ? DATE.toDateKey(range.end) : '';
        requestFromDate = from;
        isFetching = true; uiMessage = ''; renderStatus(); renderRecords();
        try {
            const result = await syncService.records(from, controller.signal, through);
            if (number !== requestNumber || controller.signal.aborted) return;
            const data = result.data;
            // The selected end can change while a request is in flight, even
            // when the old cache already covered it. Never commit the obsolete
            // shorter API result as if it covered the latest selection.
            const currentRange = DATE.getFilterRange(state.dateFilter, new Date(), state.customDate);
            const currentEnd = currentRange && currentRange.end ? DATE.toDateKey(currentRange.end) : '';
            if (result.source === 'api' && data && data.sourceEndDate && currentEnd && currentEnd > data.sourceEndDate && currentEnd !== through) {
                void syncRecords(); return;
            }
            if (!data || !Array.isArray(data.homeworkList) || !Array.isArray(data.reminderList) ||
                !DATE.fromDateKey(data.sourceStartDate) || data.sourceStartDate > from ||
                (data.sourceEndDate && !DATE.fromDateKey(data.sourceEndDate))) {
                throw new Error('同步資料或日期範圍不完整，保留上次成功資料。');
            }
            const now = new Date();
            const syncDiagnostics = {
                version: VERSION, status: 'synced', attemptedAt: now.toISOString(), source: result.source,
                fallback: Boolean(result.fallback), fallbackReason: result.fallbackReason || '', notice: result.notice || '',
                ...(data.diagnostics || {})
            };
            const values = {
                recordsSchemaVersion: result.source === 'api'
                    ? (data.unverifiedFirstDay ? API_FIRST_DAY_SCHEMA_VERSION : API_SCHEMA_VERSION) : SCHEMA_VERSION,
                homeworkList: data.homeworkList, reminderList: data.reminderList,
                sourceStartDate: data.sourceStartDate, sourceEndDate119: data.sourceEndDate || '',
                lastUpdated: formatTime(now), lastUpdatedISO: now.toISOString(),
                isSynced: true, lastSyncError: '', syncDiagnostics
            };
            if (result.htmlReference) values.betterSmsHtmlReference119 = result.htmlReference;
            if (result.apiReference) values.betterSmsApiReference119 = result.apiReference;
            await commitLatest(number, values);
        } catch (error) {
            if (number !== requestNumber || controller.signal.aborted) return;
            const message = String((error && error.message) || '同步失敗。');
            const syncDiagnostics = {
                version: VERSION, status: 'error', attemptedAt: new Date().toISOString(),
                error: message, ...((error && error.diagnostics) || {})
            };
            try {
                // Do not erase cached lists, source range, completion keys or the last success time.
                await commitLatest(number, { isSynced: false, lastSyncError: message, syncDiagnostics });
            } catch (_storageError) {
                lastSyncError = `無法儲存同步狀態：${message}`;
            }
            if (!cacheUsable) { isSynced = false; lastSyncError = message; diagnostics = syncDiagnostics; }
        } finally {
            if (number === requestNumber) { isFetching = false; requestFromDate = ''; renderStatus(); renderDeveloper(); renderRecords(); animateResults(); }
        }
    }

    async function refreshTokenStatus() {
        const status = $('api-token-status');
        try {
            const mode = await vault.status();
            status.classList.remove('is-error');
            status.textContent = mode === 'local' ? '已設定：保存在此 Chrome 設定檔（非加密密碼庫）。' :
                mode === 'session' ? '已設定：只在目前瀏覽器工作階段使用。' : '尚未設定 API 權杖。';
        } catch (_error) { status.classList.add('is-error'); status.textContent = '未能讀取權杖狀態；請檢查瀏覽器儲存權限。'; }
    }
    function setSyncPreference(value) {
        const pending = preferenceSaveQueue.catch(() => {}).then(async () => {
            if (!['api', 'html'].includes(value)) throw new Error('請先選擇同步方式。');
            await storageSet({ betterSmsSyncPreference119: value });
            syncPreference = value;
            $('sync-preference').value = value;
            $('sync-setup').hidden = true;
            if (calendarUI && calendarUI.sourceChanged) calendarUI.sourceChanged();
            void syncRecords();
        });
        preferenceSaveQueue = pending.catch(() => {});
        return pending;
    }
    function suspendCredentialRequests() {
        if (requestController) requestController.abort();
        if (calendarUI && calendarUI.suspendSource) calendarUI.suspendSource();
    }
    function bindSyncSettings() {
        const setupStatus = $('sync-setup-status');
        document.querySelectorAll('input[name="sync-setup-choice"]').forEach(radio => radio.addEventListener('change', () => {
            $('sync-setup-confirm').disabled = !document.querySelector('input[name="sync-setup-choice"]:checked');
            if (radio.checked && radio.value === 'api') $('setup-token-details').open = true;
        }));
        $('sync-setup-confirm').addEventListener('click', async () => {
            const button = $('sync-setup-confirm');
            const selected = document.querySelector('input[name="sync-setup-choice"]:checked');
            if (!selected) return;
            button.disabled = true; setupStatus.classList.remove('is-error'); setupStatus.textContent = '正在儲存…';
            try {
                const input = $('setup-api-token');
                if (input.value.trim()) { suspendCredentialRequests(); await vault.save(input.value, $('setup-api-remember').checked); input.value = ''; }
                await setSyncPreference(selected.value);
                setupStatus.textContent = '';
                await refreshTokenStatus();
            } catch (error) {
                setupStatus.classList.add('is-error'); setupStatus.textContent = (error && error.message) || '未能儲存設定，請重試。';
            } finally { button.disabled = false; }
        });
        $('sync-preference').addEventListener('change', async event => {
            const value = event.target.value;
            try { await setSyncPreference(value); }
            catch (_error) { event.target.value = syncPreference; uiMessage = '未能儲存同步方式，請重試。'; renderStatus(); }
        });
        $('save-api-token').addEventListener('click', async () => {
            const input = $('settings-api-token'), status = $('api-token-status');
            try {
                suspendCredentialRequests();
                await vault.save(input.value, $('settings-api-remember').checked); input.value = '';
                await refreshTokenStatus();
                if (calendarUI && calendarUI.sourceChanged) calendarUI.sourceChanged();
                void syncRecords();
            } catch (error) { status.classList.add('is-error'); status.textContent = (error && error.message) || '未能儲存權杖，請重試。'; }
        });
        $('delete-api-token').addEventListener('click', async () => {
            const status = $('api-token-status');
            try {
                suspendCredentialRequests();
                await vault.clear(); $('settings-api-token').value = ''; $('setup-api-token').value = '';
                await refreshTokenStatus();
                if (calendarUI && calendarUI.sourceChanged) calendarUI.sourceChanged();
                void syncRecords();
            } catch (_error) { status.classList.add('is-error'); status.textContent = '未能完全刪除權杖，請重試。'; }
        });
    }

    function closeQuickDate() {
        const details = $('date-accordion');
        const targetOpen = globalMotion && details.dataset.uiOpen != null ? details.dataset.uiOpen === 'true' : details.open;
        if (!targetOpen) return;
        if (globalMotion) globalMotion.close(details);
        else { details.open = false; details.dataset.uiOpen = 'false'; }
    }

    function chooseTab(name, focus = false) {
        closeQuickDate();
        if (datePicker && datePicker.isOpen()) datePicker.close(false);
        if (subjectPicker && subjectPicker.isOpen()) subjectPicker.close(false, true);
        const previous = state.activeTab;
        const motion = globalThis.BetterSMSMotion;
        state.activeTab = name; saveState(); renderRecords(); updateAnalysisTimer();
        if (calendarUI) { if (name === 'calendar') calendarUI.open(); else calendarUI.close(); }
        if (previous !== name && motion) {
            const ids = ['lists-panel', 'homework-section', 'reminders-section', 'analysis-section', 'calendar-section'];
            ids.forEach(id => motion.cancel($(id), 'better-sms-tab'));
            const names = state.viewMode === 'stacked' ? ['homework', 'analysis', 'calendar'] : ['homework', 'reminders', 'analysis', 'calendar'];
            const direction = names.indexOf(name) < names.indexOf(previous) ? -1 : 1;
            const pane = state.viewMode === 'stacked' && name === 'homework' ? $('lists-panel') : $(`${name}-section`);
            motion.play(pane, { style: state.motionStyle, speed: state.motionSpeed, direction, id: 'better-sms-tab' });
        }
        if (focus) $(`tab-${name}`).focus();
    }
    function bindEvents() {
        const quickFilter = $('date-accordion');
        const quickSummary = quickFilter.querySelector('summary');
        // This is an inline disclosure, not a floating panel: selecting a date
        // keeps it open so the user can also adjust subjects in the same place.
        quickSummary.addEventListener('click', () => {
            const open = globalMotion && quickFilter.dataset.uiOpen != null ? quickFilter.dataset.uiOpen === 'true' : quickFilter.open;
            if (!open) return;
            if (subjectPicker && subjectPicker.isOpen()) subjectPicker.close(false, true);
            if (datePicker && datePicker.isOpen()) datePicker.close(false, true);
        });
        quickFilter.addEventListener('toggle', () => {
            // Native details remains usable if the motion helper is unavailable.
            if (!globalMotion) {
                quickFilter.dataset.uiOpen = String(quickFilter.open);
                quickSummary.setAttribute('aria-expanded', String(quickFilter.open));
            }
            if (!quickFilter.open) {
                if (subjectPicker && subjectPicker.isOpen()) subjectPicker.close(false, true);
                if (datePicker && datePicker.isOpen()) datePicker.close(false, true);
            }
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && quickFilter.contains(document.activeElement)) {
                event.preventDefault(); closeQuickDate(); quickSummary.focus({ preventScroll:true });
            }
        });
        const profileFields = { 'profile-math': 'mathGroup', 'profile-x1': 'x1', 'profile-x2': 'x2', 'profile-x3': 'x3' };
        Object.entries(profileFields).forEach(([id, key]) => $(id).addEventListener('change', event => {
            state[key] = event.target.value;
            saveState(); renderControls(); renderRecords(); animateResults();
            if (calendarUI) calendarUI.profileChanged();
        }));
        document.querySelectorAll('.date-btn').forEach(button => button.addEventListener('click', () => {
            state.dateFilter = button.dataset.dateFilter; uiMessage = '';
            saveState(); renderControls(); renderRecords(); animateResults(); renderStatus(); maybeFetchEarlier();
        }));
        function applyCustomDate(inputId) {
            const selected = $(inputId).value;
            if (!DATE.fromDateKey(selected)) {
                uiMessage = '請先選擇有效的指定日期。'; renderStatus();
                if (datePicker) datePicker.focus($(inputId)); else $(inputId).focus();
                return;
            }
            state.customDate = selected; state.dateFilter = 'CUSTOM'; uiMessage = '';
            saveState(); renderControls(); renderRecords(); animateResults(); renderStatus(); maybeFetchEarlier();
        }
        $('apply-custom-date').addEventListener('click', () => applyCustomDate('custom-date'));
        $('analysis-apply-custom-date').addEventListener('click', () => applyCustomDate('analysis-custom-date'));
        $('refresh').addEventListener('click', () => { void syncRecords(); });
        $('dev-refresh').addEventListener('click', () => { $('dev-message').textContent = '正在重新抓取…'; void syncRecords(); });
        $('dev-mode-toggle').addEventListener('change', event => {
            developerMode = event.target.checked; renderDeveloper();
            void storageSet({ developerMode }).catch(error => { $('dev-message').textContent = `儲存失敗：${error.message}`; });
        });
        $('dev-copy').addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(JSON.stringify(diagnostics || { status: 'unknown' }, null, 2));
                $('dev-message').textContent = '診斷資料已複製（不含功課或提醒內容）。';
            } catch (_error) { $('dev-message').textContent = '複製失敗，請手動選取診斷資料。'; }
        });
        for (const name of ['homework', 'reminders', 'analysis', 'calendar']) {
            $(`tab-${name}`).addEventListener('click', () => chooseTab(name));
            $(`tab-${name}`).addEventListener('keydown', event => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const names = state.viewMode === 'stacked' ? ['homework', 'analysis', 'calendar'] : ['homework', 'reminders', 'analysis', 'calendar'];
                const index = names.indexOf(name);
                const target = event.key === 'Home' ? names[0] : event.key === 'End' ? names[names.length - 1] :
                    names[(index + (event.key === 'ArrowRight' ? 1 : -1) + names.length) % names.length];
                chooseTab(target, true);
            });
        }
        $('low-performance').addEventListener('change', event => {
            state.lowPerformance = event.target.checked;
            // Apply the flag immediately, settle live disclosures, and cancel
            // only our own in-flight animations. Saved style/speed stay intact.
            document.documentElement.dataset.lowPerformance = String(state.lowPerformance);
            if (state.lowPerformance) {
                if (globalMotion) globalMotion.settle();
                if (globalThis.BetterSMSMotion) globalThis.BetterSMSMotion.cancelOwnedAnimations();
            }
            saveState(); renderMotionControls();
        });
        $('motion-style').addEventListener('change', event => {
            state.motionStyle = globalThis.BetterSMSMotion.validStyle(event.target.value);
            if (state.motionStyle === 'off') {
                if (globalMotion) globalMotion.settle();
                if (globalThis.BetterSMSMotion) globalThis.BetterSMSMotion.cancelUIAnimations();
            }
            saveState(); renderMotionControls(); previewMotion();
        });
        const applyMotionSpeed = event => {
            const speed = MOTION_SPEEDS[Number(event.target.value)] || 'normal';
            if (speed === state.motionSpeed) { renderMotionControls(); return; }
            state.motionSpeed = speed;
            saveState(); renderMotionControls(); previewMotion();
        };
        $('motion-speed').addEventListener('input', applyMotionSpeed);
        $('motion-speed').addEventListener('change', applyMotionSpeed);
        $('motion-preview-button').addEventListener('click', previewMotion);
        if (typeof window.matchMedia === 'function') {
            const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
            if (preference && typeof preference.addEventListener === 'function') preference.addEventListener('change', event => {
                if (event.matches) { if (globalMotion) globalMotion.settle(); }
                renderMotionControls();
            });
        }
        document.querySelectorAll('input[name="theme"]').forEach(radio => radio.addEventListener('change', () => {
            if (!radio.checked) return;
            state.theme = radio.value;
            renderTheme(); saveState();
        }));
        document.querySelectorAll('input[name="view-mode"]').forEach(radio => radio.addEventListener('change', () => {
            if (!radio.checked) return;
            state.viewMode = radio.value;
            if (state.viewMode === 'stacked' && state.activeTab === 'reminders') state.activeTab = 'homework';
            saveState(); renderRecords(); animateResults(); updateAnalysisTimer();
        }));
        let settingsSequence = 0;
        const isSettingsOpen = () => $('settings-button').getAttribute('aria-expanded') === 'true';
        const showSettings = (open, restoreFocus = true) => {
            const panel = $('settings-panel'), trigger = $('settings-button'), stamp = ++settingsSequence;
            const motion = globalThis.BetterSMSMotion;
            trigger.setAttribute('aria-expanded', String(open));
            if (open) {
                panel.hidden = false; panel.removeAttribute('inert'); panel.removeAttribute('aria-hidden');
                delete panel.dataset.closing;
                if (motion) motion.playUI(panel, { id:'settings', factor:.8, frames:[
                    { opacity:0, transform:'translateY(6px) scale(.985)' }, { opacity:1, transform:'translateY(0) scale(1)' }
                ] });
                $('settings-close').focus(); return;
            }
            if (datePicker && datePicker.isOpen()) datePicker.close(false);
            if (subjectPicker && subjectPicker.isOpen()) subjectPicker.close(false, true);
            if (panel.hidden) return;
            panel.setAttribute('inert', ''); panel.setAttribute('aria-hidden', 'true'); panel.dataset.closing = 'true';
            const finish = () => {
                if (stamp !== settingsSequence || isSettingsOpen()) return;
                panel.hidden = true; panel.removeAttribute('inert'); panel.removeAttribute('aria-hidden'); delete panel.dataset.closing;
            };
            const result = motion && motion.playUI(panel, { id:'settings', factor:.8, fill:'both', frames:[
                { opacity:1, transform:'translateY(0) scale(1)' }, { opacity:0, transform:'translateY(5px) scale(.99)' }
            ] });
            if (result && result.played && result.animation && typeof result.animation.addEventListener === 'function') {
                let done = false; const complete = () => { if (!done) { done = true; finish(); } };
                result.animation.addEventListener('finish', complete, { once:true });
                result.animation.addEventListener('cancel', complete, { once:true });
            } else finish();
            if (restoreFocus) trigger.focus();
        };
        $('settings-button').addEventListener('click', () => showSettings(!isSettingsOpen()));
        $('settings-close').addEventListener('click', () => showSettings(false));
        document.addEventListener('keydown', event => { if (event.key === 'Escape' && isSettingsOpen()) showSettings(false); });
        document.addEventListener('click', event => {
            if (isSettingsOpen() && !$('settings-panel').contains(event.target) && !$('settings-button').contains(event.target) &&
                !(datePicker && datePicker.contains(event.target)) &&
                !(subjectPicker && subjectPicker.contains(event.target))) showSettings(false, false);
        });
        $('apply-from-date').addEventListener('click', () => {
            const date = $('fetch-from-date').value;
            if (!DATE.fromDateKey(date)) {
                uiMessage = '請先選擇有效的載入起始日期。'; renderStatus();
                if (datePicker) datePicker.focus($('fetch-from-date'));
                return;
            }
            state.fromDate = date; expandForCurrentFilter(); saveState(); uiMessage = '';
            renderControls(); void syncRecords();
        });
    }

    document.addEventListener('DOMContentLoaded', async () => {
        vault = globalThis.BetterSMSTokenVault.create(chrome.storage);
        const apiClient = globalThis.BetterSMSApiClient.create({ getToken: () => vault.token(), rateStore: vault.rateStore });
        syncService = globalThis.BetterSMSSyncService.create({
            apiClient, getPreference: () => syncPreference,
            getState: () => ({ htmlReference, apiReference, completed, decisions: completionDecisions }),
            fetchHtmlRecords, fetchHtmlCalendar
        });
        trackHeaderSize();
        // If enhancement is unsupported, keep the original native fields
        // and continue loading the user's settings and saved records.
        try { if (globalThis.BetterSMSDatePicker) datePicker = globalThis.BetterSMSDatePicker.create(); } catch (_error) { datePicker = null; }
        try { if (globalThis.BetterSMSSubjectPicker) subjectPicker = globalThis.BetterSMSSubjectPicker.create(); } catch (_error) { subjectPicker = null; }
        try { if (globalThis.BetterSMSGlobalMotion) globalMotion = globalThis.BetterSMSGlobalMotion.create(); } catch (_error) { globalMotion = null; }
        try {
            if (!globalThis.BetterSMSCompactPopover) throw new Error('Popover unavailable');
            globalThis.BetterSMSCompactPopover.attach($('brand-title-group'), $('brand-title'), $('brand-version-info'), { transient:true });
        } catch (_error) {
            // CSS hover/focus fallback still exposes the version without a
            // delayed browser-native tooltip when the enhancement is missing.
            $('brand-version-info').hidden = false;
            $('brand-title-group').classList.add('is-fallback');
            $('brand-title').removeAttribute('aria-expanded');
        }
        try {
            if (!globalThis.BetterSMSCompactPopover) throw new Error('Popover unavailable');
            globalThis.BetterSMSCompactPopover.attach($('sync-info-anchor'), $('sync-info-button'), $('sync-details'));
        } catch (_error) {
            // CSS hover/focus keeps the existing details accessible without
            // making a tall sticky header or disabling the keyboard trigger.
            $('sync-details').hidden = false;
            $('sync-info-button').removeAttribute('aria-expanded');
            $('sync-info-button').setAttribute('aria-describedby', 'sync-details');
            $('sync-info-anchor').classList.add('is-fallback');
        }
        if (globalThis.BetterSMSCalendarUI) {
            calendarUI = globalThis.BetterSMSCalendarUI.create({ getProfile: () => state, fetchViaTab: fetchCalendarViaTab,
                fetchSelectedCalendar: (kind, month, signal) => syncService.calendar(kind, month, signal),
                onControlsChanged: () => { if (datePicker) datePicker.refresh($('calendar-month')); renderHeader(); } });
            calendarUI.bind();
        }
        if (globalThis.BetterSMSGlassNavigation) {
            glassNavigation = globalThis.BetterSMSGlassNavigation.create({
                tablist:$('list-tabs'), indicator:$('liquid-glass-indicator'),
                contentRoots:[$('lists-panel'), $('analysis-section'), $('calendar-section')],
                getState:() => state, choose:(name, focus) => chooseTab(name, focus)
            });
        }
        bindEvents(); bindSyncSettings();
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area !== 'local') return;
            if ((changes.completedHomeworkMap || changes.betterSmsCompletionDecisions119) && !pendingCompletionChanges) {
                // Read the latest state rather than an older queued change event.
                void reloadCompletion();
            }
            const values = {};
            // Preferences are written by this popup itself. Reapplying an
            // older queued write could revert a newer user choice.
            for (const key of ['homeworkList', 'reminderList', 'recordsSchemaVersion', 'sourceStartDate', 'sourceEndDate119', 'lastUpdated', 'isSynced', 'lastSyncError', 'syncDiagnostics', 'developerMode', 'betterSmsHtmlReference119', 'betterSmsApiReference119']) {
                if (changes[key]) values[key] = changes[key].newValue;
            }
            if (Object.keys(values).length) applyStored(values);
        });
        try {
            const values = await storageGet(['savedState', 'homeworkList', 'reminderList', 'recordsSchemaVersion', 'completedHomeworkMap',
                'betterSmsCompletionDecisions119', 'betterSmsHtmlReference119', 'betterSmsApiReference119', 'betterSmsSyncPreference119',
                'sourceStartDate', 'sourceEndDate119', 'lastUpdated', 'isSynced', 'lastSyncError', 'syncDiagnostics', 'developerMode']);
            applyStored(values, true);
            // The existing schema-2 cache was populated by HTML before 1.19.
            // Keep a separate reference before an API sync replaces the view.
            if (!htmlReference && values.recordsSchemaVersion === SCHEMA_VERSION && cacheUsable && Array.isArray(values.homeworkList) && Array.isArray(values.reminderList) &&
                DATE.fromDateKey(values.sourceStartDate) && !(values.syncDiagnostics && values.syncDiagnostics.source === 'api') && !values.sourceEndDate119) {
                htmlReference = { from: values.sourceStartDate, homework: values.homeworkList, reminders: values.reminderList };
            }
            const selected = values.betterSmsSyncPreference119;
            const configured = selected === 'api' || selected === 'html';
            syncPreference = configured ? selected : 'html';
            $('sync-preference').value = syncPreference;
            $('sync-setup').hidden = configured;
            void refreshTokenStatus();
            // Persist legacy-field migration without altering groups or completion ticks.
            if (values.savedState && (Object.prototype.hasOwnProperty.call(values.savedState, 'modules') ||
                Object.prototype.hasOwnProperty.call(values.savedState, 'student'))) saveState();
            updateAnalysisTimer();
            if (calendarUI && state.activeTab === 'calendar') calendarUI.open();
            expandForCurrentFilter();
            void syncRecords();
        } catch (error) {
            lastSyncError = `無法讀取擴充功能儲存資料：${error.message}`;
            renderStatus(); renderRecords();
        }
    });
})();
