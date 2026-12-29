// ===== 설정 =====
const SB_URL = 'https://kqwpvdyitmvtthgfywvs.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtxd3B2ZHlpdG12dHRoZ2Z5d3ZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE3OTUwMzUsImV4cCI6MjEwNzM3MTAzNX0.L6hjJ-l-Cl2Iud7A9ahHHpVWFbLFTap_ihAU-6Uon7o';   // 공개해도 되는 키. 권한은 supabase/schema.sql의 규칙이 막는다.
const VERSION = 'e3c4b1959481';
const CLASS_COUNT = 12;     // 학년당 반 수
if (!window.supabase) { delete document.documentElement.dataset.auto; delete document.documentElement.dataset.consent; document.getElementById('login-btn').textContent = '불러오지 못했습니다. 새로고침하세요'; throw new Error('supabase-js 로드 실패'); }
const { createClient } = window.supabase;
// 로그인 유지: 켜면 이 브라우저에 남아 다음에 자동으로 로그인되고, 끄면 창을 닫을 때 지워진다.
const kept = () => localStorage.getItem('sp-keep') !== 'off';
const box = {
  getItem: k => sessionStorage.getItem(k) ?? localStorage.getItem(k),
  setItem: (k, v) => { (kept() ? localStorage : sessionStorage).setItem(k, v); (kept() ? sessionStorage : localStorage).removeItem(k); },
  removeItem: k => { sessionStorage.removeItem(k); localStorage.removeItem(k); },
};
// pkce: 주소에 로그인 정보가 실리지 않고, 다른 사람이 만든 로그인 주소로는 들어올 수 없다.
const sb = createClient(SB_URL, SB_KEY, { auth:{ storage:box, flowType:'pkce' } });

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let full = null, me = null, asStudent = false, subjects = [], items = [], helpers = [], staff = [], reqs = [], myReqs = [], view = 'next', editing = null;

// ===== 날짜 (항상 한국 시간) =====
const kst = iso => new Date(new Date(iso).getTime() + 9*3600e3).toISOString();      // 2027-03-02T09:00...
const dayNo = iso => Math.floor((new Date(iso).getTime() + 9*3600e3) / 86400e3);
const dday = iso => dayNo(iso) - dayNo(new Date().toISOString());
const whenText = iso => new Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul', month:'long', day:'numeric', weekday:'short', hour:'numeric', minute:'2-digit' }).format(new Date(iso));

// ===== 공통 =====
let toastTimer;
function toast(msg) { $('toast').textContent = msg; $('toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3000); }
function errText(e) {
  if (e.code === '42501') return '권한이 없습니다. 과목 담당 선생님께 확인하세요.';
  if (e.code === 'domain') return '학교 계정 이메일만 도우미로 지정할 수 있습니다.';
  if (e.code === 'P0001') return e.message;
  if (e.code === '23505') return '이미 등록되어 있습니다.';
  if (e.code === '23503') return '이 선생님의 과목이 남아 있어 삭제할 수 없습니다.';
  return '처리하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.';
}
async function run(query) { const { data, error } = await query; if (error) throw error; return data; }
// 삭제·수정이 규칙에 막히면 오류 없이 0건이 되므로, 바뀐 행이 있는지 꼭 확인한다.
async function change(query) { const rows = await run(query.select('id')); if (!rows.length) throw { code:'42501' }; }
async function act(btn, job, done) {
  if (btn.disabled) return; btn.disabled = true;
  try { await job(); await load(); if (done && me) toast(done); } catch (e) { toast(errText(e)); } finally { btn.disabled = false; }
}
// ===== 화면 전환: 누른 것이 도착한 곳의 제목이나 창으로 변한다 =====
const root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)');
let named = [], running = null;
const tag = (el, name) => { if (el) { el.style.viewTransitionName = name; named.push(el); } };
const untag = () => { named.forEach(el => el.style.viewTransitionName = ''); named = []; };
const tagCards = () => [...document.querySelectorAll('#cards .card')].slice(0, 24).forEach(c => tag(c, 'card-' + c.dataset.card));
// before: 누르기 전 요소에 이름 붙이기, update: 화면 바꾸기, after: 바뀐 요소에 같은 이름 붙이기
function morph(kind, before, update, after) {
  if (!document.startViewTransition || still.matches || root.dataset.motion === 'off') return update();
  untag(); root.dataset.vt = kind; before();
  const t = running = document.startViewTransition(() => { untag(); update(); after(); });
  t.ready.catch(() => {}); t.updateCallbackDone.catch(() => {});
  t.finished.catch(() => {}).then(() => { if (running === t) { untag(); delete root.dataset.vt; } });
}
let lastFocus;
function open(id) {
  const from = lastFocus = document.activeElement, box = $(id).querySelector('.modal');
  morph('pop', () => from !== document.body && tag(from, 'pop'), () => { $(id).classList.add('active'); $(id).querySelector('select,input,textarea,.a button').focus(); }, () => tag(box, 'pop'));
}
function closeNow() { document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('active')); lastFocus?.focus({ preventScroll:true }); }
function closeAll() { morph('pop', () => tag(document.querySelector('.modal-overlay.active .modal'), 'pop'), closeNow, () => lastFocus?.isConnected && lastFocus !== document.body && tag(lastFocus, 'pop')); }
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeAll);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.modal-overlay.active')) closeAll(); });
function ask(text, yes, job) { $('confirm-text').textContent = text; $('confirm-yes').textContent = yes; $('confirm-yes').onclick = () => { closeAll(); job(); }; open('modal-confirm'); }

// ===== 로그인 =====
// sp-who: 30분 자동 로그아웃 뒤에 같은 계정으로 한 번에 다시 들어오게 해 준다. 직접 로그아웃하면 지운다.
let gateMsg = '', onAgree = null, leaving = false;
function showGate(msg) {
  if (localStorage.getItem('sp-agreed') !== AGREE && !agreedNow()) { gateMsg = msg || ''; showConsent(null, msg); } else delete root.dataset.consent;
  const who = localStorage.getItem('sp-who'); delete root.dataset.auto; $('app').hidden = true; $('gate').hidden = false; $('gate-msg').hidden = !msg; $('gate-msg').textContent = msg || '';
  $('login-btn').disabled = false; $('login-btn').textContent = who ? who.split('@')[0] + ' 계정으로 계속하기' : '학교 구글 계정으로 로그인'; $('login-other').hidden = !who;
}
// 개인정보 동의. next가 있으면 이미 로그인한 사람이다. 동의하기 전에는 앱을 열지 않고 로그인 기록도 남기지 않는다.
const agreeBoxes = [$('agree-use'), $('agree-age')];
const checkAgree = () => { $('agree-yes').disabled = !agreeBoxes.every(c => c.checked); };
function showConsent(next, msg) {
  onAgree = next; delete root.dataset.auto; root.dataset.consent = ''; agreeBoxes.forEach(c => c.checked = false); checkAgree();
  $('consent-msg').hidden = !msg; $('consent-msg').textContent = msg || ''; $('agree-no').textContent = next ? '동의하지 않고 로그아웃' : '동의하지 않음';
}
agreeBoxes.forEach(c => { c.checked = false; c.onchange = checkAgree; });
$('consent-form').onsubmit = async e => {
  e.preventDefault(); if (!agreeBoxes.every(c => c.checked) || $('agree-yes').disabled) return;
  if (onAgree) {
    $('agree-yes').disabled = true;
    try { await agree(); } catch (x) { checkAgree(); $('consent-msg').hidden = false; $('consent-msg').textContent = errText(x); return; }
    return onAgree();
  }
  sessionStorage.setItem('sp-agree', AGREE + '|' + Date.now());
  morph('page', () => tag($('consent-title'), 'hero'), () => { showGate(gateMsg); scrollTo({ top:0, behavior:'instant' }); }, tagGate); $('login-btn').focus({ preventScroll:true });
};
$('agree-no').onclick = async () => {
  sessionStorage.removeItem('sp-agree');
  if (onAgree) { await leave(); localStorage.removeItem('sp-agreed'); clearAll(); localStorage.removeItem('sp-who'); }
  showConsent(null, '동의하지 않으면 DSA를 이용할 수 없습니다. 마음이 바뀌면 아래 두 항목에 체크하고 계속하세요.'); $('consent-title').focus();
};
async function agree() { full.agreed_at = await run(sb.rpc('sp_agree', { p_version:AGREE })); full.agreed = AGREE; localStorage.setItem('sp-agreed', AGREE); sessionStorage.removeItem('sp-agree'); }
// 이 기기에서만 로그아웃한다. 인터넷이 끊겨도 이 기기의 로그인 정보는 지워진다.
async function leave() { leaving = true; try { await sb.auth.signOut({ scope:'local' }); } catch { /* 아래에서 직접 지운다 */ } for (const s of [localStorage, sessionStorage]) Object.keys(s).filter(k => /^sb-.+-auth-token/.test(k)).forEach(k => s.removeItem(k)); leaving = false; }
// 다른 탭이나 다른 기기에서 로그아웃하면 이 화면의 내용도 바로 치운다. 다른 탭에서 다른 사람이 로그인하면 새로 연다.
const OVER = '로그인이 끝났습니다. 학교 구글 계정으로 다시 로그인하세요.';
async function over(msg) { closeNow(); clearAll(); await leave(); showGate(msg); }
sb.auth.onAuthStateChange((e, s) => { if (leaving || !uid) return; if (e === 'SIGNED_OUT') { closeNow(); clearAll(); showGate(OVER); } else if (s?.user && s.user.id !== uid) location.reload(); });
async function signIn(who) {
  touch();
  const { error } = await sb.auth.signInWithOAuth({ provider:'google', options:{ redirectTo: location.origin + location.pathname, queryParams: who ? { login_hint:who } : { prompt:'select_account' } } });
  if (error) showGate('로그인 창을 열지 못했습니다. 잠시 후 다시 시도하세요.');
}
$('login-btn').onclick = () => signIn(localStorage.getItem('sp-who'));
$('login-other').onclick = () => signIn();
$('logout-btn').onclick = async () => {
  await flush(); if (dirty()) return toast('아직 저장하지 못한 내용이 있습니다. 인터넷 연결을 확인하고 다시 로그아웃하세요.');
  await visit('out'); await leave(); localStorage.removeItem('sp-who'); morph('page', tagApp, () => { clearAll(); showGate(); }, tagGate);
};
const keepBoxes = document.querySelectorAll('[data-keep]');
keepBoxes.forEach(c => { c.checked = kept(); c.onchange = () => {
  const from = kept() ? localStorage : sessionStorage; localStorage.setItem('sp-keep', c.checked ? 'on' : 'off'); keepBoxes.forEach(x => x.checked = c.checked);
  Object.keys(from).filter(k => /^(sb-|sp-pend-)/.test(k)).forEach(k => box.setItem(k, from.getItem(k)));
  if (!c.checked) localStorage.removeItem('sp-who'); else if (full) localStorage.setItem('sp-who', full.email);
}; });
const tagGate = () => { tag($('gate-cal'), 'cal'); tag(document.querySelector('.gate h1'), 'hero'); };
const tagApp = () => { tag($('cal'), 'cal'); tag($('hero-title'), 'hero'); };
function clearAll() {
  clearTimeout(saveTimer); me = full = null; asStudent = false; rooms = {}; lastSet = null; see = 'all'; loaded = false; uid = ''; pend = { p:{}, n:{}, s:null }; prog = new Map(); notes = []; cur = null; gcLink = null; logs = { acc:[], all:[] }; talks = []; helped = []; tcur = null; talkTag = ''; talkSeq++; shown = { id:null, last:0 }; drafts.clear(); asks.clear(); answers.clear(); draftNew = null; myReqs = []; document.title = TITLE; lines.clear(); acked.clear(); dropped.clear();
  urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); for (const id of ['n-title', 'n-body', 'n-day', 'n-url', 'log-q', 'c-text', 'ask-text', 'ask-topic', 'answer-text', 'f-title', 'f-detail', 'search', 'subject-name', 'staff-name', 'staff-email']) $(id).value = ''; for (const id of ['board', 'n-list', 'n-att', 'log-table', 'mine-sum', 'set-who', 'profile-sub', 'saved', 't-list', 'c-msgs', 'c-title', 'c-sub', 'ask-about', 'ask-to', 'answer-what', 'talk-n', 'hero-title', 'hero-sub', 'soon', 'who', 'set-agree', 'gc-state', 'confirm-text', 'peek-body', 'room-list', 'day-title', 'day-sub', 'home-sub']) $(id).innerHTML = ''; $('editor').hidden = $('chat').hidden = $('talk-n').hidden = true; $('big-img').removeAttribute('src');
  for (const id of ['my-grade', 'my-class']) { localStorage.removeItem('sp-' + id); $(id).value = $(id.replace('my', 'set')).value = ''; }
  $('home-body').innerHTML = ''; $('day-cards').innerHTML = ''; items = subjects = helpers = staff = reqs = []; localStorage.removeItem('sp-last'); $('cards').innerHTML = $('cal').innerHTML = $('subjects').innerHTML = $('staff-list').innerHTML = $('req-list').innerHTML = $('req-text').value = '';
}

// 학교 공용 PC 대비: 선생님·도우미·관리자는 30분 동안 쓰지 않으면 자동 로그아웃한다.
const IDLE = 30 * 60e3;
function touch() { localStorage.setItem('sp-last', Date.now()); }
const idle = () => (full.admin || full.teacher || full.helper.length) && Date.now() - Number(localStorage.getItem('sp-last') || Date.now()) > IDLE;
async function idleOut() { if (!me || !idle()) return false; closeNow(); await Promise.race([flush(), new Promise(ok => setTimeout(ok, 2000))]); if (!me) return true; await over('30분 동안 사용하지 않아 로그아웃했습니다.'); return true; }
for (const e of ['pointerdown','keydown']) addEventListener(e, async () => { if (me && !await idleOut()) touch(); }, true);
setInterval(idleOut, 15000);

async function start() {
  const back = new URLSearchParams(location.search + '&' + location.hash.slice(1));
  const { data:{ session } } = await sb.auth.getSession();
  if (/[?&#](code|error|error_description|access_token)=/.test(location.search + location.hash)) history.replaceState(null, '', location.pathname);      // 쓰고 남은 로그인 정보를 주소에서 지운다
  if (!session) return showGate(back.get('error') ? '로그인하지 못했습니다. 학교에서 외부 앱 로그인을 막아 두었을 수 있습니다.' : back.get('code') || back.get('access_token') ? '로그인을 마치지 못했습니다. 다시 로그인하세요.' : '');
  uid = session.user?.id || ''; readPend();
  try { await pull(); } catch { return showGate('서버에 연결하지 못했습니다. 새로고침해 보세요.'); }
  if (!full.allowed) return over(full.email ? '학교 계정이 아닙니다. 학교에서 받은 구글 계정으로 로그인하세요.' : OVER);
  if (await idleOut()) return;
  if (full.agreed !== AGREE) {
    if (!agreedNow()) return showConsent(() => enter(session), full.agreed ? '안내 내용이 바뀌었습니다. 다시 읽고 동의해 주세요.' : '');
    try { await agree(); } catch (x) { return showConsent(() => enter(session), errText(x)); }
  }
  enter(session);
}
function enter(session) {
  localStorage.setItem('sp-agreed', AGREE);
  touch(); if (kept()) localStorage.setItem('sp-who', full.email);
  // 전에 이 기기에만 저장하던 '준비 완료' 표시를 계정으로 옮긴다
  try { const old = 'sp-ready-' + uid; for (const id of JSON.parse(localStorage.getItem(old)) || []) if (!prog.has(id) && items.some(a => a.id === id)) { prog.set(id, 'done'); pend.p[id] = 'done'; } localStorage.removeItem(old); } catch {}
  loaded = true; showPage();
  morph('page', () => 'consent' in root.dataset ? tag($('consent-title'), 'hero') : tagGate(), () => { delete root.dataset.auto; delete root.dataset.consent; $('gate').hidden = true; $('app').hidden = false; render(); renderManage(); if (place === 'notes') renderEditor(); countUp(); }, tagApp);
  if (dirty()) later(100);
  visit('in'); gcStart(session);
}
// 선생님·관리자가 학생 화면을 미리 볼 때는 화면에서만 학생으로 바꾼다. 실제 권한은 서버가 따로 판단한다.
const seen = () => asStudent ? { ...full, admin:false, teacher:false, own:[], helper:[] } : full;
const isStaff = () => me.admin || me.teacher;
// 미리 보기에서는 내 클래스룸 과제와 노트를 숨긴다. 다른 학생에게는 보이지 않는 것이기 때문이다.
const dayNotes = k => asStudent ? [] : notes.filter(n => n.day === k);
function preview(on) { asStudent = on; me = seen(); morph('page', () => {}, () => { history.pushState(null, '', '#home'); showPage(); render(); renderManage(); scrollTo({ top:0, behavior:'instant' }); }, () => {}); }
$('preview-off').onclick = () => preview(false);
async function pull() {
  const since = new Date(Date.now() - 180*864e5).toISOString(), t0 = Date.now(), tk = ++talkSeq; let marks, sets, room, link, saved, talk, own;
  [full, subjects, items, helpers, staff, reqs, marks, saved, sets, room, link, talk, own] = await Promise.all([
    run(sb.rpc('sp_me')),
    run(sb.from('sp_subjects').select('id,name,grade,teacher_name').order('grade').order('name')),
    run(sb.from('sp_assessments').select('id,subject_id,title,detail,class_no,due_at,posted_role').gte('due_at', since).order('due_at')),
    run(sb.from('sp_helpers').select('id,subject_id,email').order('email')),
    run(sb.from('sp_staff').select('email,name,is_teacher,is_admin').order('name')),
    run(sb.from('sp_requests').select('id,message,status,status_at,created_on,reply').order('seq', { ascending:false }).limit(200)),
    run(sb.from('sp_progress').select('assessment_id,status')),
    run(sb.from('sp_notes').select('id,title,body,day,links,files').order('updated_at', { ascending:false })),
    run(sb.from('sp_settings').select('grade,class_no,mode,rooms')),
    run(sb.from('sp_classroom').select('work_id,course_id,course_name,title,detail,link,due_at,status,submitted').gte('due_at', since)),
    run(sb.from('sp_classroom_link').select('synced_at,error')),
    run(sb.rpc('sp_talk_list', { p_tag:talkTag })),
    run(sb.rpc('sp_request_mine')),
  ]);
  myReqs = own || [];
  me = seen(); gcLink = link[0] || null; if (tk === talkSeq) setTalk(talk); const oldProg = prog, oldNotes = notes; prog = new Map(marks.map(m => [m.assessment_id, m.status]));
  // 클래스룸 과제도 수행평가와 같은 모양으로 바꿔 달력과 카드에 함께 보여 준다(본인에게만).
  for (const w of room) {
    const sid = 'gc-' + w.course_id; prog.set('gc-' + w.work_id, w.status);
    if (!subjects.some(s => s.id === sid)) subjects.push({ id:sid, name:tidy(w.course_name), full:w.course_name, grade:null, teacher_name:'' });
    items.push({ id:'gc-' + w.work_id, subject_id:sid, title:w.title, detail:w.detail, due_at:w.due_at, link:w.link, submitted:w.submitted, gc:true });
  }
  if (room.length) items.sort((a, b) => new Date(a.due_at) - new Date(b.due_at));
  // 읽는 사이에 저장이 끝났거나 아직 못 보낸 내용은 이 기기의 것이 최신이다. 방금 지운 노트는 되살리지 않는다.
  const newer = id => acked.get(id) >= t0, mineNote = n => oldNotes.find(x => x.id === n.id && newer(n.id)) || n;
  for (const [id, s] of oldProg) if (newer(id)) prog.set(id, s);
  for (const [id, s] of Object.entries(pend.p)) prog.set(id, s);
  notes = [...oldNotes.filter(n => n.blank || (newer(n.id) && !saved.some(x => x.id === n.id))), ...saved.filter(n => !dropped.has(n.id)).map(mineNote)]; for (const n of Object.values(pend.n)) { const i = notes.findIndex(x => x.id === n.id); if (i < 0) notes.unshift({ ...n }); else notes[i] = { ...n }; }
  const set = pend.s || (newer('set') ? lastSet : sets[0]); rooms = set?.rooms || sets[0]?.rooms || {}; if (set) { showSet('grade', set.grade); showSet('class', set.class_no); localStorage.setItem('sp-mode', set.mode); applyMode(); modes.forEach(m => m.value = set.mode); }
}
async function load() { await pull(); if (!full.allowed) return over(full.email ? '이 계정으로는 더 이용할 수 없습니다. 관리자에게 문의하세요.' : OVER); loaded = true; render(); renderManage(); if (place === 'notes' && !$('editor').contains(document.activeElement)) renderEditor(); }
async function refresh() { try { await load(); } catch { $('hero-title').textContent = '일정을 불러오지 못했습니다'; $('hero-sub').textContent = '인터넷 연결을 확인하고 새로고침하세요.'; } }

// ===== 달력 =====
const dateKey = iso => kst(iso).slice(0, 10);
const todayKey = () => dateKey(new Date().toISOString());
const dayText = key => new Intl.DateTimeFormat('ko-KR', { timeZone:'UTC', month:'long', day:'numeric', weekday:'long' }).format(new Date(key + 'T00:00:00Z'));
let month = todayKey().slice(0, 7), place = 'home', page = null, loaded = false;     // 보고 있는 달, 지금 페이지, 열어 둔 날짜
const PAGES = ['home', 'schedule', 'tasks', 'requests', 'talk', 'manage', 'staff', 'logins', 'profile', 'notes', 'settings'], ys = {};     // 메뉴 페이지와 페이지마다 보던 높이
const PANES = { profile:'내 페이지', notes:'노트', settings:'설정' }, sect = () => place in PANES ? 'profile' : place;     // 내 프로필 안의 세 페이지
function moveMonth(n) { const [y, m] = month.split('-').map(Number); month = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); root.dataset.dir = n > 0 ? 'next' : 'prev'; morph('cal', () => tag($('cal'), 'cal'), render, () => tag($('cal'), 'cal')); }
function monthTitle(key) { const [y, m] = key.split('-').map(Number); return y + '년 ' + m + '월'; }
// 반 일정은 과목 색으로 칠하고, 내 일정(동아리 같은 개인 과제와 노트)은 흰 바탕에 버건디 테두리로 그린다.
// 클래스룸 과제(gc)와 노트가 본인에게만 보이는 것은 서버 규칙이 막는다.
let see = 'all';
const inView = a => see === 'all' || (see === 'own') === isOwn(a);
const noun = list => list.some(a => a.gc) ? '일정' : '수행평가', nounIs = list => list.some(a => a.gc) ? '일정이' : '수행평가가';
document.querySelectorAll('[data-see]').forEach(b => b.onclick = () => { see = b.dataset.see; morph('cal', () => tag($('cal'), 'cal'), render, () => tag($('cal'), 'cal')); });
$('see-list').onchange = e => { see = e.target.value; morph('list', tagCards, render, tagCards); };
function calendar(key, list, clickable) {
  const [y, m] = key.split('-').map(Number), first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let html = [...'일월화수목금토'].map(d => '<div class="wd">' + d + '</div>').join('') + '<div class="day"></div>'.repeat(first);
  for (let d = 1; d <= last; d++) {
    const k = key + '-' + String(d).padStart(2, '0'), day = list.filter(a => dateKey(a.due_at) === k && inView(a)), on = [...day.filter(a => !isOwn(a)), ...day.filter(isOwn)], own = on.filter(isOwn).length, memo = clickable && see !== 'class' ? dayNotes(k) : [], all = on.length + memo.length;
    const cls = 'day' + (k === todayKey() ? ' now' : '') + ((first + d) % 7 < 2 ? ' off' : '');
// 한 칸에 두 개까지. 반 일정과 내 일정이 다 있으면 하나씩 보여 준다.
    const mark = (c, i, t) => '<span class="mark ' + c + '">' + icon(i) + '<span>' + esc(t) + '</span></span>', marks = on.map(a => mark((new Date(a.due_at) < Date.now() ? 'old ' : '') + (isOwn(a) ? 'own ' : '') + color(a.subject_id), isOwn(a) ? 'user' : kind(a.subject_id), subj(a.subject_id).name)), shared = on.length - own;
    marks.push(...memo.map(n => mark('own s-mine', 'pen', noteName(n)))); const two = shared > 1 && all > shared ? [marks[0], marks[shared]] : marks.slice(0, 2);
    const body = '<span class="num">' + d + '</span>' + two.join('') + (all > 2 ? '<span class="more">+' + (all - 2) + '</span>' : '');
    html += clickable ? '<button class="' + cls + '" data-day="' + k + '" aria-label="' + dayText(k) + (on.length > own ? (on.some(a => a.gc && !isOwn(a)) ? ', 반 일정 ' : ', 수행평가 ') + (on.length - own) + '개' : '') + (own ? ', 내 일정 ' + own + '개' : '') + (memo.length ? ', 내 노트 ' + memo.length + '개' : '') + '">' + body + '</button>' : '<div class="' + cls + '">' + body + '</div>';
  }
  return html + '<div class="day"></div>'.repeat((7 - (first + last) % 7) % 7);
}

// ===== 그리기 =====
const subj = id => subjects.find(s => s.id === id) || {};
// 과목 이름을 보고 색과 아이콘을 고른다. 위에서부터 먼저 맞는 것을 쓴다("중국어"가 "국어"로 잡히지 않게 순서가 중요하다).
const KINDS = [
  ['math', /수학|미적분|기하|확률|통계|대수/], ['english', /영어|영미|영문/], ['hanja', /한문|한자/], ['lang', /외국어|중국|일본|독일|프랑스|스페인|러시아|베트남|아랍/],
  ['info', /정보|컴퓨터|코딩|프로그래밍|인공지능|데이터|소프트웨어/], ['earth', /지구|우주|천문|행성|기후/], ['bio', /생명|생물|세포|유전/], ['physics', /물리|역학|전자기|양자/], ['chem', /화학|물질/], ['science', /과학|과탐|실험/],
  ['history', /역사|한국사|세계사|아시아사|국사/], ['geo', /지리|여행/], ['pe', /체육|운동|스포츠|건강|보건/], ['music', /음악|연주|합창/], ['art', /미술|디자인|드로잉/],
  ['social', /사회|정치|경제|윤리|도덕|(^|[^화])법과|시민/], ['korean', /국어|문학|독서|화법|작문|언어|매체|논술|글쓰기/], ['tech', /기술|가정|공학/], ['career', /진로|창의|자율|동아리/],
];
const kindOf = name => (KINDS.find(k => k[1].test(name || '')) || ['etc'])[0];
// 클래스룸 수업 이름에서 연도와 반을 떼어 과목만 남긴다: "2026-2 한국사(1-6)" → "한국사", 1학년 6반
const noYear = n => n.replace(/(^|\D)20\d\d(?!\d)(\s*-\s*[12](?![\d-]))?(\s*학년도)?(\s*[12]?\s*학기)?/g, '$1 ').replace(/^\s*\d\d[_.]\s*/, '');
const ROOM = [/(^|\D)([1-3])\s*학년\s*(\d{1,2})\s*반/, /(^|[^\d-])([1-3])\s*-\s*(\d{1,2})(?![\d-])/, /(^|\D)([1-3])(0[1-9]|1\d)(?!\d)/];
const classOf = n => { const s = noYear(n); for (const r of ROOM) { const m = s.match(r); if (m) return m[2] + '학년 ' + Number(m[3]) + '반'; } const m = s.match(/(\d{1,2})\s*반/); return m ? Number(m[1]) + '반' : ''; };
const tidy = n => { let s = noYear(n); for (const r of [...ROOM, /(^|\D)\d{1,2}\s*반/, /(^|\D)[1-3]\s*학년/]) s = s.replace(r, '$1 '); s = s.replace(/[([]\s*[)\]]/g, ' ').replace(/^[\s_\-,.:/]+|[\s_\-,.:/]+$/g, '').replace(/\s+/g, ' '); return s || classOf(n) || n; };
// 동아리·방과후 같은 말이 있거나, 반도 과목도 알 수 없으면 내 일정으로 본다. 틀리면 설정에서 바꾼다.
const guessOwn = n => /동아리|클럽|club|스터디|소모임|방과\s*후|캠프/i.test(n) || (!classOf(n) && ['etc', 'career'].includes(kindOf(tidy(n))));
let rooms = {};          // 직접 바꾼 구분만 담는다
const roomOf = sid => { const v = rooms[sid.slice(3)]; return ['class', 'own', 'hide'].includes(v) ? v : guessOwn(subj(sid).full || '') ? 'own' : 'class'; };
const isOwn = a => !!a.gc && roomOf(a.subject_id) === 'own';
const kind = id => kindOf(subj(id).name), color = id => String(id).startsWith('gc-') && roomOf(id) === 'own' ? 's-mine' : 's-' + kind(id);
const icon = n => '<svg class="ico" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
const canEdit = id => me.own.includes(id) || me.helper.includes(id);
const timeText = iso => new Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul', hour:'numeric', minute:'2-digit' }).format(new Date(iso));
const target = a => a.gc ? (isOwn(a) ? '내 일정' : classOf(subj(a.subject_id).full) || '반 수업') + ' (클래스룸, 나만 보임)' : subj(a.subject_id).grade + '학년 ' + (a.class_no ? a.class_no + '반' : '전체');
const leftText = iso => dday(iso) === 0 ? '오늘' : dday(iso) + '일 남음';
function mine() {
  const g = $('my-grade').value, c = $('my-class').value;
  return items.filter(a => !(a.gc && (asStudent || roomOf(a.subject_id) === 'hide')) && (!g || a.gc || String(subj(a.subject_id).grade) === g) && (!c || !a.class_no || String(a.class_no) === c));
}
let nextDue = null, slides = [], slide = 0, reqView = 'all';
// 첫 화면: 가까운 수행평가 다섯 개까지 6초마다 넘긴다. 진행 막대가 다 차면 다음으로 간다.
function renderHero() {
  if (slide >= slides.length) slide = 0;
  const n = slides[slide], d = n && dday(n.due_at), name = n && subj(n.subject_id).name;
  $('hero-title').textContent = !n ? '예정된 수행평가가 없습니다' : d === 0 ? '오늘 ' + name + (n.gc ? ' 과제가 있습니다' : ' 수행평가가 있습니다') : name + (n.gc ? ' 과제까지 ' : ' 수행평가까지 ') + d + '일';
  $('hero-sub').textContent = n ? n.title + ', ' + whenText(n.due_at) + ', ' + target(n) : me.admin && !subjects.length ? '선생님 관리에서 선생님을 등록하면 일정을 올릴 수 있습니다.' : '선생님이 일정을 올리면 여기에 표시됩니다.';
  $('hero-go').hidden = !n; if (n) { $('hero-go').href = '#day/' + dateKey(n.due_at); $('hero-go').dataset.go = dateKey(n.due_at); }
  $('hero-art').innerHTML = icon(n ? kind(n.subject_id) : 'cal');
  $('hero-ctl').hidden = slides.length < 2; $('hero-no').textContent = slide + 1; $('hero-all').textContent = slides.length;
}
function turn(n) {
  if (slides.length < 2) return;
  slide = (slide + n + slides.length) % slides.length; renderHero();
  const bar = $('hero-bar'); bar.replaceWith(bar.cloneNode()); // 막대를 처음부터 다시 채운다
  if (still.matches || root.dataset.motion === 'off') return;
  const ease = 'cubic-bezier(.2,.8,.2,1)', far = 48 * Math.sign(n);
  [...$('hero-text').children].forEach((el, i) => el.animate([{ opacity:0, transform:'translateX(' + far + 'px)' }, { opacity:1, transform:'none' }], { duration:600, delay:i * 70, easing:ease, fill:'backwards' }));
  $('hero-art').animate([{ opacity:0, transform:'translateX(' + far * 2.5 + 'px) rotate(' + Math.sign(n) * 8 + 'deg)' }, { opacity:1, transform:'none' }], { duration:900, easing:ease });
}
$('hero').addEventListener('animationend', e => { if (e.animationName === 'fill') turn(1); });
$('hero-prev').onclick = () => turn(-1); $('hero-next').onclick = () => turn(1);
$('hero-pause').onclick = e => { const off = $('hero-ctl').toggleAttribute('data-paused'), b = e.currentTarget; b.innerHTML = icon(off ? 'play' : 'pause'); b.setAttribute('aria-label', off ? '자동 넘김 시작' : '자동 넘김 멈추기'); };

// ===== 민원 =====
const STEPS = [['new', '요청 중'], ['seen', '요청 확인'], ['done', '해결']];
const dayOnly = iso => new Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul', month:'long', day:'numeric' }).format(new Date(iso));
function renderReq() {
  const count = k => reqs.filter(q => k === 'all' || q.status === k).length, staffOnly = me.teacher || me.admin;
  $('req-tabs').innerHTML = [['all', '전체'], ...STEPS].map(([k, t]) => '<button data-req="' + k + '" aria-pressed="' + (k === reqView) + '"><b>' + count(k) + '</b>' + t + '</button>').join('');
  $('req-list').innerHTML = reqs.filter(q => reqView === 'all' || q.status === reqView).map(q => { const at = STEPS.findIndex(s => s[0] === q.status);
    return '<article class="req" data-st="' + q.status + '" data-rid="' + q.id + '"><div class="req-by"><span class="badge">' + icon('user') + '</span><b>익명</b><span>' + dayOnly(q.created_on) + '</span></div><p>' + esc(q.message) + '</p>'
      + '<ol class="track" aria-label="진행 상황">' + STEPS.map(([k, t], i) => '<li' + (i <= at ? ' class="on"' : '') + (i === at ? ' aria-current="step"' : '') + '>' + t + (i === at && q.status_at ? '<small>' + dayOnly(q.status_at) + '</small>' : '') + '</li>').join('') + '</ol>'
      + (q.reply ? '<div class="req-re"><b>답변</b><p>' + esc(q.reply) + '</p></div>' : '')
      + (!staffOnly && myReqs.includes(q.id) ? '<div class="ops"><button class="btn btn-sm" data-do="req-cancel" data-id="' + q.id + '">내가 쓴 민원 취소</button></div>' : '')
      + (staffOnly ? '<div class="ops"><button class="btn btn-sm" data-do="req-reply" data-id="' + q.id + '">' + (q.reply ? '답변 고치기' : '답변 쓰기') + '</button>' + STEPS.filter(s => s[0] !== q.status).map(([k, t]) => '<button class="btn btn-sm" data-do="req-set" data-st="' + k + '" data-id="' + q.id + '">' + t + (k === 'done' ? '로' : '으로') + ' 변경</button>').join('') + '<button class="btn btn-sm btn-danger" data-do="req-del" data-id="' + q.id + '">글 삭제</button></div>' : '') + '</article>'; }).join('')
    || '<div class="empty-box">' + (!loaded ? '불러오는 중…' : reqView === 'all' ? '아직 민원이 없습니다. 첫 민원을 남겨 보세요.' : '이 단계에 있는 민원이 없습니다.') + '</div>';
}
let answering = null; const answers = new Map();      // 쓰다 만 답변은 창을 닫아도 남겨 둔다
$('answer-text').oninput = e => answers.set(answering, e.target.value);
$('answer-form').onsubmit = e => { e.preventDefault(); const id = answering, reply = $('answer-text').value.trim(); act(e.submitter, async () => { await change(sb.from('sp_requests').update({ reply }).eq('id', id)); answers.delete(id); closeNow(); }, reply ? '답변을 저장했습니다' : '답변을 지웠습니다'); };
const tagReqs = () => [...document.querySelectorAll('.req')].slice(0, 12).forEach(q => tag(q, 'req-' + q.dataset.rid));
$('req-tabs').onclick = e => { const t = e.target.closest('[data-req]'); if (!t) return; reqView = t.dataset.req; morph('list', tagReqs, renderReq, tagReqs); $('req-tabs').querySelector('[data-req="' + reqView + '"]')?.focus({ preventScroll:true }); };
function render() {
  const now = Date.now(), list = mine(), coming = list.filter(a => new Date(a.due_at) >= now);
  nextDue = coming[0] ? new Date(coming[0].due_at).getTime() : null;
  slides = coming.slice(0, 5); renderHero();
  const inMonth = list.filter(a => dateKey(a.due_at).startsWith(month)).length, fresh = reqs.filter(q => q.status === 'new').length, live = reqs.filter(q => q.status !== 'done').length;
  $('band-cal').textContent = Number(month.slice(5)) + '월에 ' + (inMonth ? inMonth + '개' : '일정 없음');
  $('band-tasks').textContent = coming.length ? coming.length + '개 예정' : '예정된 일정 없음';
  $('band-req').textContent = isStaff() ? (fresh ? '확인할 민원 ' + fresh + '건' : '새 민원 없음') : live ? live + '건 진행 중' : '누구나 남길 수 있습니다';
  $('band-own').textContent = me.own.length ? me.own.length + '개 과목' : '과목을 추가하세요';
  $('band-staff').textContent = staff.filter(s => s.is_teacher).length + '명 등록';
  const g = $('my-grade').value, c = $('my-class').value;
  $('scope').textContent = g || c ? (g ? g + '학년' : '') + (g && c ? ' ' : '') + (c ? c + '반' : '') + ' 일정만 보는 중' : '전체 학년과 반의 일정';
  $('tasks-sub').textContent = isStaff() ? '등록된 수행평가를 확인하고 내 과목의 일정을 고칠 수 있습니다.' : '끝낸 수행평가는 완료에 체크하세요. 내 페이지에서 한눈에 볼 수 있습니다.';
  const soon = coming.filter(a => dday(a.due_at) <= 3);
  $('soon').hidden = soon.length < 2;
  $('soon').textContent = '3일 안에 ' + nounIs(soon) + ' ' + soon.length + '개 있습니다: ' + soon.map(a => subj(a.subject_id).name + '(' + leftText(a.due_at) + ')').join(', ');
  // 달력
  hidePeek();
  const personal = !asStudent && (items.some(a => a.gc) || notes.some(n => n.day)); if (!personal) see = 'all'; $('cal-own').hidden = $('see-list').hidden = !personal; $('see-list').value = see; $('to-rooms').hidden = !items.some(a => a.gc);
  document.querySelectorAll('[data-see]').forEach(b => { b.classList.toggle('active', b.dataset.see === see); b.setAttribute('aria-pressed', b.dataset.see === see); });
  $('month').textContent = monthTitle(month); $('month-now').hidden = month === todayKey().slice(0, 7);
  const focusDay = document.activeElement?.dataset?.day;
  $('cal').innerHTML = calendar(month, list, true);
  if (focusDay) $('cal').querySelector('[data-day="' + focusDay + '"]')?.focus();
  // 목록
  const q = $('search').value.trim().toLowerCase();
  const shown = (view === 'next' ? coming : list.filter(a => new Date(a.due_at) < now).reverse())
    .filter(a => inView(a) && (!q || (a.title + ' ' + subj(a.subject_id).name).toLowerCase().includes(q)));
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  $('cards').innerHTML = shown.map(a => card(a)).join('')
    || '<div class="empty-box">' + (q ? '검색 결과가 없습니다. 다른 과목이나 제목으로 찾아보세요.' : see !== 'all' ? (see === 'own' ? '내 일정이' : '반 일정이') + ' 없습니다.' : view === 'next' ? '예정된 수행평가가 없습니다.' : '지난 수행평가가 없습니다.') + '</div>';
  // 권한별 메뉴
  $('add-btn').hidden = !(me.own.length || me.helper.length);
  renderDay(); renderReq();
  const role = { teacher:me.teacher, admin:me.admin, staff:isStaff(), student:!isStaff() }; document.querySelectorAll('[data-role]').forEach(el => el.hidden = !role[el.dataset.role]);
  $('band').dataset.n = $('band').querySelectorAll(':scope > :not([hidden])').length;
  $('band-mine').textContent = coming.filter(a => statusOf(a) !== 'done').length + '개 남음';
  $('nav-profile').hash = $('quick-profile').hash = tracks() ? '#profile' : '#notes'; $('tab-mine').hidden = !tracks();
  $('who').textContent = asStudent ? '미리 보기' : me.admin ? '관리자' : me.teacher ? '선생님' : me.helper.length ? '일정 도우미' : '학생';
  $('preview').hidden = !asStudent;
  $('set-who').textContent = $('profile-sub').textContent = full.email + ', ' + (full.admin ? '관리자' : full.teacher ? '선생님' : full.helper.length ? '일정 도우미' : '학생');
  renderHome(coming, fresh); renderBoard(); renderNotes(); renderGc(); renderTalk();
  if (!allowed(place)) showPage();
}
// ===== 역할별 첫 화면 =====
const canAdd = () => me.own.length || me.helper.length;
function row(a) {
  const k = dateKey(a.due_at), left = dday(a.due_at), s = subj(a.subject_id);
  return '<li class="row ' + color(a.subject_id) + readyClass(a) + '"><a href="#day/' + k + '" data-go="' + k + '"><span class="badge">' + icon(kind(a.subject_id)) + '</span><span class="row-t"><b>' + esc(a.title) + '</b><small>' + esc(s.name) + ', ' + esc(whenText(a.due_at)) + ', ' + esc(target(a)) + '</small></span></a>'
    + '<span class="left' + (left === 0 ? ' today' : left <= 3 ? ' soon' : '') + '">' + leftText(a.due_at) + '</span>' + (canEdit(a.subject_id) ? '<button class="btn btn-sm" data-do="edit" data-id="' + a.id + '">수정</button>' : '') + statusCtl(a) + '</li>';
}
function renderHome(coming, fresh) {
  const add = canAdd() ? '<button class="btn btn-primary btn-sm" data-add>일정 등록</button>' : '', tile = (to, n, t) => '<a class="tile" href="#' + to + '" data-nav><b data-n="' + n + '">' + n + '</b>' + t + '</a>';
  if (!isStaff()) {
    const week = coming.filter(a => dday(a.due_at) <= 7), rest = week.filter(a => statusOf(a) !== 'done').length;
    $('home-title').textContent = '이번 주 준비';
    $('home-sub').textContent = !week.length ? '7일 안에 예정된 수행평가가 없습니다.' : rest ? '7일 안에 준비할 ' + nounIs(week) + ' ' + rest + '개 남았습니다.' : '7일 안의 ' + (noun(week) === '일정' ? '일정을' : '수행평가를') + ' 모두 완료했습니다.';
    const news = unreadTalks().length;
    $('home-act').innerHTML = add + (news ? '<a class="btn btn-sm" href="#talk" data-nav>새 답변 ' + news + '개</a>' : '') + ($('my-grade').value && $('my-class').value ? '' : '<a class="btn btn-sm" href="#settings" data-nav>내 학년과 반 고르기</a>');
    $('home-body').innerHTML = week.length ? '<ul class="rows">' + week.map(row).join('') + '</ul>' : '<div class="empty-box">' + (coming.length ? '다음 수행평가는 ' + esc(whenText(coming[0].due_at)) + '입니다.' : '일정이 올라오면 여기에 표시됩니다.') + '</div>';
    return;
  }
  const got = unreadTalks(), own = coming.filter(a => canEdit(a.subject_id)).slice(0, 5), wait = reqs.filter(q => q.status === 'new').slice(0, 3);
  $('home-title').textContent = me.admin ? '관리자 할 일' : '선생님 할 일';
  $('home-sub').textContent = me.admin && !staff.some(s => s.is_teacher) ? '먼저 선생님을 등록하세요. 등록한 선생님만 일정을 올릴 수 있습니다.' : me.teacher && !me.own.length ? '먼저 과목을 추가하세요. 그다음 일정을 올릴 수 있습니다.' : fresh || got.length ? [fresh && '확인할 민원 ' + fresh + '건', got.length && '답할 문의 ' + got.length + '건'].filter(Boolean).join(', ') + '이 있습니다.' : '확인할 민원과 문의가 없습니다.';
  $('home-act').innerHTML = add + (me.admin ? '<a class="btn btn-sm" href="#staff" data-nav>선생님 등록</a>' : '') + (me.teacher ? '<a class="btn btn-sm" href="#manage" data-nav>과목과 도우미 관리</a>' : '') + '<button class="btn btn-sm" data-preview>학생 화면 미리 보기</button>';
  $('home-body').innerHTML = '<div class="tiles">' + (me.admin ? tile('staff', staff.filter(s => s.is_teacher).length, '등록된 선생님') : tile('manage', me.own.length, '내 과목')) + tile('tasks', coming.length, '예정된 수행평가') + tile('requests', fresh, '확인할 민원') + tile('talk', got.length, '읽지 않은 문의') + '</div>'
    + (got.length ? '<h3>답할 문의</h3><ul class="rows">' + got.slice(0, 3).map(t => '<li class="row"><span class="row-t"><b>' + esc(t.last.body) + '</b><small>' + esc(t.label) + ', ' + esc(t.who) + '</small></span><button class="btn btn-sm" data-reply="' + t.id + '">답장</button></li>').join('') + '</ul>' : '')
    + (wait.length ? '<h3>확인할 민원</h3><ul class="rows">' + wait.map(q => '<li class="row"><span class="row-t"><b>' + esc(q.message) + '</b><small>익명, ' + dayOnly(q.created_on) + '</small></span><button class="btn btn-sm" data-do="req-set" data-st="seen" data-id="' + q.id + '">요청 확인으로 변경</button></li>').join('') + '</ul>' : '')
    + (me.teacher ? '<h3>내 과목 일정</h3>' + (own.length ? '<ul class="rows">' + own.map(row).join('') + '</ul>' : '<div class="empty-box">예정된 일정이 없습니다.</div>') : '');
}
// 첫 화면에 들어올 때 할 일 숫자를 0부터 센다
function countUp() {
  if (still.matches || root.dataset.motion === 'off') return;
  document.querySelectorAll('.here .tile b').forEach(b => { const end = Number(b.dataset.n), t0 = performance.now(); if (!end) return;
    const step = t => { const k = Math.min(1, (t - t0) / 700); b.textContent = Math.round(end * (1 - (1 - k) ** 3)); if (k < 1 && b.isConnected) requestAnimationFrame(step); }; requestAnimationFrame(step); });
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-add],[data-preview],[data-reply]'); if (!t) return;
  if ('add' in t.dataset) openEdit(); else if (t.dataset.reply) { tview = 'mine'; tcur = t.dataset.reply; go('#talk', t); } else preview(true);
});
// 관리 화면은 입력 중인 글이 지워지지 않도록 자료가 바뀔 때만 다시 그린다.
function renderManage() {
  $('subjects').innerHTML = subjects.filter(s => me.own.includes(s.id)).map(subjectBox).join('') || '<div class="empty-box">아직 추가한 과목이 없습니다.</div>';
  $('staff-list').innerHTML = !me.admin ? '' : staff.map(s => '<div class="person"><span><b>' + esc(s.name) + '</b> ' + esc(s.email) + '</span>' + (s.is_admin ? '<span class="who">관리자</span>' : '<button class="btn btn-sm btn-danger" data-do="staff-del" data-id="' + esc(s.email) + '">삭제</button>') + '</div>').join('');
}
const openQ = a => talks.filter(t => t.public && t.assessment_id === a.id).length;
// big: 날짜 페이지의 큰 카드. 목록 카드는 제목을 누르면 그 날짜 페이지로 간다.
function card(a, big) {
  const s = subj(a.subject_id), past = new Date(a.due_at) < Date.now(), left = dday(a.due_at), who = a.gc ? (a.submitted ? '클래스룸에 제출함' : '아직 제출하지 않음') : esc(s.teacher_name) + ' 선생님' + (a.posted_role === 'helper' ? ' (일정 도우미가 등록)' : '');
  return '<article class="card task ' + (isOwn(a) ? 'own ' : '') + color(a.subject_id) + (big ? ' full' : '') + readyClass(a) + '" data-card="' + a.id + '"><div class="card-top"><span class="sj"><span class="badge">' + icon(kind(a.subject_id)) + '</span><span>' + esc(s.name) + (isOwn(a) ? ' <em class="mine-tag">내 일정</em>' : '') + '</span></span><span class="left' + (past ? '' : left === 0 ? ' today' : left <= 3 ? ' soon' : '') + '">' + (past ? '종료' : leftText(a.due_at)) + '</span></div>'
    + (big ? '<h2>' + esc(a.title) + '</h2>' : '<h4><a href="#day/' + dateKey(a.due_at) + '" data-go="' + dateKey(a.due_at) + '">' + esc(a.title) + '</a></h4>')
    + '<ul class="facts"><li class="when">' + icon('clock') + esc(big ? timeText(a.due_at) : whenText(a.due_at)) + '</li><li>' + icon(a.gc ? 'lock' : 'group') + esc(target(a)) + '</li><li>' + icon(a.gc ? 'check' : 'user') + who + '</li></ul>'
    + (a.detail ? '<p>' + esc(a.detail) + '</p>' : big ? '<p class="none">' + (a.gc ? '클래스룸에 적힌 설명이 없습니다.' : '선생님이 적은 안내가 아직 없습니다.') + '</p>' : '') + statusCtl(a) + '<div class="ops">'
    + (past ? '' : '<a class="btn btn-sm" target="_blank" rel="noopener" aria-label="구글 캘린더에 추가" href="' + esc(calendarUrl(a)) + '">캘린더에 추가</a>')
    + (a.link ? '<a class="btn btn-sm" target="_blank" rel="noopener noreferrer" href="' + esc(a.link) + '">클래스룸에서 열기</a>' : '')
    + (big && a.gc ? '<button class="btn btn-sm" data-room="' + esc(a.subject_id) + '" data-to="' + (isOwn(a) ? 'class' : 'own') + '">' + (isOwn(a) ? '반 일정으로 옮기기' : '내 일정으로 옮기기') + '</button>' : '') + askBtn(a) + (big && openQ(a) ? '<button class="btn btn-sm" data-open-q="' + a.id + '">공개 질문 ' + openQ(a) + '개</button>' : '')
    + (canEdit(a.subject_id) ? '<button class="btn btn-sm" data-do="edit" data-id="' + a.id + '">수정</button>' : '')
    + (me.own.includes(a.subject_id) ? '<button class="btn btn-sm btn-danger" data-do="del" data-id="' + a.id + '">삭제</button>' : '') + '</div></article>';
}
function subjectBox(s) {
  const hs = helpers.filter(h => h.subject_id === s.id);
  return '<div class="subject ' + color(s.id) + '"><h3><span class="sj"><span class="badge">' + icon(kind(s.id)) + '</span>' + esc(s.name) + ' (' + s.grade + '학년)</span><button class="btn btn-sm btn-danger" data-do="subject-del" data-id="' + s.id + '">과목 삭제</button></h3><div class="sub">일정 도우미</div>'
    + (hs.map(h => '<div class="person"><span>' + esc(h.email) + '</span><button class="btn btn-sm" data-do="helper-del" data-id="' + h.id + '">해제</button></div>').join('') || '<div class="person who">아직 지정한 도우미가 없습니다.</div>')
    + '<form class="inline" data-helper="' + s.id + '"><input type="email" required placeholder="학생의 학교 구글 계정" aria-label="도우미 이메일"><button class="btn btn-primary">도우미 지정</button></form></div>';
}
function calendarUrl(a) {
  const f = t => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, ''), t = new Date(a.due_at).getTime();
  return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action:'TEMPLATE', text:'[수행평가] ' + subj(a.subject_id).name + ' ' + a.title, dates: f(t) + '/' + f(t + 3600e3), details: a.detail });
}
// 시험 시간이 지나거나 날짜가 바뀌면 화면을 새로 그린다.
let drawnDay = todayKey();
setInterval(() => { if (me && !$('app').hidden && ((nextDue && nextDue <= Date.now()) || drawnDay !== todayKey())) { drawnDay = todayKey(); render(); } }, 5000);
$('month-prev').onclick = () => moveMonth(-1);
$('month-next').onclick = () => moveMonth(1);
$('month-now').onclick = () => { const to = todayKey().slice(0, 7), back = to < month; month = to; root.dataset.dir = back ? 'prev' : 'next'; morph('cal', () => tag($('cal'), 'cal'), render, () => tag($('cal'), 'cal')); };

// ===== 날짜 페이지 =====
const cellOf = k => $('cal').querySelector('[data-day="' + k + '"]');
const allowed = p => p === 'manage' ? !!me?.teacher : p === 'staff' ? !!me?.admin : p === 'logins' ? !!me && isStaff() : p === 'profile' ? !!me && tracks() : true;
function showPage() {
  const k = (location.hash.match(/^#day\/(\d{4}-\d{2}-\d{2})$/) || [])[1];
  page = k && !isNaN(new Date(k)) && new Date(k).toISOString().startsWith(k) ? k : null;
  place = page ? 'day' : PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  if (!allowed(place)) { place = 'home'; history.replaceState(null, '', '#home'); }      // 학생이 주소를 직접 쳐도 관리 페이지는 열리지 않는다
  document.querySelectorAll('#app > [data-on]').forEach(s => s.classList.toggle('here', s.dataset.on === sect())); hidePeek(); $('app').dataset.page = place;
  if (place in PANES) $('profile-title').textContent = PANES[place]; document.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== place);
  document.querySelectorAll('header nav a,#nav-profile,.tabs a').forEach(a => a.hash === '#' + place || (a.id === 'nav-profile' && place in PANES) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (page && page.slice(0, 7) !== month) { month = page.slice(0, 7); if (loaded) render(); }
  if (stale && loaded) { stale = false; render(); }
  if (place === 'notes') renderEditor(); if (place === 'logins') loadLogs(); if (place === 'talk') { if (loaded) renderTalk(); loadTalk(); }
  if (place === 'home' && loaded) countUp();
  renderDay(); atTop();
}
function renderDay() {
  if (!page) { $('day-cards').innerHTML = ''; return; }
  const list = mine().filter(a => dateKey(a.due_at) === page).sort((a, b) => isOwn(a) - isOwn(b)), left = dday(page + 'T00:00:00+09:00');
  $('day-title').textContent = dayText(page);
  $('day-sub').textContent = !loaded ? '일정을 불러오는 중…' : (list.length ? nounIs(list) + ' ' + list.length + '개 있습니다' : '수행평가가 없는 날입니다') + (left === 0 ? '\n오늘입니다' : left > 0 ? '\n' + left + '일 남았습니다' : '');
  $('day-cards').innerHTML = list.map(a => card(a, true)).join('') + dayNotes(page).map(n => '<button class="memo-card" data-open-note="' + n.id + '"><span class="badge">' + icon('pen') + '</span><span><b>' + esc(noteName(n)) + '</b><small>내 노트, 나만 보임' + (n.files.length ? ', 파일 ' + n.files.length + '개' : '') + (n.links.length ? ', 링크 ' + n.links.length + '개' : '') + '</small></span></button>').join('');
  $('day-add').hidden = !(me && (me.own.length || me.helper.length) && page >= todayKey());
}
// 누른 칸이나 제목이 날짜 페이지의 제목으로 변한다. 날짜 페이지 안에서 옮길 때는 기록을 쌓지 않아 뒤로 가기 한 번이면 달력이다.
function goDay(k, from) {
  const inside = !!page; ys[place] = scrollY;
  morph('go', () => tag(from, 'pick'), () => { history[inside ? 'replaceState' : 'pushState']({ day: inside ? !!history.state?.day : true }, '', '#day/' + k); showPage(); scrollTo({ top:0, behavior:'instant' }); $('day-title').focus({ preventScroll:true }); }, () => tag($('day-title'), 'pick'));
}
const title = () => place === 'home' ? $('hero-title') : place === 'day' ? $('day-title') : $(sect()).querySelector('h1');
const spot = k => place === 'schedule' && k && cellOf(k) || title();   // 화면을 옮긴 뒤 눈에 띌 자리
function arrive(k) { showPage(); scrollTo({ top: ys[place] || 0, behavior:'instant' }); spot(k)?.focus({ preventScroll:true }); hidePeek(); }
history.scrollRestoration = 'manual';
addEventListener('popstate', () => { if (!me) return; const k = page; ys[place] = scrollY; morph('go', () => tag(spot(), 'pick'), () => arrive(k), () => tag(spot(k), 'pick')); });
$('day-back').onclick = () => { if (history.state?.day) return history.back(); const k = page; morph('go', () => tag(spot(), 'pick'), () => { history.replaceState(null, '', '#schedule'); arrive(k); }, () => tag(spot(k), 'pick')); };
const nextDay = n => goDay(new Date(new Date(page).getTime() + n * 864e5).toISOString().slice(0, 10), $('day-title'));
$('day-prev').onclick = () => nextDay(-1); $('day-next').onclick = () => nextDay(1);
$('day-add').onclick = () => openEdit();
$('day-note').onclick = () => { const k = page; go('#notes', $('day-title')); newNote(k); };
$('cal').onclick = e => { const c = e.target.closest('[data-day]'); if (c) goDay(c.dataset.day, c); };
document.addEventListener('click', e => { const a = e.target.closest('[data-go]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); goDay(a.dataset.go, a); });
// 위쪽 메뉴: 누른 메뉴 글자가 도착한 곳의 제목으로 변한다.
function go(hash, from) {
  if (hash === '#' + place) return scrollTo({ top:0 });
  const tab = place in PANES && hash.slice(1) in PANES, y = tab ? scrollY : 0; ys[place] = scrollY;
  const move = () => { history.pushState(null, '', hash); showPage(); scrollTo({ top:y, behavior:'instant' }); if (!tab) title().focus({ preventScroll:true }); };
  if (tab) { const all = Object.keys(PANES); root.dataset.dir = all.indexOf(hash.slice(1)) > all.indexOf(place) ? 'next' : 'prev'; morph('tab', () => {}, move, () => {}); } else morph('go', () => tag(from, 'pick'), move, () => tag(title(), 'pick'));
}
document.addEventListener('click', e => { const a = e.target.closest('[data-nav]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); go(a.hash, a); });
$('to-top').onclick = () => scrollTo({ top:0 });
// 첫 화면 맨 위에서는 메뉴가 투명하고, 내리면 하얗게 바뀐다.
const bar = document.querySelector('header');
function atTop() { root.toggleAttribute('data-top', place === 'home' && scrollY < 24); }
addEventListener('scroll', atTop, { passive:true }); atTop();
new ResizeObserver(() => root.style.setProperty('--head', bar.offsetHeight + 'px')).observe(bar);
// 날짜에 마우스를 올리면 그날의 수행평가를 유리 카드로 띄운다.
const peek = $('peek');
if (navigator.userAgentData) root.dataset.lens = 'on';     // 가장자리 굴절은 크롬 계열만 그릴 수 있다
function hidePeek() { peek.classList.remove('on'); }
function showPeek(cell) {
  const k = cell.dataset.day, on = mine().filter(a => dateKey(a.due_at) === k && inView(a)).sort((a, b) => isOwn(a) - isOwn(b)), memo = see === 'class' ? [] : dayNotes(k), was = peek.classList.contains('on');
  $('peek-body').innerHTML = '<b class="peek-day">' + dayText(k) + '</b>' + (on.slice(0, 3).map(a => { const s = subj(a.subject_id);
    return '<div class="peek-item"><span class="tag ' + color(a.subject_id) + '">' + icon(kind(a.subject_id)) + esc(s.name) + '</span><b>' + esc(a.title) + '</b><span>' + esc(timeText(a.due_at)) + ', ' + esc(target(a)) + '</span>' + (a.detail ? '<p>' + esc(a.detail) + '</p>' : '') + '</div>'; }).join('') + memo.slice(0, 2).map(n => '<div class="peek-item"><span class="tag s-mine">' + icon('pen') + '내 노트</span><b>' + esc(noteName(n)) + '</b></div>').join('')
    || '<span class="peek-none">수행평가가 없습니다</span>') + (on.length > 3 ? '<span class="peek-none">외 ' + (on.length - 3) + '개</span>' : '');
  peek.classList.toggle('small', !on.length && !memo.length);
  const r = cell.getBoundingClientRect(), w = peek.offsetWidth, h = peek.offsetHeight, up = r.top - h - 6 > 76;
  const x = Math.max(12, Math.min(root.clientWidth - w - 12, r.left + r.width / 2 - w / 2)), y = up ? r.top - h - 6 : Math.min(innerHeight - h - 12, r.bottom + 6);
  if (!was) { peek.style.transition = 'none'; }
  peek.style.translate = x + 'px ' + y + 'px';
  peek.style.transformOrigin = (r.left + r.width / 2 - x) + 'px ' + (up ? '100%' : '0%');
  if (!was) { peek.offsetWidth; peek.style.transition = ''; }
  peek.classList.add('on');
}
$('cal').addEventListener('pointerover', e => { const c = e.target.closest('[data-day]'); if (e.pointerType !== 'mouse') return; if (c) showPeek(c); else hidePeek(); });
$('cal').addEventListener('pointerleave', hidePeek);
$('cal').addEventListener('focusin', e => { if (e.target.matches('[data-day]:focus-visible')) showPeek(e.target); });
$('cal').addEventListener('focusout', hidePeek);
addEventListener('scroll', hidePeek, { passive:true });
addEventListener('keydown', e => { if (e.key === 'Escape') hidePeek(); });
$('gate-month').textContent = monthTitle(month); $('gate-cal').innerHTML = calendar(month, [], false);

// ===== 자동 저장 =====
// 바꾼 내용은 먼저 이 기기에 적어 두고 서버로 보낸다. 인터넷이 끊겨도 다음에 이어서 저장한다.
let uid = '', pend = { p:{}, n:{}, s:null }, saving = null, saveTimer, stale = false;
let lastSet = null; const acked = new Map(), dropped = new Set();        // 서버가 저장했다고 답한 시각, 이번에 지운 노트
let prog = new Map(), notes = [], cur = null, gcLink = null, logs = { acc:[], all:[] }, logView = 'acc';
const dirty = () => Object.keys(pend.p).length || Object.keys(pend.n).length || pend.s;
function keepPend() { if (!uid) return; if (dirty()) box.setItem('sp-pend-' + uid, JSON.stringify(pend)); else box.removeItem('sp-pend-' + uid); }
function readPend() { try { pend = { p:{}, n:{}, s:null, ...JSON.parse(box.getItem('sp-pend-' + uid)) }; } catch { pend = { p:{}, n:{}, s:null }; } }
function later(ms) { keepPend(); $('saved').textContent = '저장 중…'; clearTimeout(saveTimer); saveTimer = setTimeout(flush, ms); }
async function flush() {
  clearTimeout(saveTimer); while (saving) await saving;
  if (!uid || !dirty()) return;
  const now = pend, jobs = [
    ...Object.entries(now.p).map(([id, v]) => [() => { acked.set(id, Date.now()); if (now.p[id] === v) delete now.p[id]; }, id.startsWith('gc-') ? sb.from('sp_classroom').update({ status:v }).eq('work_id', id.slice(3)) : sb.from('sp_progress').upsert({ assessment_id:id, status:v }, { onConflict:'user_id,assessment_id' })]),
    ...Object.entries(now.n).map(([id, v]) => [() => { acked.set(id, Date.now()); if (now.n[id] === v) delete now.n[id]; }, sb.from('sp_notes').upsert(v, { onConflict:'id' })]),
  ];
  if (now.s) { const v = now.s; jobs.push([() => { acked.set('set', Date.now()); lastSet = v; if (now.s === v) now.s = null; }, sb.from('sp_settings').upsert(v, { onConflict:'user_id' })]); }
  let left = false, bad = '';
  saving = Promise.all(jobs.map(async ([drop, q]) => { try { await run(q); drop(); } catch (e) { if (/^(22|23|P0)/.test(e.code || '')) { drop(); if (e.code !== '23503') bad = errText(e); } else left = true; } }));
  await saving; saving = null;
  if (now !== pend) return;        // 저장하는 사이 로그아웃했다
  keepPend(); if (bad) toast(bad);
  $('saved').textContent = left ? '저장하지 못했습니다. 연결되면 다시 저장합니다.' : bad ? '' : '저장됨';
  if (dirty()) saveTimer = setTimeout(flush, left ? 8000 : 200);
}
addEventListener('online', () => flush());
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

// ===== 수행평가 진행 상황: 진행할 → 진행 중 → 완료 =====
const tracks = () => !me.teacher;                      // 선생님 화면에는 개인 진행 표시가 없다
const statusOf = a => prog.get(a.id) || 'todo';
const readyClass = a => tracks() && statusOf(a) === 'done' ? ' ready' : '';
function statusCtl(a) {
  if (!tracks()) return ''; const s = statusOf(a), name = esc(a.title);
  return '<div class="prog"><label class="tick"><input type="checkbox" data-done="' + a.id + '"' + (s === 'done' ? ' checked' : '') + ' aria-label="' + name + ' 완료">완료</label>' + (s === 'done' ? '' : '<button class="btn btn-sm chk" data-doing="' + a.id + '" aria-pressed="' + (s === 'doing') + '" aria-label="' + name + ' 진행 중">' + icon('play') + '진행 중</button>') + '</div>';
}
const tagBoard = () => { if (place === 'profile') [...document.querySelectorAll('#board .card')].slice(0, 24).forEach(c => tag(c, 'card-' + c.dataset.card)); };
function setStatus(id, s, sel) {
  prog.set(id, s); pend.p[id] = s; later(150);
  const draw = () => { render(); (document.querySelector('.here ' + sel) || document.querySelector('.here [data-done="' + id + '"]'))?.focus({ preventScroll:true }); };
  if (place === 'profile') morph('list', tagBoard, draw, tagBoard); else draw();
}
document.addEventListener('change', e => { const id = e.target.dataset?.done; if (id) setStatus(id, e.target.checked ? 'done' : 'todo', '[data-done="' + id + '"]'); });
document.addEventListener('click', e => { const b = e.target.closest('[data-doing]'); if (b) setStatus(b.dataset.doing, b.getAttribute('aria-pressed') === 'true' ? 'todo' : 'doing', '[data-doing="' + b.dataset.doing + '"]'); });
// 끝내지 못한 지난 일정은 30일까지만, 완료한 것은 모두 보여 준다.
function renderBoard() {
  const now = Date.now(), at = a => new Date(a.due_at).getTime(), list = mine().filter(a => at(a) >= now || statusOf(a) === 'done' || at(a) > now - 30*864e5);
  const next = list.filter(a => at(a) >= now), past = list.filter(a => at(a) < now).reverse(), done = list.filter(a => statusOf(a) === 'done').length;
  $('mine-sum').innerHTML = list.length ? noun(list) + ' ' + list.length + '개 중 <b>' + done + '개</b>를 완료했습니다' : '아직 등록된 수행평가가 없습니다';
  $('mine-bar').max = list.length || 1; $('mine-bar').value = done;
  $('board').innerHTML = [['todo', '진행할 수행평가', '새 수행평가가 올라오면 여기에 표시됩니다.'], ['doing', '진행 중인 수행평가', '준비를 시작한 수행평가에서 진행 중을 누르세요.'], ['done', '완료한 수행평가', '끝낸 수행평가에 완료를 체크하세요.']].map(([k, t, none]) => {
    const on = [...next, ...past].filter(a => statusOf(a) === k);
    return '<section class="col" data-col="' + k + '"><h2>' + t + '<span>' + on.length + '</span></h2>' + (on.map(a => card(a)).join('') || '<p class="hint">' + none + '</p>') + '</section>'; }).join('');
}

// ===== 노트 =====
const note = () => notes.find(n => n.id === cur);
const urls = new Map();          // 내려받은 이미지 주소
const BUCKET = 'sp-notes', MAX = 10 * 1048576;
const noteRow = n => ({ id:n.id, title:n.title, body:n.body, day:n.day || null, links:n.links, files:n.files });
const noteName = n => n.title.trim() || n.body.trim().split('\n')[0].slice(0, 40) || '제목 없는 노트';
const shortDay = k => Number(k.slice(5, 7)) + '월 ' + Number(k.slice(8)) + '일';
function changed(n) { n.blank = false; pend.n[n.id] = noteRow(n); stale = true; later(700); renderNotes(); }
function newNote(day) { let n = notes.find(x => x.blank); if (!n) { n = { id:crypto.randomUUID(), title:'', body:'', day:null, links:[], files:[], blank:true }; notes.unshift(n); } n.day = day || n.day; cur = n.id; renderNotes(); renderEditor(); $('n-title').focus({ preventScroll:true }); if (innerWidth <= 980) $('editor').scrollIntoView({ block:'start' }); }
function renderNotes() {
  $('n-list').innerHTML = notes.map(n => '<li><button data-note="' + n.id + '"' + (n.id === cur ? ' aria-current="true"' : '') + '><b>' + esc(noteName(n)) + '</b><small>' + (n.day ? '<span class="memo">' + shortDay(n.day) + '</span>' : '') + (n.files.length ? '파일 ' + n.files.length + '개 ' : '') + (n.links.length ? '링크 ' + n.links.length + '개' : '') + '</small></button></li>').join('');
}
function renderEditor() {
  const n = note(); $('editor').hidden = !n; $('n-none').hidden = !!n; $('n-linkform').hidden = true; $('n-link').setAttribute('aria-expanded', 'false'); if (!n) return;
  $('n-title').value = n.title; $('n-body').value = n.body; $('n-day').value = n.day || ''; grow(); renderAtt();
}
function grow() { const t = $('n-body'); t.style.height = 'auto'; t.style.height = Math.max(260, t.scrollHeight + 4) + 'px'; }
const sizeText = b => b > 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(b / 1024)) + 'KB';
const siteOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
function renderAtt() {
  const n = note(); if (!n) return;
  $('n-att').innerHTML = n.files.map((f, i) => f.img ? '<figure><button data-view-file="' + i + '" aria-label="' + esc(f.name) + ' 크게 보기"><img alt="' + esc(f.name) + '" data-src="' + i + '"></button><button class="x" data-file-del="' + i + '" aria-label="' + esc(f.name) + ' 빼기">×</button></figure>'
      : '<div class="piece"><button data-view-file="' + i + '">' + icon('file') + '<span><b>' + esc(f.name) + '</b><small>' + sizeText(f.size) + ', 눌러서 내려받기</small></span></button><button class="x" data-file-del="' + i + '" aria-label="' + esc(f.name) + ' 빼기">×</button></div>').join('')
    + n.links.map((u, i) => /^https?:\/\//i.test(u) ? '<div class="piece"><a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + icon('link') + '<span><b>' + esc(siteOf(u)) + '</b><small>' + esc(u) + '</small></span></a><button class="x" data-link-del="' + i + '" aria-label="' + esc(siteOf(u)) + ' 링크 빼기">×</button></div>' : '').join('');
  $('n-att').querySelectorAll('[data-src]').forEach(async img => { try { img.src = await fileUrl(n.files[img.dataset.src]); } catch { img.alt = '이미지를 불러오지 못했습니다'; } });
}
async function fileUrl(f) {
  if (!urls.has(f.path)) urls.set(f.path, URL.createObjectURL(await run(sb.storage.from(BUCKET).download(f.path))));
  return urls.get(f.path);
}
// 사진은 긴 쪽 1600px로 줄여서 올린다. 저장 공간을 아끼고 빨리 뜬다.
async function shrink(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise(ok => c.toBlob(ok, 'image/webp', .86)); return out && out.size < file.size ? out : file;
  } catch { return file; }
}
async function addFiles(files) {
  const n = note(); if (!n) return;
  for (const file of files) {
    if (n.files.length >= 20) { toast('파일은 노트마다 20개까지 넣을 수 있습니다.'); break; }
    const small = await shrink(file);
    if (small.size > MAX) { toast(file.name + ': 10MB보다 큰 파일은 넣을 수 없습니다.'); continue; }
    if (!small.size) { toast(file.name + ': 빈 파일이거나 폴더라서 넣을 수 없습니다.'); continue; }
    // 이미지와 PDF가 아니면 그냥 '파일'로 저장해서 브라우저가 내용을 실행하지 않게 한다.
    const type = /^(image\/(png|jpeg|webp|gif)|application\/pdf)$/.test(small.type) ? small.type : 'application/octet-stream';
    let path; $('saved').textContent = '파일 올리는 중…';
    try { path = await run(sb.rpc('sp_note_slot', { p_note:n.id })); await run(sb.storage.from(BUCKET).upload(path, new Blob([small], { type }), { contentType:type })); }
    catch (e) { $('saved').textContent = ''; toast(e.code === 'P0001' ? e.message : file.name + ': 올리지 못했습니다. 인터넷 연결을 확인하세요.'); continue; }
    n.files.push({ path, name:(file.name || '붙여 넣은 이미지').slice(0, 120), size:small.size, img:type.startsWith('image/') }); changed(n); if (cur === n.id) renderAtt();
  }
}
function addLink(text) {
  const n = note(); let u = text.trim(); if (u && !/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
  try { const x = new URL(u); if (!/^https?:$/.test(x.protocol) || !x.hostname.includes('.')) throw 0; u = x.href; } catch { toast('링크 주소를 확인하세요. 예: https://www.nasa.gov'); return false; }
  if (n.links.length >= 30 || u.length > 1000) { toast('링크는 노트마다 30개까지 넣을 수 있습니다.'); return false; }
  if (!n.links.includes(u)) { n.links.push(u); changed(n); renderAtt(); } return true;
}
$('n-new').onclick = () => newNote();
$('n-list').onclick = e => { const b = e.target.closest('[data-note]'); if (!b) return; morph('list', () => tag(b.querySelector('b'), 'pick'), () => { cur = b.dataset.note; renderNotes(); renderEditor(); if (innerWidth <= 980) $('editor').scrollIntoView({ block:'start' }); else $('n-list').querySelector('[aria-current]')?.focus({ preventScroll:true }); }, () => tag($('n-title'), 'pick')); };
$('n-title').oninput = e => { const n = note(); n.title = e.target.value; changed(n); };
$('n-body').oninput = e => { const n = note(); n.body = e.target.value; grow(); changed(n); };
$('n-day').onchange = e => { const n = note(); n.day = e.target.value || null; changed(n); };
$('n-img').onclick = () => { $('n-pick').accept = 'image/*'; $('n-pick').click(); };
$('n-file').onclick = () => { $('n-pick').accept = ''; $('n-pick').click(); };
$('n-pick').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; await addFiles(fs); };
$('n-link').onclick = () => { const f = $('n-linkform'); f.hidden = !f.hidden; $('n-link').setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) $('n-url').focus(); };
$('n-linkform').onsubmit = e => { e.preventDefault(); if (addLink($('n-url').value)) { $('n-url').value = ''; $('n-linkform').hidden = true; $('n-link').setAttribute('aria-expanded', 'false'); $('n-link').focus(); } };
$('n-body').onpaste = e => { const fs = [...e.clipboardData.files], t = e.clipboardData.getData('text').trim(); if (fs.length) { e.preventDefault(); addFiles(fs); } else if (/^https?:\/\/\S+$/.test(t)) { e.preventDefault(); addLink(t); } };
$('editor').ondragover = e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); $('editor').classList.add('drop'); } };
$('editor').ondragleave = e => { if (!$('editor').contains(e.relatedTarget)) $('editor').classList.remove('drop'); };
$('editor').ondrop = e => { $('editor').classList.remove('drop'); if (e.dataTransfer.files.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); } };
async function saveAs(f) { try { const a = document.createElement('a'); a.href = await fileUrl(f); a.download = f.name + (f.img && !/\.\w{2,5}$/.test(f.name) ? '.webp' : ''); a.click(); } catch { toast('파일을 불러오지 못했습니다. 인터넷 연결을 확인하세요.'); } }
$('n-att').onclick = async e => {
  const n = note(), v = e.target.closest('[data-view-file]'), d = e.target.closest('[data-file-del]'), l = e.target.closest('[data-link-del]');
  if (l) { n.links.splice(l.dataset.linkDel, 1); changed(n); renderAtt(); }
  if (d) { const f = n.files[d.dataset.fileDel]; ask('"' + f.name + '" 파일을 노트에서 뺄까요? 되돌릴 수 없습니다.', '파일 빼기', async () => { try { await run(sb.storage.from(BUCKET).remove([f.path])); n.files = n.files.filter(x => x !== f); changed(n); renderAtt(); } catch { toast('파일을 빼지 못했습니다. 다시 시도하세요.'); } }); }
  if (v) { const f = n.files[v.dataset.viewFile]; if (!f.img) return saveAs(f); try { $('big-img').src = await fileUrl(f); $('big-img').alt = f.name; $('big-save').onclick = () => saveAs(f); open('modal-img'); } catch { toast('이미지를 불러오지 못했습니다.'); } }
};
$('n-del').onclick = () => { const n = note(), out = () => { notes = notes.filter(x => x !== n); dropped.add(n.id); delete pend.n[n.id]; keepPend(); cur = null; stale = true; renderNotes(); renderEditor(); $('n-new').focus(); };
  if (n.blank) return out();
  ask('"' + noteName(n) + '" 노트를 삭제할까요? 넣은 파일도 함께 삭제되고 되돌릴 수 없습니다.', '노트 삭제', async () => { delete pend.n[n.id]; while (saving) await saving;
    try { if (n.files.length) await run(sb.storage.from(BUCKET).remove(n.files.map(f => f.path))); await run(sb.from('sp_notes').delete().eq('id', n.id)); out(); toast('노트를 삭제했습니다'); } catch { toast('노트를 삭제하지 못했습니다. 다시 시도하세요.'); } }); };
const openNote = id => { cur = id; go('#notes'); renderNotes(); renderEditor(); };
document.addEventListener('click', e => { const b = e.target.closest('[data-open-note]'); if (b) openNote(b.dataset.openNote); });

// ===== 로그인 기록 (선생님·관리자) =====
const ROLES = { admin:'관리자', teacher:'선생님', helper:'일정 도우미', student:'학생' }, KIND = { login:'로그인', auto:'자동 로그인', logout:'로그아웃' };
function device() {
  const u = navigator.userAgent, os = /iPhone/.test(u) ? '아이폰' : /iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? '아이패드' : /Android/.test(u) ? '안드로이드' : /CrOS/.test(u) ? '크롬북' : /Windows/.test(u) ? '윈도우' : /Mac/.test(u) ? '맥' : '기타';
  return os + ', ' + (/Whale/.test(u) ? '웨일' : /SamsungBrowser/.test(u) ? '삼성 인터넷' : /Edg/.test(u) ? '엣지' : /Chrome|CriOS/.test(u) ? '크롬' : /Firefox|FxiOS/.test(u) ? '파이어폭스' : /Safari/.test(u) ? '사파리' : '기타 브라우저');
}
const visit = kind => run(sb.rpc('sp_visit', { p_kind:kind, p_device:device() })).catch(() => {});
async function loadLogs() {
  try { [logs.acc, logs.all] = await Promise.all([run(sb.from('sp_accounts').select('email,role,visits,last_at,device').order('last_at', { ascending:false }).limit(1000)), run(sb.from('sp_logins').select('id,at,email,role,kind,device').order('id', { ascending:false }).limit(500))]); renderLogs(); }
  catch { $('log-table').innerHTML = '<div class="empty-box">기록을 불러오지 못했습니다. 새로고침하세요.</div>'; }
}
function renderLogs() {
  if (!isStaff()) { $('log-table').innerHTML = ''; return; }
  const q = $('log-q').value.trim().toLowerCase(), on = logs[logView].filter(r => !q || r.email.includes(q)), acc = logView === 'acc';
  document.querySelectorAll('[data-log]').forEach(b => b.classList.toggle('active', b.dataset.log === logView));
  $('log-sum').textContent = acc ? '계정 ' + on.length + '개' : '최근 기록 ' + on.length + '건';
  $('log-table').innerHTML = !on.length ? '<div class="empty-box">' + (q ? '검색 결과가 없습니다.' : '아직 기록이 없습니다.') + '</div>'
    : '<table><thead><tr>' + (acc ? ['아이디', '구분', '마지막 접속', '접속 횟수', '기기'] : ['시각', '아이디', '구분', '내용', '기기']).map(h => '<th scope="col">' + h + '</th>').join('') + '</tr></thead><tbody>'
      + on.map(r => '<tr>' + (acc ? [r.email, ROLES[r.role], whenText(r.last_at), r.visits + '회', r.device] : [whenText(r.at), r.email, ROLES[r.role], KIND[r.kind], r.device]).map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
}
document.querySelectorAll('[data-log]').forEach(b => b.onclick = () => { logView = b.dataset.log; renderLogs(); });
$('log-q').oninput = renderLogs;

// ===== 구글 클래스룸 =====
// 로그인과 따로 허락을 받는다. 학교가 외부 앱을 막아 두어도 로그인과 다른 기능은 그대로 쓸 수 있다.
const GC_SCOPES = 'https://www.googleapis.com/auth/classroom.courses.readonly https://www.googleapis.com/auth/classroom.coursework.me.readonly';
const GC_MSG = { setup:'클래스룸 연동 준비가 아직 끝나지 않았습니다.', scope:'클래스룸 권한을 모두 허용해야 합니다. 다시 연결하면서 두 항목에 체크하세요.', expired:'연결이 끊어졌습니다. 다시 연결하세요.', off:'클래스룸 API가 꺼져 있습니다.', google:'클래스룸에서 일정을 가져오지 못했습니다. 잠시 후 다시 시도하세요.' };
async function classroom(action, more) {
  const { data, error } = await sb.functions.invoke('sp-classroom', { body:{ action, ...more } });
  if (error) { let k; try { k = (await error.context.json()).error; } catch {} throw { code:'P0001', message:GC_MSG[k] || GC_MSG.google }; }
  return data;
}
function renderGc() {
  $('set-gc').hidden = !tracks(); const on = !!gcLink;
  $('gc-state').textContent = !on ? '연결하면 제출 기한이 있는 클래스룸 과제가 내 달력에 자동으로 표시됩니다. 가져온 과제는 나만 볼 수 있습니다. 구글 심사를 받지 않은 학생 서비스라서 구글이 확인되지 않은 앱이라고 안내할 수 있습니다. 원하지 않으면 연결하지 않아도 됩니다.' : gcLink.error ? GC_MSG[gcLink.error] || GC_MSG.google : '연결됨. ' + (gcLink.synced_at ? '마지막으로 가져온 시각: ' + whenText(gcLink.synced_at) : '');
  $('set-agree').textContent = full.agreed_at ? dayOnly(full.agreed_at) + '에 동의했습니다. 철회하거나 정보를 지우려면 방침에 적힌 이메일로 요청하세요.' : '';
  const list = subjects.filter(s => s.id.startsWith('gc-')); $('set-rooms').hidden = !tracks() || !list.length;
  $('room-list').innerHTML = list.map(s => '<label class="room"><span><b>' + esc(s.name) + '</b><small>' + esc(s.full) + '</small></span><select data-room-set="' + esc(s.id) + '">' + [['class', '반 일정'], ['own', '내 일정'], ['hide', '숨기기']].map(([k, t]) => '<option value="' + k + '"' + (roomOf(s.id) === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>').join('');
  $('gc-go').textContent = !on ? '클래스룸 연결' : gcLink.error ? '다시 연결' : '지금 가져오기'; $('gc-off').hidden = !on;
}
// 같은 수업의 과제를 모두 옮긴다
function setRoom(sid, to) { rooms = { ...rooms, [sid.slice(3)]:to }; saveSet(); toast('"' + subj(sid).name + '" 수업을 ' + { class:'반 일정으로 옮겼습니다', own:'내 일정으로 옮겼습니다', hide:'숨겼습니다' }[to]); render(); }
document.addEventListener('change', e => { const sid = e.target.dataset?.roomSet; if (sid) { setRoom(sid, e.target.value); document.querySelector('[data-room-set="' + CSS.escape(sid) + '"]')?.focus({ preventScroll:true }); } });
document.addEventListener('click', e => { const b = e.target.closest('[data-room]'); if (b) { const sid = b.dataset.room; setRoom(sid, b.dataset.to); $('day-cards').querySelector('[data-room="' + CSS.escape(sid) + '"]')?.focus({ preventScroll:true }); } });
$('out-others').onclick = e => act(e.currentTarget, async () => { const { error } = await sb.auth.signOut({ scope:'others' }); if (error) throw error; }, '다른 기기에서 모두 로그아웃했습니다');
$('gc-go').onclick = async e => {
  const b = e.currentTarget;
  if (gcLink && !gcLink.error) return act(b, () => classroom('sync'), '클래스룸 일정을 가져왔습니다');
  await flush(); sessionStorage.setItem('sp-gc', '1');
  const { error } = await sb.auth.signInWithOAuth({ provider:'google', options:{ redirectTo:location.origin + location.pathname, scopes:GC_SCOPES, queryParams:{ access_type:'offline', prompt:'consent', login_hint:full.email } } });
  if (error) toast('구글 창을 열지 못했습니다. 잠시 후 다시 시도하세요.');
};
$('gc-off').onclick = e => { const b = e.currentTarget; ask('구글 클래스룸 연결을 끊을까요? 가져온 일정이 이 사이트에서 사라집니다. 클래스룸의 과제는 그대로입니다.', '연결 끊기', () => act(b, () => classroom('disconnect'), '연결을 끊었습니다')); };
async function gcStart(session) {
  const asked = sessionStorage.getItem('sp-gc'); sessionStorage.removeItem('sp-gc');
  try {
    if (asked && session.provider_refresh_token) { go('#settings'); toast('클래스룸 일정을 가져오는 중입니다'); try { await classroom('connect', { token:session.provider_refresh_token }); } finally { await sb.auth.refreshSession(); /* 구글 연결 정보를 브라우저에 남기지 않는다 */ } await load(); toast('클래스룸을 연결했습니다'); }
    else if (gcLink && !gcLink.error && Date.now() - new Date(gcLink.synced_at || 0) > 10*60e3) { await classroom('sync'); await load(); }
  } catch (e) { if (asked) toast(errText(e)); await refresh(); }
}

// ===== 문의 =====
// 누가 무엇을 볼 수 있는지는 서버 함수(sp_talk_*)가 정한다. 화면은 받은 것만 그린다.
let talks = [], helped = [], tcur = null, tview = 'mine', talkTag = '', talkSeq = 0, shown = { id:null, last:0 };
const drafts = new Map(), lines = new Map(), TO = { teacher:'담당 선생님', helper:'일정 도우미', admin:'관리자' };
const roleIn = t => asStudent && t.role !== 'asker' ? null : t.role;                    // 학생 화면 미리 보기에서는 답하는 쪽 대화를 숨긴다
const myTalk = t => !!roleIn(t) && (t.role !== 'admin' || t.to === 'admin');            // 관리자는 모든 공개 질문에 답할 수 있지만 알림은 자기 앞으로 온 것만 받는다
const unreadTalks = () => talks.filter(t => t.unread && myTalk(t));
const lastLine = id => lines.get(id)?.at(-1).n || 0;                                    // 이 대화에서 화면이 받아 둔 마지막 글
function setTalk(r) { if (!r || r.same) return false; talkTag = r.tag; talks = r.threads; helped = r.helped; return true; }
async function loadTalk() {
  const my = ++talkSeq;
  try {
    const r = await run(sb.rpc('sp_talk_list', { p_tag:talkTag })); if (my !== talkSeq || !me) return;
    if (!r) return refresh();      // 접속이 끝났다. load()가 로그인 화면으로 보낸다
    if (setTalk(r)) { renderTalk(); if (place === 'home') render(); }
    await loadLines();
  } catch { /* 다음 차례에 다시 확인한다 */ }
}
// 글은 열어 둔 대화의 것만 읽는다
async function loadLines() {
  const id = tcur, t = talks.find(x => x.id === id); if (!t || lastLine(id) >= t.last.n) return;
  const r = await run(sb.rpc('sp_talk_open', { p_thread:id })); if (!me || !r || r.at(-1).n < lastLine(id)) return;
  lines.set(id, r); if (tcur === id) renderTalk();
}
let talkTick = 0;       // 문의 페이지에서는 5초마다, 다른 페이지에서는 1분마다 새 글을 확인한다
setInterval(() => { talkTick++; if (me && !document.hidden && !$('app').hidden && (place === 'talk' || talkTick % 12 === 0)) loadTalk(); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && me && place === 'talk') loadTalk(); });

const msgTime = m => m.at ? whenText(m.at) : dayOnly(m.day);
// 답하는 사람이 적은 주소만 누를 수 있게 한다. 익명 질문의 주소는 글자로만 보인다.
const msgBody = m => m.role === 'asker' ? esc(m.body) : m.body.split(/(https?:\/\/[^\s<>"'ㄱ-힣]*[^\s<>"'ㄱ-힣.,!?)])/).map((x, i) => i % 2 ? '<a href="' + esc(x) + '" target="_blank" rel="noopener noreferrer">' + esc(x) + '</a>' : esc(x)).join('');
const msgItem = (m, isNew) => '<li class="msg' + (m.me ? ' me' : '') + (isNew ? ' in' : '') + '"><span class="msg-by">' + esc(m.me ? '나' : m.name) + '</span><p>' + msgBody(m) + '</p><time>' + esc(msgTime(m)) + '</time></li>';
// 진행 상태: 묻는 쪽과 답하는 쪽에서 부르는 말이 다르다
const answerer = t => !!roleIn(t) && t.role !== 'asker';
const needsMe = t => answerer(t) && myTalk(t) && t.wait && !t.done;
const talkState = t => t.done ? ['ok', '해결'] : t.wait ? ['wait', needsMe(t) ? '답변 필요' : '답변 대기'] : ['re', '답변함'];
const inTalk = t => tview === 'open' ? t.public : tview === 'wait' ? needsMe(t) : myTalk(t);
const TITLE = document.title;
function renderTalk() {
  if (!me) return;
  const n = unreadTalks().length, waits = talks.filter(needsMe).length, answers = isStaff() || me.helper.length > 0; if (tview === 'wait' && !answers) tview = 'mine';
  const list = talks.filter(inTalk), staffSide = isStaff(); document.title = (n ? '(' + n + ') ' : '') + TITLE;
  const waitBtn = document.querySelector('[data-talk=wait]'); waitBtn.hidden = !answers; waitBtn.textContent = '답변 필요' + (waits ? ' ' + waits : ''); document.querySelector('[data-talk=mine]').textContent = staffSide ? '전체 문의' : '내 문의';
  $('talk-n').textContent = n || ''; $('talk-n').hidden = !n; $('nav-talk').setAttribute('aria-label', n ? '문의, 읽지 않은 대화 ' + n + '개' : '문의');
  $('talk-sub').textContent = staffSide ? '받은 문의에 답하고, 공개 질문에 답을 남깁니다.' : me.helper.length ? '받은 문의에 답하고, 담당 선생님과 관리자에게 직접 물어봅니다.' : '수행평가나 사이트 이용에 대해 담당 선생님, 일정 도우미, 관리자에게 직접 물어봅니다.';
  $('t-new').hidden = !askable().length;
  document.querySelectorAll('[data-talk]').forEach(b => { const on = b.dataset.talk === tview; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
  const keep = document.activeElement?.dataset?.thread;
  $('t-list').innerHTML = list.map(t => { const m = t.last, isNew = t.unread && myTalk(t);
    return '<li><button data-thread="' + t.id + '"' + (t.id === tcur ? ' aria-current="true"' : '') + '><span class="st st-' + talkState(t)[0] + '">' + talkState(t)[1] + '</span><b>' + esc(t.label) + '</b><small>' + (isNew ? '<span class="new">새 글</span>' : '') + esc((m.me ? '나' : m.name) + ': ' + m.body.replace(/\s+/g, ' ')) + '</small></button></li>'; }).join('');
  if (keep) $('t-list').querySelector('[data-thread="' + keep + '"]')?.focus({ preventScroll:true });
  const t = talks.find(x => x.id === tcur && (x.public || roleIn(x)));
  $('chat').hidden = !t; $('t-help').hidden = !!t;
  $('t-none').textContent = list.length ? '대화를 고르면 여기에 표시됩니다.' : tview === 'open' ? '아직 공개 질문이 없습니다.' : tview === 'wait' ? '답변할 문의가 없습니다.' : staffSide ? '받은 문의가 없습니다. 학생이 문의를 보내면 여기에 표시됩니다.' + (askable().length ? '' : ' 관리자 계정은 문의를 받는 쪽이라 새 문의를 쓰지 않습니다. 학생에게 보이는 모습은 첫 화면의 학생 화면 미리 보기에서 확인하세요.') : "아직 문의가 없습니다. '새 문의'를 누르거나 수행평가 카드에서 '문의하기'를 누르세요.";
  if (!t) { shown = { id:null, last:0 }; return; }
  const r = roleIn(t), all = lines.get(t.id) || [], last = lastLine(t.id), same = shown.id === t.id, box = $('c-msgs'), first = !same || !shown.last, end = first || atEnd;
  $('c-title').textContent = t.label;
  $('c-sub').textContent = t.public ? '공개 질문, ' + (r === 'asker' ? '내가 씀' : '익명') + ', 받는 사람: ' + TO[t.to] : r === 'asker' ? '비공개, 받는 사람: ' + TO[t.to] + (t.to === 'helper' ? ' (담당 선생님도 봅니다)' : '') : '비공개, ' + t.who + '님의 문의' + (r === 'teacher' && t.to === 'helper' ? ' (받는 사람: 일정 도우미)' : '');
  // 새 글만 덧붙인다. 전체를 다시 그리면 화면 읽기 프로그램이 처음부터 다시 읽는다.
  if (first) box.innerHTML = all.map(m => msgItem(m)).join(''); else if (last > shown.last) box.insertAdjacentHTML('beforeend', all.filter(m => m.n > shown.last).map(m => msgItem(m, true)).join(''));
  if (end) box.scrollTop = box.scrollHeight;
  $('c-form').hidden = !r; $('c-no').hidden = !!r; $('c-done').hidden = !r; $('c-done').textContent = t.done ? '다시 열기' : '해결로 표시'; $('c-del').hidden = !((r === 'asker' && !t.answered) || (t.public && (r === 'teacher' || r === 'admin')));
  if (!same) { $('c-text').value = drafts.get(t.id) || ''; growMsg(); }
  shown = { id:t.id, last };
  if (t.unread && r && last >= t.last.n && place === 'talk' && !document.hidden) { t.unread = false; run(sb.rpc('sp_talk_read', { p_thread:t.id, p_n:last })).then(renderTalk, () => {}); }
}
// 맨 아래를 보고 있었으면 새 글이 오거나 창 크기가 바뀌어도 맨 아래에 머문다. 위를 읽는 중이면 그대로 둔다.
let atEnd = true;
$('c-msgs').onscroll = e => { const x = e.target; atEnd = x.scrollHeight - x.scrollTop - x.clientHeight < 60; };
new ResizeObserver(() => { if (atEnd) $('c-msgs').scrollTop = $('c-msgs').scrollHeight; }).observe($('c-msgs'));
function growMsg() { const x = $('c-text'); x.style.height = 'auto'; x.style.height = Math.min(160, x.scrollHeight + 2) + 'px'; }
function pickTalk(id) { tcur = id; renderTalk(); loadLines().catch(x => toast(errText(x))); if (innerWidth <= 980) $('chat').scrollIntoView({ block:'start' }); }
$('t-list').onclick = e => { const b = e.target.closest('[data-thread]'); if (b) morph('list', () => tag(b.querySelector('b'), 'pick'), () => pickTalk(b.dataset.thread), () => tag($('c-title'), 'pick')); };
document.querySelectorAll('[data-talk]').forEach(b => b.onclick = () => { tview = b.dataset.talk; const t = talks.find(x => x.id === tcur); if (t && !inTalk(t)) tcur = null; renderTalk(); });
$('c-text').oninput = e => { drafts.set(tcur, e.target.value); growMsg(); };
$('c-text').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover:hover)').matches) { e.preventDefault(); $('c-form').requestSubmit(); } };
$('c-form').onsubmit = async e => {
  e.preventDefault(); const id = tcur, body = $('c-text').value.trim(), b = $('c-send'); if (!body || b.disabled) return; b.disabled = true;
  try { await run(sb.rpc('sp_talk_say', { p_thread:id, p_body:body })); if (drafts.get(id)?.trim() === body) drafts.delete(id); if (tcur === id && $('c-text').value.trim() === body) { $('c-text').value = ''; growMsg(); } await loadTalk(); $('c-msgs').scrollTop = $('c-msgs').scrollHeight; }
  catch (x) { toast(errText(x)); } finally { b.disabled = false; $('c-text').focus({ preventScroll:true }); }
};
$('c-done').onclick = async e => { const b = e.currentTarget, t = talks.find(x => x.id === tcur); if (!t || b.disabled) return; const done = !t.done; b.disabled = true; try { await run(sb.rpc('sp_talk_done', { p_thread:t.id, p_done:done })); await loadTalk(); toast(done ? '해결로 표시했습니다' : '문의를 다시 열었습니다'); } catch (x) { toast(errText(x)); } finally { b.disabled = false; } };
$('c-del').onclick = () => { const id = tcur; ask('이 문의를 삭제할까요? 되돌릴 수 없습니다.', '문의 삭제', async () => { try { await run(sb.rpc('sp_talk_delete', { p_thread:id })); lines.delete(id); if (tcur === id) tcur = null; await loadTalk(); toast('문의를 삭제했습니다'); } catch (x) { toast(errText(x)); } }); };

// 문의하기 창. 무엇에 대한 문의인지에 따라 받는 사람이 정해진다: a:수행평가, s:과목 전체, site:사이트 이용(관리자에게)
const asks = new Map(); let askKey = '';      // 보내기 전에 창을 닫아도 쓰던 글을 남겨 둔다
const askAdmin = () => !full.admin || asStudent;
const notMine = id => !me.own.includes(id);
const bare = n => n.replace(/[\s\dⅠⅡ]/g, '');
const askSubjects = () => subjects.filter(s => !s.id.startsWith('gc-') && notMine(s.id));
const askable = () => [...items.filter(a => !a.gc && notMine(a.subject_id) && new Date(a.due_at) >= Date.now()).map(a => ['a:' + a.id, subj(a.subject_id).name + ', ' + a.title]),
  ...askSubjects().map(s => ['s:' + s.id, s.name + ' 과목 (' + s.grade + '학년, ' + s.teacher_name + ' 선생님)']), ...(askAdmin() ? [['site', '사이트 이용']] : [])];
const askBtn = a => a.gc ? (isOwn(a) || !askable().length ? '' : '<button class="btn btn-sm" data-ask="' + a.id + '">문의하기</button>') : notMine(a.subject_id) ? '<button class="btn btn-sm" data-ask="' + a.id + '">문의하기</button>' : '';
const askWho = () => { const to = $('ask-to').value; $('ask-who').textContent = (to === 'teacher' ? '나와 담당 선생님만' : to === 'helper' ? '나, 일정 도우미, 담당 선생님만' : '나와 관리자만') + ' 봅니다. 내 학교 아이디가 표시됩니다.'; };
$('ask-to').onchange = askWho;
function askAbout() {
  const v = $('ask-about').value, sid = v[0] === 'a' ? items.find(a => a.id === v.slice(2))?.subject_id : v.startsWith('s:') ? v.slice(2) : '', to = [];
  if (sid) { to.push(['teacher', '담당 선생님 (' + subj(sid).teacher_name + ')']); if (helped.includes(sid) && !me.helper.includes(sid)) to.push(['helper', '일정 도우미']); }
  if (v && askAdmin()) to.push(['admin', '관리자']);
  $('ask-to').innerHTML = to.map(([k, x]) => '<option value="' + k + '">' + esc(x) + '</option>').join('');
  $('ask-title-f').hidden = !v || v[0] === 'a'; $('ask-to-f').hidden = $('ask-open').hidden = !v; askWho();
}
$('ask-about').onchange = askAbout;
for (const k of ['ask-text', 'ask-topic']) $(k).oninput = () => asks.set(askKey, { text:$('ask-text').value, topic:$('ask-topic').value });
document.addEventListener('click', e => {
  const q = e.target.closest('[data-open-q]'); if (q) { const t = talks.find(x => x.public && x.assessment_id === q.dataset.openQ); tview = 'open'; tcur = t?.id || null; return go('#talk', q); }
  const b = e.target.closest('[data-ask]'); if (!b) return;
  const a = items.find(x => x.id === b.dataset.ask), opts = askable(); let pick = '', topic = '';
  if (a?.gc) {      // 클래스룸 과제: 같은 이름의 과목이 하나 등록되어 있으면 그 선생님에게, 아니면 관리자에게
    const same = askSubjects().filter(s => bare(s.name) === bare(subj(a.subject_id).name));
    pick = same.length === 1 ? 's:' + same[0].id : askAdmin() ? 'site' : ''; topic = (pick === 'site' ? subj(a.subject_id).name + ' ' : '') + a.title;
  } else if (a) { pick = 'a:' + a.id; if (!opts.some(o => o[0] === pick)) opts.unshift([pick, subj(a.subject_id).name + ', ' + a.title]); }
  else if (opts.length === 1) pick = opts[0][0];
  $('ask-gc').hidden = !a?.gc; $('ask-link').removeAttribute('href'); if (a?.link) $('ask-link').href = a.link;
  $('ask-about').innerHTML = '<option value="">고르세요</option>' + opts.map(([k, x]) => '<option value="' + k + '">' + esc(x) + '</option>').join(''); $('ask-about').value = pick;
  askKey = b.dataset.ask; const old = asks.get(askKey); $('ask-text').value = old?.text || ''; $('ask-topic').value = (old?.topic ?? topic).slice(0, 40);
  $('ask-form').querySelector('[name=ask-open][value=""]').checked = true; $('ask-err').hidden = true; askAbout(); open('modal-ask');
});
$('ask-form').onsubmit = async e => {
  e.preventDefault(); const b = $('ask-send'), v = $('ask-about').value, topic = $('ask-topic').value.trim(), body = $('ask-text').value.trim(), fail = (m, el) => { $('ask-err').textContent = m; $('ask-err').hidden = false; el?.focus(); };
  if (b.disabled) return; if (!v) return fail('무엇에 대한 문의인지 고르세요.', $('ask-about')); if (v[0] !== 'a' && !topic) return fail('제목을 입력하세요.', $('ask-topic')); if (!body) return fail('내용을 입력하세요.', $('ask-text')); b.disabled = true;
  try {
    const id = await run(sb.rpc('sp_talk_start', { p_assessment:v[0] === 'a' ? v.slice(2) : null, p_subject:v.startsWith('s:') ? v.slice(2) : null, p_topic:v[0] === 'a' ? null : topic, p_to:$('ask-to').value, p_public:$('ask-form').querySelector(':checked[name=ask-open]').value === '1', p_body:body }));
    asks.delete(askKey); closeNow(); tview = 'mine'; tcur = id; await loadTalk(); if (place === 'talk') renderTalk(); else go('#talk'); toast('문의를 보냈습니다. 답변이 오면 메뉴에 숫자로 알려 드립니다.');
  } catch (x) { fail(errText(x)); } finally { b.disabled = false; }
};

// ===== 일정 등록·수정 =====
let draftNew = null;      // 새 일정을 쓰다가 창을 닫아도 제목과 안내를 남겨 둔다
$('edit-form').oninput = () => { if (!editing) draftNew = { title:$('f-title').value, detail:$('f-detail').value }; };
function openEdit(a) {
  editing = a || null; $('edit-title').textContent = a ? '일정 수정' : '일정 등록'; $('edit-err').hidden = true;
  $('f-subject').innerHTML = subjects.filter(s => canEdit(s.id)).map(s => '<option value="' + s.id + '">' + esc(s.name) + ' (' + s.grade + '학년)</option>').join('');
  if (a) $('f-subject').value = a.subject_id;
  const d = a ? null : draftNew;
  $('f-title').value = a?.title || d?.title || ''; $('f-detail').value = a?.detail || d?.detail || ''; $('f-class').value = a?.class_no || ''; $('f-due').value = a ? kst(a.due_at).slice(0,16) : page && page >= todayKey() ? page + 'T09:00' : '';
  open('modal-edit');
}
$('add-btn').onclick = () => openEdit();
$('edit-form').onsubmit = async e => {
  e.preventDefault(); const btn = $('edit-save'); if (btn.disabled) return;
  const row = { subject_id: $('f-subject').value, title: $('f-title').value.trim(), detail: $('f-detail').value.trim(), class_no: Number($('f-class').value) || null, due_at: $('f-due').value + ':00+09:00' };
  const fail = m => { $('edit-err').textContent = m; $('edit-err').hidden = false; };
  if (!row.title) return fail('제목을 입력하세요.');
  if (!editing && new Date(row.due_at) < Date.now()) return fail('이미 지난 시간입니다. 날짜를 확인하세요.');
  btn.disabled = true;
  try {
    await change(editing ? sb.from('sp_assessments').update(row).eq('id', editing.id) : sb.from('sp_assessments').insert(row));
    if (!editing) draftNew = null; closeAll(); toast(editing ? '일정을 수정했습니다' : '일정을 등록했습니다'); await refresh();
  } catch (err) { fail(errText(err)); } finally { btn.disabled = false; }
};

// ===== 버튼 처리 =====
document.addEventListener('click', e => {
  const b = e.target.closest('[data-do]'); if (!b) return; const id = b.dataset.id, a = items.find(x => x.id === id);
  if (b.dataset.do === 'edit') openEdit(a);
  if (b.dataset.do === 'del') ask('"' + a.title + '" 일정을 삭제할까요?', '일정 삭제', () => act(b, () => change(sb.from('sp_assessments').delete().eq('id', id)), '일정을 삭제했습니다'));
  if (b.dataset.do === 'subject-del') { const n = items.filter(x => x.subject_id === id).length; ask(subj(id).name + ' 과목을 삭제할까요? 등록된 일정 ' + n + '개와 도우미 지정, 이 과목으로 주고받은 문의도 함께 삭제됩니다.', '과목 삭제', () => act(b, () => change(sb.from('sp_subjects').delete().eq('id', id)), '과목을 삭제했습니다')); }
  if (b.dataset.do === 'helper-del') act(b, () => change(sb.from('sp_helpers').delete().eq('id', id)), '도우미를 해제했습니다');
  if (b.dataset.do === 'req-set') act(b, () => change(sb.from('sp_requests').update({ status: b.dataset.st }).eq('id', id)), '진행 상황을 바꿨습니다');
  if (b.dataset.do === 'req-cancel') ask('이 민원을 취소할까요? 쓴 글이 삭제되고 되돌릴 수 없습니다.', '민원 취소', () => act(b, () => run(sb.rpc('sp_request_cancel', { p_id:id })), '민원을 취소했습니다'));
  if (b.dataset.do === 'req-reply') { const q = reqs.find(x => x.id === id); answering = id; $('answer-what').textContent = q.message; $('answer-text').value = answers.get(id) ?? q.reply; open('modal-answer'); }
  if (b.dataset.do === 'req-del') ask('이 민원을 삭제할까요?', '글 삭제', () => act(b, () => change(sb.from('sp_requests').delete().eq('id', id)), '민원을 삭제했습니다'));
  if (b.dataset.do === 'staff-del') ask(id + ' 선생님을 명단에서 삭제할까요?', '선생님 삭제', () => act(b, () => run(sb.from('sp_staff').delete().eq('email', id)), '선생님을 삭제했습니다'));
});
document.addEventListener('submit', e => {
  const f = e.target, btn = f.querySelector('button:not([type])');
  if (f.dataset.helper) { e.preventDefault(); const email = f.querySelector('input').value.trim().toLowerCase();
    act(btn, async () => { try { await run(sb.from('sp_helpers').insert({ subject_id: f.dataset.helper, email })); } catch (x) { throw x.code === '42501' ? { code:'domain' } : x; } }, '도우미를 지정했습니다'); }
  if (f.id === 'req-form') { e.preventDefault(); const message = $('req-text').value.trim(); if (!message) return toast('내용을 입력하세요.'); act(btn, async () => { await run(sb.from('sp_requests').insert({ message })); f.reset(); reqView = 'all'; }, '민원을 남겼습니다'); }
  if (f.id === 'subject-form') { e.preventDefault(); act(btn, async () => { await run(sb.from('sp_subjects').insert({ name: $('subject-name').value.trim(), grade: Number($('subject-grade').value) })); f.reset(); }, '과목을 추가했습니다'); }
  if (f.id === 'staff-form') { e.preventDefault(); act(btn, async () => { await run(sb.from('sp_staff').insert({ email: $('staff-email').value.trim().toLowerCase(), name: $('staff-name').value.trim() })); f.reset(); }, '선생님을 등록했습니다'); }
});
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { view = b.dataset.view; morph('list', tagCards, render, tagCards); });
$('search').oninput = () => me && render();

// ===== 학년·반, 화면 색 기억 =====
const classes = Array.from({ length: CLASS_COUNT }, (_, i) => '<option value="' + (i+1) + '">' + (i+1) + '반</option>').join('');
$('my-class').innerHTML = '<option value="">전체 반</option>' + classes; $('f-class').innerHTML = '<option value="">학년 전체</option>' + classes;
$('set-class').innerHTML = $('my-class').innerHTML;
const showSet = (k, v) => { $('my-' + k).value = $('set-' + k).value = v || ''; localStorage.setItem('sp-my-' + k, v || ''); };
const modes = document.querySelectorAll('[data-mode]');
function saveSet() { if (!me) return; pend.s = { grade:Number($('my-grade').value) || null, class_no:Number($('my-class').value) || null, mode:localStorage.getItem('sp-mode') || 'light', rooms }; later(150); }
for (const k of ['grade', 'class']) { showSet(k, localStorage.getItem('sp-my-' + k)); for (const p of ['my-', 'set-']) $(p + k).onchange = e => { showSet(k, e.target.value); saveSet(); morph('list', tagCards, render, tagCards); }; }
modes.forEach(m => { m.value = applyMode(); m.onchange = () => { localStorage.setItem('sp-mode', m.value); applyMode(); modes.forEach(x => x.value = m.value); saveSet(); }; });

// 움직임 끄기: 버튼 효과와 화면 전환을 모두 멈춘다.
const motionBtns = document.querySelectorAll('[data-motion]:not(html)');
const showMotion = () => motionBtns.forEach(b => b.textContent = root.dataset.motion === 'off' ? '움직임 켜기' : '움직임 끄기');
motionBtns.forEach(b => b.onclick = () => { const off = root.dataset.motion !== 'off'; if (off) { root.dataset.motion = 'off'; $('hero').getAnimations({ subtree:true }).forEach(x => x.cancel()); } else delete root.dataset.motion; localStorage.setItem('sp-motion', off ? 'off' : 'on'); showMotion(); });
showMotion();

// 열어 둔 화면이 옛 버전이면 새로 연다. 고친 내용이 열어 둔 탭에도 바로 닿는다. 쓰던 글이 있으면 알리기만 한다.
async function checkNew() {
  let v; try { v = (await import('./version.js?t=' + Date.now())).default; } catch { return; }
  if (v === VERSION || sessionStorage.getItem('sp-new') === v) return;
  await flush();
  if (dirty() || document.querySelector('.modal-overlay.active') || document.activeElement?.matches('textarea,input:not([type=checkbox]):not([type=radio])') || $('req-text').value.trim() || [...drafts.values(), ...answers.values(), ...[...asks.values()].map(x => x.text)].some(x => x.trim()) || draftNew?.title) return toast('새 버전이 나왔습니다. 쓰던 내용을 마치고 새로고침하세요.');
  sessionStorage.setItem('sp-new', v); location.reload();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkNew(); });
setInterval(() => { if (!document.hidden) checkNew(); }, 10 * 60e3);

start();
