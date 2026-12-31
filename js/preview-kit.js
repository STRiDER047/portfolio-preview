(function () {
  'use strict';

  var mobileSafe = window.matchMedia('(max-width:820px), (hover:none) and (pointer:coarse)').matches;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var hasKit = Boolean(window.__previewHas && window.__previewHas('kit'));
  var hasCandidate = Boolean(window.__previewHas && window.__previewHas('candidate'));
  if (!mobileSafe || (!hasKit && !hasCandidate) || reduced) return;

  var root = document.documentElement;
  if (hasKit) window.__KIT_DEGRADED = false;
  if (hasCandidate) window.__CANDIDATE_DEGRADED = false;

  if (hasKit) {
    // 1. One-shot hero entrance after first paint (transform + opacity only, no blur)
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        root.classList.add('kit-enter');
        window.setTimeout(function () {
          root.classList.remove('kit-enter');
        }, 1700);
      });
    });

    // 2. Fail-open scroll reveals (below the initial viewport only, max 3 concurrent)
    function initReveals() {
      var nodes = Array.prototype.slice.call(document.querySelectorAll('.reveal'));
      var pending = [];
      var fold = window.innerHeight * 1.05;
      for (var i = 0; i < nodes.length; i += 1) {
        var rect = nodes[i].getBoundingClientRect();
        if (rect.top > fold) {
          nodes[i].classList.add('kit-reveal-pending');
          pending.push(nodes[i]);
        }
      }
      if (!pending.length) return;

      var revealAll = function () {
        for (var j = 0; j < pending.length; j += 1) {
          pending[j].classList.add('kit-reveal-in');
          pending[j].classList.remove('kit-reveal-pending');
        }
      };

      if (!('IntersectionObserver' in window)) {
        revealAll();
        return;
      }

      var activeCount = 0;
      var queue = [];
      var observer = new IntersectionObserver(function (entries) {
        for (var k = 0; k < entries.length; k += 1) {
          if (!entries[k].isIntersecting) continue;
          var el = entries[k].target;
          observer.unobserve(el);
          queue.push(el);
        }
        drain();
      }, { threshold: 0.08, rootMargin: '0px 0px -18px 0px' });

      function drain() {
        while (activeCount < 3 && queue.length) {
          var el = queue.shift();
          activeCount += 1;
          el.classList.add('kit-reveal-in');
          (function (node) {
            window.setTimeout(function () {
              node.classList.remove('kit-reveal-pending');
              activeCount = Math.max(0, activeCount - 1);
              drain();
            }, 340);
          })(el);
        }
      }

      for (var m = 0; m < pending.length; m += 1) {
        observer.observe(pending[m]);
      }

      // Hard fail-open timer so content can never stay hidden
      window.setTimeout(function () {
        observer.disconnect();
        revealAll();
      }, 4000);
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        window.setTimeout(initReveals, 60);
      }, { once: true });
    } else {
      window.setTimeout(initReveals, 60);
    }

    // 3. Pause background loops when hero scrolls out of view
    var hero = document.querySelector('.hero');
    if (hero && 'IntersectionObserver' in window) {
      var heroObs = new IntersectionObserver(function (entries) {
        var inView = entries[0] && entries[0].isIntersecting;
        if (inView) root.removeAttribute('data-kit-hero-offscreen');
        else root.setAttribute('data-kit-hero-offscreen', '1');
      }, { threshold: 0.02 });
      heroObs.observe(hero);
    }

    // 4. Pause background loops while finger is scrolling
    var scrollTimer = 0;
    window.addEventListener('scroll', function () {
      root.setAttribute('data-kit-scrolling', '1');
      if (scrollTimer) window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(function () {
        root.removeAttribute('data-kit-scrolling');
        scrollTimer = 0;
      }, 180);
    }, { passive: true });
  }

  // 5. Hardened 2s startup frame-time watchdog (shared by kit & candidate)
  // Wait for load + two settled rAF frames before measuring so initial page/font/WebGL init doesn't false-trip.
  var watchStart = 0;
  var lastFrame = 0;
  var totalFrames = 0;
  var slowFrames = 0;
  var tripped = false;

  function tripDegraded(reason) {
    if (tripped) return;
    tripped = true;
    if (hasKit) {
      window.__KIT_DEGRADED = true;
      window.__KIT_DEGRADED_REASON = reason;
      root.setAttribute('data-kit-degraded', '1');
    }
    if (hasCandidate) {
      window.__CANDIDATE_DEGRADED = true;
      window.__CANDIDATE_DEGRADED_REASON = reason;
      root.setAttribute('data-candidate-degraded', '1');
      // Never delete static CSS feature flags (data-feat-candidate, chip grid, small orb, baked glow).
      // CSS [data-candidate-degraded="1"] pauses animations and listeners freeze the shader in place.
      window.dispatchEvent(new CustomEvent('preview:degraded', { detail: reason }));
    }
  }

  function watchFrame(now) {
    if (tripped) return;
    if (window.__PREVIEW_BUSY) {
      lastFrame = now;
      window.requestAnimationFrame(watchFrame);
      return;
    }
    if (watchStart === 0) {
      watchStart = now;
      lastFrame = now;
      window.requestAnimationFrame(watchFrame);
      return;
    }
    if (document.visibilityState === 'visible') {
      var delta = now - lastFrame;
      totalFrames += 1;
      if (delta > 500) {
        tripDegraded('frame-' + Math.round(delta) + 'ms');
        return;
      }
      if (delta > 50) slowFrames += 1;
    }
    lastFrame = now;
    if (now - watchStart < 2000) {
      window.requestAnimationFrame(watchFrame);
    } else if (totalFrames >= 10 && slowFrames / totalFrames > 0.35) {
      tripDegraded('slow-ratio-' + slowFrames + '/' + totalFrames);
    }
  }

  function waitForAuroraThenWatch() {
    var started = false;
    var kick = function () {
      if (started) return;
      started = true;
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () {
          window.requestAnimationFrame(watchFrame);
        });
      });
    };
    if (!hasCandidate || root.getAttribute('data-aurora-ready') === '1') {
      kick();
      return;
    }
    var pollStart = performance.now();
    var poll = function () {
      if (started) return;
      if (root.getAttribute('data-aurora-ready') === '1' || performance.now() - pollStart > 1200) {
        kick();
      } else {
        window.setTimeout(poll, 80);
      }
    };
    poll();
  }

  if (document.readyState === 'complete') {
    waitForAuroraThenWatch();
  } else {
    window.addEventListener('load', waitForAuroraThenWatch, { once: true });
  }
})();
