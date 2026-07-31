/* ============================================================
   main.js — جافاسكربت خالصة بلا حزم ولا اعتماديات.
   المبدأ: كل ما يظهر في الشاشة الأولى لا ينتظر هذا الملف؛ ووظيفته
   إضافة طبقة تحسين فوق صفحة تعمل كاملةً بدونه.
   ============================================================ */

(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- ١) الكشف عند التمرير ----------
     مراقب تقاطع واحد مشترك لكل العناصر: أرخص من مراقب لكل عنصر،
     والكشف مرة واحدة فقط لأن التكرار عند كل تمرير مزعج. */
  function initReveal() {
    var items = document.querySelectorAll('[data-reveal]');
    if (!items.length) return;

    if (!('IntersectionObserver' in window) || reduced.matches) {
      // بلا مراقب تقاطع أو مع تفضيل تقليل الحركة: يظهر كل شيء فورًا.
      for (var i = 0; i < items.length; i++) items[i].setAttribute('data-reveal', 'shown');
      return;
    }

    var observer = new IntersectionObserver(
      function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var entry = entries[i];
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute('data-reveal', 'shown');
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.2, rootMargin: '0px 0px -8% 0px' },
    );

    items.forEach(function (el) {
      // العناصر الأطول من نافذة العرض لا تبلغ العتبة أبدًا؛ تُكشف فورًا.
      if (el.getBoundingClientRect().height > window.innerHeight * 0.9) {
        el.setAttribute('data-reveal', 'shown');
        return;
      }
      observer.observe(el);
    });
  }

  /* ---------- ٢) شريط التنقّل ----------
     قراءة واحدة لكل إطار: حدث التمرير يُطلق عشرات المرات في الإطار الواحد. */
  function initNav() {
    var nav = document.getElementById('nav');
    if (!nav) return;

    var frame = 0;
    function read() {
      frame = 0;
      nav.setAttribute('data-scrolled', window.scrollY > 60 ? 'true' : 'false');
    }
    function onScroll() {
      if (frame === 0) frame = window.requestAnimationFrame(read);
    }

    read();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* ---------- ٣) القائمة المنسدلة ---------- */
  function initMenu() {
    var toggle = document.getElementById('navToggle');
    var menu = document.getElementById('navMenu');
    if (!toggle || !menu) return;

    function setOpen(open) {
      menu.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'إغلاق قائمة التنقّل' : 'فتح قائمة التنقّل');
    }

    toggle.addEventListener('click', function () {
      setOpen(menu.hidden);
    });

    // الإغلاق بمفتاح الهروب مع إعادة التركيز إلى الزر الذي فتحها.
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !menu.hidden) {
        setOpen(false);
        toggle.focus();
      }
    });

    menu.addEventListener('click', function (event) {
      if (event.target.closest('a')) setOpen(false);
    });
  }

  /* ---------- ٤) القسم النشط في شريط التنقّل ----------
     يُحدَّد بمراقب تقاطع لا بحساب مواضع في كل إطار. */
  function initActiveSection() {
    var links = document.querySelectorAll('.nav__link');
    if (!links.length || !('IntersectionObserver' in window)) return;

    var map = {};
    var sections = [];
    links.forEach(function (link) {
      var id = link.getAttribute('href').slice(1);
      var section = document.getElementById(id);
      if (!section) return;
      map[id] = link;
      sections.push(section);
    });

    var observer = new IntersectionObserver(
      function (entries) {
        var best = null;
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          if (!best || entry.intersectionRatio > best.intersectionRatio) best = entry;
        });
        if (!best) return;
        for (var id in map) map[id].removeAttribute('aria-current');
        var active = map[best.target.id];
        if (active) active.setAttribute('aria-current', 'true');
      },
      { rootMargin: '-30% 0px -50% 0px', threshold: [0, 0.25, 0.5] },
    );

    sections.forEach(function (section) {
      observer.observe(section);
    });
  }

  /* ---------- ٥) موضوع بريد مُعبَّأ مسبقًا ----------
     يُبنى هنا لا في الوسم، لئلا يظهر الترميز المئوي في شفرة المصدر. */
  function initMail() {
    var link = document.getElementById('mailLink');
    if (!link) return;
    var subject = encodeURIComponent('مشروع جديد — من الموقع التعريفي');
    var body = encodeURIComponent('السلام عليكم أسامة،\n\nعندي مشروع أودّ مناقشته:\n\n');
    link.href = 'mailto:ososamr14@gmail.com?subject=' + subject + '&body=' + body;
  }

  /* ---------- ٦) سنة النشر ---------- */
  function initYear() {
    var el = document.getElementById('year');
    if (el) el.textContent = String(new Date().getFullYear());
  }

  function init() {
    initReveal();
    initNav();
    initMenu();
    initActiveSection();
    initMail();
    initYear();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
