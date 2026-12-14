/* Glass enhancement for existing subject and motion selects. The original
 * selects, options, values and change handlers remain the source of truth. */
(function attachBetterSMSSubjectPicker(root) {
    'use strict';
    const doc = root.document;
    const IDS = ['profile-math', 'profile-x1', 'profile-x2', 'profile-x3', 'motion-style', 'sync-preference'];
    // The selected X1/X2/X3 choices colour only their respective panel region.
    // ALL and Math Group remain neutral. Native values are not altered.
    const SCIENCE = new Set(['PHY', 'CHEM', 'BIO', 'ICT']);
    const HUMANITIES = new Set(['CHIS', 'CHIST', 'HIST', 'JAP', 'GEOG']);
    function category(value) {
        const key = String(value || '').trim().toUpperCase();
        if (!key || key === 'ALL') return 'none';
        if (SCIENCE.has(key)) return 'science';
        if (HUMANITIES.has(key)) return 'humanities';
        return 'business';
    }
    function presentation(select, option) {
        if (!select || ['motion-style', 'sync-preference'].includes(select.id) || !option) return null;
        const value = String(option.value || '').trim().toUpperCase();
        const group = value === 'ALL' ? 'all' : select.id === 'profile-math' ? 'math' : category(value);
        const code = value === 'TH' ? 'THS' : value === 'CHIS' ? 'CHIST' : value;
        return { group, code };
    }

    function create() {
        const fields = new Map(), disposers = [];
        let active = null, activeIndex = -1, generation = 0, destroyed = false, ambient = null;
        let typeBuffer = '', typeTimer = null;
        const panel = doc.createElement('div');
        panel.id = 'better-sms-subject-picker';
        panel.className = 'glass-subject-picker';
        panel.hidden = true;
        const heading = doc.createElement('div');
        heading.className = 'glass-subject-heading';
        heading.setAttribute('aria-hidden', 'true');
        const list = doc.createElement('div');
        list.id = 'better-sms-subject-options';
        list.className = 'glass-subject-options';
        list.setAttribute('role', 'listbox');
        panel.append(heading, list);
        doc.body.append(panel);

        function isDisabled(option) {
            return !option || option.disabled || Boolean(option.parentElement && option.parentElement.tagName === 'OPTGROUP' && option.parentElement.disabled);
        }
        function optionLabel(option) { return option ? String(option.label || option.textContent || '') : ''; }
        function labelFor(item) { return (item.labels[0] && item.labels[0].textContent.trim()) || item.select.getAttribute('aria-label') || '選科'; }
        function refresh(field) {
            const item = typeof field === 'string' ? fields.get(field) : [...fields.values()].find(entry => entry.select === field);
            if (!item) return;
            const option = item.select.options[item.select.selectedIndex];
            const value = optionLabel(option);
            item.valueNode.textContent = value;
            const card = presentation(item.select, option);
            if (card) {
                item.trigger.dataset.subjectGroup = card.group;
                item.trigger.dataset.subjectShort = card.code;
            } else {
                delete item.trigger.dataset.subjectGroup;
                delete item.trigger.dataset.subjectShort;
            }
            if (ambient && /^profile-x[123]$/.test(item.select.id)) {
                const slot = ambient.querySelector(`[data-slot="${item.select.id.slice(-2)}"]`);
                if (slot) slot.dataset.type = category(option && option.value);
            }
            item.trigger.disabled = item.select.disabled;
            item.trigger.setAttribute('aria-label', `${labelFor(item)}，${value}`);
            item.trigger.title = value;
        }
        function refreshAll() { for (const item of fields.values()) refresh(item.select); }
        function cancelPanel() {
            if (root.BetterSMSMotion) root.BetterSMSMotion.cancel(panel, 'better-sms-ui-subject-picker');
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
            const result = motion && motion.playUI(panel, { id:'subject-picker', factor:.78, fill:opening ? 'none' : 'both', frames });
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
            const old = active; active = null; activeIndex = -1; const stamp = ++generation;
            typeBuffer = ''; root.clearTimeout(typeTimer);
            old.trigger.setAttribute('aria-expanded', 'false');
            old.trigger.removeAttribute('aria-activedescendant');
            panel.setAttribute('inert', ''); panel.setAttribute('aria-hidden', 'true');
            const finish = () => {
                if (stamp !== generation || active) return;
                panel.hidden = true; panel.removeAttribute('inert'); panel.removeAttribute('aria-hidden');
            };
            if (immediate) { cancelPanel(); finish(); } else animatePanel(false, finish);
            if (restoreFocus && old.trigger.isConnected) old.trigger.focus({ preventScroll:true });
        }
        function position() {
            if (!active || panel.hidden) return;
            const trigger = active.trigger;
            if (!trigger.isConnected || !trigger.getClientRects().length) { close(false, true); return; }
            const width = Math.min(root.innerWidth || 800, doc.documentElement.clientWidth || root.innerWidth || 800);
            const height = Math.min(root.innerHeight || 600, doc.documentElement.clientHeight || root.innerHeight || 600);
            const rect = trigger.getBoundingClientRect(), gap = 8;
            // Settings select menus anchor to their own control, not the
            // separate subject-selection panel.
            if (['motion-style', 'sync-preference'].includes(active.select.id)) {
                panel.style.maxHeight = '';
                const box = panel.getBoundingClientRect();
                const left = Math.max(gap, Math.min(rect.left, width - box.width - gap));
                const below = height - rect.bottom - gap, above = rect.top - gap;
                let top = below >= box.height || below >= above ? rect.bottom + gap : rect.top - box.height - gap;
                top = Math.max(gap, Math.min(top, height - box.height - gap));
                panel.style.left = `${Math.round(left)}px`; panel.style.top = `${Math.round(top)}px`;
                return;
            }
            const profile = doc.getElementById('profile-menu');
            const bounds = profile && profile.getBoundingClientRect();
            // First-run setup may push this panel far down the scrollable popup.
            // When the user scrolls back up to close the disclosure, never put
            // the floating options over its visible summary or sticky header.
            const header = doc.querySelector('.header');
            const summary = doc.querySelector('#date-accordion > summary');
            const headerRect = header && header.getBoundingClientRect();
            const summaryRect = summary && summary.getBoundingClientRect();
            const headerBottom = headerRect ? Math.max(0, headerRect.bottom) : 0;
            const summaryBottom = summaryRect && summaryRect.bottom > headerBottom && summaryRect.top < rect.top
                ? summaryRect.bottom : 0;
            const minTop = Math.min(Math.max(gap, height - gap - 50), Math.max(gap, headerBottom + gap, summaryBottom + gap));
            const abovePanel = bounds ? Math.max(0, bounds.top - gap - minTop) : 0;
            const belowPanel = bounds ? Math.max(0, height - bounds.bottom - gap * 2) : 0;
            // Avoid covering the other selectors in multi-row layouts when
            // there is enough room outside the subject panel for a useful list.
            const keepClear = bounds && rect.bottom < bounds.bottom - 22 && Math.max(abovePanel, belowPanel) >= 112;
            const topEdge = keepClear ? bounds.top : rect.top;
            const bottomEdge = keepClear ? bounds.bottom : rect.bottom;
            const below = Math.max(0, height - gap * 2 - bottomEdge);
            const above = Math.max(0, topEdge - gap - minTop);
            const naturalHeight = Math.min(322, list.scrollHeight + 16);
            const useAbove = below < Math.min(naturalHeight, 260) && above > below;
            const available = useAbove ? above : below;
            const overlap = available < 78;
            // Do not temporarily remove maxHeight here. A scroll event inside a
            // short list calls position(); expanding it even for one layout pass
            // resets its scrollTop and makes lower options impossible to reach.
            const maxHeight = `${Math.max(50, Math.min(322, overlap ? height - minTop - gap : available))}px`;
            if (panel.style.maxHeight !== maxHeight) panel.style.maxHeight = maxHeight;
            const box = panel.getBoundingClientRect();
            const left = Math.max(gap, Math.min(rect.left, width - box.width - gap));
            const wantedTop = overlap ? minTop : useAbove ? topEdge - gap - box.height : bottomEdge + gap;
            const top = Math.max(minTop, Math.min(wantedTop, height - box.height - gap));
            panel.style.left = `${Math.round(left)}px`; panel.style.top = `${Math.round(top)}px`;
            panel.dataset.placement = useAbove && !overlap ? 'above' : 'below';
        }
        function showActive() {
            if (!active) return;
            const rows = [...list.querySelectorAll('[role="option"]')];
            rows.forEach(row => row.classList.toggle('is-active', Number(row.dataset.index) === activeIndex));
            const row = rows.find(entry => Number(entry.dataset.index) === activeIndex);
            if (!row) { active.trigger.removeAttribute('aria-activedescendant'); return; }
            active.trigger.setAttribute('aria-activedescendant', row.id);
            // Scroll only the option list, not the underlying homework page.
            const inner = row.getBoundingClientRect(), outer = list.getBoundingClientRect();
            if (inner.bottom > outer.bottom - 3) list.scrollTop += inner.bottom - outer.bottom + 3;
            else if (inner.top < outer.top + 3) list.scrollTop -= outer.top - inner.top + 3;
        }
        function render() {
            if (!active) return;
            heading.textContent = labelFor(active);
            panel.dataset.picker = active.select.id === 'motion-style' ? 'motion' : active.select.id === 'sync-preference' ? 'sync' : 'subjects';
            list.setAttribute('aria-label', `${labelFor(active)}選項`);
            const options = [...active.select.options], selected = active.select.selectedIndex;
            list.replaceChildren();
            options.forEach((option, index) => {
                const row = doc.createElement('button');
                row.type = 'button'; row.className = 'glass-subject-option';
                row.id = `better-sms-subject-option-${index}`; row.dataset.index = String(index);
                row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(index === selected));
                row.disabled = isDisabled(option); row.tabIndex = -1;
                const label = doc.createElement('span'); label.className = 'glass-subject-option-label'; label.textContent = optionLabel(option);
                const check = doc.createElement('span'); check.className = 'glass-subject-check'; check.setAttribute('aria-hidden', 'true');
                check.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 10 3.3 3.3 7.7-7.3"></path></svg>';
                const card = presentation(active.select, option);
                if (card) {
                    row.classList.add('subject-list-option');
                    row.dataset.subjectGroup = card.group;
                    row.dataset.subjectShort = card.code;
                    // The native label is the accessible name; the abbreviation
                    // is decorative and never replaces the full Group 1–6 name.
                    row.setAttribute('aria-label', optionLabel(option));
                    if (card.code && card.code !== 'ALL') {
                        const badge = doc.createElement('span'); badge.className = 'subject-option-badge';
                        badge.setAttribute('aria-hidden', 'true'); badge.textContent = card.code;
                        row.append(badge);
                    }
                }
                row.append(label, check);
                list.append(row);
            });
            position(); showActive();
        }
        function firstEnabled(start, step) {
            if (!active) return -1;
            const options = [...active.select.options];
            for (let index = start; index >= 0 && index < options.length; index += step) {
                if (!isDisabled(options[index])) return index;
            }
            return -1;
        }
        function setActive(index) {
            if (!active || index < 0 || isDisabled(active.select.options[index])) return;
            activeIndex = index; showActive();
        }
        function open(item) {
            if (destroyed || item.select.disabled) return;
            if (active && active.select === item.select) { close(); return; }
            if (active) { active.trigger.setAttribute('aria-expanded', 'false'); active.trigger.removeAttribute('aria-activedescendant'); active = null; }
            generation += 1; cancelPanel(); panel.classList.remove('is-interacting'); active = item;
            activeIndex = item.select.selectedIndex;
            if (isDisabled(item.select.options[activeIndex])) activeIndex = firstEnabled(0, 1);
            item.trigger.setAttribute('aria-expanded', 'true'); panel.hidden = false;
            panel.removeAttribute('inert'); panel.removeAttribute('aria-hidden');
            list.scrollTop = 0; render(); animatePanel(true);
            item.trigger.focus({ preventScroll:true });
            if (typeof root.requestAnimationFrame === 'function') root.requestAnimationFrame(position);
        }
        function commit(index) {
            if (!active || isDisabled(active.select.options[index])) return;
            const select = active.select, changed = select.selectedIndex !== index;
            select.selectedIndex = index; refresh(select);
            if (changed) {
                select.dispatchEvent(new root.Event('input', { bubbles:true }));
                select.dispatchEvent(new root.Event('change', { bubbles:true }));
            }
            close();
        }
        function onClick(event) {
            const target = event.target instanceof root.Element ? event.target.closest('[data-index]') : null;
            if (!target || !list.contains(target) || !active) return;
            commit(Number(target.dataset.index));
        }
        function onKeydown(event) {
            if (!active) {
                const item = [...fields.values()].find(entry => entry.trigger === event.target);
                if (item && ['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); open(item); }
                return;
            }
            panel.classList.add('is-interacting');
            if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); return; }
            if (event.target !== active.trigger && !panel.contains(event.target)) return;
            const options = active.select.options;
            if (event.key === 'Tab') { close(false, true); return; }
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); commit(activeIndex); return; }
            let next = -1;
            if (event.key === 'ArrowDown') next = firstEnabled(activeIndex + 1, 1);
            else if (event.key === 'ArrowUp') next = firstEnabled(activeIndex - 1, -1);
            else if (event.key === 'ArrowRight' && active.select.id !== 'motion-style') next = firstEnabled(activeIndex + 1, 1);
            else if (event.key === 'ArrowLeft' && active.select.id !== 'motion-style') next = firstEnabled(activeIndex - 1, -1);
            else if (event.key === 'Home') next = firstEnabled(0, 1);
            else if (event.key === 'End') next = firstEnabled(options.length - 1, -1);
            else if (event.key === 'PageDown') next = firstEnabled(Math.min(options.length - 1, activeIndex + 5), 1);
            else if (event.key === 'PageUp') next = firstEnabled(Math.max(0, activeIndex - 5), -1);
            else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing) {
                typeBuffer += event.key.toLocaleLowerCase(); root.clearTimeout(typeTimer);
                typeTimer = root.setTimeout(() => { typeBuffer = ''; }, 700);
                const start = Math.max(0, activeIndex + 1);
                for (let offset = 0; offset < options.length; offset++) {
                    const index = (start + offset) % options.length;
                    if (!isDisabled(options[index]) && optionLabel(options[index]).toLocaleLowerCase().startsWith(typeBuffer)) { next = index; break; }
                }
                event.preventDefault(); setActive(next); return;
            } else return;
            event.preventDefault(); setActive(next);
        }
        function onOutside(event) {
            if (active && !panel.contains(event.target) && !active.trigger.contains(event.target)) close(false);
        }
        function onFocus(event) {
            if (active && event.target !== active.trigger && !panel.contains(event.target)) close(false);
        }
        const pauseFloat = () => panel.classList.add('is-interacting');
        list.addEventListener('click', onClick); panel.addEventListener('pointerdown', pauseFloat);
        doc.addEventListener('keydown', onKeydown, true); doc.addEventListener('pointerdown', onOutside, true);
        doc.addEventListener('focusin', onFocus, true); root.addEventListener('resize', position); doc.addEventListener('scroll', position, true);
        disposers.push(() => list.removeEventListener('click', onClick), () => panel.removeEventListener('pointerdown', pauseFloat), () => doc.removeEventListener('keydown', onKeydown, true),
            () => doc.removeEventListener('pointerdown', onOutside, true), () => doc.removeEventListener('focusin', onFocus, true),
            () => root.removeEventListener('resize', position), () => doc.removeEventListener('scroll', position, true));
        try {
            const profile = doc.getElementById('quick-filter-panel');
            if (profile) {
                ambient = doc.createElement('div'); ambient.className = 'subject-ambient';
                ambient.setAttribute('aria-hidden', 'true');
                for (const name of ['x1', 'x2', 'x3']) {
                    const segment = doc.createElement('div'); segment.className = 'subject-ambient-segment';
                    segment.dataset.slot = name; segment.dataset.type = 'none';
                    for (const group of ['science', 'humanities', 'business']) {
                        const tone = doc.createElement('div'); tone.className = `subject-ambient-tone tone-${group}`;
                        segment.append(tone);
                    }
                    ambient.append(segment);
                }
                profile.prepend(ambient); disposers.push(() => ambient && ambient.remove());
            }
            for (const id of IDS) {
                const select = doc.getElementById(id); if (!select) continue;
                const trigger = doc.createElement('button');
                trigger.type = 'button'; trigger.id = `${id}-glass-trigger`; trigger.className = 'glass-subject-trigger';
                trigger.setAttribute('role', 'combobox'); trigger.setAttribute('aria-haspopup', 'listbox');
                trigger.setAttribute('aria-expanded', 'false'); trigger.setAttribute('aria-controls', list.id);
                const valueNode = doc.createElement('span'); valueNode.className = 'glass-subject-value';
                const icon = doc.createElement('span'); icon.className = 'glass-subject-chevron'; icon.setAttribute('aria-hidden', 'true');
                icon.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m5.5 8 4.5 4.5L14.5 8"></path></svg>';
                const previousHidden = select.hidden;
                const labels = [...doc.querySelectorAll('label')].filter(label => label.htmlFor === id);
                const item = { select, trigger, valueNode, labels, previousHidden };
                const handle = () => open(item), sync = () => refresh(select);
                // Roll back every field even if a later DOM enhancement fails.
                disposers.push(() => { trigger.removeEventListener('click', handle); select.removeEventListener('input', sync);
                    select.removeEventListener('change', sync); labels.forEach(label => { label.htmlFor = id; }); select.hidden = previousHidden; trigger.remove(); });
                fields.set(id, item); trigger.append(valueNode, icon); select.insertAdjacentElement('beforebegin', trigger);
                select.hidden = true; labels.forEach(label => { label.htmlFor = trigger.id; });
                trigger.addEventListener('click', handle); select.addEventListener('input', sync); select.addEventListener('change', sync); refresh(select);
            }
        } catch (error) {
            for (const dispose of disposers.splice(0)) { try { dispose(); } catch (_ignored) {} }
            panel.remove(); throw error;
        }
        return {
            refresh, refreshAll, close:(restoreFocus = true, immediate = false) => close(restoreFocus, immediate),
            isOpen:() => Boolean(active), contains:node => Boolean(node && (panel.contains(node) || (active && active.trigger.contains(node)))),
            destroy() {
                if (destroyed) return;
                if (active) close(false, true);
                destroyed = true; root.clearTimeout(typeTimer); cancelPanel();
                disposers.splice(0).forEach(dispose => dispose()); panel.remove();
            }
        };
    }
    root.BetterSMSSubjectPicker = { create };
})(globalThis);
