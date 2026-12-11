/* Read only the relevant calendar structures from inert SMS HTML. */
(function attachBetterSMSCalendarParser(root) {
    'use strict';
    const statusNames = ['scheduled', 'attended', 'absent', 'postponed', 'cancelled', 'exempted'];
    function text(node, limit = Infinity) {
        return String(node && node.textContent || '').replace(/\s+/g, ' ').trim().slice(0, limit);
    }
    function multiline(node) {
        function walk(current) {
            if (current.nodeType === 3) return current.nodeValue || '';
            if (current.nodeType !== 1) return '';
            const name = current.tagName.toLowerCase();
            if (name === 'br') return '\n';
            const value = Array.from(current.childNodes || []).map(walk).join('');
            return /^(?:p|div|li)$/.test(name) ? `${value}\n` : value;
        }
        return node ? walk(node).replace(/\r/g, '').split('\n').map(line => line.replace(/[\t ]+/g, ' ').trim()).join('\n').trim() : '';
    }
    function validMonth(month) { return /^(?:1\d{3}|2\d{3})-(?:0[1-9]|1[0-2])$/.test(String(month || '')); }
    function daysInMonth(month) {
        if (!validMonth(month)) throw new Error('月份格式無效。');
        const [y, m] = month.split('-').map(Number);
        return new Date(Date.UTC(y, m, 0)).getUTCDate();
    }
    function validDate(value) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
        const month = value.slice(0, 7), day = Number(value.slice(8));
        return validMonth(month) && day >= 1 && day <= daysInMonth(month);
    }
    function coveredDays(days, month) {
        const dates = days.map(day => day.date).filter(date => date.slice(0, 7) === month);
        const found = new Set(dates);
        return found.size === daysInMonth(month) && found.size === dates.length;
    }
    function detentionDay(node) {
        const time = node.querySelector('time[datetime]');
        const date = time && time.getAttribute('datetime');
        if (!validDate(date)) return null;
        const events = Array.from(node.querySelectorAll('.student-detention-event')).map(event => {
            const status = statusNames.find(s => event.querySelector(`.status-${s}`) || event.classList.contains(`status-${s}`)) || 'unknown';
            const label = text(event.querySelector(`[class*="status-"]`), 100);
            const detail = multiline(event);
            return { status, label, detail };
        });
        return {
            date,
            outside: node.classList.contains('is-outside-month'),
            weekend: node.classList.contains('is-weekend'),
            today: node.classList.contains('is-today'),
            nonSchool: node.classList.contains('is-non-school'),
            schoolDay: text(node.querySelector('.calendar-school-day'), 80),
            closure: text(node.querySelector('.student-calendar-closure'), 300),
            events
        };
    }
    function parseDetention(doc, month) {
        const page = doc && doc.querySelector('.student-detention-calendar.student-month-calendar');
        const grid = page && page.querySelector('.student-calendar-grid');
        if (!grid) throw new Error('未能辨識 SMS 留堂月曆，請確認已登入並重新載入。');
        const days = Array.from(grid.querySelectorAll('.student-calendar-day')).map(detentionDay).filter(Boolean);
        if (!coveredDays(days, month)) throw new Error('SMS 回傳的留堂月曆不完整或月份不符，請重新載入。');
        const summaryNode = page.querySelector('.student-detention-summary');
        const summaryParts = [];
        let statedTotal = null;
        if (summaryNode) {
            for (const part of summaryNode.querySelectorAll('div')) {
                const label = text(part.querySelector('dt'), 80);
                const value = text(part.querySelector('dd'), 20);
                if (label && value) summaryParts.push(`${label} ${value}`);
                if (/本月(?:總數|总数)|(?:monthly|this month).*total|total.*(?:month|monthly)/i.test(label) && /^\d+$/.test(value)) statedTotal = Number(value);
            }
        }
        const summary = summaryParts.length ? summaryParts.join(' · ') : text(summaryNode, 300);
        const parsedTotal = days.filter(day => day.date.slice(0, 7) === month).reduce((count, day) => count + day.events.length, 0);
        const unrecognizedStatuses = Array.from(grid.querySelectorAll('[class*="status-"]'))
            .some(node => !node.closest('.student-detention-event'));
        const incompleteEvents = days.some(day => day.events.some(event => event.status === 'unknown' || !event.label));
        const incomplete = statedTotal === null || statedTotal !== parsedTotal || unrecognizedStatuses || incompleteEvents;
        const legend = Array.from(page.querySelectorAll('.student-detention-legend span')).map(node => ({
            status: statusNames.find(s => node.classList.contains(`status-${s}`)) || 'unknown', label: text(node, 100)
        })).filter(x => x.label);
        // CSS selectors for events are based on the SMS styles, but we have no
        // real non-empty page. Surface the count/incompleteness and always
        // advise checking SMS; never silently turn an unknown structure into 0.
        return { kind: 'detention', month, days, summary, legend, statedTotal, parsedTotal, incomplete };
    }
    function quizDay(node) {
        const time = node.querySelector('time[datetime]');
        const date = time && time.getAttribute('datetime');
        if (!validDate(date)) return null;
        return {
            date,
            today: node.classList.contains('is-today'),
            holiday: node.classList.contains('is-holiday'),
            schoolDay: text(node.querySelector('.calendar-school-day'), 80),
            closure: Array.from(node.querySelectorAll('.exam-school-chip')).map(el => text(el, 180)).filter(Boolean).join(' · ')
        };
    }
    function quizEvent(node) {
        const time = node.querySelector('time[datetime]');
        const date = time && time.getAttribute('datetime');
        const title = text(node.querySelector('h3'));
        if (!validDate(date) || !title) return null;
        const match = title.match(/^(.+?)\s*[·•]\s*(.+)$/);
        return {
            date,
            subject: match ? match[1].trim() : title,
            title: match ? match[2].trim() : title,
            category: text(node.querySelector('.quiz-key'), 80),
            notes: multiline(node.querySelector('.exam-notes')),
            author: text(node.querySelector('small'), 160)
        };
    }
    function parseQuiz(doc, month) {
        const page = doc && doc.querySelector('.exam-page');
        const grid = page && page.querySelector('.exam-grid');
        const agenda = page && page.querySelector('.exam-agenda');
        if (!grid || !agenda) throw new Error('未能辨識 SMS 小測月曆，請確認已登入並重新載入。');
        const input = page.querySelector('.exam-filters input[name="month"]');
        const returnedMonth = input && input.getAttribute('value');
        if (returnedMonth && returnedMonth !== month) throw new Error('SMS 回傳的小測月曆月份不符。');
        const days = Array.from(grid.querySelectorAll('.exam-day')).map(quizDay).filter(Boolean);
        if (!coveredDays(days, month)) throw new Error('SMS 回傳的小測月曆不完整或月份不符，請重新載入。');
        const nodes = Array.from(agenda.querySelectorAll('article.exam-event'));
        const events = nodes.map(quizEvent).filter(Boolean);
        if (events.length !== nodes.length || events.some(event => event.date.slice(0, 7) !== month)) {
            throw new Error('SMS 小測資料不完整或日期不符，請重新載入。');
        }
        // The same quiz appears once in the agenda and once on the desktop
        // grid (and a third time on mobile). Verify their references without
        // counting these copies as additional quizzes.
        const ids = new Set(nodes.map(node => node.id).filter(Boolean));
        const chips = Array.from(grid.querySelectorAll('.exam-chip[data-exam-event]'));
        const chipIds = new Set(chips.map(node => node.getAttribute('data-exam-event')));
        if (ids.size !== nodes.length || chips.length !== chipIds.size || chipIds.size !== ids.size ||
            [...chipIds].some(id => !ids.has(id)) || chips.some(chip => {
                const day = chip.closest('.exam-day');
                const chipDate = day && day.querySelector('time[datetime]')?.getAttribute('datetime');
                const corresponding = nodes.find(node => node.id === chip.getAttribute('data-exam-event'));
                const eventDate = corresponding && corresponding.querySelector('time[datetime]')?.getAttribute('datetime');
                return !chipDate || chipDate !== eventDate;
            })) throw new Error('SMS 小測月曆與清單不一致，請到 SMS 核對。');
        // A broken/changed agenda must not be treated as genuinely empty.
        if (!nodes.length) {
            const raw = text(agenda, 600);
            if (!raw || !/(?:沒有|暂无|暫無|無|no\s+(?:quiz|exam|event)|nothing\s+scheduled|no\s+tests?)/i.test(raw)) {
                throw new Error('未能確認 SMS 小測清單是否完整，請重新載入。');
            }
        }
        return { kind: 'quiz', month, days, events };
    }
    function parseDocument(doc, kind, month) {
        if (!validMonth(month)) throw new Error('月份格式無效。');
        if (kind === 'detention') return parseDetention(doc, month);
        if (kind === 'quiz') return parseQuiz(doc, month);
        throw new Error('月曆類別無效。');
    }
    const api = { validMonth, daysInMonth, validDate, parseDocument };
    root.BetterSMSCalendarParser = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
