/* global chrome, BetterSMSDateUtils, BetterSMSSubjectFilter, BetterSMSSmsClient */
(function runBetterSMSPopup() {
    'use strict';

    const DATE = BetterSMSDateUtils;
    const SUBJECT = BetterSMSSubjectFilter;
    const CLIENT = BetterSMSSmsClient;
    const BRIDGE = globalThis.BetterSMSCompletionBridge;
    const VERSION = '1.20.0';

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
        motionStyle: 'glass', motionSpeed: 'normal', lowPerformance: false
    };

    let state = { ...DEFAULT_STATE };
    let homework = [];
    let reminders = [];
    let completed = {};
    let completionDecisions = {};
    let lastCompletionStamp = 0;
    let cacheUsable = false;
    let lastUpdated = '';
    let lastUpdatedISO = '';
    let cacheSchemaVersion = null;
    let cacheSafetyMetadata = null;
    let sourceStartDate = '';
    let sourceEndDate = '';
    let apiFirstDayUnverified = false;
    let cachedSafetyNotice = ''; // Notice associated with the last successfully saved cache.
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
    const failedCompletionSaves = new Map();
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
    const $ = id => globalThis.document ? globalThis.document.getElementById(id) : null;
    let calendarUI = null;
    let glassNavigation = null;
    let datePicker = null;
    let subjectPicker = null;
    let globalMotion = null;
    let headerResizeObserver = null;
    // A source is usable only after the user's selection is actually saved.
    // Until then cached rows stay in storage/memory, but never reach the UI.
    let sourceConfigured = false;
    let initialStorageReady = false;
    let preferenceRevision = 0;
    let preferenceWriteInProgress = false;
    let tutorialWaitTimer = null;
    let setupInertState = [];
    let calendarLoading = false;

    function focusableWithin(container) {
        return [...container.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, a[href], [tabindex="0"]')]
            .filter(element => {
                if (element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
                const closed = element.closest('details:not([open])');
                return !closed || element.tagName === 'SUMMARY';
            });
    }
    function trapTab(event, container) {
        if (event.key !== 'Tab') return;
        const controls = focusableWithin(container);
        if (!controls.length) { event.preventDefault(); container.focus(); return; }
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === container)) {
            event.preventDefault(); last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault(); first.focus();
        }
    }
    function showSourceChoice() {
        const panel = $('sync-setup');
        $('startup-screen').hidden = true;
        if (!panel.hidden) return;
        setupInertState = Array.from(document.body.children)
            .filter(element => element !== panel && element.tagName !== 'SCRIPT')
            .map(element => ({ element, inert: element.hasAttribute('inert') }));
        setupInertState.forEach(({ element }) => element.setAttribute('inert', ''));
        panel.hidden = false;
        panel.focus();
    }
    function hideSourceChoice() {
        $('sync-setup').hidden = true;
        setupInertState.forEach(({ element, inert }) => { if (!inert) element.removeAttribute('inert'); });
        setupInertState = [];
    }
    function reconcileOnboarding() {
        if (!initialStorageReady) return;
        const startup = $('startup-screen'), tutorial = globalThis.BetterSMSTutorial;
        if (sourceConfigured) {
            if (tutorialWaitTimer) clearTimeout(tutorialWaitTimer);
            tutorialWaitTimer = null;
            hideSourceChoice(); startup.hidden = true; return;
        }
        if (tutorial && tutorial.isOpen()) {
            if (tutorialWaitTimer) clearTimeout(tutorialWaitTimer);
            tutorialWaitTimer = null;
            hideSourceChoice(); startup.hidden = true; return;
        }
        if (tutorial && tutorial.decisionMade()) {
            if (tutorialWaitTimer) clearTimeout(tutorialWaitTimer);
            tutorialWaitTimer = null;
            showSourceChoice(); return;
        }
        // Do not treat an empty read as a skipped tutorial: the background's
        // install event may still be writing pending. Start it safely if that
        // write does not arrive, rather than syncing with an assumed source.
        startup.hidden = false;
        if (!tutorialWaitTimer) tutorialWaitTimer = setTimeout(() => {
            tutorialWaitTimer = null;
            if (sourceConfigured || !initialStorageReady) return;
            const current = globalThis.BetterSMSTutorial;
            if (current) current.ensureStarted();
            else {
                $('startup-status').textContent = '未能載入新手教程，請重新載入插件。';
                $('startup-retry').hidden = false;
            }
        }, 750);
    }
    function renderLoading() {
        $('sync-loading').hidden = !sourceConfigured || !(isFetching || calendarLoading);
    }

    // Warnings stay in memory and never leave this popup. Separate producers
    // own separate groups, so a refresh, validation error, or calendar update
    // cannot overwrite another producer's message.
    const warningGroups = new Map();
    const warningOrder = ['sync', 'validation-custom', 'validation-from', 'completion-save', 'state-save', 'preference', 'setup',
        'token-action', 'token-status', 'developer', 'motion', 'tutorial', 'homework', 'reminders', 'analysis', 'calendar'];
    let warningSignature = '';
    let warningAnnouncement = '';
    let syncPopover = null;

    function warningRank(key) {
        const index = warningOrder.indexOf(key);
        return index < 0 ? warningOrder.length : index;
    }
    function setWarningGroup(key, label, values) {
        const items = (Array.isArray(values) ? values : []).filter(item => item && typeof item.text === 'string' && item.text.trim());
        if (items.length) warningGroups.set(key, { label, items });
        else warningGroups.delete(key);
        renderWarningCenter();
    }
    function warningGroupsSorted() {
        return [...warningGroups.entries()].sort((a, b) => {
            const errorA = a[1].items.some(item => item.severity === 'error');
            const errorB = b[1].items.some(item => item.severity === 'error');
            return Number(errorB) - Number(errorA) || warningRank(a[0]) - warningRank(b[0]) || a[0].localeCompare(b[0]);
        });
    }
    function renderWarningCenter() {
        const host = $('sync-message'), indicator = $('sync-warning-indicator'), trigger = $('sync-info-button');
        if (!host || !indicator || !trigger) return;
        const groups = warningGroupsSorted();
        const total = groups.reduce((sum, [, group]) => sum + group.items.length, 0);
        const hasError = groups.some(([, group]) => group.items.some(item => item.severity === 'error'));
        indicator.hidden = total === 0;
        const settingsWarnings = $('settings-view-warnings');
        if (settingsWarnings) {
            settingsWarnings.hidden = total === 0;
            settingsWarnings.textContent = total ? `查看提示（${total > 99 ? '99+' : total}）` : '查看提示';
        }
        $('sync-warning-count').textContent = total > 99 ? '99+' : String(total || '');
        trigger.dataset.warningLevel = hasError ? 'error' : total ? 'warning' : 'none';
        trigger.setAttribute('aria-label', `${$('sync-status').textContent}；${total ? `有 ${total} 項提示${hasError ? '，包括錯誤' : ''}` : '目前沒有警告'}，查看同步詳情及警告`);
        const announcement = total ? `有 ${total} 項提示${hasError ? '，包括錯誤' : ''}；可在同步狀態查看。` : '目前沒有警告。';
        if (announcement !== warningAnnouncement) {
            warningAnnouncement = announcement;
            $('sync-warning-live').textContent = announcement;
        }
        // Do not rebuild a focused, scrollable panel if only underlying DOM
        // targets changed; click handlers resolve the current entry lazily.
        const signature = JSON.stringify(groups.map(([key, group]) => [key, group.label, group.items.map(item =>
            [item.text, item.context || '', item.severity || '', item.href || '', item.linkLabel || '', Boolean(item.action)])]));
        host.hidden = total === 0;
        if (signature === warningSignature) return;
        warningSignature = signature;
        const panel = $('sync-details'), scrollTop = panel.scrollTop;
        const focused = host.contains(document.activeElement) ? document.activeElement : null;
        const focusKey = focused && focused.dataset.warningKey;
        host.replaceChildren();
        if (total) {
            const heading = document.createElement('div');
            heading.className = 'sync-warning-heading'; heading.textContent = '需要留意'; host.append(heading);
        }
        for (const [key, group] of groups) {
            const section = document.createElement('section');
            section.className = 'sync-warning-group'; section.dataset.warningGroup = key;
            const heading = document.createElement('h4'); heading.textContent = group.label; section.append(heading);
            const list = document.createElement('ul');
            const orderedItems = group.items.map((item, index) => ({ item, index })).sort((a, b) =>
                Number(b.item.severity === 'error') - Number(a.item.severity === 'error') || a.index - b.index);
            for (const { item, index } of orderedItems) {
                const li = document.createElement('li');
                if (item.severity === 'error') li.classList.add('is-error');
                if (item.context) {
                    const context = document.createElement('span');
                    context.className = 'sync-warning-context'; context.textContent = item.context; li.append(context);
                }
                const text = document.createElement('span'); text.textContent = item.text; li.append(text);
                if (typeof item.action === 'function') {
                    const action = document.createElement('button');
                    action.type = 'button'; action.className = 'sync-warning-action';
                    action.textContent = item.actionLabel || '前往項目';
                    action.dataset.warningKey = `${key}:${index}:action`;
                    if (item.context) action.setAttribute('aria-label', `${action.textContent}：${item.context}`);
                    action.addEventListener('click', () => {
                        const current = warningGroups.get(key);
                        const entry = current && current.items[index];
                        if (syncPopover) syncPopover.close();
                        if (entry && typeof entry.action === 'function') entry.action();
                    });
                    li.append(action);
                }
                if (item.href) {
                    // Calendar links are generated by the existing SMS client;
                    // never turn record content or an arbitrary URL into a link.
                    try {
                        const url = new URL(item.href);
                        if (url.origin === 'https://sms.twghlkss.edu.hk' && !url.username && !url.password) {
                            const link = document.createElement('a'); link.className = 'sync-warning-action';
                            link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
                            link.textContent = item.linkLabel || '開啟 SMS ↗';
                            link.dataset.warningKey = `${key}:${index}:link`;
                            li.append(link);
                        }
                    } catch (_error) { /* Invalid links never become clickable. */ }
                }
                list.append(li);
            }
            section.append(list); host.append(section);
        }
        panel.scrollTop = scrollTop;
        if (focusKey) {
            const replacement = [...host.querySelectorAll('[data-warning-key]')].find(node => node.dataset.warningKey === focusKey);
            if (replacement) replacement.focus({ preventScroll:true });
            else if (!panel.hidden) trigger.focus({ preventScroll:true });
        }
    }
    function openWarningPanel(focusTrigger = false) {
        if (syncPopover && typeof syncPopover.open === 'function') syncPopover.open();
        else if (focusTrigger || $('sync-info-anchor').classList.contains('is-fallback')) $('sync-info-button').focus({ preventScroll:true });
        if (focusTrigger) $('sync-info-button').focus({ preventScroll:true });
    }
    function announceActionWarning(label, text) {
        $('sync-warning-live').textContent = `${label}：${text} 請查看同步狀態的警告詳情。`;
        openWarningPanel(false);
    }
    function warningContext(item) {
        const clean = value => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
        const content = clean(item.content || item.title);
        const short = content.length > 100 ? `${content.slice(0, 100)}…` : content;
        return [clean(item.date || item.dateISO), clean(item.subject), short].filter(Boolean).join(' · ') || '未標示項目';
    }
    // The tutorial loads after this script and reports its own storage error
    // here; no account, record, or token is sent anywhere.
    globalThis.BetterSMSWarnings = {
        report(key, label, text, severity = 'warning') {
            setWarningGroup(key, label, [{ text, severity }]);
        },
        clear(key) { setWarningGroup(key, '', []); },
        open() { openWarningPanel(true); }
    };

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
        if (!['glass', 'slide', 'fade', 'off'].includes(value.motionStyle)) value.motionStyle = 'glass';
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
        stateSaveQueue = stateSaveQueue.catch(() => {}).then(() => storageSet({ savedState: copy })).then(() => {
            setWarningGroup('state-save', '設定', []);
        }).catch(error => {
            const text = `設定未能儲存：${error.message}`;
            setWarningGroup('state-save', '設定', [{ text, severity:'error' }]);
            announceActionWarning('設定', text);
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
        const saveKey = `${kind}:${keys.slice().sort().join('\u0000')}`;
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
        })).then(() => {
            failedCompletionSaves.delete(saveKey);
            setWarningGroup('completion-save', '完成勾選', [...failedCompletionSaves.values()]);
        }).catch(error => {
            const text = `完成狀態未能儲存：${error.message}；請重新核對勾選。`;
            failedCompletionSaves.set(saveKey, { context:warningContext(item), text, severity:'error' });
            setWarningGroup('completion-save', '完成勾選', [...failedCompletionSaves.values()]);
            announceActionWarning('完成勾選', text);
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
        if (!sourceConfigured) return [];
        return records.reduce((all, item) => {
            if (!DATE.matchesDateFilter(item, state.dateFilter, new Date(), state.customDate)) return all;
            const decision = SUBJECT.evaluate(item, state);
            if (decision.visible) all.push({ item, warning: decision.warning });
            return all;
        }, []);
    }

    function showWarningRecord(kind, originalIndex) {
        const tab = kind === 'homework' || state.viewMode === 'stacked' ? 'homework' : 'reminders';
        if (state.activeTab !== tab) chooseTab(tab);
        const list = $(kind === 'homework' ? 'hw-list' : 'reminder-list');
        const target = list.querySelector(`[data-warning-record-index="${originalIndex}"] .hw-checkbox`);
        if (!target) return;
        if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block:'center', inline:'nearest' });
        target.focus({ preventScroll:true });
    }

    function renderList(id, records, kind) {
        const container = $(id);
        const group = kind === 'homework' ? 'homework' : 'reminders';
        const groupLabel = kind === 'homework' ? '功課' : '提醒';
        const itemWarnings = [];
        container.replaceChildren();
        if (!records.length) {
            const empty = document.createElement('div');
            empty.className = 'empty';
            const label = kind === 'homework' ? '功課' : '提醒';
            if (!sourceConfigured) empty.textContent = '儲存同步方式後才會顯示資料。';
            else if (!cacheUsable) empty.textContent = '尚未成功載入資料。';
            else if (selectedCoverageMissing()) empty.textContent = '所選日期尚未載入。';
            else if (sourceEndDate) {
                // A range in the response is not proof the API returned every
                // record. Never present an unverified API empty as a green zero.
                empty.textContent = `API 已回傳資料中沒有找到符合條件的${label}。`;
            } else if (kind === 'reminders') {
                if (isFetching) empty.textContent = '正在同步，上次資料中沒有符合條件的提醒。';
                else if (lastSyncError) empty.textContent = '上次載入的資料中沒有符合條件的提醒。';
                else if (isSynced) {
                    empty.classList.add('reminder-empty-success');
                    // Original HTML success mark; never use for an API empty.
                    empty.innerHTML = '<svg class="empty-reminder-icon" viewBox="0 0 64 64" fill="none" aria-hidden="true"><circle cx="32" cy="32" r="27" fill="currentColor" opacity=".12"></circle><circle cx="32" cy="32" r="21" stroke="currentColor" stroke-width="2.5"></circle><path d="m22 32 7 7 14-15" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"></path></svg><span>目前沒有符合條件的提醒。</span>';
                } else empty.textContent = '目前快取中沒有符合條件的提醒。';
            } else empty.textContent = `沒有符合條件的${label}。`;
            container.appendChild(empty);
            setWarningGroup(group, groupLabel, []);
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
            card.dataset.warningRecordIndex = String(originalIndex);
            if (warning) itemWarnings.push({ context:warningContext(item), text:warning,
                action:() => showWarningRecord(kind, originalIndex) });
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
                updateAnalysisWarnings(); renderAnalysis();
            });
            container.appendChild(card);
        });
        setWarningGroup(group, groupLabel, itemWarnings);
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
        if (!sourceConfigured) { count = null; detail = '儲存同步方式後才會顯示資料'; }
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
        $('tab-homework-count').textContent = !sourceConfigured ? '--' : state.viewMode === 'stacked' ? `${hw.length}+${rem.length}` : String(hw.length);
        $('tab-reminders-count').textContent = sourceConfigured ? String(rem.length) : '--';
        $('homework-section-count').textContent = sourceConfigured ? `${hw.length} 項` : '--';
        $('reminders-section-count').textContent = sourceConfigured ? `${rem.length} 項` : '--';
        renderHeader(hw, rem);
        renderLayout();
        updateAnalysisWarnings(hw);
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

    function showWarningAnalysisItem(index) {
        if (state.activeTab !== 'analysis') chooseTab('analysis');
        const target = $('analysis-content').querySelector(`[data-analysis-warning-index="${index}"]`);
        if (!target) return;
        const day = target.closest('details.analysis-day');
        if (day) { day.open = true; day.dataset.uiOpen = 'true'; }
        if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block:'center', inline:'nearest' });
        target.focus({ preventScroll:true });
    }
    function analysisPending(hw = visibleRecords(homework)) {
        return hw.filter(({ item }) => !isCompleted(item, 'homework'))
            .map(({ item, warning }, index) => ({ ...item, analysisWarning:warning, __warningIndex:index }));
    }
    function updateAnalysisWarnings(hw) {
        if (!cacheUsable || !globalThis.BetterSMSAnalysis) {
            setWarningGroup('analysis', '時間分析', []); return;
        }
        const summary = globalThis.BetterSMSAnalysis.summarize(analysisPending(hw), new Date());
        const warnings = [];
        if (summary.unknownCount) {
            warnings.push({ text:`有 ${summary.unknownCount} 項時間未能辨識，未計入總時數；完成時間並非完整估算。` });
            summary.rows.filter(row => row.minutes === null).forEach(({ task }) => warnings.push({
                context:warningContext(task), text:'預計時間未能辨識，未計入估算。',
                action:() => showWarningAnalysisItem(task.__warningIndex)
            }));
        }
        setWarningGroup('analysis', '時間分析', warnings);
    }

    function renderAnalysis() {
        if (state.activeTab !== 'analysis' || !globalThis.BetterSMSAnalysisUI) return;
        // Exactly the same date and subject selection as the homework list;
        // reminders and completed homework never enter this calculation.
        const pending = analysisPending();
        const missing = selectedCoverageMissing();
        const syncMessage = missing
            ? (isFetching ? '正在載入所選日期；現有快取未涵蓋完整範圍。' : '現有快取未涵蓋所選日期，請重新整理。')
            : isFetching ? '正在同步，暫時使用上次成功資料。' :
                lastSyncError ? '同步未成功，以下使用上次成功資料。' :
                    sourceEndDate ? `API 只列出已回傳的 ${sourceStartDate} 至 ${sourceEndDate} 資料，完整性尚未核實。` : '';
        const firstDayWarning = cacheUsable && sourceEndDate && apiFirstDayUnverified
            ? ' API 首日資料可能不完整，請與 SMS 網頁核對。' : '';
        globalThis.BetterSMSAnalysisUI.render($('analysis-content'), pending, {
            dataAvailable: sourceConfigured && cacheUsable,
            dataIncomplete: sourceConfigured && Boolean(sourceEndDate || missing),
            filterLabel: $('date-filter-summary').textContent,
            syncMessage: syncMessage + firstDayWarning,
            centralWarnings: true,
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
        if (state.lowPerformance || state.motionStyle === 'off' || reduced) {
            // An intentional pause is not a browser playback failure.
            setWarningGroup('motion', '設定・動態預覽', []);
        }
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
        const unsupported = !state.lowPerformance && !result.played && !['off', 'reduced'].includes(result.reason);
        $('motion-status').textContent = state.lowPerformance ? '低性能模式已開啟：動態暫停，玻璃外觀及原有設定保留。' :
            result.played ? `預覽：${labels[state.motionStyle]}。` :
            result.reason === 'off' ? '已關閉分頁、選單及新增介面動態。' :
            result.reason === 'reduced' ? '系統已設定減少動態效果。' : '預覽未播放。';
        setWarningGroup('motion', '設定・動態預覽', unsupported ? [{ text:'這個瀏覽器未能播放預覽。' }] : []);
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
        renderLoading();
        if (!sourceConfigured) {
            badge.className = 'sync-badge pending'; badge.textContent = '等待選擇同步方式';
            $('sync-info-button').dataset.status = 'pending';
            $('last-updated').textContent = '最後更新：尚未同步';
            $('source-date').textContent = '儲存選擇後才會載入資料';
            $('sync-detail-status').textContent = '尚未選擇同步方式。';
            $('refresh').disabled = true;
            setWarningGroup('sync', '同步及資料來源', []);
            return;
        }
        // Error diagnostics describe the most recent attempt, not necessarily
        // the cache on screen. Infer the latter from the stored API range.
        const cachedSource = sourceEndDate ? 'API' : 'SMS 網頁';
        const source = diagnostics && diagnostics.status === 'synced' ?
            (diagnostics.source === 'api' ? 'API' : 'SMS 網頁') : cachedSource;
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
        // A retry does not make the previous error or fallback disappear
        // until the replacement succeeds; the old data is still on screen.
        const syncFailure = lastSyncError ? `${isFetching ? '上次同步未成功：' : ''}${lastSyncError}${cacheUsable ? ' 目前顯示上次成功資料。' : ''}` : '';
        const fallback = !lastSyncError && diagnostics && diagnostics.status === 'synced' && diagnostics.fallback
            ? `${diagnostics.fallbackReason || '優先來源未能使用。'} 已改用 ${source}。` : '';
        const coverage = cacheUsable && selectedCoverageMissing() ? '目前資料未涵蓋完整所選日期。' : '';
        // The first-day and general API caveats stay with the cache, including
        // while updating, after both sources fail, and when reopening.
        const apiCaveat = cacheUsable && sourceEndDate ? (apiFirstDayUnverified
            ? 'API 首日資料可能不完整，未列出不代表沒有；請與 SMS 網頁核對。其他日期的 API 完整性尚未核實。'
            : 'API 資料完整性尚未核實，未列出不代表沒有；請與 SMS 網頁核對。') : '';
        const bridgeNotice = cacheUsable ? (cachedSafetyNotice ||
            (sourceEndDate ? 'API 及網頁帳號是否屬同一班別未能自動確認，請自行核對。' : '')) : '';
        const warnings = [
            syncFailure && { text:syncFailure, severity:'error' },
            fallback && { text:fallback }, coverage && { text:coverage },
            apiCaveat && { text:apiCaveat }, bridgeNotice && { text:bridgeNotice }
        ].filter(Boolean);
        $('sync-detail-status').textContent = isFetching ? `正在同步資料。${cacheUsable ? `目前顯示上次成功的 ${cachedSource} 資料。` : ''}` :
            lastSyncError ? `同步未成功。${cacheUsable ? `目前顯示上次成功的 ${cachedSource} 資料。` : ''}` :
                isSynced && cacheUsable ? `已使用 ${source} 同步。` : '尚未成功同步。';
        setWarningGroup('sync', '同步及資料來源', warnings);
    }

    function renderDeveloper() {
        $('dev-mode-toggle').checked = developerMode;
        $('dev-mode-state').textContent = developerMode ? '已啟用' : '關閉';
        $('dev-panel').hidden = !developerMode;
        $('dev-diagnostics').textContent = diagnostics ? JSON.stringify(diagnostics, null, 2) : '尚未收到同步診斷資料。';
    }

    // A compact, non-security fingerprint prevents a warning saved by this
    // version from attaching to a different cache after an older version runs.
    // It is kept in local extension storage beside the already-cached records.
    function cacheFingerprint(hw, rem, from, to) {
        // Chrome storage may reorder object properties on serialization. Sort
        // recursively so the same logical cache has the same fingerprint
        // before saving, after storage.onChanged and after reopening.
        const text = JSON.stringify([hw, rem, from, to], (_key, value) => {
            if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
            const sorted = Object.create(null);
            for (const key of Object.keys(value).sort()) sorted[key] = value[key];
            return sorted;
        });
        let first = 0x811c9dc5, second = 0x9e3779b9;
        for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i);
            first = Math.imul(first ^ code, 0x01000193);
            second = Math.imul(second ^ code, 0x85ebca6b);
        }
        return `${text.length}:${first >>> 0}:${second >>> 0}`;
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
            cacheSchemaVersion = values.recordsSchemaVersion;
            apiFirstDayUnverified = cacheSchemaVersion === API_FIRST_DAY_SCHEMA_VERSION;
            cacheUsable = cacheSchemaVersion === SCHEMA_VERSION || cacheSchemaVersion === API_SCHEMA_VERSION || apiFirstDayUnverified;
        }
        if (cacheUsable) {
            if (Array.isArray(values.homeworkList)) homework = values.homeworkList;
            if (Array.isArray(values.reminderList)) reminders = values.reminderList;
            if (Object.prototype.hasOwnProperty.call(values, 'sourceStartDate')) sourceStartDate = values.sourceStartDate || '';
            if (Object.prototype.hasOwnProperty.call(values, 'sourceEndDate119')) sourceEndDate = values.sourceEndDate119 || '';
            if (Object.prototype.hasOwnProperty.call(values, 'lastUpdated')) lastUpdated = values.lastUpdated || '';
            if (Object.prototype.hasOwnProperty.call(values, 'lastUpdatedISO')) lastUpdatedISO = values.lastUpdatedISO || '';
            if (Object.prototype.hasOwnProperty.call(values, 'isSynced')) isSynced = values.isSynced;
            if (Object.prototype.hasOwnProperty.call(values, 'lastSyncError')) lastSyncError = values.lastSyncError || '';
            if (Object.prototype.hasOwnProperty.call(values, 'syncDiagnostics')) diagnostics = values.syncDiagnostics || null;
            if (Object.prototype.hasOwnProperty.call(values, 'betterSmsCacheSafetyNotice1192')) {
                cacheSafetyMetadata = values.betterSmsCacheSafetyNotice1192 || null;
            }
            // A downgrade may replace the cache without knowing our extra key.
            // Only attach the notice when both its schema and timestamp match.
            const noticeMatchesCache = cacheSafetyMetadata && lastUpdatedISO &&
                cacheSafetyMetadata.updatedAt === lastUpdatedISO && cacheSafetyMetadata.schema === cacheSchemaVersion &&
                cacheSafetyMetadata.fingerprint === cacheFingerprint(homework, reminders, sourceStartDate, sourceEndDate) &&
                typeof cacheSafetyMetadata.notice === 'string';
            const syncedNotice = diagnostics && diagnostics.status === 'synced' &&
                (!lastUpdatedISO || diagnostics.attemptedAt === lastUpdatedISO) && typeof diagnostics.notice === 'string';
            cachedSafetyNotice = syncedNotice ? diagnostics.notice : noticeMatchesCache ? cacheSafetyMetadata.notice : '';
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
        // This guard also covers refresh, date changes and retry callbacks:
        // none can implicitly start the old HTML flow during onboarding.
        if (!sourceConfigured || !initialStorageReady) return;
        const number = ++requestNumber;
        if (requestController) requestController.abort();
        requestController = new AbortController();
        const controller = requestController;
        const from = requestedFromDate();
        const range = DATE.getFilterRange(state.dateFilter, new Date(), state.customDate);
        const through = range && range.end ? DATE.toDateKey(range.end) : '';
        requestFromDate = from;
        isFetching = true; renderStatus(); renderRecords();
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
                isSynced: true, lastSyncError: '', syncDiagnostics,
                betterSmsCacheSafetyNotice1192: {
                    updatedAt: now.toISOString(),
                    schema: result.source === 'api' ? (data.unverifiedFirstDay ? API_FIRST_DAY_SCHEMA_VERSION : API_SCHEMA_VERSION) : SCHEMA_VERSION,
                    fingerprint: cacheFingerprint(data.homeworkList, data.reminderList, data.sourceStartDate, data.sourceEndDate || ''),
                    notice: result.notice || ''
                }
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
            status.textContent = mode === 'local' ? '已儲存。' :
                mode === 'session' ? '本次已設定；重新開啟 Chrome 後需重新儲存。' : '尚未設定。';
            setWarningGroup('token-status', '設定・權杖', []);
        } catch (_error) {
            status.classList.remove('is-error'); status.textContent = '權杖狀態：—';
            setWarningGroup('token-status', '設定・權杖', [{ text:'未能讀取權杖狀態；請檢查瀏覽器儲存權限。', severity:'error' }]);
        }
    }
    function activatePreference(value) {
        const firstSelection = !sourceConfigured;
        syncPreference = value;
        sourceConfigured = true;
        $('sync-preference').value = value;
        if (subjectPicker) subjectPicker.refresh('sync-preference');
        reconcileOnboarding();
        renderRecords(); renderStatus();
        if (calendarUI && calendarUI.sourceChanged) {
            calendarUI.sourceChanged();
            if (firstSelection && state.activeTab === 'calendar') calendarUI.open();
        }
        if (firstSelection) {
            expandForCurrentFilter();
            if ($('tutorial-layer').hidden) $(`tab-${state.activeTab}`).focus({ preventScroll:true });
        }
        void syncRecords();
    }
    async function adoptExternalPreference() {
        if (!initialStorageReady || sourceConfigured || preferenceWriteInProgress) return;
        const revision = preferenceRevision;
        try {
            const values = await storageGet(['betterSmsSyncPreference119']);
            if (revision !== preferenceRevision) { void adoptExternalPreference(); return; }
            const value = values.betterSmsSyncPreference119;
            if (!sourceConfigured && !preferenceWriteInProgress && ['api', 'html'].includes(value)) activatePreference(value);
        } catch (_error) { /* Initial screen remains gated; the user can retry. */ }
    }
    function setSyncPreference(value) {
        const pending = preferenceSaveQueue.catch(() => {}).then(async () => {
            if (!['api', 'html'].includes(value)) throw new Error('請先選擇同步方式。');
            preferenceWriteInProgress = true;
            try { await storageSet({ betterSmsSyncPreference119: value }); }
            finally { preferenceWriteInProgress = false; }
            setWarningGroup('preference', '設定・同步方式', []);
            activatePreference(value);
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
        document.addEventListener('bettersms:tutorial-state', reconcileOnboarding);
        $('sync-setup').addEventListener('keydown', event => trapTab(event, $('sync-setup')));
        $('startup-retry').addEventListener('click', () => location.reload());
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
                if (input.value.trim()) { suspendCredentialRequests(); await vault.save(input.value, true); input.value = ''; }
                await setSyncPreference(selected.value);
                setupStatus.textContent = '';
                $('setup-api-token').removeAttribute('aria-invalid');
                setWarningGroup('setup', '首次同步設定', []);
                await refreshTokenStatus();
            } catch (error) {
                const text = (error && error.message) || '未能儲存設定，請重試。';
                // The warning center is behind this mandatory dialog, so keep
                // the failure visible here as well without unlocking records.
                setupStatus.classList.add('is-error'); setupStatus.textContent = text;
                if ($('setup-api-token').value.trim()) $('setup-api-token').setAttribute('aria-invalid', 'true');
                setWarningGroup('setup', '首次同步設定', [{ text, severity:'error', actionLabel:'前往設定',
                    action:() => { $('setup-token-details').open = true; $('setup-api-token').focus({ preventScroll:true }); } }]);
                announceActionWarning('首次同步設定', text);
            } finally { button.disabled = false; }
        });
        $('sync-preference').addEventListener('change', async event => {
            const value = event.target.value;
            try { await setSyncPreference(value); }
            catch (_error) {
                event.target.value = syncPreference;
                if (subjectPicker) subjectPicker.refresh('sync-preference');
                const text = '未能儲存同步方式，請重試。';
                setWarningGroup('preference', '設定・同步方式', [{ text, severity:'error', actionLabel:'前往設定',
                    action:() => focusWarningSetting('sync-preference') }]);
                announceActionWarning('設定・同步方式', text);
            }
        });
        $('save-api-token').addEventListener('click', async () => {
            const input = $('settings-api-token'), status = $('api-token-status');
            try {
                suspendCredentialRequests();
                await vault.save(input.value, true); input.value = '';
                input.removeAttribute('aria-invalid'); setWarningGroup('token-action', '設定・權杖', []);
                await refreshTokenStatus();
                if (calendarUI && calendarUI.sourceChanged) calendarUI.sourceChanged();
                void syncRecords();
            } catch (error) {
                const text = (error && error.message) || '未能儲存權杖，請重試。';
                input.setAttribute('aria-invalid', 'true'); status.classList.remove('is-error'); status.textContent = '權杖未更新。';
                setWarningGroup('token-action', '設定・權杖', [{ text, severity:'error', actionLabel:'前往設定',
                    action:() => focusWarningSetting('settings-api-token', 'settings-token-details') }]);
                announceActionWarning('設定・權杖', text);
            }
        });
        $('delete-api-token').addEventListener('click', async () => {
            const status = $('api-token-status');
            try {
                suspendCredentialRequests();
                await vault.clear(); $('settings-api-token').value = ''; $('setup-api-token').value = '';
                $('settings-api-token').removeAttribute('aria-invalid'); setWarningGroup('token-action', '設定・權杖', []);
                await refreshTokenStatus();
                if (calendarUI && calendarUI.sourceChanged) calendarUI.sourceChanged();
                void syncRecords();
            } catch (_error) {
                const text = '未能完全刪除權杖，請重試。';
                status.classList.remove('is-error'); status.textContent = '權杖狀態：—';
                setWarningGroup('token-action', '設定・權杖', [{ text, severity:'error', actionLabel:'前往設定',
                    action:() => focusWarningSetting('delete-api-token', 'settings-token-details') }]);
                announceActionWarning('設定・權杖', text);
            }
        });
    }

    function focusWarningSetting(targetId, detailsId) {
        if ($('settings-panel').hidden) $('settings-button').click();
        if (detailsId && $(detailsId)) $(detailsId).open = true;
        const native = $(targetId);
        const target = native && native.hidden && $(`${targetId}-glass-trigger`) || native;
        if (target) { if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block:'center' }); target.focus({ preventScroll:true }); }
    }
    function focusWarningDate(inputId) {
        const isAnalysis = inputId === 'analysis-custom-date';
        if (isAnalysis && state.activeTab !== 'analysis') chooseTab('analysis');
        const disclosure = $(isAnalysis ? 'analysis-date-accordion' : 'date-accordion');
        if (disclosure && !disclosure.open) disclosure.querySelector('summary').click();
        if (datePicker) datePicker.focus($(inputId)); else $(inputId).focus({ preventScroll:true });
    }
    function clearCustomDateWarning() {
        setWarningGroup('validation-custom', '日期篩選', []);
        $('custom-date').removeAttribute('aria-invalid'); $('analysis-custom-date').removeAttribute('aria-invalid');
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
        if (calendarUI) { if (name === 'calendar' && sourceConfigured && initialStorageReady) calendarUI.open(); else calendarUI.close(); }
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
            state.dateFilter = button.dataset.dateFilter; clearCustomDateWarning();
            saveState(); renderControls(); renderRecords(); animateResults(); renderStatus(); maybeFetchEarlier();
        }));
        function applyCustomDate(inputId) {
            const selected = $(inputId).value;
            if (!DATE.fromDateKey(selected)) {
                const text = '請先選擇有效的指定日期。';
                $(inputId).setAttribute('aria-invalid', 'true');
                setWarningGroup('validation-custom', '日期篩選', [{ text, severity:'error', actionLabel:'前往日期',
                    action:() => focusWarningDate(inputId) }]);
                if (datePicker) datePicker.focus($(inputId)); else $(inputId).focus();
                announceActionWarning('日期篩選', text);
                return;
            }
            state.customDate = selected; state.dateFilter = 'CUSTOM'; clearCustomDateWarning();
            saveState(); renderControls(); renderRecords(); animateResults(); renderStatus(); maybeFetchEarlier();
        }
        $('apply-custom-date').addEventListener('click', () => applyCustomDate('custom-date'));
        $('analysis-apply-custom-date').addEventListener('click', () => applyCustomDate('analysis-custom-date'));
        $('refresh').addEventListener('click', () => { void syncRecords(); });
        $('dev-refresh').addEventListener('click', () => { $('dev-message').textContent = '正在重新抓取…'; void syncRecords(); });
        $('dev-mode-toggle').addEventListener('change', event => {
            developerMode = event.target.checked; renderDeveloper();
            void storageSet({ developerMode }).then(() => setWarningGroup('developer', '開發者', [])).catch(error => {
                const text = `開發者模式儲存失敗：${error.message}`;
                $('dev-message').textContent = ''; setWarningGroup('developer', '開發者', [{ text, severity:'error' }]);
                announceActionWarning('開發者', text);
            });
        });
        $('dev-copy').addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(JSON.stringify(diagnostics || { status: 'unknown' }, null, 2));
                $('dev-message').textContent = '診斷資料已複製（不含功課或提醒內容）。';
                setWarningGroup('developer', '開發者', []);
            } catch (_error) {
                const text = '複製失敗，請手動選取診斷資料。'; $('dev-message').textContent = '';
                setWarningGroup('developer', '開發者', [{ text, severity:'error' }]); announceActionWarning('開發者', text);
            }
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
        let settingsSequence = 0, settingsInertState = [];
        const isSettingsOpen = () => $('settings-button').getAttribute('aria-expanded') === 'true';
        const setSettingsBackgroundInert = open => {
            if (open && !settingsInertState.length) {
                settingsInertState = Array.from(document.body.children)
                    .filter(element => element !== $('settings-panel') && element.tagName !== 'SCRIPT' &&
                        !['better-sms-date-picker', 'better-sms-subject-picker'].includes(element.id))
                    .map(element => ({ element, inert:element.hasAttribute('inert') }));
                settingsInertState.forEach(({ element }) => element.setAttribute('inert', ''));
            } else if (!open) {
                settingsInertState.forEach(({ element, inert }) => { if (!inert) element.removeAttribute('inert'); });
                settingsInertState = [];
            }
        };
        const showSettings = (open, restoreFocus = true, immediate = false) => {
            const panel = $('settings-panel'), trigger = $('settings-button'), stamp = ++settingsSequence;
            const motion = globalThis.BetterSMSMotion, rect = trigger.getBoundingClientRect();
            const width = window.innerWidth, height = window.innerHeight;
            const x = Math.max(0, Math.min(width, rect.left + rect.width / 2));
            const y = Math.max(0, Math.min(height, rect.top + rect.height / 2));
            const radius = Math.ceil(Math.hypot(Math.max(x, width - x), Math.max(y, height - y))) + 4;
            const small = `circle(0px at ${x}px ${y}px)`, large = `circle(${radius}px at ${x}px ${y}px)`;
            trigger.setAttribute('aria-expanded', String(open));
            if (open) {
                if (datePicker && datePicker.isOpen()) datePicker.close(false);
                if (subjectPicker && subjectPicker.isOpen()) subjectPicker.close(false, true);
                panel.hidden = false; panel.removeAttribute('inert'); panel.removeAttribute('aria-hidden');
                delete panel.dataset.closing;
                setSettingsBackgroundInert(true);
                if (motion) motion.playUI(panel, { id:'settings', frames:[
                    { opacity:.35, clipPath:small }, { opacity:1, clipPath:large }
                ] });
                $('settings-close').focus(); return;
            }
            if (datePicker && datePicker.isOpen()) datePicker.close(false);
            if (subjectPicker && subjectPicker.isOpen()) subjectPicker.close(false, true);
            setSettingsBackgroundInert(false);
            if (panel.hidden) return;
            panel.setAttribute('inert', ''); panel.setAttribute('aria-hidden', 'true'); panel.dataset.closing = 'true';
            const finish = () => {
                if (stamp !== settingsSequence || isSettingsOpen()) return;
                panel.hidden = true; panel.removeAttribute('inert'); panel.removeAttribute('aria-hidden'); delete panel.dataset.closing;
            };
            if (immediate && motion) motion.cancel(panel, 'better-sms-ui-settings');
            const result = !immediate && motion && motion.playUI(panel, { id:'settings', fill:'both', frames:[
                { opacity:1, clipPath:large }, { opacity:.35, clipPath:small }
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
        $('settings-view-warnings').addEventListener('click', () => { showSettings(false, false); openWarningPanel(true); });
        document.addEventListener('bettersms:close-settings', () => { if (isSettingsOpen()) showSettings(false, false, true); });
        document.addEventListener('keydown', event => {
            if (!isSettingsOpen()) return;
            if (event.key === 'Escape') { event.preventDefault(); showSettings(false); }
            else if (!(datePicker && datePicker.isOpen()) && !(subjectPicker && subjectPicker.isOpen())) trapTab(event, $('settings-panel'));
        });
        document.addEventListener('click', event => {
            if (isSettingsOpen() && !$('settings-panel').contains(event.target) && !$('settings-button').contains(event.target) &&
                !$('sync-info-anchor').contains(event.target) &&
                !(datePicker && datePicker.contains(event.target)) &&
                !(subjectPicker && subjectPicker.contains(event.target))) showSettings(false, false);
        });
        $('apply-from-date').addEventListener('click', () => {
            const date = $('fetch-from-date').value;
            if (!DATE.fromDateKey(date)) {
                const text = '請先選擇有效的載入起始日期。';
                $('fetch-from-date').setAttribute('aria-invalid', 'true');
                setWarningGroup('validation-from', '設定・載入日期', [{ text, severity:'error', actionLabel:'前往設定',
                    action:() => focusWarningSetting('fetch-from-date') }]);
                if (datePicker) datePicker.focus($('fetch-from-date')); else $('fetch-from-date').focus();
                announceActionWarning('設定・載入日期', text);
                return;
            }
            state.fromDate = date; expandForCurrentFilter(); saveState();
            $('fetch-from-date').removeAttribute('aria-invalid'); setWarningGroup('validation-from', '設定・載入日期', []);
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
            syncPopover = globalThis.BetterSMSCompactPopover.attach($('sync-info-anchor'), $('sync-info-button'), $('sync-details')); 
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
                fetchSelectedCalendar: (kind, month, signal) => {
                    if (!sourceConfigured || !initialStorageReady) return Promise.reject(new Error('請先選擇同步方式。'));
                    return syncService.calendar(kind, month, signal);
                },
                onLoading: value => { calendarLoading = value; renderLoading(); },
                onControlsChanged: () => { if (datePicker) datePicker.refresh($('calendar-month')); renderHeader(); },
                onWarnings: result => setWarningGroup('calendar', `月曆・${result.kind === 'quiz' ? '小測' : '留堂'}（${result.month}）`, result.items),
                openCalendar: () => { if (state.activeTab !== 'calendar') chooseTab('calendar'); },
                openWarnings: () => openWarningPanel(true) });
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
            if (changes.betterSmsSyncPreference119) {
                preferenceRevision += 1;
                // Read again rather than trusting a possibly delayed event from
                // a different popup. Locally queued writes activate themselves.
                if (initialStorageReady && !sourceConfigured && !preferenceWriteInProgress) void adoptExternalPreference();
            }
            if ((changes.completedHomeworkMap || changes.betterSmsCompletionDecisions119) && !pendingCompletionChanges) {
                // Read the latest state rather than an older queued change event.
                void reloadCompletion();
            }
            const values = {};
            // Preferences are written by this popup itself. Reapplying an
            // older queued write could revert a newer user choice.
            for (const key of ['homeworkList', 'reminderList', 'recordsSchemaVersion', 'sourceStartDate', 'sourceEndDate119', 'lastUpdated', 'lastUpdatedISO', 'isSynced', 'lastSyncError', 'syncDiagnostics', 'betterSmsCacheSafetyNotice1192', 'developerMode', 'betterSmsHtmlReference119', 'betterSmsApiReference119']) {
                if (changes[key]) values[key] = changes[key].newValue;
            }
            if (Object.keys(values).length) applyStored(values);
        });
        try {
            const readRevision = preferenceRevision;
            const values = await storageGet(['savedState', 'homeworkList', 'reminderList', 'recordsSchemaVersion', 'completedHomeworkMap',
                'betterSmsCompletionDecisions119', 'betterSmsHtmlReference119', 'betterSmsApiReference119', 'betterSmsSyncPreference119',
                'sourceStartDate', 'sourceEndDate119', 'lastUpdated', 'lastUpdatedISO', 'isSynced', 'lastSyncError', 'syncDiagnostics', 'betterSmsCacheSafetyNotice1192', 'developerMode']);
            if (readRevision !== preferenceRevision) {
                const latest = await storageGet(['betterSmsSyncPreference119']);
                values.betterSmsSyncPreference119 = latest.betterSmsSyncPreference119;
            }
            const selected = values.betterSmsSyncPreference119;
            sourceConfigured = selected === 'api' || selected === 'html';
            syncPreference = sourceConfigured ? selected : 'html';
            applyStored(values, true);
            // The existing schema-2 cache was populated by HTML before 1.19.
            // Keep a separate reference before an API sync replaces the view.
            if (!htmlReference && values.recordsSchemaVersion === SCHEMA_VERSION && cacheUsable && Array.isArray(values.homeworkList) && Array.isArray(values.reminderList) &&
                DATE.fromDateKey(values.sourceStartDate) && !(values.syncDiagnostics && values.syncDiagnostics.source === 'api') && !values.sourceEndDate119) {
                htmlReference = { from: values.sourceStartDate, homework: values.homeworkList, reminders: values.reminderList };
            }
            $('sync-preference').value = syncPreference;
            if (subjectPicker) subjectPicker.refresh('sync-preference');
            initialStorageReady = true;
            reconcileOnboarding();
            void refreshTokenStatus();
            // Persist legacy-field migration without altering groups or completion ticks.
            if (values.savedState && (Object.prototype.hasOwnProperty.call(values.savedState, 'modules') ||
                Object.prototype.hasOwnProperty.call(values.savedState, 'student'))) saveState();
            updateAnalysisTimer();
            if (sourceConfigured) {
                if (calendarUI && state.activeTab === 'calendar') calendarUI.open();
                expandForCurrentFilter();
                void syncRecords();
            } else {
                // Another popup may have selected a source while this one was
                // reading storage; adopt only its latest actually saved value.
                void adoptExternalPreference();
            }
        } catch (error) {
            lastSyncError = `無法讀取擴充功能儲存資料：${error.message}`;
            $('startup-status').textContent = '無法讀取插件儲存資料；請重新載入。原有資料不會因此刪除。';
            $('startup-retry').hidden = false;
            renderStatus(); renderRecords();
        }
    });
})();
