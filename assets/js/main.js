/* ============================================================
   main.js — جافاسكربت خالصة بلا حزم ولا اعتماديات.
   المبدأ: كل ما يظهر في الشاشة الأولى لا ينتظر هذا الملف؛ ووظيفته
   إضافة طبقة تحسين فوق صفحة تعمل كاملةً بدونه.
   ============================================================ */

(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  var MAIL_TO = 'ososamr14@gmail.com';

  /* نصّ الرسالة بلغة الصفحة: النسختان تتقاسمان هذا الملف، والصفحة
     الإنجليزية تُصرّح بنصّها في data-mail-* على <body>. */
  var MAIL_SUBJECT = document.body.getAttribute('data-mail-subject') || 'مشروع جديد — من الموقع التعريفي';
  // أسطر الرسالة تُبنى بالوصل لا بمحرف هروب، فتبقى مقروءة في المصدر.
  var MAIL_BODY =
    document.body.getAttribute('data-mail-body') ||
    ['السلام عليكم أسامة،', '', 'عندي مشروع أودّ مناقشته:', '', ''].join('\n');

  function mailHref() {
    return (
      'mailto:' +
      MAIL_TO +
      '?subject=' +
      encodeURIComponent(MAIL_SUBJECT) +
      '&body=' +
      encodeURIComponent(MAIL_BODY)
    );
  }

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

    /* النصّان يأتيان من الوسم لا من هنا: ملف جافاسكربت واحد يخدم النسختين
       العربية والإنجليزية، وكلٌّ تُصرّح بنصّها. والقيمتان الافتراضيتان
       عربيتان فتبقى النسخة الأصلية عاملة بلا سمة إضافية. */
    var labelOpen = toggle.getAttribute('data-label-open') || 'فتح قائمة التنقّل';
    var labelClose = toggle.getAttribute('data-label-close') || 'إغلاق قائمة التنقّل';

    function setOpen(open) {
      menu.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? labelClose : labelOpen);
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
    if (link) link.href = mailHref();
  }

  /* ---------- ٦) سنة النشر ---------- */
  function initYear() {
    var el = document.getElementById('year');
    if (el) el.textContent = String(new Date().getFullYear());
  }


  /* ---------- 7) شريط تقدّم القراءة ----------
     تحديث بـtransform وحده (لا width) فلا يُجبر المتصفّح على إعادة التخطيط. */
  function initProgress() {
    var bar = document.getElementById('progressBar');
    if (!bar) return;
    var frame = 0;
    function read() {
      frame = 0;
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      var ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      bar.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
    }
    function onScroll() {
      if (frame === 0) frame = window.requestAnimationFrame(read);
    }
    read();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
  }

  /* ---------- 8) نافذة التواصل ----------
     تُفتح من نداء العمل. الروابط داخلها حقيقية وتعمل بلا جافاسكربت،
     فتعطّل السكربت يُبقي النداء ينتقل إلى قسم التواصل كما كان. */
  function initContactModal() {
    var modal = document.getElementById('contactModal');
    if (!modal) return;
    var panel = modal.querySelector('.modal__panel');
    var opener = null;

    function focusables() {
      return panel.querySelectorAll('a[href], button:not([disabled])');
    }

    function open(trigger) {
      opener = trigger || null;
      modal.hidden = false;
      document.body.style.overflow = 'hidden';
      var first = focusables()[0];
      if (first) first.focus();
      document.addEventListener('keydown', onKey);
    }

    function close() {
      modal.hidden = true;
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
      if (opener) opener.focus();
    }

    // حبس التركيز داخل النافذة: الخروج منها بالمفاتيح يترك المستخدم تائهًا
    // خلف طبقة معتمة لا يرى ما يركّز عليه.
    function onKey(event) {
      if (event.key === 'Escape') {
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      var items = focusables();
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    var openers = document.querySelectorAll('[data-open-contact]');
    for (var i = 0; i < openers.length; i++) {
      openers[i].addEventListener('click', function (event) {
        event.preventDefault();
        open(event.currentTarget);
      });
    }

    var closers = modal.querySelectorAll('[data-close-contact]');
    for (var j = 0; j < closers.length; j++) {
      closers[j].addEventListener('click', close);
    }

    // موضوع بريد مُعبَّأ داخل النافذة أيضًا
    var mail = document.getElementById('modalMail');
    if (mail) {
      mail.href = mailHref();
    }
  }

  /* ---------- 9) عدّاد الأرقام ----------
     يبدأ عند دخول الشريط نافذة العرض، وينتهي عند الرقم الحقيقي المكتوب
     في الوسم — فالنص المُخدَّم صحيح حتى لو لم يعمل السكربت. */
  function initCounters() {
    var nodes = document.querySelectorAll('[data-count]');
    if (!nodes.length) return;
    if (!('IntersectionObserver' in window) || reduced.matches) return;

    var observer = new IntersectionObserver(
      function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (!entries[i].isIntersecting) continue;
          run(entries[i].target);
          observer.unobserve(entries[i].target);
        }
      },
      { threshold: 0.6 },
    );

    function run(el) {
      var target = parseInt(el.getAttribute('data-count'), 10);
      if (isNaN(target)) return;
      var duration = 900;
      var start = 0;
      function step(now) {
        if (!start) start = now;
        var t = Math.min(1, (now - start) / duration);
        // تباطؤ في النهاية (ease-out) فيستقرّ الرقم بهدوء لا بقفزة
        var eased = 1 - Math.pow(1 - t, 3);
        el.textContent = String(Math.round(target * eased));
        if (t < 1) window.requestAnimationFrame(step);
        else el.textContent = String(target);
      }
      window.requestAnimationFrame(step);
    }

    for (var i = 0; i < nodes.length; i++) observer.observe(nodes[i]);
  }

  /* ---------- 10) ارتفاع الرأس المثبَّت ----------
     الشريط العلوي يلتفّ إلى سطرين أو ثلاثة على الشاشات الضيّقة، فارتفاع
     الرأس متغيّر. قياسه هنا وكتابته في وحدة تصميم يمنع أن يختبئ أول سطر
     من البطل — أو أول سطر من قسم يُقفز إليه — تحت الرأس. */
  function initHeaderHeight() {
    var header = document.querySelector('.site-top');
    if (!header) return;
    var topbar = document.querySelector('.topbar');
    var root = document.documentElement;
    var frame = 0;
    function measure() {
      frame = 0;
      /* ‏--header-h: الرأس اللاصق وحده — لحشوة القفز إلى الأقسام.
         ‏--top-stack: هو والشريط العلوي معًا — يُطرح من ارتفاع البطل، فكلاهما
         يشغل مكانه في مجرى الصفحة أعلى البطل، ولولا الطرح لتجاوز البطل
         الشاشة الأولى بمقدار ارتفاعهما وترك تمريرًا ميتًا. */
      var h = Math.round(header.getBoundingClientRect().height);
      var t = topbar ? Math.round(topbar.getBoundingClientRect().height) : 0;
      root.style.setProperty('--header-h', h + 'px');
      root.style.setProperty('--top-stack', h + t + 'px');
    }
    function schedule() {
      if (frame === 0) frame = window.requestAnimationFrame(measure);
    }
    measure();
    window.addEventListener('resize', schedule, { passive: true });
    if ('ResizeObserver' in window) {
      var ro = new ResizeObserver(schedule);
      ro.observe(header);
      if (topbar) ro.observe(topbar);
    }
  }

  /* ---------- 11) عرض لقطات المشروع ----------
     تبديل بالتلاشي بين شاشات التطبيق. الشريحة الأولى ظاهرة من CSS،
     فبلا جافاسكربت تبقى لقطة واحدة صحيحة لا إطار فارغ.
     يتوقّف حين تخرج البطاقة من الشاشة: لا داعي لمؤقّت يعمل على شيء لا يُرى. */
  function initSlideshows() {
    var shows = document.querySelectorAll('[data-slideshow]');
    if (!shows.length || reduced.matches) return;

    for (var i = 0; i < shows.length; i++) setup(shows[i]);

    function setup(root) {
      var slides = root.querySelectorAll('.device__slide');
      var dots = root.querySelectorAll('.device__dots span');
      if (slides.length < 2) return;

      var index = 0;
      var timer = 0;

      function show(next) {
        slides[index].removeAttribute('data-active');
        if (dots[index]) dots[index].removeAttribute('data-active');
        index = next % slides.length;
        slides[index].setAttribute('data-active', '');
        if (dots[index]) dots[index].setAttribute('data-active', '');
      }

      function start() {
        if (timer) return;
        timer = window.setInterval(function () {
          show(index + 1);
        }, 3200);
      }

      function stop() {
        if (!timer) return;
        window.clearInterval(timer);
        timer = 0;
      }

      if ('IntersectionObserver' in window) {
        new IntersectionObserver(
          function (entries) {
            entries[0].isIntersecting ? start() : stop();
          },
          { threshold: 0.4 },
        ).observe(root);
      } else {
        start();
      }

      document.addEventListener('visibilitychange', function () {
        document.visibilityState === 'visible' ? start() : stop();
      });
    }
  }

  function init() {
    initHeaderHeight();
    initSlideshows();
    initReveal();
    initProgress();
    initContactModal();
    initCounters();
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
