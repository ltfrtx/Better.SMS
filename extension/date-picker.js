/* An offline, accessible date/month picker. Existing native inputs remain the
 * source of truth; no records, settings or network requests are read here. */
(function attachBetterSMSDatePicker(root) {
    'use strict';
    const doc = root.document;
    const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
    const FIELDS = [
        { id:'custom-date', mode:'day', label:'功課指定日期' },
        { id:'analysis-custom-date', mode:'day', label:'分析指定日期' },
        { id:'fetch-from-date', mode:'day', label:'SMS 載入起始日期' },
        { id:'calendar-month', mode:'month', label:'月曆月份' }
    ];
    const pad = value => String(value).padStart(2, '0');
    function dateKey(date) {
        return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    }
    function todayKey() { return dateKey(new Date()); }
    function validMonth(value, maxYear = 9999) {
        const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(value || ''));
        return Boolean(m && Number(m[1]) >= 1000 && Number(m[1]) <= maxYear);
    }
    function validDay(value) {
        const m = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(String(value || ''));
        if (!m || Number(m[1]) < 1000) return false;
        const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
        return d.getFullYear() === Number(m[1]) && d.getMonth() + 1 === Number(m[2]) && d.getDate() === Number(m[3]);
    }
    function shiftMonth(year, month, offset, maxYear) {
        const index = year * 12 + month - 1 + offset;
        const nextYear = Math.floor(index / 12), nextMonth = index - nextYear * 12 + 1;
        if (nextYear < 1000 || nextYear > maxYear) return { year, month };
        return { year:nextYear, month:nextMonth };
    }
    function daysInMonth(year, month) { return new Date(year, month, 0, 12).getDate(); }
    function button(text, label, className) {
        const el = doc.createElement('button'); el.type = 'button'; el.className = className || '';
        el.textContent = text; if (label) el.setAttribute('aria-label', label); return el;
    }
    function create() {
        const fields = new Map(), disposers = [];
        let active = null, display = null, focusedDay = '', view = 'days', generation = 0, destroyed = false;
        const panel = doc.createElement('div');
        panel.id = 'better-sms-date-picker'; panel.className = 'glass-date-picker'; panel.hidden = true;
        panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', '選擇日期');
        const header = doc.createElement('div'); header.className = 'glass-picker-header';
        const previous = button('‹', '上一個月', 'glass-picker-nav'); previous.dataset.action = 'previous';
        const title = button('', '選擇年份及月份', 'glass-picker-title'); title.dataset.action = 'choose-month';
        const year = doc.createElement('input'); year.type = 'number'; year.min = '1000'; year.max = '9999'; year.step = '1';
        year.className = 'glass-picker-year'; year.setAttribute('aria-label', '年份'); year.hidden = true;
        const next = button('›', '下一個月', 'glass-picker-nav'); next.dataset.action = 'next';
        header.append(previous, title, year, next);
        const live = doc.createElement('span'); live.className = 'visually-hidden'; live.setAttribute('aria-live', 'polite');
        const body = doc.createElement('div'); body.className = 'glass-picker-body';
        const footer = doc.createElement('div'); footer.className = 'glass-picker-footer';
        const back = button('返回日期', '', 'glass-picker-action'); back.dataset.action = 'back';
        const clear = button('清除', '', 'glass-picker-action'); clear.dataset.action = 'clear';
        const today = button('今天', '', 'glass-picker-action glass-picker-today'); today.dataset.action = 'today';
        footer.append(back, clear, today); panel.append(header, live, body, footer); doc.body.append(panel);

        function maxYear() { return active && active.mode === 'month' ? 2999 : 9999; }
        function allowed(value) {
            if (!active) return false;
            const valid = active.mode === 'month' ? validMonth(value, 2999) : validDay(value);
            if (!valid) return false;
            return (!active.input.min || value >= active.input.min) && (!active.input.max || value <= active.input.max);
        }
        function format(value, mode) {
            if (!value) return mode === 'month' ? '選擇月份' : '選擇日期';
            const parts = value.split('-').map(Number);
            return mode === 'month' ? `${parts[0]}年${parts[1]}月` : `${parts[0]}年${parts[1]}月${parts[2]}日`;
        }
        function refresh(field) {
            const item = typeof field === 'string' ? fields.get(field) : [...fields.values()].find(entry => entry.input === field);
            if (!item) return;
            const value = item.input.value;
            item.valueNode.textContent = format(value, item.mode);
            item.trigger.setAttribute('aria-label', `${item.label}，${format(value, item.mode)}`);
        }
        function refreshAll() { for (const item of fields.values()) refresh(item.input); }
        function stopPanelAnimation() {
            const motion = root.BetterSMSMotion;
            if (motion) motion.cancel(panel, 'better-sms-ui-date-picker');
        }
        function position() {
            if (!active || panel.hidden) return;
            const trigger = active.trigger;
            if (!trigger.isConnected || !trigger.getClientRects().length) { close(false, true); return; }
            const viewportWidth = Math.min(root.innerWidth || 800, doc.documentElement.clientWidth || root.innerWidth || 800);
            const viewportHeight = Math.min(root.innerHeight || 600, doc.documentElement.clientHeight || root.innerHeight || 600);
            const r = trigger.getBoundingClientRect(), p = panel.getBoundingClientRect(), gap = 7;
            const left = Math.max(gap, Math.min(r.left, viewportWidth - p.width - gap));
            const below = viewportHeight - r.bottom - gap, above = r.top - gap;
            let top = below >= p.height || below >= above ? r.bottom + gap : r.top - p.height - gap;
            top = Math.max(gap, Math.min(top, viewportHeight - p.height - gap));
            panel.style.left = `${Math.round(left)}px`; panel.style.top = `${Math.round(top)}px`;
        }
        function animatePanel(opening, finish) {
            const motion = root.BetterSMSMotion;
            const frames = opening ? [
                { opacity:0, transform:'translateY(-5px) scale(.985)' },
                { opacity:1, transform:'translateY(0) scale(1)' }
            ] : [
                { opacity:1, transform:'translateY(0) scale(1)' },
                { opacity:0, transform:'translateY(-4px) scale(.99)' }
            ];
            const result = motion && motion.playUI(panel, { id:'date-picker', factor:.78, fill:opening ? 'none' : 'both', frames });
            if (!result || !result.played || !result.animation || typeof result.animation.addEventListener !== 'function') {
                if (finish) finish(); return;
            }
            if (finish) {
                let done = false;
                const complete = () => { if (!done) { done = true; finish(); } };
                result.animation.addEventListener('finish', complete, { once:true });
                result.animation.addEventListener('cancel', complete, { once:true });
            }
        }
        function close(restoreFocus = true, immediate = false) {
            if (!active) return;
            const old = active; active = null; const stamp = ++generation;
            old.trigger.setAttribute('aria-expanded', 'false');
            panel.setAttribute('inert', ''); panel.setAttribute('aria-hidden', 'true');
            const finish = () => {
                if (stamp !== generation || active) return;
                panel.hidden = true; panel.removeAttribute('inert'); panel.removeAttribute('aria-hidden');
            };
            if (immediate) { stopPanelAnimation(); finish(); } else animatePanel(false, finish);
            if (restoreFocus && old.trigger.isConnected && typeof old.trigger.focus === 'function') old.trigger.focus({ preventScroll:true });
        }
        function createDayGrid() {
            const table = doc.createElement('table'); table.className = 'glass-picker-grid';
            table.setAttribute('role', 'grid'); table.setAttribute('aria-label', `${display.year}年${display.month}月`);
            const head = doc.createElement('thead'), headings = doc.createElement('tr');
            for (const day of WEEKDAYS) { const th = doc.createElement('th'); th.scope = 'col'; th.textContent = day; headings.append(th); }
            head.append(headings); table.append(head);
            const tbody = doc.createElement('tbody');
            const first = new Date(display.year, display.month - 1, 1, 12); first.setDate(first.getDate() - first.getDay());
            const selected = active.input.value, current = todayKey();
            for (let row = 0; row < 6; row++) {
                const tr = doc.createElement('tr');
                for (let column = 0; column < 7; column++) {
                    const date = new Date(first); date.setDate(first.getDate() + row * 7 + column);
                    const key = dateKey(date), td = doc.createElement('td');
                    td.setAttribute('role', 'gridcell'); td.setAttribute('aria-selected', String(key === selected));
                    const day = button(String(date.getDate()), `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日${key === current ? '，今天' : ''}`, 'glass-picker-day');
                    day.dataset.date = key; day.disabled = !allowed(key); day.tabIndex = key === focusedDay ? 0 : -1;
                    day.classList.toggle('is-outside', date.getMonth() + 1 !== display.month);
                    day.classList.toggle('is-selected', key === selected);
                    if (key === current) day.setAttribute('aria-current', 'date');
                    td.append(day); tr.append(td);
                }
                tbody.append(tr);
            }
            table.append(tbody); body.replaceChildren(table);
        }
        function createMonthGrid() {
            const grid = doc.createElement('div'); grid.className = 'glass-picker-months'; grid.setAttribute('role', 'group');
            grid.setAttribute('aria-label', `${display.year}年月份`);
            const selected = active.input.value.slice(0, 7);
            for (let month = 1; month <= 12; month++) {
                const key = `${display.year}-${pad(month)}`;
                const b = button(`${month}月`, `${display.year}年${month}月`, 'glass-picker-month');
                b.dataset.month = String(month); b.tabIndex = month === display.month ? 0 : -1;
                b.classList.toggle('is-selected', key === selected);
                b.setAttribute('aria-pressed', String(key === selected));
                if (active.mode === 'month') b.disabled = !allowed(key);
                grid.append(b);
            }
            body.replaceChildren(grid);
        }
        function render() {
            if (!active || !display) return;
            panel.setAttribute('aria-label', active.mode === 'month' ? '選擇月份' : '選擇日期');
            const choosingMonths = view === 'months';
            title.hidden = choosingMonths; year.hidden = !choosingMonths;
            title.textContent = `${display.year}年${display.month}月 ▾`;
            title.setAttribute('aria-label', `選擇年份及月份，目前 ${display.year}年${display.month}月`);
            year.max = String(maxYear()); year.value = String(display.year);
            previous.setAttribute('aria-label', choosingMonths ? '上一年' : '上一個月');
            next.setAttribute('aria-label', choosingMonths ? '下一年' : '下一個月');
            previous.disabled = choosingMonths ? display.year <= 1000 : display.year === 1000 && display.month === 1;
            next.disabled = choosingMonths ? display.year >= maxYear() : display.year === maxYear() && display.month === 12;
            back.hidden = active.mode === 'month' || !choosingMonths;
            clear.hidden = active.mode === 'month';
            today.textContent = active.mode === 'month' ? '本月' : '今天';
            live.textContent = choosingMonths ? `${display.year}年` : `${display.year}年${display.month}月`;
            if (choosingMonths) createMonthGrid(); else createDayGrid();
            position();
        }
        function focusCurrent() {
            const focus = view === 'months' ? body.querySelector(`[data-month="${display.month}"]`) : body.querySelector(`[data-date="${focusedDay}"]`);
            if (!focus || focus.disabled) return;
            focus.focus({ preventScroll:true });
            // On a very short popup, scroll only the picker itself to reveal
            // keyboard focus; never jump the underlying homework list.
            const inner = focus.getBoundingClientRect(), outer = panel.getBoundingClientRect();
            if (inner.bottom > outer.bottom - 4) panel.scrollTop += inner.bottom - outer.bottom + 4;
            else if (inner.top < outer.top + 4) panel.scrollTop -= outer.top - inner.top + 4;
        }
        function animateGrid(direction = 1) {
            const motion = root.BetterSMSMotion;
            if (motion) motion.playUI(body, { id:'date-grid', factor:.78, direction });
        }
        function open(item) {
            if (destroyed) return;
            if (active && active.input === item.input) { close(); return; }
            if (active) { active.trigger.setAttribute('aria-expanded', 'false'); active = null; }
            generation += 1; stopPanelAnimation(); active = item;
            const valid = item.mode === 'month' ? validMonth(item.input.value, 2999) : validDay(item.input.value);
            const selected = valid ? item.input.value : todayKey();
            const parts = selected.split('-').map(Number);
            display = { year:parts[0], month:parts[1] };
            focusedDay = item.mode === 'day' && valid ? item.input.value : `${parts[0]}-${pad(parts[1])}-${pad(parts[2] || 1)}`;
            view = item.mode === 'month' ? 'months' : 'days';
            item.trigger.setAttribute('aria-expanded', 'true'); panel.hidden = false;
            panel.removeAttribute('inert'); panel.removeAttribute('aria-hidden');
            render(); animatePanel(true); focusCurrent();
        }
        function commit(value) {
            if (!active || (value && !allowed(value))) return;
            const input = active.input, changed = input.value !== value;
            input.value = value; refresh(input);
            if (changed) {
                input.dispatchEvent(new root.Event('input', { bubbles:true }));
                input.dispatchEvent(new root.Event('change', { bubbles:true }));
            }
            close();
        }
        function shift(offset) {
            if (!active) return;
            if (view === 'months') display.year = Math.max(1000, Math.min(maxYear(), display.year + offset));
            else {
                display = shiftMonth(display.year, display.month, offset, maxYear());
                const day = Math.min(Number(focusedDay.slice(8, 10)) || 1, daysInMonth(display.year, display.month));
                focusedDay = `${display.year}-${pad(display.month)}-${pad(day)}`;
            }
            render(); animateGrid(offset);
        }
        function moveDay(offset) {
            const parts = focusedDay.split('-').map(Number);
            const d = new Date(parts[0], parts[1] - 1, parts[2] + offset, 12), key = dateKey(d);
            if (!validDay(key) || !allowed(key)) return;
            const changedMonth = d.getFullYear() !== display.year || d.getMonth() + 1 !== display.month;
            focusedDay = key; display = { year:d.getFullYear(), month:d.getMonth() + 1 };
            render(); if (changedMonth) animateGrid(offset); focusCurrent();
        }
        function onClick(event) {
            const target = event.target.closest('button');
            if (!target || !panel.contains(target) || !active) return;
            const action = target.dataset.action;
            if (target.dataset.date) { commit(target.dataset.date); return; }
            if (target.dataset.month) {
                display.month = Number(target.dataset.month);
                if (active.mode === 'month') commit(`${display.year}-${pad(display.month)}`);
                else {
                    const day = Math.min(Number(focusedDay.slice(8, 10)) || 1, daysInMonth(display.year, display.month));
                    focusedDay = `${display.year}-${pad(display.month)}-${pad(day)}`;
                    view = 'days'; render(); animateGrid(); focusCurrent();
                }
                return;
            }
            if (action === 'previous') shift(-1);
            else if (action === 'next') shift(1);
            else if (action === 'choose-month') { view = 'months'; render(); animateGrid(); focusCurrent(); }
            else if (action === 'back') { view = 'days'; render(); animateGrid(-1); focusCurrent(); }
            else if (action === 'clear') commit('');
            else if (action === 'today') commit(active.mode === 'month' ? todayKey().slice(0, 7) : todayKey());
        }
        function onKeydown(event) {
            if (!active) return;
            if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); return; }
            const target = event.target;
            if (!panel.contains(target)) return;
            if (target.dataset && target.dataset.date) {
                const weekday = new Date(...focusedDay.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)), 12).getDay();
                const offsets = { ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7, Home:-weekday, End:6 - weekday };
                if (Object.prototype.hasOwnProperty.call(offsets, event.key)) { event.preventDefault(); moveDay(offsets[event.key]); }
                else if (event.key === 'PageUp' || event.key === 'PageDown') {
                    event.preventDefault(); shift((event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1)); focusCurrent();
                }
            } else if (target.dataset && target.dataset.month) {
                const offsets = { ArrowLeft:-1, ArrowRight:1, ArrowUp:-4, ArrowDown:4 };
                if (Object.prototype.hasOwnProperty.call(offsets, event.key)) {
                    event.preventDefault(); display = shiftMonth(display.year, display.month, offsets[event.key], maxYear()); render(); focusCurrent();
                } else if (event.key === 'Home' || event.key === 'End') {
                    event.preventDefault(); display.month = event.key === 'Home' ? 1 : 12; render(); focusCurrent();
                }
            }
        }
        function onOutside(event) {
            if (active && !panel.contains(event.target) && !active.trigger.contains(event.target)) close(false);
        }
        function onYearInput() {
            if (!active || !/^\d{4}$/.test(year.value)) return;
            const value = Number(year.value);
            if (value < 1000 || value > maxYear() || value === display.year) return;
            display.year = value; render(); animateGrid();
        }
        function onYearChange() {
            if (!active) return;
            const value = Number(year.value);
            if (!Number.isInteger(value) || value < 1000 || value > maxYear()) { year.value = String(display.year); return; }
            if (value !== display.year) { display.year = value; render(); animateGrid(); }
        }
        function onYearKeydown(event) {
            if (event.key !== 'Enter') return;
            event.preventDefault(); onYearChange(); focusCurrent();
        }
        panel.addEventListener('click', onClick); year.addEventListener('input', onYearInput);
        year.addEventListener('change', onYearChange); year.addEventListener('keydown', onYearKeydown);
        doc.addEventListener('keydown', onKeydown, true); doc.addEventListener('pointerdown', onOutside, true);
        root.addEventListener('resize', position); doc.addEventListener('scroll', position, true);
        disposers.push(() => panel.removeEventListener('click', onClick), () => year.removeEventListener('input', onYearInput),
            () => year.removeEventListener('change', onYearChange), () => year.removeEventListener('keydown', onYearKeydown),
            () => doc.removeEventListener('keydown', onKeydown, true), () => doc.removeEventListener('pointerdown', onOutside, true),
            () => root.removeEventListener('resize', position), () => doc.removeEventListener('scroll', position, true));
        try {
        for (const spec of FIELDS) {
            const input = doc.getElementById(spec.id); if (!input) continue;
            const trigger = button('', '', `glass-date-trigger glass-date-trigger--${spec.mode}`);
            trigger.id = `${spec.id}-picker-trigger`; trigger.setAttribute('aria-haspopup', 'dialog');
            trigger.setAttribute('aria-expanded', 'false'); trigger.setAttribute('aria-controls', panel.id);
            const valueNode = doc.createElement('span'); valueNode.className = 'glass-date-trigger-value';
            const icon = doc.createElement('span'); icon.className = 'glass-date-trigger-icon'; icon.setAttribute('aria-hidden', 'true');
            icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3"></rect><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17M8 13h2M14 13h2M8 17h2"></path></svg>';
            const previousHidden = input.hidden;
            const labels = [...doc.querySelectorAll('label')].filter(label => label.htmlFor === spec.id);
            const item = { ...spec, input, trigger, valueNode, labels, previousHidden };
            const handle = () => open(item);
            // Register rollback before touching the original input, so a
            // partial enhancement cannot leave any native field hidden.
            disposers.push(() => { trigger.removeEventListener('click', handle); labels.forEach(label => { label.htmlFor = spec.id; }); input.hidden = previousHidden; trigger.remove(); });
            fields.set(spec.id, item); trigger.append(valueNode, icon); input.insertAdjacentElement('beforebegin', trigger);
            input.hidden = true; labels.forEach(label => { label.htmlFor = trigger.id; });
            trigger.addEventListener('click', handle); refresh(input);
        }
        } catch (error) {
            for (const dispose of disposers.splice(0)) { try { dispose(); } catch (_ignored) {} }
            panel.remove(); throw error;
        }
        return {
            refresh, refreshAll, close:(restoreFocus = true) => close(restoreFocus), isOpen:() => Boolean(active),
            contains:node => Boolean(node && (panel.contains(node) || (active && active.trigger.contains(node)))),
            focus:input => { const item = [...fields.values()].find(entry => entry.input === input); (item ? item.trigger : input).focus(); },
            destroy() { if (destroyed) return; if (active) close(false, true); destroyed = true; stopPanelAnimation(); disposers.splice(0).forEach(dispose => dispose()); panel.remove(); }
        };
    }
    root.BetterSMSDatePicker = { create, validDay, validMonth, shiftMonth };
})(globalThis);
