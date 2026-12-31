(function () {
  'use strict';

  var root = document.getElementById('motion-recorder');
  if (!root) return;

  var badge = document.getElementById('rec-badge');
  var btnAuto = document.getElementById('rec-auto');
  var btnTaps = document.getElementById('rec-taps');
  var btnSoak = document.getElementById('rec-soak');
  var btnStop = document.getElementById('rec-stop');
  var result = document.getElementById('rec-result');
  var pre = document.getElementById('rec-summary');
  var btnCopy = document.getElementById('rec-copy');

  var mobileUi = window.matchMedia('(max-width:620px) and (hover:none) and (pointer:coarse)').matches;
  var cfg = window.__PREVIEW_CONFIG || { build: 'unknown', preset: 'static', off: [] };
  // Candidate preset runs cleanly with zero diagnostic tools / recorder UI / extra timers or rAF loops.
  if (cfg.preset === 'candidate') return;

  var PHASES = ['Load', 'Top', 'Scroll', 'Footer', 'Taps', 'Soak'];
  var records = {};
  var activeMode = 'idle'; // idle | load | auto | taps | soak
  var activePhase = '';
  var rafId = 0;
  var probeTimer = 0;
  var phaseTimer = 0;
  var lastFrame = 0;
  var lastProbe = 0;
  var loadCaptured = false;
  var tapCleanup = null;

  function makePhase() {
    return {
      start: performance.now(),
      duration: 0,
      deltas: [],
      timerDrifts: [],
      taps: []
    };
  }

  function ensurePhase(name) {
    if (!records[name]) records[name] = makePhase();
    return records[name];
  }

  function setBadge(text) {
    if (!badge) return;
    badge.textContent = text;
  }

  function updateButtons() {
    var busy = activeMode !== 'idle';
    if (btnAuto) {
      btnAuto.disabled = busy;
      btnAuto.setAttribute('data-active', String(activeMode === 'auto'));
    }
    if (btnTaps) {
      btnTaps.disabled = busy;
      btnTaps.setAttribute('data-active', String(activeMode === 'taps'));
    }
    if (btnSoak) {
      btnSoak.disabled = busy;
      btnSoak.setAttribute('data-active', String(activeMode === 'soak'));
    }
    if (btnStop) {
      btnStop.disabled = !busy;
    }
  }

  function shortUA() {
    var ua = navigator.userAgent || '';
    var mIos = ua.match(/OS (\d+[_\d]*) like Mac OS X/);
    var mSaf = ua.match(/Version\/(\d+\.\d+)/);
    var mChr = ua.match(/Chrome\/(\d+)/);
    if (mIos) return 'iOS ' + mIos[1].replace(/_/g, '.') + (mSaf ? ' Safari ' + mSaf[1] : '');
    if (mChr) return 'Chrome ' + mChr[1];
    return ua.slice(0, 36);
  }

  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    var idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return sorted[idx];
  }

  function round1(n) {
    return (Math.round(n * 10) / 10).toFixed(1);
  }

  function stopLoops() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (probeTimer) { clearInterval(probeTimer); probeTimer = 0; }
    if (phaseTimer) { clearTimeout(phaseTimer); phaseTimer = 0; }
    if (tapCleanup) { tapCleanup(); tapCleanup = null; }
  }

  function beginPhase(name) {
    if (activePhase && records[activePhase]) {
      records[activePhase].duration = Math.max(0, performance.now() - records[activePhase].start);
    }
    activePhase = name;
    records[name] = makePhase();
    setBadge(cfg.preset + ' · ' + name);
  }

  function startSampling() {
    lastFrame = performance.now();
    lastProbe = lastFrame;
    if (probeTimer) clearInterval(probeTimer);
    probeTimer = window.setInterval(function () {
      var now = performance.now();
      var drift = Math.max(0, (now - lastProbe) - 20);
      lastProbe = now;
      if (activePhase && records[activePhase]) {
        records[activePhase].timerDrifts.push(drift);
      }
    }, 20);

    function tick(now) {
      if (activeMode === 'idle') return;
      var delta = now - lastFrame;
      lastFrame = now;
      if (activePhase && records[activePhase] && delta > 0 && delta < 10000) {
        records[activePhase].deltas.push(delta);
      }
      if (activeMode === 'auto' && activePhase === 'Scroll') {
        autoScrollStep(now);
      } else if (activeMode === 'soak' && activePhase === 'Soak') {
        soakScrollStep(now);
      }
      rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);
  }

  function jumpScroll(y) {
    try {
      window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    } catch (e) {
      var prev = document.documentElement.style.scrollBehavior;
      document.documentElement.style.scrollBehavior = 'auto';
      window.scrollTo(0, y);
      document.documentElement.style.scrollBehavior = prev;
    }
  }

  var autoScrollState = { y: 0, maxY: 0, last: 0 };
  function autoScrollStep(now) {
    var dt = Math.min(100, Math.max(0, now - autoScrollState.last));
    autoScrollState.last = now;
    var stepPx = (450 * dt) / 1000;
    autoScrollState.y = Math.min(autoScrollState.maxY, autoScrollState.y + stepPx);
    jumpScroll(Math.round(autoScrollState.y));
    if (autoScrollState.y >= autoScrollState.maxY - 1) {
      beginPhase('Footer');
      phaseTimer = window.setTimeout(function () {
        if (activeMode !== 'auto') return;
        jumpScroll(0);
        finishRun();
      }, 5000);
    }
  }

  var soakState = { start: 0, maxY: 0 };
  function soakScrollStep(now) {
    var elapsed = now - soakState.start;
    if (elapsed >= 60000) {
      jumpScroll(0);
      finishRun();
      return;
    }
    // Gentle oscillation top <-> bottom over a 12s cycle
    var wave = 0.5 - 0.5 * Math.cos((elapsed / 12000) * Math.PI * 2);
    jumpScroll(Math.round(wave * soakState.maxY));
  }

  function detectRefresh() {
    var all = [];
    ['Load', 'Top', 'Scroll', 'Footer', 'Taps', 'Soak'].forEach(function (k) {
      if (records[k] && records[k].deltas.length) all = all.concat(records[k].deltas);
    });
    if (!all.length) return { hz: '?', lpm: '?' };
    all.sort(function (a, b) { return a - b; });
    var med = percentile(all, 50);
    var hz = med > 0 ? Math.round(1000 / med) : 0;
    var est = hz >= 95 ? 120 : (hz >= 45 ? 60 : hz);
    var lpm = med >= 29 ? 'YES (low p50)' : 'no';
    return { hz: est + 'Hz (med ' + round1(med) + 'ms)', lpm: lpm };
  }

  function buildSummary() {
    var lines = [];
    var ref = detectRefresh();
    var offStr = (cfg.off && cfg.off.length) ? cfg.off.join(',') : 'none';
    lines.push('=== Portfolio Mobile Motion Report ===');
    lines.push('Preset: ' + cfg.preset + '  Off: ' + offStr);
    lines.push('Build:  ' + cfg.build);
    lines.push('Screen: ' + window.innerWidth + 'x' + window.innerHeight + ' @' + (window.devicePixelRatio || 1) + 'x');
    lines.push('Rate:   ' + ref.hz + '  LPM?: ' + ref.lpm);
    lines.push('UA:     ' + shortUA());
    if (cfg.preset === 'kit') {
      lines.push('KitDegraded: ' + (window.__KIT_DEGRADED ? 'YES (' + (window.__KIT_DEGRADED_REASON || '') + ')' : 'no'));
    }
    if (cfg.preset === 'candidate') {
      lines.push('CandidateDegraded: ' + (window.__CANDIDATE_DEGRADED ? 'YES (' + (window.__CANDIDATE_DEGRADED_REASON || '') + ')' : 'no'));
    }
    lines.push('');

    var shown = 0;
    for (var i = 0; i < PHASES.length; i += 1) {
      var name = PHASES[i];
      var p = records[name];
      if (!p || (!p.deltas.length && !p.taps.length)) continue;
      shown += 1;
      var sorted = p.deltas.slice().sort(function (a, b) { return a - b; });
      var dur = p.duration || Math.max(0, performance.now() - p.start);
      var fps = dur > 0 ? (sorted.length / (dur / 1000)) : 0;
      var p50 = percentile(sorted, 50);
      var p95 = percentile(sorted, 95);
      var max = sorted.length ? sorted[sorted.length - 1] : 0;
      var over25 = sorted.filter(function (d) { return d > 25; }).length;
      var over50 = sorted.filter(function (d) { return d > 50; }).length;
      var over100 = sorted.filter(function (d) { return d > 100; }).length;
      var pct25 = sorted.length ? (over25 * 100 / sorted.length) : 0;
      var maxDrift = p.timerDrifts.length ? Math.max.apply(null, p.timerDrifts) : 0;

      lines.push('[' + name + '] ' + (dur / 1000).toFixed(1) + 's  ' + sorted.length + 'f  avg ' + round1(fps) + 'fps');
      lines.push('  p50 ' + round1(p50) + 'ms  p95 ' + round1(p95) + 'ms  max ' + round1(max) + 'ms');
      lines.push('  >25ms ' + round1(pct25) + '%  >50ms ' + over50 + '  >100ms ' + over100 + '  lagMax ' + Math.round(maxDrift) + 'ms');
      if (p.taps && p.taps.length) {
        var ts = p.taps.slice().sort(function (a, b) { return a - b; });
        lines.push('  Taps(' + ts.length + '): p50 ' + round1(percentile(ts, 50)) + 'ms  max ' + round1(ts[ts.length - 1]) + 'ms');
      }
    }
    if (!shown) lines.push('(no frames captured yet)');
    lines.push('');
    lines.push('Feel (1-5): ___  Blank patches?: ___  Heat?: ___');
    return lines.join('\n');
  }

  function showSummary() {
    if (!result || !pre) return;
    pre.textContent = buildSummary();
    result.hidden = false;
    if (btnCopy) btnCopy.textContent = 'Copy';
  }

  function finishRun() {
    if (activePhase && records[activePhase]) {
      records[activePhase].duration = Math.max(0, performance.now() - records[activePhase].start);
    }
    stopLoops();
    activeMode = 'idle';
    activePhase = '';
    setBadge(cfg.preset + ' · done');
    updateButtons();
    showSummary();
  }

  function startLoadCapture() {
    if (!mobileUi || loadCaptured) return;
    loadCaptured = true;
    activeMode = 'load';
    beginPhase('Load');
    updateButtons();
    startSampling();
    phaseTimer = window.setTimeout(function () {
      if (activeMode !== 'load') return;
      finishRun();
      setBadge(cfg.preset + ' · ready');
    }, 5000);
  }

  function startAuto() {
    if (activeMode !== 'idle') return;
    if (result) result.hidden = true;
    jumpScroll(0);
    activeMode = 'auto';
    beginPhase('Top');
    updateButtons();
    startSampling();
    phaseTimer = window.setTimeout(function () {
      if (activeMode !== 'auto') return;
      autoScrollState.y = 0;
      autoScrollState.maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      autoScrollState.last = performance.now();
      beginPhase('Scroll');
      if (autoScrollState.maxY <= 1) {
        beginPhase('Footer');
        phaseTimer = window.setTimeout(function () {
          if (activeMode !== 'auto') return;
          finishRun();
        }, 5000);
      }
    }, 5000);
  }

  function startTaps() {
    if (activeMode !== 'idle') return;
    if (result) result.hidden = true;
    activeMode = 'taps';
    beginPhase('Taps');
    updateButtons();
    startSampling();
    var onPointer = function (ev) {
      if (root.contains(ev.target)) return;
      var t0 = performance.now();
      window.requestAnimationFrame(function () {
        window.setTimeout(function () {
          var dt = Math.max(0, performance.now() - t0);
          if (records.Taps) records.Taps.taps.push(dt);
        }, 0);
      });
    };
    document.addEventListener('pointerdown', onPointer, { passive: true });
    tapCleanup = function () {
      document.removeEventListener('pointerdown', onPointer);
    };
  }

  function startSoak() {
    if (activeMode !== 'idle') return;
    if (result) result.hidden = true;
    soakState.start = performance.now();
    soakState.maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    activeMode = 'soak';
    beginPhase('Soak');
    updateButtons();
    startSampling();
  }

  if (btnAuto) btnAuto.addEventListener('click', startAuto);
  if (btnTaps) btnTaps.addEventListener('click', startTaps);
  if (btnSoak) btnSoak.addEventListener('click', startSoak);
  if (btnStop) btnStop.addEventListener('click', finishRun);

  if (btnCopy) {
    btnCopy.addEventListener('click', function () {
      var text = (pre && pre.textContent) || '';
      if (!text) return;
      var ok = function () { btnCopy.textContent = 'Copied'; };
      var fallback = function () {
        try {
          var area = document.createElement('textarea');
          area.value = text;
          area.setAttribute('readonly', '');
          area.style.position = 'fixed';
          area.style.opacity = '0';
          document.body.appendChild(area);
          area.select();
          var copied = document.execCommand('copy');
          area.remove();
          btnCopy.textContent = copied ? 'Copied' : 'Fail';
        } catch (err) {
          btnCopy.textContent = 'Fail';
        }
      };
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(ok, fallback);
      } else {
        fallback();
      }
    });
  }

  window.addEventListener('pageshow', function (ev) {
    if (ev.persisted) {
      stopLoops();
      activeMode = 'idle';
      activePhase = '';
      records = {};
      loadCaptured = false;
      if (result) result.hidden = true;
      setBadge(cfg.preset + ' · ready');
      updateButtons();
    }
  });

  setBadge(cfg.preset + (cfg.off && cfg.off.length ? ' (-' + cfg.off.join(',') + ')' : ''));
  updateButtons();
  startLoadCapture();
})();
