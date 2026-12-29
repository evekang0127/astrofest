// 다른 사이트가 이 화면을 몰래 끼워 넣어 클릭을 유도하지 못하게 한다.
if (window.top !== window.self) document.documentElement.style.display = 'none';
// 화면이 그려지기 전에 색을 정해 깜빡임을 막는다. 값: system | light | dark
(function () {
  var dark = matchMedia('(prefers-color-scheme: dark)');
  window.applyMode = function () {
    var m = localStorage.getItem('sp-mode') || 'light';
    document.documentElement.dataset.theme = m === 'system' ? (dark.matches ? 'dark' : 'light') : m;
    return m;
  };
  if (localStorage.getItem('sp-motion') === 'off') document.documentElement.dataset.motion = 'off';
  // 로그인 정보가 남아 있으면 로그인 화면을 건너뛰고 '자동으로 로그인하는 중'을 보여 준다
  if (/access_token=/.test(location.hash) || Object.keys(localStorage).concat(Object.keys(sessionStorage)).some(function (k) { return /^sb-.+-auth-token$/.test(k); })) document.documentElement.dataset.auto = '';
  applyMode(); dark.addEventListener('change', applyMode);
})();
