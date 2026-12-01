(function() {
  'use strict';

  document.addEventListener('DOMContentLoaded', function() {
    var sections = [
      { path: '/people/', label: 'people' },
      { path: '/', label: 'commercial' },
      { path: '/creative/', label: 'creative' },
      { path: '/video/', label: 'video' },
      { path: '/my-projects/', label: 'my projects' },
      { path: '/about-me/', label: 'about me' },
    ];

    function normalizePath(pathname) {
      var path = pathname || '/';
      if (path === '/index.html' || path === '/commercial/' || path === '/commercial/index.html') return '/';
      if (!path.endsWith('/')) path += '/';
      return path;
    }

    var currentPath = normalizePath(window.location.pathname);
    var currentIndex = -1;
    for (var i = 0; i < sections.length; i++) {
      if (sections[i].path === currentPath) {
        currentIndex = i;
        break;
      }
    }
    if (currentIndex < 0) return;

    var previousIndex = (currentIndex - 1 + sections.length) % sections.length;
    var nextIndex = (currentIndex + 1) % sections.length;
    var main = document.querySelector('.main-content');

    function makeArrow(direction, section) {
      var link = document.createElement('a');
      link.className = 'section-switch section-switch--' + direction;
      link.href = section.path;
      link.setAttribute(
        'aria-label',
        (direction === 'prev' ? 'Предыдущий раздел: ' : 'Следующий раздел: ') + section.label,
      );
      link.title = section.label;

      var glyph = document.createElement('span');
      glyph.className = 'section-switch__glyph';
      glyph.setAttribute('aria-hidden', 'true');
      glyph.textContent = direction === 'prev' ? '‹' : '›';
      link.appendChild(glyph);

      var name = document.createElement('span');
      name.className = 'section-switch__label';
      name.textContent = section.label;
      link.appendChild(name);
      return link;
    }

    var style = document.createElement('style');
    style.textContent = [
      '.section-switch{position:fixed;top:50%;z-index:900;width:56px;height:112px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;transform:translateY(-50%);border-radius:10px;color:var(--color-text,#373636);background:rgba(255,255,240,.94);box-shadow:0 8px 28px rgba(55,54,54,.12);text-decoration:none;opacity:0;transition:opacity .2s ease,transform .2s ease,box-shadow .2s ease;}',
      '.section-switch--prev{left:268px;}',
      '.section-switch--next{right:8px;}',
      '.section-switch:hover,.section-switch:focus-visible{opacity:1;box-shadow:0 10px 34px rgba(55,54,54,.2);}',
      '.section-switch--prev:hover,.section-switch--prev:focus-visible{transform:translate(-4px,-50%);}',
      '.section-switch--next:hover,.section-switch--next:focus-visible{transform:translate(4px,-50%);}',
      '.section-switch:focus-visible{outline:2px solid #4a9eff;outline-offset:2px;}',
      '.section-switch__glyph{font-size:2.7rem;font-weight:300;line-height:.8;}',
      '.section-switch__label{max-width:50px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.64rem;line-height:1;text-transform:lowercase;}',
      'body.photo-lightbox-open .section-switch,body.video-overlay-open .section-switch{display:none;}',
      '.section-swipe-active{overflow-x:clip;}',
      '.section-swipe-preview{position:fixed;top:var(--swipe-top,0px);bottom:0;left:0;z-index:950;width:var(--swipe-width,100%);overflow:hidden;visibility:hidden;pointer-events:none;background:var(--color-page-bg,#fffff0);}',
      '.section-swipe-preview.is-visible{visibility:visible;box-shadow:0 0 10px rgba(0,0,0,.14);}',
      '.section-swipe-finger{position:fixed;top:53%;left:0;z-index:960;width:64px;height:54px;border-radius:50%;pointer-events:none;background:radial-gradient(ellipse,rgba(255,255,255,.92) 0%,rgba(255,255,255,.57) 44%,rgba(255,255,255,0) 74%);filter:drop-shadow(0 2px 6px rgba(42,39,32,.24));}',
      '@media (hover:none),(max-width:800px){.section-switch{display:none;}}',
      '@media (prefers-reduced-motion:reduce){.section-switch{transition:none;}}',
    ].join('');
    document.head.appendChild(style);
    document.body.appendChild(makeArrow('prev', sections[previousIndex]));
    document.body.appendChild(makeArrow('next', sections[nextIndex]));

    if (!main || !window.matchMedia('(max-width: 800px)').matches) return;

    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var replayHint = new URLSearchParams(window.location.search).get('swipe-demo') === '1';
    var topbar = document.querySelector('.mobile-topbar');
    var previews = new Map();
    var activePreview = null;
    var animations = [];
    var finger = null;
    var gesture = null;
    var settling = false;
    var touched = false;
    var hintKey = 'section-swipe-canvas-shown';

    function hasOpenOverlay() {
      var dialog = document.querySelector('[role="dialog"]:not([hidden])');
      var menuButton = document.getElementById('burgerMenu');
      return Boolean(dialog || (menuButton && menuButton.getAttribute('aria-expanded') === 'true'));
    }

    function preparePreview(section) {
      return fetch(section.path).then(function(response) {
        if (!response.ok) return null;
        return response.text();
      }).then(function(html) {
        if (!html) return null;
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var content = doc.querySelector('.main-content');
        if (!content) return null;

        content.querySelectorAll('script, iframe, video, template, [role="dialog"]').forEach(function(node) {
          node.remove();
        });
        content.querySelectorAll('[id]').forEach(function(node) {
          node.removeAttribute('id');
        });
        content.querySelectorAll('img').forEach(function(image, index) {
          if (index < 4) image.loading = 'eager';
        });

        var panel = document.createElement('div');
        panel.className = 'section-swipe-preview';
        panel.inert = true;
        panel.setAttribute('aria-hidden', 'true');
        panel.appendChild(content);
        document.body.appendChild(panel);
        previews.set(section.path, panel);
        return panel;
      }).catch(function() {
        return null;
      });
    }

    function translate(x) {
      return 'translate3d(' + x + 'px,0,0)';
    }

    function placePanel(panel, x, width) {
      panel.style.setProperty('--swipe-top', Math.max(0, topbar ? topbar.getBoundingClientRect().bottom : 0) + 'px');
      panel.style.setProperty('--swipe-width', width + 'px');
      panel.style.transform = translate(x);
      panel.classList.add('is-visible');
      activePreview = panel;
    }

    function clearMotion() {
      animations.forEach(function(animation) { animation.cancel(); });
      animations = [];
      main.style.transform = '';
      if (activePreview) {
        activePreview.classList.remove('is-visible');
        activePreview = null;
      }
      if (finger) {
        finger.remove();
        finger = null;
      }
      document.documentElement.classList.remove('section-swipe-active');
    }

    function showHint(panel) {
      if (touched || window.scrollY > 32 || hasOpenOverlay()) return;
      if (reducedMotion.matches && !replayHint) return;
      var navigation = performance.getEntriesByType('navigation')[0];
      try {
        if (!replayHint && sessionStorage.getItem(hintKey) && (!navigation || navigation.type !== 'reload')) return;
        sessionStorage.setItem(hintKey, '1');
      } catch (_) {
        // A browser may disable session storage.
      }

      var width = main.clientWidth;
      var reveal = Math.min(width * 0.29, 125);
      var stages = [
        [0, 0], [0.17, 0], [0.45, -reveal], [0.61, -reveal * 0.88],
        [0.68, -reveal * 0.92], [0.77, -reveal * 0.88], [1, 0],
      ];
      var timing = { duration: 2800, easing: 'ease-in-out', fill: 'forwards' };

      document.documentElement.classList.add('section-swipe-active');
      placePanel(panel, width, width);
      finger = document.createElement('div');
      finger.className = 'section-swipe-finger';
      finger.setAttribute('aria-hidden', 'true');
      document.body.appendChild(finger);

      function sweep(element, startX) {
        return element.animate(stages.map(function(frame) {
          return { offset: frame[0], transform: translate(startX + frame[1]) };
        }), timing);
      }

      var motion = sweep(main, 0);
      animations = [
        motion,
        sweep(panel, width),
        finger.animate([
          { offset: 0, opacity: 0, transform: translate(width * 0.76) },
          { offset: 0.17, opacity: 0.9, transform: translate(width * 0.76) },
          { offset: 0.47, opacity: 1, transform: translate(width * 0.45) },
          { offset: 0.67, opacity: 0, transform: translate(width * 0.38) },
          { offset: 1, opacity: 0, transform: translate(width * 0.38) },
        ], timing),
      ];
      motion.finished.then(clearMotion, function() {});
    }

    function queueHint(panel) {
      if (!panel || touched) return;
      if (document.hidden) {
        document.addEventListener('visibilitychange', function() { queueHint(panel); }, { once: true });
      } else {
        window.setTimeout(function() {
          if (document.hidden) queueHint(panel);
          else showHint(panel);
        }, 650);
      }
    }

    var next = sections[nextIndex];
    var previous = sections[previousIndex];
    preparePreview(next).then(function(panel) {
      if (!panel) return;
      var firstPhoto = panel.querySelector('img');
      if (!firstPhoto || typeof firstPhoto.decode !== 'function') {
        queueHint(panel);
        return;
      }
      var photoReady = firstPhoto.decode().catch(function() {});
      var limit = new Promise(function(resolve) { window.setTimeout(resolve, 1200); });
      Promise.race([photoReady, limit]).then(function() { queueHint(panel); });
    });
    preparePreview(previous);

    function targetFor(dx) {
      return dx < 0 ? next : previous;
    }

    function paintDrag(dx) {
      var width = main.clientWidth;
      var panel = previews.get(targetFor(dx).path);
      if (activePreview && activePreview !== panel) {
        activePreview.classList.remove('is-visible');
        activePreview = null;
      }
      main.style.transform = translate(dx);
      if (panel) placePanel(panel, dx + (dx < 0 ? width : -width), width);
    }

    function settle(complete) {
      var dx = gesture.dx;
      var wasHorizontal = gesture.horizontal;
      gesture = null;
      if (!wasHorizontal) return;

      var width = main.clientWidth;
      var side = dx < 0 ? width : -width;
      var endpoint = complete ? -side : 0;
      var target = targetFor(dx);
      settling = true;

      function done() {
        if (complete) window.location.assign(target.path);
        else {
          settling = false;
          clearMotion();
        }
      }

      if (reducedMotion.matches) {
        done();
        return;
      }

      var timing = { duration: 230, easing: 'cubic-bezier(.18,.7,.28,1)', fill: 'forwards' };
      function slide(element, from, to) {
        return element.animate([{ transform: translate(from) }, { transform: translate(to) }], timing);
      }
      var motion = slide(main, dx, endpoint);
      animations.push(motion);
      if (activePreview) animations.push(slide(activePreview, dx + side, endpoint + side));
      motion.finished.then(done, function() {});
    }

    document.addEventListener('touchstart', function(event) {
      touched = true;
      if (settling) return;
      if (finger) clearMotion();
      if (event.touches.length !== 1) {
        if (gesture) settle(false);
        return;
      }
      if (hasOpenOverlay() || !main.contains(event.target)) return;
      if (event.target.closest('iframe,video,input,textarea,select,[contenteditable="true"]')) return;

      var touch = event.touches[0];
      gesture = { x: touch.clientX, y: touch.clientY, dx: 0, horizontal: false };
    }, { passive: true });

    document.addEventListener('touchmove', function(event) {
      if (!gesture || event.touches.length !== 1) return;
      var touch = event.touches[0];
      var dx = touch.clientX - gesture.x;
      var dy = touch.clientY - gesture.y;

      if (!gesture.horizontal) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
          gesture = null;
          return;
        }
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.2 || !event.cancelable) return;
        gesture.horizontal = true;
        document.documentElement.classList.add('section-swipe-active');
      }

      if (event.cancelable) event.preventDefault();
      var width = main.clientWidth;
      gesture.dx = Math.max(-width, Math.min(width, dx));
      paintDrag(gesture.dx);
    }, { passive: false });

    document.addEventListener('touchend', function() {
      if (gesture) settle(Math.abs(gesture.dx) >= 72);
    }, { passive: true });

    document.addEventListener('touchcancel', function() {
      if (gesture) settle(false);
    }, { passive: true });

    window.addEventListener('pageshow', function(event) {
      if (!event.persisted) return;
      settling = false;
      gesture = null;
      clearMotion();
    });
  });
})();
