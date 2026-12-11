/* Entirely fictional test fixtures. The nonempty detention structure is
   hypothetical and must NOT be represented as a verified SMS response. */
'use strict';
const esc = x => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function date(month, day) { return `${month}-${String(day).padStart(2, '0')}`; }
function countDays(month) { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
const quizzes = [
    { day: 1, subject: 'Chinese', title: 'Fictional Chinese quiz', category: 'Quiz · Core', author: 'Added by ABC', notes: 'Practice A' },
    { day: 2, subject: 'English', title: 'Fictional English quiz', category: 'Quiz · Core', author: 'Added by ABC' },
    { day: 3, subject: 'STEAM', title: 'Fictional STEAM quiz', category: 'Quiz · Core', author: 'Added by ABC' },
    { day: 4, subject: 'Physics', title: 'Fictional X1 Physics', category: 'Quiz · X1', author: 'Added by LWY' },
    { day: 5, subject: 'Physics', title: 'Fictional X3 Physics', category: 'Quiz · X3', author: 'Added by FHM' },
    { day: 6, subject: 'ICT', title: 'Fictional ICT', category: 'Quiz · X3', author: 'Added by YMT', notes: 'Fake chapter 3' },
    { day: 7, subject: 'THS', title: 'Fictional Tourism', category: 'Quiz · X2', author: 'Added by CLY' },
    { day: 8, subject: 'Mathematics', title: 'Gp1 fictional group', category: 'Quiz · Core', author: 'Added by ABC' },
    { day: 9, subject: 'Mathematics', title: 'M2 fictional module', category: 'Quiz · Core', author: 'Added by ABC' },
    { day: 10, subject: 'Physics', title: 'Fictional conflicting author', category: 'Quiz · X3', author: 'Added by LWY' },
    { day: 11, subject: 'Other', title: 'Fictional uncertain subject', category: 'Quiz · Core', author: 'Added by ABC' }
];
function detention(month, options = {}) {
    const stated = options.statedTotal ?? 0;
    const cells = options.cells || {};
    const days = Array.from({ length: countDays(month) }, (_, i) => {
        const day = i + 1, d = date(month, day);
        const notes = day === 12 ? '<div class="student-calendar-closure"><strong>Fictional holiday</strong></div>' : '';
        const marker = day < 10 ? `<small class="calendar-school-day">Day ${((day - 1) % 6) + 1}</small>` : '';
        return `<article class="student-calendar-day${day === 12 ? ' is-non-school' : ''}"><time datetime="${d}"><strong>${day}</strong></time>${marker}${notes}${cells[day] || ''}</article>`;
    }).join('');
    return `<!doctype html><html><body><section class="student-detention-calendar student-month-calendar">
      <dl class="student-detention-summary"><div><dt>本月已出席</dt><dd>0</dd></div><div><dt>本月總數</dt><dd>${stated}</dd></div></dl>
      <div class="student-detention-legend"><span class="status-scheduled">留堂</span><span class="status-attended">已出席</span><span class="status-absent">缺席</span><span class="status-postponed">延期</span><span class="status-cancelled">已取消</span><span class="status-exempted">豁免</span></div>
      <div class="student-calendar-grid">${days}</div></section></body></html>`;
}
function quiz(month, options = {}) {
    const events = options.events === undefined ? quizzes : options.events;
    const days = Array.from({ length: countDays(month) }, (_, i) => {
        const day = i + 1, items = events.map((event, ix) => ({ event, ix })).filter(x => x.event.day === day);
        return `<div class="exam-day"><time datetime="${date(month, day)}">${day}</time><span class="calendar-school-day">Day 1</span>${items.map(({ ix, event }) => `<a class="exam-chip is-quiz" data-exam-event="fake-event-${ix}" href="#fake-event-${ix}">${esc(event.subject)}</a>`).join('')}</div>`;
    }).join('');
    const rows = events.map((event, i) => `<article id="fake-event-${i}" class="exam-event"><div><time datetime="${date(month, event.day)}">Day ${event.day}</time><span class="quiz-key">${esc(event.category)}</span></div><h3>${esc(event.subject)} · ${esc(event.title)}</h3><p class="exam-notes">${esc(event.notes || '')}</p><small>${esc(event.author || '')}</small><p><a href="#fake-event-${i}" data-exam-event="fake-event-${i}">View details</a></p></article>`).join('');
    const mobiles = events.map((event, i) => `<a class="smcal-detail-link" data-exam-event="fake-event-${i}" href="#fake-event-${i}">Fictional duplicate</a>`).join('');
    return `<!doctype html><html><body><main class="exam-page"><form class="exam-filters"><input type="month" name="month" value="${month}"></form><div class="mobile-copy">${mobiles}</div><section class="exam-month"><div class="exam-grid">${days}</div></section><div class="exam-agenda">${rows || '<p>本月沒有小測</p>'}</div></main></body></html>`;
}
module.exports = { detention, quiz, quizzes, date, countDays };
