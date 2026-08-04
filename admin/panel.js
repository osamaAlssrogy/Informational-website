/* ============================================================
   panel.js — لوحة تحكّم محلّية تكتب في ملفّات الموقع مباشرةً.

   المبدأ: الموقع يبقى ملفّات ساكنة بلا قاعدة بيانات ولا خطوة بناء.
   هذه الأداة تحرّر الوسم نفسه بين علامتين محدّدتين في كلٍّ من
   index.html وen/index.html، فيبقى المحتوى في HTML — تراه محرّكات
   البحث، ويعمل بلا جافاسكربت — ولا يُنقل إلى ملفّ بيانات يُقرأ وقت
   التشغيل.

   لا مكتبات ولا حزم: واجهات المتصفّح وحدها.
   ============================================================ */

(function () {
  'use strict';

  /* ============================================================
     ١) أدوات عامّة
     ============================================================ */

  var $ = function (id) {
    return document.getElementById(id);
  };

  /* الهروب إلزامي على كل نصّ يدخل الوسم: النموذج يقبل أي حرف،
     و«&» أو «<» غير مهروبين يكسران الصفحة كلّها بصمت. */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* النصّ اللاتيني داخل صفحة عربية يحتاج عزلًا وإلا انقلب ترتيبه
     حين يجاوره رقم أو علامة ترقيم. */
  var LATIN_ONLY = /^[ -~ -ɏ‐-‧]+$/;
  function wrapLtrIfLatin(text) {
    var t = String(text || '').trim();
    if (!t) return '';
    if (LATIN_ONLY.test(t) && /[A-Za-z0-9]/.test(t)) {
      return '<span class="ltr">' + esc(t) + '</span>';
    }
    return esc(t);
  }

  function slugify(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
  }

  var logEl = null;
  function log(line) {
    if (!logEl) logEl = $('log');
    var stamp = new Date().toLocaleTimeString('en-GB');
    logEl.textContent = stamp + '  ' + line + '\n' + logEl.textContent;
  }

  function message(text, kind) {
    var box = $('messages');
    var el = document.createElement('p');
    el.className = 'msg msg--' + (kind || 'ok');
    el.textContent = text;
    box.prepend(el);
    setTimeout(function () {
      el.remove();
    }, 9000);
  }

  function setStatus(text, connected) {
    $('status').textContent = text;
    $('dot').setAttribute('data-on', String(!!connected));
  }

  /* ============================================================
     ٢) حفظ مقبض المجلّد بين الجلسات
     ============================================================ */

  var DB = 'panel-store';
  function idb(mode, fn) {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function () {
        req.result.createObjectStore('kv');
      };
      req.onerror = function () {
        reject(req.error);
      };
      req.onsuccess = function () {
        var tx = req.result.transaction('kv', mode);
        var out = fn(tx.objectStore('kv'));
        tx.oncomplete = function () {
          req.result.close();
          resolve(out && out.result);
        };
        tx.onerror = function () {
          reject(tx.error);
        };
      };
    });
  }

  var saveHandle = function (h) {
    return idb('readwrite', function (s) {
      return s.put(h, 'root');
    });
  };
  var loadHandle = function () {
    return idb('readonly', function (s) {
      return s.get('root');
    });
  };

  /* ============================================================
     ٣) الوصول إلى الملفّات
     ============================================================ */

  var root = null;

  async function ensurePermission(handle) {
    var opts = { mode: 'readwrite' };
    if ((await handle.queryPermission(opts)) === 'granted') return true;
    return (await handle.requestPermission(opts)) === 'granted';
  }

  /* المسار نصّ بشرطات مائلة: 'en/index.html' → مقبض دليل ثم ملفّ. */
  async function fileHandle(path, create) {
    var parts = path.split('/');
    var dir = root;
    for (var i = 0; i < parts.length - 1; i++) {
      dir = await dir.getDirectoryHandle(parts[i], { create: !!create });
    }
    return dir.getFileHandle(parts[parts.length - 1], { create: !!create });
  }

  async function readText(path) {
    var h = await fileHandle(path, false);
    var f = await h.getFile();
    return f.text();
  }

  async function writeBlob(path, blob) {
    var h = await fileHandle(path, true);
    var w = await h.createWritable();
    await w.write(blob);
    await w.close();
  }

  function writeText(path, text) {
    return writeBlob(path, new Blob([text], { type: 'text/html;charset=utf-8' }));
  }

  async function exists(path) {
    try {
      await fileHandle(path, false);
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ============================================================
     ٤) العلامات — الحدّ الذي لا تتجاوزه الأداة
     ============================================================ */

  /* الكتابة بين علامتين لا في الملفّ كلّه: أي خطأ في التوليد يبقى
     محصورًا في القسم، ولا يمسّ رأس الصفحة ولا بقيّة الأقسام. */
  function findBlock(html, name) {
    var open = '<!-- ' + name + ':start';
    var close = '<!-- ' + name + ':end -->';
    var a = html.indexOf(open);
    if (a < 0) return null;
    var lineEnd = html.indexOf('\n', a);
    var b = html.indexOf(close, lineEnd);
    if (b < 0) return null;
    return {
      head: html.slice(0, lineEnd + 1),
      inner: html.slice(lineEnd + 1, b),
      tail: html.slice(b)
    };
  }

  function replaceBlock(html, name, inner) {
    var blk = findBlock(html, name);
    if (!blk) throw new Error('لم أجد العلامة ' + name + ':start/end في الملفّ');
    return blk.head + inner + blk.tail;
  }

  function parseDom(inner) {
    return new DOMParser().parseFromString('<div id="r">' + inner + '</div>', 'text/html').getElementById('r');
  }

  function txt(node, sel) {
    var el = node.querySelector(sel);
    return el ? el.innerHTML.trim() : '';
  }

  function plain(node, sel) {
    var el = node.querySelector(sel);
    return el ? el.textContent.trim() : '';
  }

  /* ============================================================
     ٥) الشهادات — قراءة وتوليد
     ============================================================ */

  function parseCerts(innerAr, innerEn) {
    var ar = parseDom(innerAr).querySelectorAll('.cert');
    var en = parseDom(innerEn).querySelectorAll('.cert');
    var out = [];
    for (var i = 0; i < ar.length; i++) {
      var a = ar[i];
      var e = en[i] || null;
      var img = a.querySelector('img');
      var src = img ? img.getAttribute('src') : '';
      out.push({
        slug: src.replace(/^.*\//, '').replace(/\.[a-z0-9]+$/i, ''),
        w: img ? img.getAttribute('width') : '',
        h: img ? img.getAttribute('height') : '',
        avif: !!a.querySelector('source[type="image/avif"]'),
        ar: {
          issuer: txt(a, '.cert__issuer'),
          org: txt(a, '.cert__org'),
          title: txt(a, '.cert__title'),
          note: txt(a, '.cert__note'),
          alt: img ? img.getAttribute('alt') : ''
        },
        en: e
          ? {
              issuer: txt(e, '.cert__issuer'),
              org: txt(e, '.cert__org'),
              title: txt(e, '.cert__title'),
              note: txt(e, '.cert__note'),
              alt: e.querySelector('img') ? e.querySelector('img').getAttribute('alt') : ''
            }
          : { issuer: '', org: '', title: '', note: '', alt: '' }
      });
    }
    return out;
  }

  function renderCerts(list, lang) {
    var base = lang === 'en' ? '../assets/img/certs/' : 'assets/img/certs/';
    var body = list
      .map(function (c, i) {
        var t = c[lang];
        var src = base + c.slug;
        var avif = c.avif
          ? '\n              <source srcset="' + src + '.avif" type="image/avif" />'
          : '';
        return (
          '          <article class="cert" data-reveal style="--reveal-delay: ' +
          i * 70 +
          'ms">\n' +
          '            <picture>' +
          avif +
          '\n' +
          '              <img class="cert__shot" src="' +
          src +
          '.webp" alt="' +
          esc(t.alt) +
          '"\n' +
          '                   width="' +
          esc(c.w) +
          '" height="' +
          esc(c.h) +
          '" loading="lazy" decoding="async" />\n' +
          '            </picture>\n' +
          '            <div class="cert__body">\n' +
          '              <span class="cert__issuer mono">' +
          t.issuer +
          '</span>\n' +
          '              <p class="cert__org">' +
          t.org +
          '</p>\n' +
          '              <h3 class="cert__title">' +
          t.title +
          '</h3>\n' +
          '              <p class="cert__note">' +
          t.note +
          '</p>\n' +
          '            </div>\n' +
          '          </article>'
        );
      })
      .join('\n\n');
    return '        <div class="certs">\n' + body + '\n        </div>\n';
  }

  /* ============================================================
     ٦) المشاريع — قراءة وتوليد
     ============================================================ */

  var GLYPHS = {
    a: '<rect x="8" y="8" width="32" height="32" stroke="currentColor" stroke-width="1.2" /><rect x="8" y="8" width="32" height="32" stroke="currentColor" stroke-width="1.2" transform="rotate(45 24 24)" /><rect x="16" y="16" width="16" height="16" stroke="currentColor" stroke-width="1" opacity="0.6" />',
    b: '<circle cx="24" cy="24" r="16" stroke="currentColor" stroke-width="1.2" /><rect x="12" y="12" width="24" height="24" stroke="currentColor" stroke-width="1.2" transform="rotate(45 24 24)" /><path d="M24 8v32M8 24h32" stroke="currentColor" stroke-width="0.8" opacity="0.45" />'
  };

  var TINTS = {
    gold: { glyph: '--plate-tint: rgba(217, 178, 106, 0.2); --plate-ink: #d9b26a', device: '--plate-tint: rgba(217, 178, 106, 0.14)' },
    jade: { glyph: '--plate-tint: rgba(62, 140, 114, 0.24); --plate-ink: #6fbfa1', device: '--plate-tint: rgba(62, 140, 114, 0.2)' }
  };

  function rowText(node, idx) {
    var rows = node.querySelectorAll('.case__row .case__text');
    return rows[idx] ? rows[idx].innerHTML.trim() : '';
  }

  function parseCases(innerAr, innerEn) {
    var ar = parseDom(innerAr).querySelectorAll('.case');
    var en = parseDom(innerEn).querySelectorAll('.case');
    var out = [];
    for (var i = 0; i < ar.length; i++) {
      var a = ar[i];
      var e = en[i] || null;
      var plate = a.querySelector('.case__plate');
      var isDevice = plate && plate.classList.contains('case__plate--device');
      var glyph = a.querySelector('.case__glyph');
      var style = plate ? plate.getAttribute('style') || '' : '';
      var shots = [];
      if (isDevice) {
        var imgs = a.querySelectorAll('.device__slide');
        var eImgs = e ? e.querySelectorAll('.device__slide') : [];
        for (var k = 0; k < imgs.length; k++) {
          var s = imgs[k].getAttribute('src') || '';
          shots.push({
            slug: s.replace(/^.*\//, '').replace(/\.[a-z0-9]+$/i, ''),
            w: imgs[k].getAttribute('width'),
            h: imgs[k].getAttribute('height'),
            avif: !!imgs[k].parentElement.querySelector('source[type="image/avif"]'),
            altAr: imgs[k].getAttribute('alt') || '',
            altEn: eImgs[k] ? eImgs[k].getAttribute('alt') || '' : ''
          });
        }
      }
      var enTitle = e ? e.querySelector('.case__body h3') : null;
      var gloss = enTitle ? plain(enTitle, '.case__gloss').replace(/^—\s*/, '') : '';
      /* «بُني بـ» ليس مشتركًا بين النسختين: أغلبه أسماء تقنيات لاتينية،
         لكن جزءًا منه وصفٌ يُترجَم («تشفير على الجهاز» ↔ on-device
         encryption). فيُخزَّن لكل لغة على حدة وإلا مُحيت الإنجليزية. */
      var techOf = function (n) {
        var el = n && n.querySelector('.case__tech span');
        return el ? el.textContent.trim() : '';
      };
      out.push({
        visual: isDevice ? 'device' : 'glyph',
        style: style,
        glyphHtml: glyph ? glyph.innerHTML.trim() : GLYPHS.a,
        shots: shots,
        name: plain(a, '.case__body h3'),
        gloss: gloss,
        ar: {
          kicker: txt(a, '.case__kicker'),
          summary: txt(a, '.case__summary'),
          problem: rowText(a, 0),
          solution: rowText(a, 1),
          result: rowText(a, 2),
          tech: techOf(a)
        },
        en: e
          ? {
              kicker: txt(e, '.case__kicker'),
              summary: txt(e, '.case__summary'),
              problem: rowText(e, 0),
              solution: rowText(e, 1),
              result: rowText(e, 2),
              tech: techOf(e)
            }
          : { kicker: '', summary: '', problem: '', solution: '', result: '', tech: '' }
      });
    }
    return out;
  }

  function renderCases(list, lang) {
    var base = lang === 'en' ? '../assets/img/projects/' : 'assets/img/projects/';
    var L =
      lang === 'en'
        ? { problem: 'Problem', solution: 'Solution', result: 'Result', built: 'Built with' }
        : { problem: 'المشكلة', solution: 'الحل', result: 'النتيجة', built: 'بُني بـ' };

    var body = list
      .map(function (c, i) {
        var t = c[lang];
        /* اللوحة تتبادل الجهة بين بطاقة وأخرى فلا يُقرأ القسم كقائمة رتيبة.
           التبادل محسوب من الترتيب لا مخزَّن، فيبقى صحيحًا بعد أي حذف. */
        var flip = i % 2 === 1 ? ' case--flip' : '';
        var plate;
        if (c.visual === 'device') {
          var slides = c.shots
            .map(function (s, k) {
              var av = s.avif
                ? '                      <source srcset="' + base + s.slug + '.avif" type="image/avif" />\n'
                : '';
              return (
                '                    <picture>\n' +
                av +
                '                      <img class="device__slide" src="' +
                base +
                s.slug +
                '.webp" alt="' +
                esc(lang === 'en' ? s.altEn : s.altAr) +
                '" width="' +
                esc(s.w) +
                '" height="' +
                esc(s.h) +
                '" loading="lazy" decoding="async"' +
                (k === 0 ? ' data-active' : '') +
                ' />\n' +
                '                    </picture>'
              );
            })
            .join('\n');
          var dots = c.shots
            .map(function (s, k) {
              return k === 0 ? '<span data-active></span>' : '<span></span>';
            })
            .join('');
          plate =
            '              <div class="case__plate case__plate--device" style="' +
            esc(c.style) +
            '">\n' +
            '                <div class="device" data-slideshow>\n' +
            '                  <div class="device__screen">\n' +
            slides +
            '\n' +
            '                  </div>\n' +
            '                  <div class="device__dots" aria-hidden="true">' +
            dots +
            '</div>\n' +
            '                </div>\n' +
            '              </div>';
        } else {
          plate =
            '              <div class="case__plate" style="' +
            esc(c.style) +
            '">\n' +
            '                <svg class="case__glyph" viewBox="0 0 48 48" fill="none" aria-hidden="true">' +
            c.glyphHtml +
            '</svg>\n' +
            '              </div>';
        }

        var heading =
          lang === 'en'
            ? '<span lang="ar" dir="rtl">' +
              esc(c.name) +
              '</span>' +
              (c.gloss ? ' <span class="case__gloss">— ' + esc(c.gloss) + '</span>' : '')
            : esc(c.name);

        return (
          '          <article class="card card--edge card--lift" data-reveal>\n' +
          '            <div class="case' +
          flip +
          '">\n' +
          plate +
          '\n' +
          '              <div class="case__body">\n' +
          '                <span class="case__kicker mono">' +
          t.kicker +
          '</span>\n' +
          '                <h3>' +
          heading +
          '</h3>\n' +
          '                <p class="case__summary">' +
          t.summary +
          '</p>\n' +
          '                <dl class="case__rows">\n' +
          '                  <div class="case__row">\n' +
          '                    <dt class="case__label mono">' +
          L.problem +
          '</dt>\n' +
          '                    <dd class="case__text">' +
          t.problem +
          '</dd>\n' +
          '                  </div>\n' +
          '                  <div class="case__row">\n' +
          '                    <dt class="case__label mono">' +
          L.solution +
          '</dt>\n' +
          '                    <dd class="case__text">' +
          t.solution +
          '</dd>\n' +
          '                  </div>\n' +
          '                  <div class="case__row case__row--impact">\n' +
          '                    <dt class="case__label mono">' +
          L.result +
          '</dt>\n' +
          '                    <dd class="case__text">' +
          t.result +
          '</dd>\n' +
          '                  </div>\n' +
          '                </dl>\n' +
          '                <p class="case__tech"><b>' +
          L.built +
          '</b><span>' +
          esc(t.tech) +
          '</span></p>\n' +
          '              </div>\n' +
          '            </div>\n' +
          '          </article>'
        );
      })
      .join('\n\n');

    return '        <div class="cases">\n' + body + '\n        </div>\n';
  }

  /* ============================================================
     ٧) معالجة الصور — في المتصفّح بلا أداة خارجية
     ============================================================ */

  /* WebP وحده: كروم لا يشفّر AVIF عبر canvas، فتوليد <source> له
     سيشير إلى ملفّ غير موجود. الشهادات الثلاث الأولى لها نسخة AVIF
     لأنّها أُنتجت خارج المتصفّح، وهذا محفوظ في نموذجها. */
  function loadImage(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('تعذّرت قراءة الصورة'));
      };
      img.src = url;
    });
  }

  function canvasToWebp(canvas, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(
        function (b) {
          b ? resolve(b) : reject(new Error('تعذّر تحويل الصورة'));
        },
        'image/webp',
        quality
      );
    });
  }

  /* تصغير بالنسبة الطبيعية — للشهادات: تُعرض كاملة بلا قصّ. */
  async function toWebpScaled(blob, maxW, quality) {
    var img = await loadImage(blob);
    var w = Math.min(maxW, img.naturalWidth);
    var h = Math.round((img.naturalHeight * w) / img.naturalWidth);
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return { blob: await canvasToWebp(c, quality || 0.82), w: w, h: h };
  }

  /* قصّ من الوسط إلى نسبة ثابتة — للقطات الهاتف: إطار الجهاز في
     الصفحة نسبته ٥٤٠/١٠٩٠، ولقطة بنسبة أخرى ستُترك بهوامش سوداء. */
  async function toWebpCropped(blob, outW, outH, quality) {
    var img = await loadImage(blob);
    var target = outW / outH;
    var sw = img.naturalWidth;
    var sh = Math.round(sw / target);
    if (sh > img.naturalHeight) {
      sh = img.naturalHeight;
      sw = Math.round(sh * target);
    }
    var sx = Math.round((img.naturalWidth - sw) / 2);
    var sy = Math.round((img.naturalHeight - sh) / 2);
    var c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
    return { blob: await canvasToWebp(c, quality || 0.85), w: outW, h: outH };
  }

  /* ============================================================
     ٨) الحالة
     ============================================================ */

  var state = {
    certs: [],
    cases: [],
    pendingImages: [], // { path, blob }
    dirty: false,
    certImage: null, // { blob, w, h, url }
    caseShots: [] // { blob, w, h, url, name }
  };

  function markDirty() {
    state.dirty = true;
    $('save').disabled = false;
  }

  /* ============================================================
     ٩) عرض القوائم
     ============================================================ */

  function move(arr, from, to) {
    if (to < 0 || to >= arr.length) return;
    var it = arr.splice(from, 1)[0];
    arr.splice(to, 0, it);
  }

  function listRow(opts) {
    var li = document.createElement('li');
    li.className = 'item';

    if (opts.img) {
      var im = document.createElement('img');
      im.src = opts.img;
      im.alt = '';
      im.loading = 'lazy';
      li.appendChild(im);
    }

    var body = document.createElement('div');
    body.className = 'item__body';
    var t = document.createElement('div');
    t.className = 'item__title';
    t.textContent = opts.title || '(بلا عنوان)';
    var s = document.createElement('div');
    s.className = 'item__sub';
    s.textContent = opts.sub || '';
    body.appendChild(t);
    body.appendChild(s);
    li.appendChild(body);

    var acts = document.createElement('div');
    acts.className = 'item__actions';
    [
      ['↑', 'رفع للأعلى', opts.onUp],
      ['↓', 'إنزال للأسفل', opts.onDown],
      ['حذف', 'حذف', opts.onDelete]
    ].forEach(function (spec) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn--sm' + (spec[0] === 'حذف' ? ' btn--danger' : '');
      b.textContent = spec[0];
      b.title = spec[1];
      b.setAttribute('aria-label', spec[1] + ': ' + (opts.title || ''));
      b.addEventListener('click', spec[2]);
      acts.appendChild(b);
    });
    li.appendChild(acts);
    return li;
  }

  function renderCertList() {
    var ul = $('certList');
    ul.textContent = '';
    if (!state.certs.length) {
      ul.innerHTML = '<li class="empty">لا توجد شهادات بعد.</li>';
      return;
    }
    state.certs.forEach(function (c, i) {
      ul.appendChild(
        listRow({
          img: '../assets/img/certs/' + c.slug + '.webp',
          title: stripTags(c.ar.title) || c.slug,
          sub: stripTags(c.ar.issuer),
          onUp: function () {
            move(state.certs, i, i - 1);
            renderCertList();
            markDirty();
          },
          onDown: function () {
            move(state.certs, i, i + 1);
            renderCertList();
            markDirty();
          },
          onDelete: function () {
            if (!confirm('حذف الشهادة «' + stripTags(c.ar.title) + '» من الصفحتين؟\nملفّ الصورة يبقى في مجلّده.')) return;
            state.certs.splice(i, 1);
            renderCertList();
            markDirty();
            log('حُذفت الشهادة: ' + c.slug);
          }
        })
      );
    });
  }

  function renderCaseList() {
    var ul = $('caseList');
    ul.textContent = '';
    if (!state.cases.length) {
      ul.innerHTML = '<li class="empty">لا توجد مشاريع بعد.</li>';
      return;
    }
    state.cases.forEach(function (c, i) {
      ul.appendChild(
        listRow({
          img: c.shots.length ? '../assets/img/projects/' + c.shots[0].slug + '.webp' : null,
          title: c.name,
          sub: stripTags(c.ar.kicker) + (c.visual === 'device' ? ' · ' + countShots(c.shots.length) : ' · زخرفة'),
          onUp: function () {
            move(state.cases, i, i - 1);
            renderCaseList();
            markDirty();
          },
          onDown: function () {
            move(state.cases, i, i + 1);
            renderCaseList();
            markDirty();
          },
          onDelete: function () {
            if (!confirm('حذف المشروع «' + c.name + '» من الصفحتين؟\nملفّات الصور تبقى في مجلّدها.')) return;
            state.cases.splice(i, 1);
            renderCaseList();
            markDirty();
            log('حُذف المشروع: ' + c.name);
          }
        })
      );
    });
  }

  /* العربية تُميّز المفرد والمثنّى والجمع؛ «٣ لقطة» خطأ نحوي ظاهر. */
  function countShots(n) {
    if (n === 1) return 'لقطة واحدة';
    if (n === 2) return 'لقطتان';
    return '٣٤٥٦٧٨٩'.charAt(n - 3) ? n.toLocaleString('ar-EG') + ' لقطات' : n + ' لقطة';
  }

  function stripTags(html) {
    var d = document.createElement('div');
    d.innerHTML = html || '';
    return d.textContent.trim();
  }

  /* ============================================================
     ١٠) الاتصال والتحميل
     ============================================================ */

  async function connect(handle) {
    try {
      root = handle || (await window.showDirectoryPicker({ mode: 'readwrite', id: 'site-root' }));
      if (!(await ensurePermission(root))) {
        setStatus('رُفض إذن الكتابة', false);
        message('لم تُمنح الأداة إذن تعديل الملفّات.', 'bad');
        return;
      }
      if (!(await exists('index.html'))) {
        setStatus('المجلّد غير صحيح', false);
        message('لم أجد index.html في هذا المجلّد. اختر مجلّد المشروع نفسه.', 'bad');
        root = null;
        return;
      }
      await saveHandle(root);
      await loadAll();
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      setStatus('فشل الاتصال', false);
      message('تعذّر فتح المجلّد: ' + e.message, 'bad');
      log('خطأ: ' + e.message);
    }
  }

  async function loadAll() {
    var htmlAr = await readText('index.html');
    var hasEn = await exists('en/index.html');
    var htmlEn = hasEn ? await readText('en/index.html') : '';

    var certsAr = findBlock(htmlAr, 'certs');
    var casesAr = findBlock(htmlAr, 'cases');
    if (!certsAr || !casesAr) {
      message('لم أجد علامات certs/cases في index.html. لا يمكن التحرير بأمان.', 'bad');
      log('فشل: العلامات مفقودة في index.html');
      return;
    }
    var certsEn = hasEn ? findBlock(htmlEn, 'certs') : null;
    var casesEn = hasEn ? findBlock(htmlEn, 'cases') : null;

    state.certs = parseCerts(certsAr.inner, certsEn ? certsEn.inner : '');
    state.cases = parseCases(casesAr.inner, casesEn ? casesEn.inner : '');

    renderCertList();
    renderCaseList();

    $('gate').hidden = true;
    $('app').hidden = false;
    $('save').disabled = true;
    state.dirty = false;
    setStatus('متّصلة — ' + root.name, true);
    log('قُرئ index.html' + (hasEn ? ' وen/index.html' : ' (بلا نسخة إنجليزية)'));
    log('الشهادات: ' + state.certs.length + ' — المشاريع: ' + state.cases.length);

    if (hasEn && certsEn && state.certs.length !== parseDom(certsEn.inner).querySelectorAll('.cert').length) {
      message('عدد الشهادات مختلف بين النسختين. راجِعه قبل الحفظ.', 'bad');
    }
  }

  /* ============================================================
     ١١) الحفظ
     ============================================================ */

  async function backup(path) {
    var text = await readText(path);
    var stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    var name = 'admin/backups/' + path.replace(/\//g, '_') + '.' + stamp + '.bak';
    await writeBlob(name, new Blob([text], { type: 'text/plain;charset=utf-8' }));
    return name;
  }

  async function saveAll() {
    $('save').disabled = true;
    try {
      // ١) الصور أولًا: لو فشلت الكتابة لا يبقى وسمٌ يشير إلى ملفّ غير موجود.
      for (var i = 0; i < state.pendingImages.length; i++) {
        var im = state.pendingImages[i];
        await writeBlob(im.path, im.blob);
        log('كُتبت الصورة: ' + im.path + ' (' + Math.round(im.blob.size / 1024) + ' ك.ب)');
      }

      // ٢) النسخ الاحتياطية قبل أي تعديل.
      var b1 = await backup('index.html');
      log('نسخة احتياطية: ' + b1);
      var hasEn = await exists('en/index.html');
      if (hasEn) {
        var b2 = await backup('en/index.html');
        log('نسخة احتياطية: ' + b2);
      }

      // ٣) الكتابة بين العلامتين.
      var htmlAr = await readText('index.html');
      htmlAr = replaceBlock(htmlAr, 'certs', renderCerts(state.certs, 'ar'));
      htmlAr = replaceBlock(htmlAr, 'cases', renderCases(state.cases, 'ar'));
      await writeText('index.html', htmlAr);
      log('كُتب index.html');

      if (hasEn) {
        var htmlEn = await readText('en/index.html');
        htmlEn = replaceBlock(htmlEn, 'certs', renderCerts(state.certs, 'en'));
        htmlEn = replaceBlock(htmlEn, 'cases', renderCases(state.cases, 'en'));
        await writeText('en/index.html', htmlEn);
        log('كُتب en/index.html');
      }

      state.pendingImages = [];
      state.dirty = false;
      message('حُفِظ كل شيء. حدّث صفحة الموقع لتراه.', 'ok');
    } catch (e) {
      $('save').disabled = false;
      message('فشل الحفظ: ' + e.message + ' — لم يتغيّر شيء بعد آخر نسخة احتياطية.', 'bad');
      log('خطأ في الحفظ: ' + e.message);
    }
  }

  /* ============================================================
     ١٢) نموذج الشهادة
     ============================================================ */

  function bindDrop(dropId, inputId, onFiles) {
    var drop = $(dropId);
    var input = $(inputId);
    drop.addEventListener('click', function () {
      input.click();
    });
    drop.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        input.click();
      }
    });
    input.addEventListener('change', function () {
      if (input.files.length) onFiles([].slice.call(input.files));
      input.value = '';
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) {
        e.preventDefault();
        drop.setAttribute('data-over', 'true');
      });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) {
        e.preventDefault();
        drop.setAttribute('data-over', 'false');
      });
    });
    drop.addEventListener('drop', function (e) {
      var files = [].slice.call(e.dataTransfer.files).filter(function (f) {
        return /^image\//.test(f.type);
      });
      if (files.length) onFiles(files);
    });
  }

  async function setCertImage(blob) {
    try {
      var r = await toWebpScaled(blob, 900, 0.82);
      if (state.certImage && state.certImage.url) URL.revokeObjectURL(state.certImage.url);
      state.certImage = { blob: r.blob, w: r.w, h: r.h, url: URL.createObjectURL(r.blob) };
      var img = $('certPreview');
      img.src = state.certImage.url;
      img.hidden = false;
      $('certDropText').hidden = true;
      $('certMeta').textContent = r.w + '×' + r.h + ' — ' + Math.round(r.blob.size / 1024) + ' ك.ب (WebP)';
      log('حُضِّرت صورة الشهادة: ' + r.w + '×' + r.h);
    } catch (e) {
      message('تعذّرت معالجة الصورة: ' + e.message, 'bad');
    }
  }

  function uniqueSlug(base, taken) {
    var s = base || 'cert';
    var n = 2;
    while (taken.indexOf(s) >= 0) s = base + '-' + n++;
    return s;
  }

  function resetCertForm() {
    ['ar_issuer', 'ar_org', 'ar_title', 'ar_note', 'ar_alt', 'en_issuer', 'en_org', 'en_title', 'en_note', 'en_alt', 'certSlug'].forEach(
      function (id) {
        $(id).value = '';
      }
    );
    if (state.certImage && state.certImage.url) URL.revokeObjectURL(state.certImage.url);
    state.certImage = null;
    $('certPreview').hidden = true;
    $('certDropText').hidden = false;
    $('certMeta').textContent = '';
  }

  function requireFields(pairs) {
    var missing = [];
    pairs.forEach(function (p) {
      var el = $(p[0]);
      var bad = !el.value.trim();
      el.closest('.field').classList.toggle('field--bad', bad);
      if (bad) missing.push(p[1]);
    });
    return missing;
  }

  /* ============================================================
     ١٣) نموذج المشروع
     ============================================================ */

  function renderShotList() {
    var ul = $('caseShots');
    ul.textContent = '';
    state.caseShots.forEach(function (s, i) {
      var li = document.createElement('li');
      li.className = 'item';
      var im = document.createElement('img');
      im.src = s.url;
      im.alt = '';
      li.appendChild(im);
      var body = document.createElement('div');
      body.className = 'item__body';

      var lab = document.createElement('div');
      lab.className = 'item__sub';
      lab.textContent = 'لقطة ' + (i + 1) + ' — ' + s.w + '×' + s.h;
      body.appendChild(lab);

      [
        ['altAr', 'النص البديل بالعربية', 'rtl'],
        ['altEn', 'Alt text in English', 'ltr']
      ].forEach(function (spec) {
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.placeholder = spec[1];
        inp.dir = spec[2];
        inp.value = s[spec[0]] || '';
        inp.style.cssText = 'width:100%;margin-block-start:6px;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:var(--ink);color:var(--text)';
        inp.addEventListener('input', function () {
          s[spec[0]] = inp.value;
        });
        body.appendChild(inp);
      });

      li.appendChild(body);
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn--sm btn--danger';
      del.textContent = 'حذف';
      del.addEventListener('click', function () {
        URL.revokeObjectURL(s.url);
        state.caseShots.splice(i, 1);
        renderShotList();
      });
      li.appendChild(del);
      ul.appendChild(li);
    });
    $('caseMeta').textContent = state.caseShots.length ? state.caseShots.length + ' من ٣' : '';
  }

  async function addCaseShots(files) {
    for (var i = 0; i < files.length && state.caseShots.length < 3; i++) {
      try {
        var r = await toWebpCropped(files[i], 540, 1090, 0.85);
        state.caseShots.push({ blob: r.blob, w: r.w, h: r.h, url: URL.createObjectURL(r.blob), altAr: '', altEn: '' });
      } catch (e) {
        message('تعذّرت معالجة لقطة: ' + e.message, 'bad');
      }
    }
    renderShotList();
  }

  function resetCaseForm() {
    ['c_ar_kicker', 'c_name', 'c_ar_summary', 'c_ar_problem', 'c_ar_solution', 'c_ar_result', 'c_en_kicker', 'c_gloss', 'c_en_summary', 'c_en_problem', 'c_en_solution', 'c_en_result', 'c_tech', 'c_tech_en'].forEach(
      function (id) {
        $(id).value = '';
      }
    );
    state.caseShots.forEach(function (s) {
      URL.revokeObjectURL(s.url);
    });
    state.caseShots = [];
    renderShotList();
  }

  /* ============================================================
     ١٤) الربط
     ============================================================ */

  function init() {
    logEl = $('log');

    if (!window.showDirectoryPicker) {
      $('unsupported').hidden = false;
      $('connect').disabled = true;
      return;
    }

    $('connect').addEventListener('click', function () {
      connect(null);
    });
    $('save').addEventListener('click', saveAll);

    // الألسنة
    [['tabCerts', 'paneCerts'], ['tabCases', 'paneCases']].forEach(function (pair, idx, all) {
      $(pair[0]).addEventListener('click', function () {
        all.forEach(function (p) {
          $(p[0]).setAttribute('aria-selected', String(p === pair));
          $(p[1]).hidden = p !== pair;
        });
      });
    });

    // صورة الشهادة
    bindDrop('certDrop', 'certFile', function (files) {
      setCertImage(files[0]);
    });

    // اللصق من الحافظة: Win+Shift+S ثم Ctrl+V
    document.addEventListener('paste', function (e) {
      var items = (e.clipboardData && e.clipboardData.items) || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') === 0) {
          var blob = items[i].getAsFile();
          if (!blob) continue;
          if ($('paneCases').hidden) setCertImage(blob);
          else addCaseShots([blob]);
          message('التُقطت الصورة من الحافظة.', 'ok');
          e.preventDefault();
          return;
        }
      }
    });

    // توليد اسم الملفّ من العنوان الإنجليزي
    $('en_title').addEventListener('blur', function () {
      if (!$('certSlug').value.trim()) $('certSlug').value = slugify($('en_title').value);
    });

    $('certReset').addEventListener('click', resetCertForm);

    $('certForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var missing = requireFields([
        ['ar_issuer', 'الجهة المانحة'],
        ['ar_title', 'اسم الشهادة'],
        ['ar_alt', 'النص البديل بالعربية'],
        ['en_issuer', 'Issuer'],
        ['en_title', 'Certificate title'],
        ['en_alt', 'Image alt text']
      ]);
      if (!state.certImage) missing.push('صورة الشهادة');
      if (missing.length) {
        message('ناقص: ' + missing.join('، '), 'bad');
        return;
      }

      var taken = state.certs.map(function (c) {
        return c.slug;
      });
      var slug = uniqueSlug(slugify($('certSlug').value || $('en_title').value), taken);

      state.pendingImages.push({ path: 'assets/img/certs/' + slug + '.webp', blob: state.certImage.blob });

      state.certs.push({
        slug: slug,
        w: String(state.certImage.w),
        h: String(state.certImage.h),
        avif: false,
        ar: {
          issuer: wrapLtrIfLatin($('ar_issuer').value),
          org: esc($('ar_org').value.trim()),
          title: wrapLtrIfLatin($('ar_title').value),
          note: esc($('ar_note').value.trim()),
          alt: $('ar_alt').value.trim()
        },
        en: {
          issuer: esc($('en_issuer').value.trim()),
          org: esc($('en_org').value.trim()),
          title: esc($('en_title').value.trim()),
          note: esc($('en_note').value.trim()),
          alt: $('en_alt').value.trim()
        }
      });

      renderCertList();
      markDirty();
      resetCertForm();
      message('أُضيفت الشهادة إلى القائمة. اضغط «حفظ إلى الملفّات» لكتابتها.', 'ok');
      log('أُضيفت شهادة: ' + slug);
    });

    // المشروع
    $('caseVisual').addEventListener('change', function () {
      $('caseShotsWrap').hidden = $('caseVisual').value !== 'device';
    });
    bindDrop('caseDrop', 'caseFiles', addCaseShots);
    $('caseReset').addEventListener('click', resetCaseForm);

    $('caseForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var missing = requireFields([
        ['c_name', 'اسم المشروع'],
        ['c_ar_kicker', 'التصنيف'],
        ['c_ar_summary', 'النبذة'],
        ['c_ar_problem', 'المشكلة'],
        ['c_ar_solution', 'الحل'],
        ['c_ar_result', 'النتيجة'],
        ['c_en_kicker', 'Category'],
        ['c_en_summary', 'Summary'],
        ['c_en_problem', 'Problem'],
        ['c_en_solution', 'Solution'],
        ['c_en_result', 'Result']
      ]);
      var visual = $('caseVisual').value;
      if (visual === 'device' && !state.caseShots.length) missing.push('لقطة واحدة على الأقل');
      if (visual === 'device') {
        state.caseShots.forEach(function (s, i) {
          if (!s.altAr.trim() || !s.altEn.trim()) missing.push('النص البديل للقطة ' + (i + 1));
        });
      }
      if (missing.length) {
        message('ناقص: ' + missing.join('، '), 'bad');
        return;
      }

      var tint = $('caseTint').value;
      var base = slugify($('c_gloss').value || $('c_name').value) || 'project';
      var taken = [];
      state.cases.forEach(function (c) {
        c.shots.forEach(function (s) {
          taken.push(s.slug);
        });
      });

      var shots = state.caseShots.map(function (s, i) {
        var slug = uniqueSlug(base + '-' + (i + 1), taken);
        taken.push(slug);
        state.pendingImages.push({ path: 'assets/img/projects/' + slug + '.webp', blob: s.blob });
        return { slug: slug, w: String(s.w), h: String(s.h), avif: false, altAr: s.altAr.trim(), altEn: s.altEn.trim() };
      });

      state.cases.push({
        visual: visual,
        style: TINTS[tint][visual === 'device' ? 'device' : 'glyph'],
        glyphHtml: tint === 'jade' ? GLYPHS.b : GLYPHS.a,
        shots: shots,
        name: $('c_name').value.trim(),
        gloss: $('c_gloss').value.trim(),
        ar: {
          kicker: esc($('c_ar_kicker').value.trim()),
          summary: esc($('c_ar_summary').value.trim()),
          problem: esc($('c_ar_problem').value.trim()),
          solution: esc($('c_ar_solution').value.trim()),
          result: esc($('c_ar_result').value.trim()),
          tech: $('c_tech').value.trim()
        },
        en: {
          kicker: esc($('c_en_kicker').value.trim()),
          summary: esc($('c_en_summary').value.trim()),
          problem: esc($('c_en_problem').value.trim()),
          solution: esc($('c_en_solution').value.trim()),
          result: esc($('c_en_result').value.trim()),
          /* إن تُرك الإنجليزي فارغًا فالعربي يسدّ مكانه: أغلب أسماء
             التقنيات لاتينية أصلًا فلا معنى لكتابتها مرّتين. */
          tech: $('c_tech_en').value.trim() || $('c_tech').value.trim()
        }
      });

      renderCaseList();
      markDirty();
      resetCaseForm();
      message('أُضيف المشروع إلى القائمة. اضغط «حفظ إلى الملفّات» لكتابته.', 'ok');
      log('أُضيف مشروع: ' + state.cases[state.cases.length - 1].name);
    });

    // تحذير قبل مغادرة الصفحة بتغييرات غير محفوظة
    window.addEventListener('beforeunload', function (e) {
      if (state.dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    // إعادة الاتصال بالمجلّد نفسه إن سبق اختياره
    loadHandle()
      .then(function (h) {
        if (!h) return;
        setStatus('اضغط «اختر مجلّد الموقع» لتأكيد الإذن', false);
        $('connect').textContent = 'إعادة الاتصال بـ ' + h.name;
        $('connect').addEventListener('click', function once() {
          $('connect').removeEventListener('click', once);
          connect(h);
        });
      })
      .catch(function () {});

    log('اللوحة جاهزة.');
  }

  /* للاختبار الآلي: الدوال الصافية، ومنفذ يملأ الحالة بلا ملفّات
     ليُفحص بناء القوائم دون الحاجة إلى إذن الكتابة. */
  window.__panel = {
    __test: function (certs, cases) {
      state.certs = certs;
      state.cases = cases;
      renderCertList();
      renderCaseList();
      $('gate').hidden = true;
      $('app').hidden = false;
    },
    esc: esc,
    slugify: slugify,
    wrapLtrIfLatin: wrapLtrIfLatin,
    findBlock: findBlock,
    replaceBlock: replaceBlock,
    parseCerts: parseCerts,
    renderCerts: renderCerts,
    parseCases: parseCases,
    renderCases: renderCases
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
