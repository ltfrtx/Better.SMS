'use strict';
// Entirely fictional structures, not evidence of a real nonempty SMS page.
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function homework(from='2026-10-01',extra=false){
 const rows=[['2026-10-30','Chinese Language','Fictional task one','20 分鐘','ABC'],['2026-10-30','English','Fictional task two','10 分鐘','ABC'],['2026-10-31','Physics','X1 fictional task','30 分鐘','ABC'],['2026-10-31','Mathematics','Gp1 fictional task','15 分鐘','AAA'],['2026-11-01','STEAM','Fictional task five','0 分鐘','ABC'],['2026-11-02','Other','literal <img src=x onerror=alert(1)>','全日','ABC']];
 if(extra)rows.push(['2026-11-03','English','Seventh fictional task','10 分鐘','ABC']);
 const reminders=[['2026-10-30','English','Fictional reminder one','0 分鐘','ABC'],['2026-11-01','STEAM','Fictional reminder two','0 分鐘','ABC'],['2026-11-02','Other','Fictional reminder three','0 分鐘','ABC']];
 const table=(items)=>'<table><thead><tr><th>日期</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead><tbody>'+items.filter(x=>x[0]>=from).map(x=>'<tr>'+x.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 return `<!doctype html><html><head><meta charset="utf-8"><title>Fictional SMS</title></head><body><p hidden>HTML_PRIVATE_MARKER_NOT_A_RECORD</p><main class="student-record-content"><form class="student-homework-record-filter"><input type="date" name="date" value="${esc(from)}"></form><h2>功課</h2><div class="student-homework-record-table">${table(rows)}</div><h2>提醒</h2><div class="student-homework-record-table">${table(reminders)}</div></main></body></html>`;
}
function days(month){const [y,m]=month.split('-').map(Number),n=new Date(Date.UTC(y,m,0)).getUTCDate();return Array.from({length:n},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));}
function quiz(month){
 const d=days(month),date=d[2];return `<!doctype html><html><head><meta charset="utf-8"></head><body><section class="exam-page"><form class="exam-filters"><input name="month" value="${esc(month)}"></form><div class="exam-grid">${d.map(x=>`<div class="exam-day"><time datetime="${x}">${x}</time><span class="calendar-school-day">Day 1</span>${x===date?'<a class="exam-chip" data-exam-event="fiction-quiz">Quiz</a>':''}</div>`).join('')}</div><div class="exam-agenda"><article id="fiction-quiz" class="exam-event"><time datetime="${date}">Demo</time><span class="quiz-key">Quiz X1</span><h3>Physics · Fictional quiz</h3><p class="exam-notes">Fictional notes</p><small>Added by ABC</small></article></div></section></body></html>`;
}
function detention(month,mismatch=false){
 const d=days(month),date=d[3];return `<!doctype html><html><head><meta charset="utf-8"></head><body><section class="student-detention-calendar student-month-calendar"><dl class="student-detention-summary"><div><dt>本月總數</dt><dd>${mismatch?'2':'1'}</dd></div></dl><div class="student-calendar-grid">${d.map(x=>`<div class="student-calendar-day"><time datetime="${x}">${x}</time>${x===date?'<div class="student-detention-event"><span class="status-scheduled">Fictional detention</span><p>Fictional detail</p></div>':''}</div>`).join('')}</div></section></body></html>`;
}
module.exports={homework,quiz,detention};
