/*
 * 生路 · 内联 SVG 图标库
 * 统一 24×24 视觉网格，颜色继承 currentColor，方便离线使用与主题适配。
 */
(function (root, factory) {
  const icons = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = icons;
  } else {
    root.SHENGLU_ICONS = icons;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  return {
    // 险情类别
    flame: '<path d="M12 21.5c4 0 7-3 7-7.1 0-2.9-1.6-5-3.7-6.7-.5 1.5-1.4 2.4-2.3 2.7.3-3-1.2-5.9-4.3-7.9.2 2.3-.5 4.1-2.2 5.9-1.4 1.5-2.5 3.3-2.5 6 0 4.1 3.4 7.1 8 7.1Z"/><path d="M12 21.5c2 0 3.3-1.4 3.3-3.2 0-1.8-1.1-2.7-2.1-3.8-.8 1-2.2 1.8-2.2 3.6 0 1.9 1 3.4 1 3.4Z"/>',
    mountain: '<path d="M2.5 19.5 9.7 7l4 7.3 2.2-3.8 5.6 9"/><path d="M6.3 15.2c1.2-.8 2 .7 3.2 0s2.1.6 3.3-.2"/><circle cx="17" cy="5.2" r="1" fill="currentColor" stroke="none"/><circle cx="19.6" cy="8.2" r=".7" fill="currentColor" stroke="none"/><circle cx="14.2" cy="3" r=".6" fill="currentColor" stroke="none"/>',
    pulse: '<path d="M2.5 12h4l2-5.5 4 11 3-7.5 1.8 2h4.2"/>',
    waves: '<path d="M2.5 7.5c2.3-2 4.2-2 6.5 0s4.2 2 6.5 0 4.2-2 6.5 0"/><path d="M2.5 12c2.3-2 4.2-2 6.5 0s4.2 2 6.5 0 4.2-2 6.5 0"/><path d="M2.5 16.5c2.3-2 4.2-2 6.5 0s4.2 2 6.5 0 4.2-2 6.5 0"/>',
    lifebuoy: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m5.6 5.6 3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6"/>',
    people: '<circle cx="8.5" cy="7.5" r="2.3"/><path d="M3.5 20v-2.2a4.6 4.6 0 0 1 4.6-4.6h.8a4.6 4.6 0 0 1 4.6 4.6V20"/><circle cx="17" cy="6.5" r="2"/><path d="M15 13.5a4.1 4.1 0 0 1 5.5 3.9V20"/>',
    gas: '<path d="M6 16.5a3.7 3.7 0 0 1-.4-7.4 5.5 5.5 0 0 1 10.7-1.2A4.2 4.2 0 0 1 18.5 16.5H6Z"/><path d="M8 20h8M10.5 22h3"/>',
    elevator: '<rect x="4.5" y="2.8" width="15" height="18.4" rx="3"/><path d="M8.5 9 12 5.6 15.5 9M8.5 15 12 18.4 15.5 15"/>',

    // 通用界面
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>',
    language: '<path d="M4 5.5h8.5"/><path d="M8.2 4v1.7c0 2.9-1.8 5.3-4.7 6.8"/><path d="M5.6 8.6c1.4 2 3.3 3.4 5.7 4.3"/><path d="m13.2 19.5 4.2-9.8 4.2 9.8"/><path d="M14.7 16.4h5.4"/>',
    car: '<path d="M4.5 16.5v-4.2l1.9-4.6A2.5 2.5 0 0 1 8.7 6h6.6a2.5 2.5 0 0 1 2.3 1.7l1.9 4.6v4.2"/><path d="M3.2 16.5h17.6"/><path d="M6.2 16.5v2.2M17.8 16.5v2.2"/><circle cx="7.6" cy="13.7" r="1"/><circle cx="16.4" cy="13.7" r="1"/><path d="M6.5 12.3h11"/>',
    mic: '<path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"/><path d="M12 18v3"/><path d="M8.5 21h7"/>',
    speaker: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4Z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6"/><path d="M18.2 6.5a8 8 0 0 1 0 11"/>',
    speakerOff: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4Z"/><path d="m16 9.5 5 5m0-5-5 5"/>',
    repeat: '<path d="M20 11a8 8 0 0 0-14.5-3.5L4 9.5"/><path d="M4 5v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.5 3.5L20 14.5"/><path d="M20 19v-4.5h-4.5"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none"/>',
    send: '<path d="M20.5 3.5 10 14"/><path d="M20.5 3.5 14 20.5l-4-6.5-6.5-4 17-6.5Z"/>',
    phone: '<path d="M5.5 4h3l1.5 4-2 1.5a13 13 0 0 0 6.5 6.5L16 14l4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 3.5 6.2 2 2 0 0 1 5.5 4Z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 1 1 4.2 1.9c-.9.6-1.8 1.1-1.8 2.4"/><circle cx="12" cy="17.2" r=".8" fill="currentColor" stroke="none"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    alert: '<path d="M12 3.5 21.5 20h-19L12 3.5Z"/><path d="M12 9v5"/><circle cx="12" cy="17" r=".8" fill="currentColor" stroke="none"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    shield: '<path d="M12 3 5 6v5.5c0 4.3 2.9 7.7 7 9.5 4.1-1.8 7-5.2 7-9.5V6l-7-3Z"/><path d="m9 12 2.2 2.2L15.5 9.8"/>',
    arrowUpRight: '<path d="M7 17 17 7"/><path d="M9 7h8v8"/>',
    arrowRight: '<path d="M4 12h15"/><path d="m13 6 6 6-6 6"/>',
    bolt: '<path d="M13 2.5 5 13.5h5.5L10 21.5l8-11.5h-5.5l.5-7.5Z"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="8" r=".8" fill="currentColor" stroke="none"/>',
    keyboard: '<rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><path d="M6 9.5h.01M9.5 9.5h.01M13 9.5h.01M16.5 9.5h.01M6 12.8h.01M9.5 12.8h.01M13 12.8h.01M16.5 12.8h.01M8 15.8h8"/>',
    wifiOff: '<path d="M3 3l18 18"/><path d="M8.5 14.5a5 5 0 0 1 7 0"/><path d="M5.5 11.5a9 9 0 0 1 3-2.1"/><path d="M12 5.5a13 13 0 0 1 7.5 2.4"/><path d="M18.5 11.5a9 9 0 0 1 1.8 1.9"/><circle cx="12" cy="18.2" r="1" fill="currentColor" stroke="none"/>',
    list: '<path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12"/><circle cx="4.2" cy="6.5" r=".9" fill="currentColor" stroke="none"/><circle cx="4.2" cy="12" r=".9" fill="currentColor" stroke="none"/><circle cx="4.2" cy="17.5" r=".9" fill="currentColor" stroke="none"/>'
  };
});
