// 다른 사이트가 이 화면을 몰래 끼워 넣어 클릭을 유도하지 못하게 한다.
if (window.top !== window.self) document.documentElement.style.display = 'none';
// 화면이 그려지기 전에 색을 정해 깜빡임을 막는다. 값: system | light | dark
// 옛 주소로 들어오면 보안 설정이 더 강한 새 주소로 보낸다
if (location.hostname === 'evekang0127.github.io') location.replace('https://suhaeng-alimi.pages.dev/' + (/privacy/.test(location.pathname) ? 'privacy.html' : ''));
// 동의 안내문의 날짜. 안내문의 내용이 바뀌면 이 날짜를 바꾸고, 그러면 모두에게 다시 동의를 받는다.
window.AGREE = '2026-12-29';
// 로그인하기 전에 동의했는지: 구글 로그인을 다녀오는 10분 동안만 기억하고, 로그인하면 계정에 기록한다
window.agreedNow = function () { var e = (sessionStorage.getItem('sp-agree') || '').split('|'); return e[0] === AGREE && Date.now() - e[1] < 6e5; };
// 페이지 사이의 전환 효과가 느려서 취소되어도 오류로 남기지 않는다
['pageswap', 'pagereveal'].forEach(function (n) { addEventListener(n, function (e) { var t = e.viewTransition; if (t) [t.ready, t.finished, t.updateCallbackDone].forEach(function (p) { p && p.catch(function () {}); }); }); });
(function () {
  var dark = matchMedia('(prefers-color-scheme: dark)');
  window.applyMode = function () {
    var m = localStorage.getItem('sp-mode') || 'light';
    document.documentElement.dataset.theme = m === 'system' ? (dark.matches ? 'dark' : 'light') : m;
    return m;
  };
  if (localStorage.getItem('sp-motion') === 'off') document.documentElement.dataset.motion = 'off';
  // 로그인 정보가 남아 있으면 로그인 화면을 건너뛰고 '자동으로 로그인하는 중'을 보여 준다
  if (/[?&]code=/.test(location.search) || Object.keys(localStorage).concat(Object.keys(sessionStorage)).some(function (k) { return /^sb-.+-auth-token$/.test(k); })) document.documentElement.dataset.auto = '';
  else if (localStorage.getItem('sp-agreed') !== AGREE && !agreedNow()) document.documentElement.dataset.consent = '';     // 처음 온 사람에게는 동의 화면을 먼저 보여 준다
  applyMode(); dark.addEventListener('change', applyMode);
})();
