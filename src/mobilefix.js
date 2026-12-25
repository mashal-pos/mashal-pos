/* =====================================================================
   إصلاحات الموبايل / وضع التطبيق المثبّت (standalone)
   المشاكل: هيدر متداخل، سطر إحصاءات بيتكسر، فراغ فوق شريط التنقل،
   ومناطق آمنة (notch / شريط الهوم) مش محسوبة.
   كل حاجة هنا CSS مضاف + ضبط meta viewport — مفيش لمس لتصميم محمد.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

  var STYLE_ID = 'posMobileFix';

  function css() {
    return [
      /* أساسيات */
      'html{-webkit-text-size-adjust:100%;text-size-adjust:100%;}',
      'html,body{overflow-x:hidden;}',
      'img,svg,video{max-width:100%;}',
      /* الهيدر: العنوان ياخد مساحته والزرارين ما يتزاحموش */
      '.app-header{gap:8px;padding-top:calc(11px + env(safe-area-inset-top,0px));}',
      '.hdr-brand{flex:1 1 auto;min-width:0;overflow:hidden;}',
      '.hdr-titles{min-width:0;overflow:hidden;}',
      '.hdr-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.hdr-sub{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.hdr-actions{flex:0 0 auto;gap:10px;}',
      '.icon-btn{flex:0 0 auto;}',
      /* شارة الإشعارات كانت بتقع على الزرار اللي جنبها */
      '.notif-dot{left:auto;right:-5px;top:-5px;min-width:16px;height:16px;font-size:9.5px;padding:0 3px;}',
      /* شريط التنقل: ثابت ومحترم المنطقة الآمنة تحت، ومفيش فراغ فوقه */
      '.bottom-nav{position:sticky;bottom:0;z-index:40;height:calc(64px + env(safe-area-inset-bottom,0px));padding-bottom:env(safe-area-inset-bottom,0px);}',
      '.app-body{padding-bottom:6px;overflow-x:hidden;min-width:0;}',
      /* سطر إحصاءات التقارير (كان ٥ خانات في سطر واحد) */
      '.pos-totals{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px 8px;margin:0 0 8px;font-weight:800;}',
      '.pos-totals .pos-tot{display:flex;align-items:baseline;justify-content:space-between;gap:8px;background:#f4f7fb;border:1px solid #e3e9f2;border-radius:9px;padding:7px 9px;font-size:12px;min-width:0;}',
      '.pos-totals .pos-tot .k{color:#5b6b82;font-weight:700;min-width:0;line-height:1.35;}',
      '.pos-totals .pos-tot .v{color:#091326;font-weight:900;direction:ltr;white-space:nowrap;}',
      /* شريط تابات التقارير: يلف بدل ما يتقطع */
      '#posRepTabs{flex-wrap:wrap;row-gap:6px;}',
      '#posRepTabs .chip{flex:0 0 auto;}',
      /* هيدر لوحة الأصناف في الكاشير: يتلف بدل ما يتداخل مع الجدول */
      '.items-panel-header{flex-wrap:wrap;row-gap:6px;}',
      /* كارت دفتر المخدرات: التاريخين عمود واحد على الموبايل */
      '#posNxRepCard{max-width:100%;box-sizing:border-box;overflow-x:hidden;}',
      '#posNxRepCard .fld-input{max-width:100%;box-sizing:border-box;}',
      '#posNxRepBody{overflow-x:auto;}',

      /* ---------- استحمال الزوم وتكبير الخط ---------- */
      /* أي عنصر جوه الكروت ما يفرضش عرض أكبر من الشاشة */
      '.card,.screen,.app-body,.kpi-box,.perm-row,.row-meta{min-width:0;max-width:100%;}',
      'input,select,textarea,button{max-width:100%;box-sizing:border-box;}',
      'img,svg,table{max-width:100%;}',
      '.fld-input{min-width:0;}',
      /* الجداول بتسكرول جوه نفسها بدل ما تمدّ الصفحة */
      '.card table{display:block;overflow-x:auto;}',
      '@media (max-width:360px){',
      '  .mod-grid{grid-template-columns:1fr;}',
      '  .kpi-grid{grid-template-columns:1fr;}',
      '  .hero-kpi .val{font-size:20px;}',
      '  .pos-totals{grid-template-columns:1fr;}',
      '  .chip{font-size:11px;padding:4px 8px;}',
      '  /* شريط التنقل على العرض الضيق: خط أصغر ونص مختصر بدل ما يتزاحم */',
      '  .bottom-nav{grid-template-columns:repeat(4,minmax(0,1fr));}',
      '  .bottom-nav > *{min-width:0;overflow:hidden;}',
      '  .bottom-nav .nav-lbl,.bottom-nav span{font-size:9.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block;}',
      '  /* أي جريد داخلي مرسوم inline بعمودين يبقى عمود واحد على العرض الضيق */',
      '  [style*="repeat(3,1fr)"], [style*="repeat(3, 1fr)"]{grid-template-columns:1fr !important;}',
      '  .card[style*="grid-template-columns:1fr 1fr"], .card[style*="grid-template-columns: 1fr 1fr"],',
      '  .card [style*="grid-template-columns:1fr 1fr"], .card [style*="grid-template-columns: 1fr 1fr"]{grid-template-columns:1fr !important;}',
      '}',
      /* الشاشات الصغيرة */
      '@media (max-width:480px){',
      '  .app-header{padding-left:10px;padding-right:10px;}',
      '  .hdr-title{font-size:14.5px;}',
      '  .hdr-sub{font-size:10px;}',
      '  .hdr-logo{width:38px;height:38px;}',
      '  .icon-btn{width:34px;height:34px;font-size:15px;border-radius:9px;}',
      '  .hdr-actions{gap:9px;}',
      '  .kpi-grid{grid-template-columns:1fr 1fr;}',
      '  .app-body{padding-left:10px;padding-right:10px;gap:8px;}',
      '  .pos-totals{grid-template-columns:1fr 1fr;}',
      '  .pos-nx-dates{grid-template-columns:1fr !important;}',
      '  .hero-kpi .val{font-size:23px;}',
      '}',
      '@media (max-width:360px){',
      '  .pos-totals{grid-template-columns:1fr;}',
      '  .hdr-title{font-size:13.5px;}',
      '}'
    ].join('\n');
  }

  function inject() {
    if (!document.getElementById(STYLE_ID)) {
      var st = document.createElement('style');
      st.id = STYLE_ID;
      st.textContent = css();
      (document.head || document.documentElement).appendChild(st);
    }
    /* المناطق الآمنة بتشتغل بس لو الـviewport فيه viewport-fit=cover */
    try {
      var vp = document.querySelector('meta[name="viewport"]');
      if (vp) {
        var c = String(vp.getAttribute('content') || '');
        if (c.indexOf('viewport-fit') < 0) vp.setAttribute('content', c.replace(/\s*$/, '') + ', viewport-fit=cover');
      }
    } catch (e) {}
  }

  /* شاشة دخول المدير: لو الـcode رسالة سيرفر عربية اعرضها زي ما هي */
  function wrapMgrAuthError() {
    try {
      if (typeof window.mgrAuthError === 'function' && !window.mgrAuthError.__posWrapped) {
        var orig = window.mgrAuthError;
        var w = function (code) {
          var c = String(code || '');
          if (/[\u0600-\u06FF]/.test(c)) return c;
          var r = orig(code);
          if (!c || /خطأ غير معروف/.test(String(r))) return 'بيانات الدخول غلط';
          return r;
        };
        w.__posWrapped = true;
        window.mgrAuthError = w;
      }
    } catch (e) {}
  }
  wrapMgrAuthError();
  setInterval(wrapMgrAuthError, 800);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject);
  inject();
  setTimeout(inject, 1500);
  window.POSMobileFix = { inject: inject, css: css };
})();
