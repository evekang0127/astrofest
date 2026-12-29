// ===== 설정 =====
const SB_URL = 'https://kqwpvdyitmvtthgfywvs.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtxd3B2ZHlpdG12dHRoZ2Z5d3ZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE3OTUwMzUsImV4cCI6MjEwNzM3MTAzNX0.L6hjJ-l-Cl2Iud7A9ahHHpVWFbLFTap_ihAU-6Uon7o';   // 공개해도 되는 키. 권한은 supabase/schema.sql의 규칙이 막는다.
const CLASS_COUNT = 12;     // 학년당 반 수
if (!window.supabase) { document.getElementById('login-btn').textContent = '불러오지 못했습니다. 새로고침하세요'; throw new Error('supabase-js 로드 실패'); }
const { createClient } = window.supabase;
const sb = createClient(SB_URL, SB_KEY);

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let full = null, me = null, asStudent = false, subjects = [], items = [], helpers = [], staff = [], reqs = [], view = 'next', editing = null;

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
  try { await job(); await load(); if (done) toast(done); } catch (e) { toast(errText(e)); } finally { btn.disabled = false; }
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
  t.ready.catch(() => {});
  t.finished.catch(() => {}).then(() => { if (running === t) { untag(); delete root.dataset.vt; } });
}
let lastFocus;
function open(id) {
  const from = lastFocus = document.activeElement, box = $(id).querySelector('.modal');
  morph('pop', () => from !== document.body && tag(from, 'pop'), () => { $(id).classList.add('active'); $(id).querySelector('select,input,.a button').focus(); }, () => tag(box, 'pop'));
}
function closeNow() { document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('active')); lastFocus?.focus({ preventScroll:true }); }
function closeAll() { morph('pop', () => tag(document.querySelector('.modal-overlay.active .modal'), 'pop'), closeNow, () => lastFocus?.isConnected && lastFocus !== document.body && tag(lastFocus, 'pop')); }
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeAll);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.modal-overlay.active')) closeAll(); });
function ask(text, yes, job) { $('confirm-text').textContent = text; $('confirm-yes').textContent = yes; $('confirm-yes').onclick = () => { closeAll(); job(); }; open('modal-confirm'); }

// ===== 로그인 =====
function showGate(msg) { $('app').hidden = true; $('gate').hidden = false; $('gate-msg').hidden = !msg; $('gate-msg').textContent = msg || ''; $('login-btn').disabled = false; $('login-btn').textContent = '학교 구글 계정으로 로그인'; }
$('login-btn').onclick = async () => {
  touch();
  const { error } = await sb.auth.signInWithOAuth({ provider:'google', options:{ redirectTo: location.origin + location.pathname, queryParams:{ prompt:'select_account' } } });
  if (error) showGate('로그인 창을 열지 못했습니다. 잠시 후 다시 시도하세요.');
};
$('logout-btn').onclick = async () => { await sb.auth.signOut(); morph('page', tagApp, () => { clearAll(); showGate(); }, tagGate); };
const tagGate = () => { tag($('gate-cal'), 'cal'); tag(document.querySelector('.gate h1'), 'hero'); };
const tagApp = () => { tag($('cal'), 'cal'); tag($('hero-title'), 'hero'); };
function clearAll() { me = full = null; asStudent = false; loaded = false; $('home-body').innerHTML = ''; $('day-cards').innerHTML = ''; items = subjects = helpers = staff = reqs = []; localStorage.removeItem('sp-last'); $('cards').innerHTML = $('cal').innerHTML = $('subjects').innerHTML = $('staff-list').innerHTML = $('req-list').innerHTML = $('req-text').value = ''; }

// 학교 공용 PC 대비: 선생님·도우미·관리자는 30분 동안 쓰지 않으면 자동 로그아웃한다.
const IDLE = 30 * 60e3;
function touch() { localStorage.setItem('sp-last', Date.now()); }
const idle = () => (full.admin || full.teacher || full.helper.length) && Date.now() - Number(localStorage.getItem('sp-last') || Date.now()) > IDLE;
async function idleOut() { if (!me || !idle()) return false; closeNow(); clearAll(); await sb.auth.signOut({ scope:'local' }); showGate('30분 동안 사용하지 않아 로그아웃했습니다.'); return true; }
for (const e of ['pointerdown','keydown']) addEventListener(e, async () => { if (me && !await idleOut()) touch(); }, true);
setInterval(idleOut, 15000);

async function start() {
  const back = new URLSearchParams(location.search + '&' + location.hash.slice(1));
  const { data:{ session } } = await sb.auth.getSession();
  if (!session) return showGate(back.get('error') ? '로그인하지 못했습니다. 학교에서 외부 앱 로그인을 막아 두었을 수 있습니다.' : '');
  try { me = full = await run(sb.rpc('sp_me')); } catch { return showGate('서버에 연결하지 못했습니다. 새로고침해 보세요.'); }
  if (!me.allowed) { await sb.auth.signOut(); return showGate('학교 계정이 아닙니다. 학교에서 받은 구글 계정으로 로그인하세요.'); }
  if (await idleOut()) return;
  touch();
  showPage(); $('cal').innerHTML = calendar(month, [], true);
  morph('page', tagGate, () => { $('gate').hidden = true; $('app').hidden = false; }, tagApp);
  readyKey = 'sp-ready-' + (session.user?.id || ''); try { ready = new Set(JSON.parse(localStorage.getItem(readyKey)) || []); } catch { ready = new Set(); }
  await refresh();
}
// 선생님·관리자가 학생 화면을 미리 볼 때는 화면에서만 학생으로 바꾼다. 실제 권한은 서버가 따로 판단한다.
const seen = () => asStudent ? { ...full, admin:false, teacher:false, own:[], helper:[] } : full;
const isStaff = () => me.admin || me.teacher;
function preview(on) { asStudent = on; me = seen(); morph('page', () => {}, () => { history.pushState(null, '', '#home'); showPage(); render(); renderManage(); scrollTo({ top:0, behavior:'instant' }); }, () => {}); }
$('preview-off').onclick = () => preview(false);
async function load() {
  full = await run(sb.rpc('sp_me')); me = seen();
  [subjects, items, helpers, staff, reqs] = await Promise.all([
    run(sb.from('sp_subjects').select('id,name,grade,teacher_name').order('grade').order('name')),
    run(sb.from('sp_assessments').select('id,subject_id,title,detail,class_no,due_at,posted_role').gte('due_at', new Date(Date.now() - 180*864e5).toISOString()).order('due_at')),
    full.teacher ? run(sb.from('sp_helpers').select('id,subject_id,email').order('email')) : [],
    full.admin ? run(sb.from('sp_staff').select('email,name,is_teacher,is_admin').order('name')) : [],
    run(sb.from('sp_requests').select('id,message,status,status_at,created_at').order('created_at', { ascending:false }).limit(200)),
  ]);
  loaded = true; render(); renderManage();
}
async function refresh() { try { await load(); } catch { $('hero-title').textContent = '일정을 불러오지 못했습니다'; $('hero-sub').textContent = '인터넷 연결을 확인하고 새로고침하세요.'; } }

// ===== 달력 =====
const dateKey = iso => kst(iso).slice(0, 10);
const todayKey = () => dateKey(new Date().toISOString());
const dayText = key => new Intl.DateTimeFormat('ko-KR', { timeZone:'UTC', month:'long', day:'numeric', weekday:'long' }).format(new Date(key + 'T00:00:00Z'));
let month = todayKey().slice(0, 7), place = 'home', page = null, loaded = false;     // 보고 있는 달, 지금 페이지, 열어 둔 날짜
const PAGES = ['home', 'schedule', 'tasks', 'requests', 'manage', 'staff'], ys = {};     // 메뉴 페이지와 페이지마다 보던 높이
let ready = new Set(), readyKey = 'sp-ready-';     // 학생이 '준비 완료'로 표시한 일정(이 기기에만 저장)
function moveMonth(n) { const [y, m] = month.split('-').map(Number); month = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); root.dataset.dir = n > 0 ? 'next' : 'prev'; morph('cal', () => tag($('cal'), 'cal'), render, () => tag($('cal'), 'cal')); }
function monthTitle(key) { const [y, m] = key.split('-').map(Number); return y + '년 ' + m + '월'; }
function calendar(key, list, clickable) {
  const [y, m] = key.split('-').map(Number), first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let html = [...'일월화수목금토'].map(d => '<div class="wd">' + d + '</div>').join('') + '<div class="day"></div>'.repeat(first);
  for (let d = 1; d <= last; d++) {
    const k = key + '-' + String(d).padStart(2, '0'), on = list.filter(a => dateKey(a.due_at) === k);
    const cls = 'day' + (k === todayKey() ? ' now' : '') + ((first + d) % 7 < 2 ? ' off' : '');
    const body = '<span class="num">' + d + '</span>' + on.slice(0, 2).map(a => '<span class="mark' + (new Date(a.due_at) < Date.now() ? ' old' : '') + ' ' + color(a.subject_id) + '">' + icon(kind(a.subject_id)) + '<span>' + esc(subj(a.subject_id).name) + '</span></span>').join('') + (on.length > 2 ? '<span class="more">+' + (on.length - 2) + '</span>' : '');
    html += clickable ? '<button class="' + cls + '" data-day="' + k + '" aria-label="' + dayText(k) + (on.length ? ', 수행평가 ' + on.length + '개' : '') + '">' + body + '</button>' : '<div class="' + cls + '">' + body + '</div>';
  }
  return html + '<div class="day"></div>'.repeat((7 - (first + last) % 7) % 7);
}

// ===== 그리기 =====
const subj = id => subjects.find(s => s.id === id) || {};
// 과목 이름을 보고 색과 아이콘을 고른다. 위에서부터 먼저 맞는 것을 쓴다("중국어"가 "국어"로 잡히지 않게 순서가 중요하다).
const KINDS = [
  ['math', /수학|미적분|기하|확률|통계|대수/], ['english', /영어|영미|영문/], ['hanja', /한문|한자/], ['lang', /외국어|중국|일본|독일|프랑스|스페인|러시아|베트남|아랍/],
  ['info', /정보|컴퓨터|코딩|프로그래밍|인공지능|데이터|소프트웨어/], ['earth', /지구|우주|천문|행성|기후/], ['bio', /생명|생물|세포|유전/], ['physics', /물리|역학|전자기|양자/], ['chem', /화학|물질/], ['science', /과학|실험/],
  ['history', /역사|한국사|세계사|아시아사|국사/], ['geo', /지리|여행/], ['pe', /체육|운동|스포츠|건강|보건/], ['music', /음악|연주|합창/], ['art', /미술|디자인|드로잉/],
  ['social', /사회|정치|경제|윤리|도덕|(^|[^화])법과|시민/], ['korean', /국어|문학|독서|화법|작문|언어|매체|논술|글쓰기/], ['tech', /기술|가정|공학/], ['career', /진로|창의|자율|동아리/],
];
const kindOf = name => (KINDS.find(k => k[1].test(name || '')) || ['etc'])[0];
const kind = id => kindOf(subj(id).name), color = id => 's-' + kind(id);
const icon = n => '<svg class="ico" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
const canEdit = id => me.own.includes(id) || me.helper.includes(id);
const timeText = iso => new Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul', hour:'numeric', minute:'2-digit' }).format(new Date(iso));
const target = a => subj(a.subject_id).grade + '학년 ' + (a.class_no ? a.class_no + '반' : '전체');
const leftText = iso => dday(iso) === 0 ? '오늘' : dday(iso) + '일 남음';
function mine() {
  const g = $('my-grade').value, c = $('my-class').value;
  return items.filter(a => (!g || String(subj(a.subject_id).grade) === g) && (!c || !a.class_no || String(a.class_no) === c));
}
let nextDue = null, slides = [], slide = 0, reqView = 'all';
// 첫 화면: 가까운 수행평가 다섯 개까지 6초마다 넘긴다. 진행 막대가 다 차면 다음으로 간다.
function renderHero() {
  if (slide >= slides.length) slide = 0;
  const n = slides[slide], d = n && dday(n.due_at), name = n && subj(n.subject_id).name;
  $('hero-title').textContent = !n ? '예정된 수행평가가 없습니다' : d === 0 ? '오늘 ' + name + ' 수행평가가 있습니다' : name + ' 수행평가까지 ' + d + '일';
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
    return '<article class="req" data-st="' + q.status + '" data-rid="' + q.id + '"><div class="req-by"><span class="badge">' + icon('user') + '</span><b>익명</b><span>' + dayOnly(q.created_at) + '</span></div><p>' + esc(q.message) + '</p>'
      + '<ol class="track" aria-label="진행 상황">' + STEPS.map(([k, t], i) => '<li' + (i <= at ? ' class="on"' : '') + (i === at ? ' aria-current="step"' : '') + '>' + t + (i === at && q.status_at ? '<small>' + dayOnly(q.status_at) + '</small>' : '') + '</li>').join('') + '</ol>'
      + (staffOnly ? '<div class="ops">' + STEPS.filter(s => s[0] !== q.status).map(([k, t]) => '<button class="btn btn-sm" data-do="req-set" data-st="' + k + '" data-id="' + q.id + '">' + t + (k === 'done' ? '로' : '으로') + ' 변경</button>').join('') + '<button class="btn btn-sm btn-danger" data-do="req-del" data-id="' + q.id + '">글 삭제</button></div>' : '') + '</article>'; }).join('')
    || '<div class="empty-box">' + (!loaded ? '불러오는 중…' : reqView === 'all' ? '아직 민원이 없습니다. 첫 민원을 남겨 보세요.' : '이 단계에 있는 민원이 없습니다.') + '</div>';
}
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
  $('tasks-sub').textContent = isStaff() ? '등록된 수행평가를 확인하고 내 과목의 일정을 고칠 수 있습니다.' : '준비를 마친 수행평가는 준비 완료로 표시해 두세요.';
  const soon = coming.filter(a => dday(a.due_at) <= 3);
  $('soon').hidden = soon.length < 2;
  $('soon').textContent = '3일 안에 수행평가가 ' + soon.length + '개 있습니다: ' + soon.map(a => subj(a.subject_id).name + '(' + leftText(a.due_at) + ')').join(', ');
  // 달력
  hidePeek();
  $('month').textContent = monthTitle(month); $('month-now').hidden = month === todayKey().slice(0, 7);
  const focusDay = document.activeElement?.dataset?.day;
  $('cal').innerHTML = calendar(month, list, true);
  if (focusDay) $('cal').querySelector('[data-day="' + focusDay + '"]')?.focus();
  // 목록
  const q = $('search').value.trim().toLowerCase();
  const shown = (view === 'next' ? coming : list.filter(a => new Date(a.due_at) < now).reverse())
    .filter(a => !q || (a.title + ' ' + subj(a.subject_id).name).toLowerCase().includes(q));
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  $('cards').innerHTML = shown.map(a => card(a)).join('')
    || '<div class="empty-box">' + (q ? '검색 결과가 없습니다. 다른 과목이나 제목으로 찾아보세요.' : view === 'next' ? '예정된 수행평가가 없습니다.' : '지난 수행평가가 없습니다.') + '</div>';
  // 권한별 메뉴
  $('add-btn').hidden = !(me.own.length || me.helper.length);
  renderDay(); renderReq();
  document.querySelectorAll('[data-role]').forEach(el => el.hidden = !me[el.dataset.role]);
  $('band').dataset.n = $('band').querySelectorAll(':scope > :not([hidden])').length;
  $('who').textContent = asStudent ? '미리 보기' : me.admin ? '관리자' : me.teacher ? '선생님' : me.helper.length ? '일정 도우미' : '학생';
  $('preview').hidden = !asStudent;
  renderHome(coming, fresh);
  if (!allowed(place)) showPage();
}
// ===== 역할별 첫 화면 =====
const canAdd = () => me.own.length || me.helper.length;
const readyBtn = a => isStaff() || new Date(a.due_at) < Date.now() ? '' : '<button class="btn btn-sm chk" data-ready="' + a.id + '" aria-pressed="' + ready.has(a.id) + '">' + icon('check') + '준비 완료</button>';
function row(a) {
  const k = dateKey(a.due_at), left = dday(a.due_at), s = subj(a.subject_id);
  return '<li class="row ' + color(a.subject_id) + (!isStaff() && ready.has(a.id) ? ' ready' : '') + '"><a href="#day/' + k + '" data-go="' + k + '"><span class="badge">' + icon(kind(a.subject_id)) + '</span><span class="row-t"><b>' + esc(a.title) + '</b><small>' + esc(s.name) + ', ' + esc(whenText(a.due_at)) + ', ' + esc(target(a)) + '</small></span></a>'
    + '<span class="left' + (left === 0 ? ' today' : left <= 3 ? ' soon' : '') + '">' + leftText(a.due_at) + '</span>' + (canEdit(a.subject_id) ? '<button class="btn btn-sm" data-do="edit" data-id="' + a.id + '">수정</button>' : '') + readyBtn(a) + '</li>';
}
function renderHome(coming, fresh) {
  const add = canAdd() ? '<button class="btn btn-primary btn-sm" data-add>일정 등록</button>' : '', tile = (to, n, t) => '<a class="tile" href="#' + to + '" data-nav><b>' + n + '</b>' + t + '</a>';
  if (!isStaff()) {
    const week = coming.filter(a => dday(a.due_at) <= 7), rest = week.filter(a => !ready.has(a.id)).length;
    $('home-title').textContent = '이번 주 준비';
    $('home-sub').textContent = !week.length ? '7일 안에 예정된 수행평가가 없습니다.' : rest ? '7일 안에 준비할 수행평가가 ' + rest + '개 남았습니다.' : '7일 안의 수행평가를 모두 준비했습니다.';
    $('home-act').innerHTML = add + ($('my-grade').value && $('my-class').value ? '' : '<a class="btn btn-sm" href="#schedule" data-nav>내 학년과 반 고르기</a>');
    $('home-body').innerHTML = week.length ? '<ul class="rows">' + week.map(row).join('') + '</ul>' : '<div class="empty-box">' + (coming.length ? '다음 수행평가는 ' + esc(whenText(coming[0].due_at)) + '입니다.' : '일정이 올라오면 여기에 표시됩니다.') + '</div>';
    return;
  }
  const own = coming.filter(a => canEdit(a.subject_id)).slice(0, 5), wait = reqs.filter(q => q.status === 'new').slice(0, 3);
  $('home-title').textContent = me.admin ? '관리자 할 일' : '선생님 할 일';
  $('home-sub').textContent = me.admin && !staff.some(s => s.is_teacher) ? '먼저 선생님을 등록하세요. 등록한 선생님만 일정을 올릴 수 있습니다.' : me.teacher && !me.own.length ? '먼저 과목을 추가하세요. 그다음 일정을 올릴 수 있습니다.' : fresh ? '아직 확인하지 않은 민원이 ' + fresh + '건 있습니다.' : '지금 확인할 민원이 없습니다.';
  $('home-act').innerHTML = add + (me.admin ? '<a class="btn btn-sm" href="#staff" data-nav>선생님 등록</a>' : '') + (me.teacher ? '<a class="btn btn-sm" href="#manage" data-nav>과목과 도우미 관리</a>' : '') + '<button class="btn btn-sm" data-preview>학생 화면 미리 보기</button>';
  $('home-body').innerHTML = '<div class="tiles">' + (me.admin ? tile('staff', staff.filter(s => s.is_teacher).length, '등록된 선생님') : tile('manage', me.own.length, '내 과목')) + tile('tasks', coming.length, '예정된 수행평가') + tile('requests', fresh, '확인할 민원') + '</div>'
    + (wait.length ? '<h3>확인할 민원</h3><ul class="rows">' + wait.map(q => '<li class="row"><span class="row-t"><b>' + esc(q.message) + '</b><small>익명, ' + dayOnly(q.created_at) + '</small></span><button class="btn btn-sm" data-do="req-set" data-st="seen" data-id="' + q.id + '">요청 확인으로 변경</button></li>').join('') + '</ul>' : '')
    + (me.teacher ? '<h3>내 과목 일정</h3>' + (own.length ? '<ul class="rows">' + own.map(row).join('') + '</ul>' : '<div class="empty-box">예정된 일정이 없습니다.</div>') : '');
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-ready],[data-add],[data-preview]'); if (!t) return;
  if ('add' in t.dataset) return openEdit(); if ('preview' in t.dataset) return preview(true);
  const id = t.dataset.ready; ready.has(id) ? ready.delete(id) : ready.add(id);
  localStorage.setItem(readyKey, JSON.stringify([...ready].filter(x => items.some(a => a.id === x)))); render();
  document.querySelector('.here [data-ready="' + id + '"]')?.focus({ preventScroll:true });
});
// 관리 화면은 입력 중인 글이 지워지지 않도록 자료가 바뀔 때만 다시 그린다.
function renderManage() {
  $('subjects').innerHTML = subjects.filter(s => me.own.includes(s.id)).map(subjectBox).join('') || '<div class="empty-box">아직 추가한 과목이 없습니다.</div>';
  $('staff-list').innerHTML = !me.admin ? '' : staff.map(s => '<div class="person"><span><b>' + esc(s.name) + '</b> ' + esc(s.email) + '</span>' + (s.is_admin ? '<span class="who">관리자</span>' : '<button class="btn btn-sm btn-danger" data-do="staff-del" data-id="' + esc(s.email) + '">삭제</button>') + '</div>').join('');
}
// big: 날짜 페이지의 큰 카드. 목록 카드는 제목을 누르면 그 날짜 페이지로 간다.
function card(a, big) {
  const s = subj(a.subject_id), past = new Date(a.due_at) < Date.now(), left = dday(a.due_at), who = esc(s.teacher_name) + ' 선생님' + (a.posted_role === 'helper' ? ' (일정 도우미가 등록)' : '');
  return '<article class="card task ' + color(a.subject_id) + (big ? ' full' : '') + (!isStaff() && ready.has(a.id) ? ' ready' : '') + '" data-card="' + a.id + '"><div class="card-top"><span class="sj"><span class="badge">' + icon(kind(a.subject_id)) + '</span>' + esc(s.name) + '</span><span class="left' + (past ? '' : left === 0 ? ' today' : left <= 3 ? ' soon' : '') + '">' + (past ? '종료' : leftText(a.due_at)) + '</span></div>'
    + (big ? '<h2>' + esc(a.title) + '</h2>' : '<h4><a href="#day/' + dateKey(a.due_at) + '" data-go="' + dateKey(a.due_at) + '">' + esc(a.title) + '</a></h4>')
    + '<ul class="facts"><li class="when">' + icon('clock') + esc(big ? timeText(a.due_at) : whenText(a.due_at)) + '</li><li>' + icon('group') + esc(target(a)) + '</li><li>' + icon('user') + who + '</li></ul>'
    + (a.detail ? '<p>' + esc(a.detail) + '</p>' : big ? '<p class="none">선생님이 적은 안내가 아직 없습니다.</p>' : '') + '<div class="ops">'
    + (past ? '' : '<a class="btn btn-sm" target="_blank" rel="noopener" href="' + esc(calendarUrl(a)) + '">구글 캘린더에 추가</a>')
    + readyBtn(a)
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
const allowed = p => p === 'manage' ? !!me?.teacher : p === 'staff' ? !!me?.admin : true;
function showPage() {
  const k = (location.hash.match(/^#day\/(\d{4}-\d{2}-\d{2})$/) || [])[1];
  page = k && !isNaN(new Date(k)) && new Date(k).toISOString().startsWith(k) ? k : null;
  place = page ? 'day' : PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  if (!allowed(place)) { place = 'home'; history.replaceState(null, '', '#home'); }      // 학생이 주소를 직접 쳐도 관리 페이지는 열리지 않는다
  document.querySelectorAll('#app > [data-on]').forEach(s => s.classList.toggle('here', s.dataset.on === place)); hidePeek();
  document.querySelectorAll('header nav a').forEach(a => a.hash === '#' + place ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (page && page.slice(0, 7) !== month) { month = page.slice(0, 7); if (loaded) render(); }
  renderDay(); atTop();
}
function renderDay() {
  if (!page) { $('day-cards').innerHTML = ''; return; }
  const list = mine().filter(a => dateKey(a.due_at) === page), left = dday(page + 'T00:00:00+09:00');
  $('day-title').textContent = dayText(page);
  $('day-sub').textContent = !loaded ? '일정을 불러오는 중…' : (list.length ? '수행평가가 ' + list.length + '개 있습니다' : '수행평가가 없는 날입니다') + (left === 0 ? '\n오늘입니다' : left > 0 ? '\n' + left + '일 남았습니다' : '');
  $('day-cards').innerHTML = list.map(a => card(a, true)).join('');
  $('day-add').hidden = !(me && (me.own.length || me.helper.length) && page >= todayKey());
}
// 누른 칸이나 제목이 날짜 페이지의 제목으로 변한다. 날짜 페이지 안에서 옮길 때는 기록을 쌓지 않아 뒤로 가기 한 번이면 달력이다.
function goDay(k, from) {
  const inside = !!page; ys[place] = scrollY;
  morph('go', () => tag(from, 'pick'), () => { history[inside ? 'replaceState' : 'pushState']({ day: inside ? !!history.state?.day : true }, '', '#day/' + k); showPage(); scrollTo({ top:0, behavior:'instant' }); $('day-title').focus({ preventScroll:true }); }, () => tag($('day-title'), 'pick'));
}
const title = () => place === 'home' ? $('hero-title') : place === 'day' ? $('day-title') : $(place).querySelector('h1');
const spot = k => place === 'schedule' && k && cellOf(k) || title();   // 화면을 옮긴 뒤 눈에 띌 자리
function arrive(k) { showPage(); scrollTo({ top: ys[place] || 0, behavior:'instant' }); spot(k)?.focus({ preventScroll:true }); hidePeek(); }
history.scrollRestoration = 'manual';
addEventListener('popstate', () => { if (!me) return; const k = page; ys[place] = scrollY; morph('go', () => tag(spot(), 'pick'), () => arrive(k), () => tag(spot(k), 'pick')); });
$('day-back').onclick = () => { if (history.state?.day) return history.back(); const k = page; morph('go', () => tag(spot(), 'pick'), () => { history.replaceState(null, '', '#schedule'); arrive(k); }, () => tag(spot(k), 'pick')); };
const nextDay = n => goDay(new Date(new Date(page).getTime() + n * 864e5).toISOString().slice(0, 10), $('day-title'));
$('day-prev').onclick = () => nextDay(-1); $('day-next').onclick = () => nextDay(1);
$('day-add').onclick = () => openEdit();
$('cal').onclick = e => { const c = e.target.closest('[data-day]'); if (c) goDay(c.dataset.day, c); };
document.addEventListener('click', e => { const a = e.target.closest('[data-go]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); goDay(a.dataset.go, a); });
// 위쪽 메뉴: 누른 메뉴 글자가 도착한 곳의 제목으로 변한다.
document.addEventListener('click', e => {
  const a = e.target.closest('[data-nav]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault(); if (a.hash === '#' + place) return scrollTo({ top:0 });
  ys[place] = scrollY;
  morph('go', () => tag(a, 'pick'), () => { history.pushState(null, '', a.hash); showPage(); scrollTo({ top:0, behavior:'instant' }); title().focus({ preventScroll:true }); }, () => tag(title(), 'pick'));
});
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
  const k = cell.dataset.day, on = mine().filter(a => dateKey(a.due_at) === k), was = peek.classList.contains('on');
  $('peek-body').innerHTML = '<b class="peek-day">' + dayText(k) + '</b>' + (on.slice(0, 3).map(a => { const s = subj(a.subject_id);
    return '<div class="peek-item"><span class="tag ' + color(a.subject_id) + '">' + icon(kind(a.subject_id)) + esc(s.name) + '</span><b>' + esc(a.title) + '</b><span>' + esc(timeText(a.due_at)) + ', ' + esc(target(a)) + '</span>' + (a.detail ? '<p>' + esc(a.detail) + '</p>' : '') + '</div>'; }).join('')
    || '<span class="peek-none">수행평가가 없습니다</span>') + (on.length > 3 ? '<span class="peek-none">외 ' + (on.length - 3) + '개</span>' : '');
  peek.classList.toggle('small', !on.length);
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

// ===== 일정 등록·수정 =====
function openEdit(a) {
  editing = a || null; $('edit-title').textContent = a ? '일정 수정' : '일정 등록'; $('edit-err').hidden = true;
  $('f-subject').innerHTML = subjects.filter(s => canEdit(s.id)).map(s => '<option value="' + s.id + '">' + esc(s.name) + ' (' + s.grade + '학년)</option>').join('');
  if (a) $('f-subject').value = a.subject_id;
  $('f-title').value = a?.title || ''; $('f-detail').value = a?.detail || ''; $('f-class').value = a?.class_no || ''; $('f-due').value = a ? kst(a.due_at).slice(0,16) : page && page >= todayKey() ? page + 'T09:00' : '';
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
    closeAll(); toast(editing ? '일정을 수정했습니다' : '일정을 등록했습니다'); await refresh();
  } catch (err) { fail(errText(err)); } finally { btn.disabled = false; }
};

// ===== 버튼 처리 =====
document.addEventListener('click', e => {
  const b = e.target.closest('[data-do]'); if (!b) return; const id = b.dataset.id, a = items.find(x => x.id === id);
  if (b.dataset.do === 'edit') openEdit(a);
  if (b.dataset.do === 'del') ask('"' + a.title + '" 일정을 삭제할까요?', '일정 삭제', () => act(b, () => change(sb.from('sp_assessments').delete().eq('id', id)), '일정을 삭제했습니다'));
  if (b.dataset.do === 'subject-del') { const n = items.filter(x => x.subject_id === id).length; ask(subj(id).name + ' 과목을 삭제할까요? 등록된 일정 ' + n + '개와 도우미 지정도 함께 삭제됩니다.', '과목 삭제', () => act(b, () => change(sb.from('sp_subjects').delete().eq('id', id)), '과목을 삭제했습니다')); }
  if (b.dataset.do === 'helper-del') act(b, () => change(sb.from('sp_helpers').delete().eq('id', id)), '도우미를 해제했습니다');
  if (b.dataset.do === 'req-set') act(b, () => change(sb.from('sp_requests').update({ status: b.dataset.st }).eq('id', id)), '진행 상황을 바꿨습니다');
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
for (const id of ['my-grade','my-class']) { $(id).value = localStorage.getItem('sp-' + id) || ''; $(id).onchange = () => { localStorage.setItem('sp-' + id, $(id).value); morph('list', tagCards, render, tagCards); }; }
const modes = document.querySelectorAll('[data-mode]');
modes.forEach(m => { m.value = applyMode(); m.onchange = () => { localStorage.setItem('sp-mode', m.value); applyMode(); modes.forEach(x => x.value = m.value); }; });

// 움직임 끄기: 버튼 효과와 화면 전환을 모두 멈춘다.
const motionBtns = document.querySelectorAll('[data-motion]:not(html)');
const showMotion = () => motionBtns.forEach(b => b.textContent = root.dataset.motion === 'off' ? '움직임 켜기' : '움직임 끄기');
motionBtns.forEach(b => b.onclick = () => { const off = root.dataset.motion !== 'off'; if (off) { root.dataset.motion = 'off'; $('hero').getAnimations({ subtree:true }).forEach(x => x.cancel()); } else delete root.dataset.motion; localStorage.setItem('sp-motion', off ? 'off' : 'on'); showMotion(); });
showMotion();

start();
