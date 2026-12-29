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
  applyMode(); dark.addEventListener('change', applyMode);
})();
