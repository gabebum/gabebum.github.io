(function() {
  'use strict';

  // Both the gallery grid and People use the same full-screen photo viewer.
  window.setupPortfolioPhotoViewer = function(root, image, goToAdjacentPhoto) {
    var stage = root.querySelector('.photo-lightbox__stage');
    var toolbar = root.querySelector('.photo-lightbox__toolbar');
    var closeButton = toolbar.querySelector('.photo-lightbox__close');
    var controls = document.createElement('div');
    controls.className = 'photo-lightbox__zoom';

    function addButton(label, symbol) {
      var button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', label);
      button.title = label;
      button.textContent = symbol;
      controls.appendChild(button);
      return button;
    }

    var zoomOut = addButton('Уменьшить фото', '−');
    var zoomIn = addButton('Приблизить фото', '+');
    toolbar.insertBefore(controls, closeButton);
    image.draggable = false;

    var scale = 1;
    var offsetX = 0;
    var offsetY = 0;
    var pointers = new Map();
    var swipeStart = null;

    function maxScale() {
      if (!image.complete || !image.naturalWidth || !image.offsetWidth) return 1;
      return Math.max(3, image.naturalWidth / image.offsetWidth);
    }

    function limit(value, max) {
      return Math.max(-max, Math.min(value, max));
    }

    function render() {
      var zoomed = scale > 1;
      var limitX = Math.max(0, (image.offsetWidth * scale - stage.clientWidth) / 2);
      var limitY = Math.max(0, (image.offsetHeight * scale - stage.clientHeight) / 2);
      offsetX = zoomed ? limit(offsetX, limitX) : 0;
      offsetY = zoomed ? limit(offsetY, limitY) : 0;
      image.style.transform = zoomed
        ? 'translate(' + offsetX + 'px, ' + offsetY + 'px) scale(' + scale + ')'
        : '';
      stage.classList.toggle('is-zoomed', zoomed);
      zoomOut.disabled = !zoomed;
      zoomIn.disabled = scale >= maxScale();
    }

    function reset() {
      scale = 1;
      swipeStart = null;
      pointers.clear();
      render();
    }

    function zoomAt(nextScale, from, to) {
      var clampedScale = Math.max(1, Math.min(nextScale, maxScale()));
      if (clampedScale < 1.01) clampedScale = 1;
      var ratio = clampedScale / scale;
      if (from) {
        var rect = stage.getBoundingClientRect();
        var centerX = rect.left + rect.width / 2;
        var centerY = rect.top + rect.height / 2;
        offsetX = to.x - centerX - (from.x - centerX - offsetX) * ratio;
        offsetY = to.y - centerY - (from.y - centerY - offsetY) * ratio;
      } else {
        offsetX *= ratio;
        offsetY *= ratio;
      }
      scale = clampedScale;
      render();
    }

    function point(event) {
      return { x: event.clientX, y: event.clientY };
    }

    function midpoint(a, b) {
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }

    zoomIn.addEventListener('click', function() { zoomAt(scale * 1.5); });
    zoomOut.addEventListener('click', function() { zoomAt(scale / 1.5); });
    image.addEventListener('load', render);
    image.addEventListener('error', render);
    window.addEventListener('resize', render);

    stage.addEventListener('dblclick', function(event) {
      if (event.target !== image) return;
      var position = point(event);
      zoomAt(scale > 1 ? 1 : 2, position, position);
    });

    stage.addEventListener('pointerdown', function(event) {
      if (event.button !== 0 || pointers.size >= 2) return;
      var position = point(event);
      swipeStart = pointers.size === 0 && scale === 1 && event.pointerType === 'touch'
        ? position
        : null;
      pointers.set(event.pointerId, position);
      event.target.setPointerCapture(event.pointerId);
    });

    stage.addEventListener('pointermove', function(event) {
      var previous = pointers.get(event.pointerId);
      if (!previous) return;
      var current = point(event);
      pointers.set(event.pointerId, current);
      if (pointers.size === 2) {
        var other = Array.from(pointers.entries()).find(function(entry) {
          return entry[0] !== event.pointerId;
        })[1];
        var oldDistance = Math.hypot(previous.x - other.x, previous.y - other.y);
        var newDistance = Math.hypot(current.x - other.x, current.y - other.y);
        if (oldDistance > 0) {
          zoomAt(scale * newDistance / oldDistance, midpoint(previous, other), midpoint(current, other));
        }
      } else if (scale > 1) {
        offsetX += current.x - previous.x;
        offsetY += current.y - previous.y;
        render();
      }
    });

    function cancelPointer(event) {
      if (pointers.delete(event.pointerId)) swipeStart = null;
    }

    stage.addEventListener('pointercancel', cancelPointer);
    stage.addEventListener('lostpointercapture', cancelPointer);
    stage.addEventListener('pointerup', function(event) {
      if (!pointers.delete(event.pointerId) || !swipeStart) return;
      var dx = event.clientX - swipeStart.x;
      var dy = event.clientY - swipeStart.y;
      swipeStart = null;
      if (Math.abs(dx) >= 48 && Math.abs(dx) >= Math.abs(dy) * 1.35) {
        goToAdjacentPhoto(dx < 0 ? 1 : -1);
      }
    });

    reset();
    return reset;
  };

  function startTileMotions(grid, stills, lightbox) {
    var tiles = grid.querySelectorAll('[data-motion-src]');
    if (!tiles.length || !('IntersectionObserver' in window)) return function() {};
    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var ready = false;
    var states = new Map();

    function finishPhoto(image) {
      if (image.complete) return Promise.resolve();
      return new Promise(function(resolve) {
        function done() {
          image.removeEventListener('load', done);
          image.removeEventListener('error', done);
          resolve();
        }
        image.addEventListener('load', done);
        image.addEventListener('error', done);
        // Below-the-fold stills must load even if the visitor stays at the top.
        if (image.getBoundingClientRect().top >= window.innerHeight) image.fetchPriority = 'low';
        image.loading = 'eager';
      });
    }

    function startClock() {
      if (reducedMotion.matches) return;
      Promise.all(Array.from(stills, finishPhoto)).then(function() {
        window.setTimeout(function() {
          ready = true;
          syncAll();
        }, 1000);
      });
    }

    function makeVideo(tile, state) {
      var motion = document.createElement('video');
      motion.className = 'photo-grid__motion';
      motion.defaultMuted = true;
      motion.muted = true;
      motion.loop = true;
      motion.playsInline = true;
      motion.preload = 'none';
      motion.setAttribute('aria-hidden', 'true');
      motion.addEventListener('playing', function() {
        motion.classList.add('is-playing');
      });
      ['waiting', 'pause'].forEach(function(type) {
        motion.addEventListener(type, function() { motion.classList.remove('is-playing'); });
      });
      motion.addEventListener('error', function() {
        state.failed = true;
        motion.remove();
      }, { once: true });
      motion.src = tile.dataset.motionSrc;
      tile.appendChild(motion);
      return motion;
    }

    function sync(state, tile) {
      if (!ready || reducedMotion.matches || document.hidden || !lightbox.hidden || !state.visible) {
        if (state.video && !state.video.paused) state.video.pause();
        return;
      }
      if (state.failed) return;
      if (!state.video) state.video = makeVideo(tile, state);
      if (!state.video.paused) return;
      state.video.play().catch(function(error) {
        if (error.name === 'AbortError') return;
        state.failed = true;
        state.video.remove();
      });
    }

    function syncAll() {
      states.forEach(sync);
    }

    var observer = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        var state = states.get(entry.target);
        state.visible = entry.isIntersecting && entry.intersectionRatio >= 0.15;
        sync(state, entry.target);
      });
    }, { threshold: 0.15 });

    tiles.forEach(function(tile) {
      states.set(tile, { visible: false, video: null, failed: false });
      observer.observe(tile);
    });
    document.addEventListener('visibilitychange', syncAll);
    reducedMotion.addEventListener('change', function() {
      if (ready) syncAll();
      else startClock();
    });
    startClock();
    return syncAll;
  }

  document.addEventListener('DOMContentLoaded', function() {
    var root = document.getElementById('photoLightbox');
    if (!root) return;

    var grid = document.querySelector('.photo-grid[data-photo-lightbox]');
    var imgEl = document.getElementById('photoLightboxImg');
    var counterEl = document.getElementById('photoLightboxCounter');
    var btnPrev = document.getElementById('photoLightboxPrev');
    var btnNext = document.getElementById('photoLightboxNext');
    var closeEls = root.querySelectorAll('.js-photo-lightbox-close');

    if (!grid || !imgEl || !counterEl || !btnPrev || !btnNext) return;

    var stills = grid.querySelectorAll('.photo-grid__cell > img:first-child');
    var syncTileMotions = startTileMotions(grid, stills, root);

    var items = [];
    var index = 0;
    var resetViewer = window.setupPortfolioPhotoViewer(root, imgEl, function(direction) {
      showAt(index + direction);
    });

    function collectItems() {
      items = [];
      for (var i = 0; i < stills.length; i++) {
        items.push({ src: stills[i].src, alt: stills[i].alt || '' });
      }
    }

    function updateCounter() {
      var n = items.length;
      var cur = n ? index + 1 : 0;
      counterEl.textContent = n ? 'Фото ' + cur + ' из ' + n : '';
    }

    function showAt(i) {
      if (!items.length) return;
      index = ((i % items.length) + items.length) % items.length;
      var item = items[index];
      imgEl.src = item.src;
      imgEl.alt = item.alt;
      resetViewer();
      updateCounter();
    }

    function open(atIndex) {
      collectItems();
      if (!items.length) return;
      root.hidden = false;
      syncTileMotions();
      document.body.classList.add('photo-lightbox-open');
      showAt(atIndex);
      root.focus();
    }

    function close() {
      root.hidden = true;
      syncTileMotions();
      document.body.classList.remove('photo-lightbox-open');
      imgEl.removeAttribute('src');
      imgEl.alt = '';
      resetViewer();
    }

    function onGridClick(e) {
      var cell = e.target.closest('.photo-grid__cell');
      if (!cell || !grid.contains(cell)) return;
      var img = cell.querySelector('img');
      if (!img) return;
      var idx = Array.prototype.indexOf.call(stills, img);
      if (idx >= 0) open(idx);
    }

    function onGridKeydown(e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var cell = e.target.closest('.photo-grid__cell');
      if (!cell || !grid.contains(cell)) return;
      e.preventDefault();
      var img = cell.querySelector('img');
      if (!img) return;
      var idx = Array.prototype.indexOf.call(stills, img);
      if (idx >= 0) open(idx);
    }

    grid.addEventListener('click', onGridClick);
    grid.addEventListener('keydown', onGridKeydown);

    btnPrev.addEventListener('click', function() {
      showAt(index - 1);
    });
    btnNext.addEventListener('click', function() {
      showAt(index + 1);
    });

    for (var c = 0; c < closeEls.length; c++) {
      closeEls[c].addEventListener('click', function(e) {
        e.stopPropagation();
        close();
      });
    }

    document.addEventListener('keydown', function(e) {
      if (root.hidden) return;
      if (e.key === 'Escape') {
        close();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        showAt(index - 1);
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        showAt(index + 1);
      }
    });

  });
})();
