(function () {
  'use strict';
  var root = document.getElementById('motion-recorder');
  if (!root) return;
  var toggle = document.getElementById('rec-toggle');
  var result = document.getElementById('rec-result');
  var pre = document.getElementById('rec-summary');
  var copy = document.getElementById('rec-copy');
  var phaseButtons = Array.prototype.slice.call(root.querySelectorAll('.rec-phase[data-phase]'));
  var PHASES = ['Route', 'Taps', 'Language'];
  var BUCKETS = [
    '\u226417ms',
    '17\u201325ms',
    '25\u201334ms',
    '34\u201350ms',
    '50\u2013100ms',
    '>100ms'
  ];
  var state = {
    recording: false,
    raf: 0,
    phase: 'Route',
    start: 0,
    last: 0,
    frames: 0,
    buckets: [0, 0, 0, 0, 0, 0],
    longFrames: [],
    phaseStart: 0,
    phaseTotals: { Route: 0, Taps: 0, Language: 0 }
  };

  function bucketIndex(delta) {
    if (delta <= 17) return 0;
    if (delta <= 25) return 1;
    if (delta <= 34) return 2;
    if (delta <= 50) return 3;
    if (delta <= 100) return 4;
    return 5;
  }

  function frame(now) {
    if (!state.recording) return;
    state.raf = requestAnimationFrame(frame);
    var delta = now - state.last;
    state.last = now;
    state.frames += 1;
    state.buckets[bucketIndex(delta)] += 1;
    if (delta > 50) {
      state.longFrames.push({
        at: Math.max(0, now - state.start),
        phase: state.phase,
        delta: delta
      });
    }
  }

  function setPhase(phase) {
    if (PHASES.indexOf(phase) === -1) return;
    if (state.recording) {
      var now = performance.now();
      state.phaseTotals[state.phase] = (state.phaseTotals[state.phase] || 0) + Math.max(0, now - state.phaseStart);
      state.phase = phase;
      state.phaseStart = now;
      return;
    }
    state.phase = phase;
    phaseButtons.forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.phase === phase));
    });
  }

  function startRecording() {
    result.hidden = true;
    pre.textContent = '';
    copy.textContent = 'Copy';
    toggle.textContent = 'Stop';
    toggle.setAttribute('data-recording', 'true');
    state.frames = 0;
    state.buckets = [0, 0, 0, 0, 0, 0];
    state.longFrames = [];
    state.phaseTotals = { Route: 0, Taps: 0, Language: 0 };
    var now = performance.now();
    state.start = now;
    state.last = now;
    state.phaseStart = now;
    state.recording = true;
    state.raf = requestAnimationFrame(frame);
  }

  function pad(value, size) {
    var text = String(value);
    while (text.length < size) text += ' ';
    return text;
  }

  function formatDelta(value) {
    return (Math.round(value * 10) / 10).toFixed(1);
  }

  function buildSummary(total) {
    var lines = [];
    var fps = total > 0 ? state.frames / (total / 1000) : 0;
    lines.push('Mobile motion recorder (preview)');
    lines.push('Duration: ' + (total / 1000).toFixed(2) + 's');
    lines.push('Frames: ' + state.frames + '  Avg: ' + fps.toFixed(1) + ' fps');
    lines.push('');
    lines.push('Frame delta histogram');
    for (var i = 0; i < BUCKETS.length; i += 1) {
      lines.push('  ' + pad(BUCKETS[i], 10) + ' ' + state.buckets[i]);
    }
    lines.push('');
    lines.push('Long frames (>50ms): ' + state.longFrames.length);
    if (state.longFrames.length) {
      for (var j = 0; j < state.longFrames.length; j += 1) {
        var longFrame = state.longFrames[j];
        lines.push('  t=' + Math.round(longFrame.at) + 'ms  [' + longFrame.phase + ']  ' + formatDelta(longFrame.delta) + 'ms');
      }
    } else {
      lines.push('  none');
    }
    lines.push('');
    lines.push('Phase time');
    for (var k = 0; k < PHASES.length; k += 1) {
      var name = PHASES[k];
      lines.push('  ' + pad(name + ':', 11) + ' ' + ((state.phaseTotals[name] || 0) / 1000).toFixed(2) + 's');
    }
    return lines.join('\n');
  }

  function stopRecording() {
    if (!state.recording) return;
    state.recording = false;
    cancelAnimationFrame(state.raf);
    state.raf = 0;
    var end = performance.now();
    state.phaseTotals[state.phase] = (state.phaseTotals[state.phase] || 0) + Math.max(0, end - state.phaseStart);
    pre.textContent = buildSummary(Math.max(0, end - state.start));
    result.hidden = false;
    toggle.textContent = 'Start';
    toggle.removeAttribute('data-recording');
    copy.textContent = 'Copy';
  }

  function reset() {
    if (state.raf) cancelAnimationFrame(state.raf);
    state.recording = false;
    state.raf = 0;
    state.phase = 'Route';
    state.start = 0;
    state.last = 0;
    state.frames = 0;
    state.buckets = [0, 0, 0, 0, 0, 0];
    state.longFrames = [];
    state.phaseStart = 0;
    state.phaseTotals = { Route: 0, Taps: 0, Language: 0 };
    toggle.textContent = 'Start';
    toggle.removeAttribute('data-recording');
    result.hidden = true;
    pre.textContent = '';
    copy.textContent = 'Copy';
    phaseButtons.forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.phase === 'Route'));
    });
  }

  toggle.addEventListener('click', function () {
    if (state.recording) stopRecording();
    else startRecording();
  });

  phaseButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      setPhase(button.dataset.phase);
    });
  });

  copy.addEventListener('click', function () {
    var text = pre.textContent || '';
    if (!text) return;
    var done = function () { copy.textContent = 'Copied'; };
    var fallback = function () {
      try {
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        var ok = document.execCommand('copy');
        area.remove();
        copy.textContent = ok ? 'Copied' : 'Copy failed';
      } catch (error) {
        copy.textContent = 'Copy failed';
      }
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
  });

  window.addEventListener('pageshow', function () {
    reset();
  });

  reset();
})();
