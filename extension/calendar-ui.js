/* The calendar page is lazy-loaded and never changes the homework cache. */
(function attachBetterSMSCalendarUI(root) {
    'use strict';
    const Parser = root.BetterSMSCalendarParser;
    const Subject = root.BetterSMSSubjectFilter;
    const Client = root.BetterSMSCalendarClient;
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    const $ = id => document.getElementById(id);
    const element = (name, className, value) => {
        const node = document.createElement(name);
        if (className) node.className = className;
        if (value != null) node.textContent = value;
        return node;
    };
    function currentMonth() {
        const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }
    function moveMonth(month, offset) {
        const [year, part] = month.split('-').map(Number);
        const d = new Date(Date.UTC(year, part - 1 + offset, 1));
        const result = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        return Parser.validMonth(result) ? result : month;
    }
    function gridDates(month) {
        const [year, part] = month.split('-').map(Number);
        const first = new Date(Date.UTC(year, part - 1, 1));
        const offset = first.getUTCDay();
        const count = Math.ceil((offset + Parser.daysInMonth(month)) / 7) * 7;
        first.setUTCDate(first.getUTCDate() - offset);
        return Array.from({ length: count }, (_, i) => {
            const day = new Date(first); day.setUTCDate(first.getUTCDate() + i);
            return `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, '0')}-${String(day.getUTCDate()).padStart(2, '0')}`;
        });
    }
    function quizDecision(event, profile) {
        const selected = profile || {};
        if (event && event.apiSource) {
            // Only the subject is used for the existing elective selection.
            // Neither a title, free-text note, teacher nor quiz_group is a
            // verified Math/group selector, so never hide on that basis.
            const math = /\b(?:MATH|MATHS|MATHEMATICS|M\s*[12])\b|數學|数学/i.test(event.subject || '');
            const otherModule = /^(?:OTHER|其他)$/i.test(String(event.subject || '').trim()) &&
                /^\s*[*\[(（-]*\s*(?:M\s*[12]|MODULE\s*[12])\b/i.test(String(event.title || ''));
            const result = math || otherModule ? { visible: true, warning: '' } :
                Subject.evaluate({ subject: event.subject, content: '', teacher: '' }, selected);
            const warning = [result.warning, 'API 測驗類型、組別與老師欄位尚未核實，請核對 SMS'].filter(Boolean).join('；');
            return { visible: result.visible, warning };
        }
        if (Subject.isCommonSubject(event.subject)) return { visible: true, warning: '' };
        const isMath = /\b(?:MATH|MATHS|MATHEMATICS|M\s*[12])\b|數學|数学/i.test(event.subject);
        const blocks = Subject.electiveBlocks(event.category || '');
        const subjectCode = Subject.electiveSubject(event.subject);
        // SMS labels these as "Quiz · X1/X2/X3". That explicit class field is
        // authoritative for quizzes; "Added by" is not necessarily the teacher.
        if (blocks.length && subjectCode && !isMath) {
            if (blocks.some(block => !Object.prototype.hasOwnProperty.call(Subject.ELECTIVES[block], subjectCode))) {
                return { visible: true, warning: '小測的科目與 X 組未能對照，請核對 SMS' };
            }
            const author = String(event.author || '').toUpperCase();
            const creatorCodes = new Set(author.match(/\b[A-Z]{2,5}\b/g) || []);
            const creatorBlocks = Object.keys(Subject.ELECTIVES).filter(b =>
                Subject.ELECTIVES[b][subjectCode] && creatorCodes.has(Subject.ELECTIVES[b][subjectCode]));
            const conflict = creatorBlocks.length > 0 && !creatorBlocks.some(b => blocks.includes(b));
            const possible = conflict ? [...new Set([...blocks, ...creatorBlocks])] : blocks;
            const visible = possible.some(b => !selected[b] || selected[b] === 'ALL' || selected[b] === subjectCode);
            // "Added by" is a creator, not guaranteed to be the lesson teacher.
            // If their code conflicts with the X label, keep either possible
            // class visible and warn; do not silently hide a class's quiz.
            const warning = conflict ? `小測 ${blocks.map(b => b.toUpperCase()).join('／')} 標記與新增者代號對應的組別不一致；新增者未必是授課老師，請核對 SMS` : '';
            return { visible, warning };
        }
        // Unknown information stays visible. Math group/module markers in the
        // actual title and notes still use the existing group rules.
        const otherModule = /^(?:OTHER|其他)$/i.test(String(event.subject || '').trim()) &&
            /^\s*[*\[(（-]*\s*(?:M\s*[12]|MODULE\s*[12])\b/i.test(String(event.title || ''));
        const content = isMath || otherModule ? `${event.title || ''} ${event.notes || ''} ${event.category || ''}` : (event.category || '');
        return Subject.evaluate({ subject: event.subject, content, teacher: '' }, selected);
    }
    function create(options) {
        let kind = 'detention';
        let month = currentMonth();
        let active = false;
        let loading = false;
        let request = 0;
        let controller = null;
        let pendingMotion = null;
        let dialogSequence = 0;
        let noticePopover = null;
        const centralized = typeof options.onWarnings === 'function';
        let dataWarnings = [], statusWarning = null;
        function setLoading(value) {
            const next = Boolean(value);
            if (loading === next) return;
            loading = next;
            if (typeof options.onLoading === 'function') options.onLoading(next);
        }
        const cache = new Map(), statusErrors = new Map();
        const profile = () => options.getProfile ? options.getProfile() : {};
        const cacheKey = () => `${kind}:${month}`;
        const resultForCurrent = () => cache.get(cacheKey());
        // Match the visible calendar and never present missing or inconsistent
        // detention data as zero. No additional network requests are made.
        function headerSummary() {
            const data = resultForCurrent();
            let count = null;
            if (data && data.kind === kind && data.month === month) {
                if (kind === 'quiz' && Array.isArray(data.events)) {
                    count = data.events.filter(event => quizDecision(event, profile()).visible).length;
                } else if (kind === 'detention' && data.incomplete === false && Number.isInteger(data.parsedTotal) && data.parsedTotal >= 0) {
                    count = data.parsedTotal;
                }
            }
            return { kind, month, count, sourceKind: data && data.sourceKind || '' };
        }
        function publishWarnings() {
            if (centralized) options.onWarnings({ kind, month, items:[statusWarning, ...dataWarnings].filter(Boolean) });
        }
        function status(message, isError = false, isFallback = false, keepPreviousError = false) {
            const n = $('calendar-status');
            if (!centralized) { n.textContent = message; n.classList.toggle('is-error', isError); return; }
            n.classList.remove('is-error');
            const previous = keepPreviousError && statusErrors.get(cacheKey());
            const oldData = keepPreviousError && resultForCurrent();
            // While a retry shows cached data, keep its fallback notice until
            // the new source succeeds rather than making the caveat vanish.
            const previousFallback = oldData && oldData.syncFallback119 && oldData.syncStatus119;
            statusWarning = previous ? { text:previous, severity:'error' } :
                previousFallback ? { text:previousFallback, severity:'warning' } :
                isError || isFallback ? { text:message, severity:isError ? 'error' : 'warning' } : null;
            n.textContent = isError ? (resultForCurrent() ? '目前顯示已載入的月曆。' : '目前沒有載入的月曆。') :
                isFallback ? `已載入（備援：${message.includes('已改用 API') ? 'API' : 'SMS 網頁'}）。` : message;
            publishWarnings();
        }
        function setControls() {
            for (const name of ['detention', 'quiz']) {
                const b = $(`calendar-${name}`); b.setAttribute('aria-pressed', String(name === kind));
            }
            $('calendar-month').value = month;
            const choices = $('calendar-detention').parentElement;
            choices.dataset.mode = kind; choices.dataset.motionReady = 'true';
            $('calendar-refresh').disabled = loading;
            if (typeof options.onControlsChanged === 'function') options.onControlsChanged();
        }
        function openDetails(title, lines, hasWarning = false) {
            const dialog = $('calendar-dialog');
            $('calendar-dialog-title').textContent = title;
            const body = $('calendar-dialog-body'); body.replaceChildren();
            for (const line of lines.filter(Boolean)) body.append(element('p', '', line));
            // A modal dialog makes the header temporarily inert. Offer a short
            // way back to the central warnings without repeating their text.
            if (hasWarning && centralized && typeof options.openWarnings === 'function') {
                const link = element('button', 'sync-warning-action', '查看狀態列提示'); link.type = 'button';
                link.addEventListener('click', () => { dialog.close(); options.openWarnings(); }); body.append(link);
            }
            dialogSequence += 1;
            delete dialog.dataset.closing;
            if (!dialog.open) dialog.showModal();
            const motion = root.BetterSMSMotion;
            if (motion) motion.playUI(dialog, { id:'calendar-dialog', factor:.8, frames:[
                { opacity:0, transform:'translateY(6px) scale(.985)' }, { opacity:1, transform:'translateY(0) scale(1)' }
            ] });
        }
        function closeDetails() {
            const dialog = $('calendar-dialog'); if (!dialog.open) return;
            const sequence = ++dialogSequence; dialog.dataset.closing = 'true';
            const finish = () => { if (sequence !== dialogSequence) return; delete dialog.dataset.closing; if (dialog.open) dialog.close(); };
            const motion = root.BetterSMSMotion;
            const result = motion && motion.playUI(dialog, { id:'calendar-dialog', factor:.8, fill:'both', frames:[
                { opacity:1, transform:'translateY(0) scale(1)' }, { opacity:0, transform:'translateY(5px) scale(.99)' }
            ] });
            if (result && result.played && result.animation && typeof result.animation.addEventListener === 'function') {
                let done = false; const complete = () => { if (!done) { done = true; finish(); } };
                result.animation.addEventListener('finish', complete, { once:true });
                result.animation.addEventListener('cancel', complete, { once:true });
            } else finish();
        }
        function eventButton(event, warning, isDetailLink = false) {
            const button = element('button', isDetailLink ? 'calendar-detail-link' : 'calendar-event-button',
                isDetailLink ? '查看詳情' : `${event.subject} · ${event.title}`);
            button.type = 'button';
            button.title = `${event.subject} · ${event.title}`;
            if (isDetailLink) button.setAttribute('aria-label', `查看 ${event.date} ${event.subject} ${event.title} 的詳情`);
            button.addEventListener('click', () => openDetails('小測詳情', [
                event.date, `${event.subject} · ${event.title}`, event.category,
                event.apiSource && event.apiType ? `API 類型（未核實）：${event.apiType}` : '',
                event.apiSource && event.apiGroup ? `API 組別（未核實）：${event.apiGroup}` : '',
                event.apiSource && event.apiTeacherCode ? `API 老師欄位（未核實）：${event.apiTeacherCode}` : '',
                event.notes ? `內容：${event.notes}` : '', event.author, !centralized && warning ? `注意：${warning}` : ''
            ], Boolean(warning)));
            return button;
        }
        function detentionButton(event, date) {
            const button = element('button', `calendar-detention-event status-${event.status}`, event.label || '留堂');
            button.type = 'button';
            button.setAttribute('aria-label', `查看 ${date} ${event.label || '留堂'} 詳情`);
            button.addEventListener('click', () => openDetails('留堂詳情', [date, event.label, event.detail && event.detail !== event.label ? event.detail : ''], true));
            return button;
        }
        function render(data) {
            const body = $('calendar-content');
            if (noticePopover) { noticePopover.destroy(); noticePopover = null; }
            body.replaceChildren(); dataWarnings = [];
            if (!data) { publishWarnings(); return; }
            const events = data.kind === 'quiz' ? data.events.map(event => ({ event, decision: quizDecision(event, profile()) })).filter(x => x.decision.visible) : [];
            if (data.kind === 'detention' && data.summary) body.append(element('p', 'calendar-summary', data.summary));
            if (data.kind === 'detention') {
                const originalUrl = Client.buildUrl('detention', data.month);
                if (centralized) {
                    if (data.incomplete) dataWarnings.push({
                        text:'未能確認留堂紀錄完整，資料可能不完整；請到 SMS 原頁核對。', severity:'error',
                        href:originalUrl, linkLabel:'開啟 SMS 留堂月曆 ↗'
                    });
                    dataWarnings.push({
                        text:'有紀錄月份的狀態及詳情尚未經真實樣本驗證，請以 SMS 原頁為準。',
                        href:originalUrl, linkLabel:'開啟 SMS 留堂月曆 ↗'
                    });
                } else {
                    // Standalone renderer fallback retains the original warning.
                    function originalLink() {
                        const link = element('a', 'calendar-original-link', '開啟 SMS 留堂月曆');
                        link.href = originalUrl; link.target = '_blank'; link.rel = 'noopener noreferrer';
                        return link;
                    }
                    if (data.incomplete) {
                        const incomplete = element('p', 'calendar-data-incomplete',
                            '⚠ 未能確認留堂紀錄完整，以下資料可能不完整；請到 SMS 原頁核對。');
                        incomplete.append(document.createTextNode(' '), originalLink()); body.append(incomplete);
                    }
                    const notice = element('div', 'calendar-det-warning');
                    const trigger = element('button', 'calendar-warning-trigger', '⚠ 留堂狀態未驗證');
                    trigger.type = 'button'; trigger.setAttribute('aria-controls', 'calendar-warning-details');
                    trigger.setAttribute('aria-expanded', 'true');
                    const panel = element('div', 'calendar-warning-details'); panel.id = 'calendar-warning-details';
                    panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', '留堂狀態驗證說明');
                    panel.append(element('p', '', '有紀錄月份的狀態及詳情尚未經真實樣本驗證，請以 SMS 原頁為準。'), originalLink());
                    notice.append(trigger, panel); body.append(notice);
                    try {
                        if (!root.BetterSMSCompactPopover) throw new Error('Popover unavailable');
                        noticePopover = root.BetterSMSCompactPopover.attach(notice, trigger, panel);
                    } catch (_error) { trigger.hidden = true; notice.classList.add('is-fallback'); }
                }
            }
            if (data.kind === 'detention' && data.legend.length) {
                const legend = element('div', 'calendar-legend');
                for (const item of data.legend) legend.append(element('span', `calendar-legend-item status-${item.status}`, item.label));
                body.append(legend);
            }
            if (data.kind === 'quiz' && data.notice) {
                if (centralized) dataWarnings.push({ text: data.sourceKind === 'api'
                    ? `${data.notice} API 老師欄位亦尚未核實。` : data.notice });
                else body.append(element('p', 'calendar-data-incomplete', data.notice));
            } else if (centralized && data.kind === 'quiz' && data.sourceKind === 'api') {
                dataWarnings.push({ text:'API 測驗類型、組別與老師欄位尚未核實，請核對 SMS。' });
            }
            if (centralized && data.kind === 'quiz') {
                const commonApiWarning = 'API 測驗類型、組別與老師欄位尚未核實，請核對 SMS';
                events.forEach(({ event, decision }, index) => {
                    const specific = String(decision.warning || '').replace(commonApiWarning, '').replace(/^[；;\s]+|[；;\s]+$/g, '');
                    if (!specific) return;
                    const context = [event.date, event.subject, event.title].filter(Boolean).join(' · ');
                    dataWarnings.push({ context, text:specific, actionLabel:'前往小測', action:() => {
                        if (!active && typeof options.openCalendar === 'function') options.openCalendar();
                        const target = $('calendar-content').querySelector(`[data-calendar-warning-index="${index}"] .calendar-detail-link`);
                        if (!target) return;
                        if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block:'center', inline:'nearest' });
                        target.focus({ preventScroll:true });
                    } });
                });
            }
            if (data.kind === 'quiz') body.append(element('p', 'calendar-summary', centralized
                ? (data.sourceKind === 'api' ? `API 回傳中符合科目的測驗：${events.length} 項。` : `本月符合選科的小測：${events.length} 項。`)
                : (data.sourceKind === 'api' ? `API 回傳中符合科目的測驗：${events.length} 項；組別和類型尚未核實。`
                    : `本月符合選科的小測：${events.length} 項；未能確認的項目會保留提示。`)));
            const grid = element('div', 'calendar-grid');
            grid.setAttribute('role', 'table'); grid.setAttribute('aria-label', `${month} ${kind === 'quiz' ? '小測' : '留堂'}月曆`);
            const headingRow = element('div', 'calendar-row'); headingRow.setAttribute('role', 'row'); grid.append(headingRow);
            for (const day of weekdays) { const h = element('div', 'calendar-weekday', day); h.setAttribute('role', 'columnheader'); headingRow.append(h); }
            const dayMap = new Map(data.days.map(day => [day.date, day]));
            let week = null;
            gridDates(month).forEach((date, index) => {
                if (index % 7 === 0) { week = element('div', 'calendar-row'); week.setAttribute('role', 'row'); grid.append(week); }
                const day = dayMap.get(date) || {};
                const cell = element('div', `calendar-cell${date.slice(0, 7) !== month ? ' is-outside' : ''}${day.today ? ' is-today' : ''}${day.nonSchool || day.holiday ? ' is-non-school' : ''}`);
                cell.setAttribute('role', 'cell'); cell.setAttribute('aria-label', date);
                cell.append(element('strong', 'calendar-day-number', String(Number(date.slice(8)))));
                if (day.schoolDay) cell.append(element('span', 'calendar-school-day', day.schoolDay));
                if (day.closure) cell.append(element('span', 'calendar-closure', day.closure));
                if (data.kind === 'detention') {
                    for (const item of day.events || []) cell.append(detentionButton(item, date));
                } else {
                    const matches = events.filter(item => item.event.date === date);
                    for (const item of matches) cell.append(eventButton(item.event, item.decision.warning));
                }
                week.append(cell);
            });
            body.append(grid);
            if (data.kind === 'quiz') {
                const list = element('div', 'calendar-agenda');
                list.append(element('h3', '', '本月小測'));
                if (!events.length) list.append(element('p', 'calendar-empty', data.sourceKind === 'api'
                    ? (centralized ? 'API 回傳中未找到符合目前科目的測驗。' : 'API 回傳中未找到符合目前科目的測驗；未列出不代表沒有。')
                    : '這個月份沒有符合目前選科的小測。'));
                for (const [index, { event, decision }] of events.entries()) {
                    const row = element('article', 'calendar-agenda-item');
                    row.dataset.calendarWarningIndex = String(index);
                    const head = element('div', 'calendar-agenda-head');
                    head.append(element('span', 'calendar-agenda-date', event.date), element('span', 'calendar-agenda-category', event.category));
                    row.append(head, element('h4', 'calendar-agenda-title', `${event.subject} · ${event.title}`));
                    if (event.notes) row.append(element('p', 'calendar-agenda-notes', event.notes));
                    if (event.author) row.append(element('small', 'calendar-author', event.author));
                    if (decision.warning && !centralized) row.append(element('p', 'verify-note', `⚠ ${decision.warning}`));
                    row.append(eventButton(event, decision.warning, true));
                    list.append(row);
                }
                body.append(list);
            }
            publishWarnings();
            if (pendingMotion !== null) {
                const direction = pendingMotion; pendingMotion = null;
                const motion = root.BetterSMSMotion;
                if (motion) motion.playUI(body, { id:'calendar-content', direction });
            }
        }
        async function load(force = false) {
            if (!active) return;
            const currentKind = kind, currentMonthValue = month, key = cacheKey();
            if (controller) controller.abort();
            const serial = ++request;
            const prior = cache.get(key);
            if (prior && !force) {
                setLoading(false); setControls(); render(prior);
                const previousError = statusErrors.get(key);
                if (previousError) status(previousError, true);
                else status(`已載入（本次開啟的資料）。${prior.syncStatus119 || ''}`, false, Boolean(prior.syncFallback119));
                return;
            }
            controller = new AbortController();
            const signal = controller.signal;
            setLoading(true); setControls();
            status(prior ? '正在重新載入，暫時顯示上次資料…' : '正在載入 SMS 月曆…', false, false, true);
            render(prior);
            try {
                let data, sourceResult = null;
                if (options.fetchSelectedCalendar) {
                    sourceResult = await options.fetchSelectedCalendar(currentKind, currentMonthValue, signal);
                    data = sourceResult && sourceResult.data;
                } else {
                    try { data = await Client.fetchCalendar(currentKind, currentMonthValue, { signal }); }
                    catch (error) {
                        if (signal.aborted || serial !== request) return;
                        if (!options.fetchViaTab) throw error;
                        try { data = await options.fetchViaTab(currentKind, currentMonthValue); }
                        catch (_fallbackError) { throw error; }
                    }
                }
                if (signal.aborted || serial !== request || currentKind !== kind || currentMonthValue !== month) return;
                if (!data || data.kind !== kind || data.month !== month || !Array.isArray(data.days) || (kind === 'quiz' && !Array.isArray(data.events))) throw new Error('月曆資料不完整，請重新載入。');
                const source = sourceResult && sourceResult.source === 'api' ? 'API' : 'SMS 網頁';
                data.syncFallback119 = Boolean(sourceResult && sourceResult.fallback);
                data.syncStatus119 = data.syncFallback119
                    ? `${sourceResult.fallbackReason || '優先來源未能使用。'} 已改用 ${source}。` :
                        source === 'API' ? '已從 API 載入。' : '已從 SMS 載入（網頁）。';
                statusErrors.delete(key); cache.set(key, data); render(data); status(data.syncStatus119, false, data.syncFallback119);
            } catch (error) {
                if (signal.aborted || serial !== request) return;
                render(prior);
                const text = String((error && error.message) || '載入失敗。');
                const message = `${prior ? '載入失敗，以下保留本次上一次資料。' : '未能載入月曆。'}${text} 請確認已登入 SMS 並重新載入。`;
                statusErrors.set(key, message); status(message, true);
            } finally {
                if (serial === request) { setLoading(false); setControls(); }
            }
        }
        function bind() {
            for (const name of ['detention', 'quiz']) $(`calendar-${name}`).addEventListener('click', () => {
                if (kind === name) return;
                pendingMotion = name === 'quiz' ? 1 : -1;
                kind = name; setControls(); void load();
            });
            $('calendar-previous').addEventListener('click', () => { pendingMotion = -1; month = moveMonth(month, -1); setControls(); void load(); });
            $('calendar-next').addEventListener('click', () => { pendingMotion = 1; month = moveMonth(month, 1); setControls(); void load(); });
            $('calendar-month').addEventListener('change', event => {
                if (!Parser.validMonth(event.target.value)) { event.target.value = month; setControls(); status('請選擇有效月份。', true); return; }
                pendingMotion = event.target.value < month ? -1 : 1;
                month = event.target.value; setControls(); void load();
            });
            $('calendar-refresh').addEventListener('click', () => { pendingMotion = 1; void load(true); });
            $('calendar-dialog-close').addEventListener('click', closeDetails);
            $('calendar-dialog').addEventListener('cancel', event => { event.preventDefault(); closeDetails(); });
            setControls();
        }
        function open() { active = true; void load(); }
        function close() { active = false; ++request; if (controller) controller.abort(); setLoading(false); pendingMotion = null; setControls(); }
        function profileChanged() { if (kind === 'quiz' && resultForCurrent()) render(resultForCurrent()); }
        function suspendSource() {
            ++request; if (controller) controller.abort(); setLoading(false); setControls();
            if (active) status('正在更新同步設定，暫停先前的請求。', false, false, true);
        }
        function sourceChanged() {
            cache.clear(); statusErrors.clear();
            if (active) void load(true);
            else {
                // Do not leave warnings or hidden DOM from the old credential /
                // source attached to a cache that was just invalidated.
                statusWarning = null; dataWarnings = []; render(null);
                status('月曆尚未載入。');
            }
        }
        return { bind, open, close, profileChanged, headerSummary, suspendSource, sourceChanged };
    }
    root.BetterSMSCalendarUI = { create, quizDecision, gridDates, moveMonth };
})(globalThis);
