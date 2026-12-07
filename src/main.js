import { GifReader, GifWriter } from '@la-moore/gif'
import Sortable from 'sortablejs'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import { replace } from '@scarlab-icons/js'
import './styles.css'

hljs.registerLanguage('javascript', javascript);

var SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
var SCALES = [0.25, 0.5, 0.75, 1];
var state = {
  W: 0, H: 0, name: '', bytes: 0, frames: [],
  mode: 'loop', speedIdx: 3, scaleIdx: 3, smooth: true,
  playing: true, rendering: false, sel: null, outBlob: null, outName: ''
};
var nextId = 1;
var $ = function (id) { return document.getElementById(id); };
var stage = $('stage'), preview = $('preview'), pctx = preview.getContext('2d');
var framesEl = $('frames'), renderBtn = $('renderBtn'), bar = $('bar');

// Иконки, которые вставляются из JS. Имена стоят рядом с data-scarlab,
// чтобы @scarlab-icons/unplugin нашёл их при сборке и положил в бандл.
var ICONS = {
  eye: 'data-scarlab="eye" data-style="outline"',
  eyeoff: 'data-scarlab="eye-off" data-style="outline"',
  left: 'data-scarlab="chevron-left-lg"',
  right: 'data-scarlab="chevron-right-lg"',
  clock: 'data-scarlab="clock" data-style="outline"',
  layers: 'data-scarlab="layers" data-style="outline"',
  resize: 'data-scarlab="expand"',
  file: 'data-scarlab="document" data-style="outline"',
  play: 'data-scarlab="play-lg" data-style="solid"',
  pause: 'data-scarlab="pause-lg" data-style="solid"'
};
var iconTpl = document.createElement('template');
function icon(name, attrs) {
  iconTpl.innerHTML = '<i ' + ICONS[name] + ' class="i"' + (attrs ? ' ' + attrs : '') + '></i>';
  replace({}, iconTpl.content);
  return iconTpl.innerHTML;
}
var toastT;
function toast(msg) {
  var t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 2600);
}

/* ---------- loading ---------- */
async function openFiles(files) {
  files = Array.from(files || []).filter(function (f) { return !f.type || /^image\//.test(f.type); });
  if (!files.length) { toast('Выберите изображения или GIF'); return; }
  toast('Читаем кадры…');
  var list = [], W = 0, H = 0, failed = 0, name = '', bytes = 0;
  for (var file of files) {
    try {
      var frames = await imagesFromFile(file, 100, W, H);
      if (!frames.length) throw new Error('Нет кадров');
      if (!W) { W = frames[0].image.width; H = frames[0].image.height; name = file.name; }
      list.push.apply(list, frames); bytes += file.size;
    } catch (e) { console.error(e); failed++; }
  }
  if (!list.length) { toast('Не удалось прочитать файлы'); return; }
  setFrames(list, W, H, name, bytes);
  if (failed) toast('Не прочитано файлов: ' + failed);
  else $('toast').classList.remove('show');
}

function loadFromBuffer(buf, name, size) {
  var g = decodeGif(buf);
  setFrames(g.list, g.W, g.H, name, size);
}

function decodeGif(buf) {
  var reader = new GifReader();
  reader.loadArrayBuffer(buf);
  var W = reader.width, H = reader.height;
  var acc = new Uint8ClampedArray(W * H * 4), restore = null, prev = null, list = [];
  // GifReader gives each frame's own pixels; compose full pictures using disposal.
  reader.forEach(function (info, i, rgba) {
    if (prev) {
      if (prev.disposal === 2) {
        for (var yy = prev.y; yy < prev.y + prev.height; yy++) { var s = (yy * W + prev.x) * 4; acc.fill(0, s, s + prev.width * 4); }
      } else if (prev.disposal === 3 && restore) acc.set(restore);
    }
    restore = info.disposal === 3 ? acc.slice() : null;
    var x1 = Math.min(W, info.x + info.width), y1 = Math.min(H, info.y + info.height);
    for (var y = info.y; y < y1; y++) for (var x = info.x; x < x1; x++) {
      var p = (y * W + x) * 4;
      if (rgba[p + 3]) { acc[p] = rgba[p]; acc[p + 1] = rgba[p + 1]; acc[p + 2] = rgba[p + 2]; acc[p + 3] = rgba[p + 3]; }
    }
    var cs = info.delay || 0;
    list.push({ image: new ImageData(acc.slice(), W, H), delay: (cs < 2 ? 10 : cs) * 10 });
    prev = info;
  });
  return { list: list, W: W, H: H };
}

function setFrames(list, W, H, name, size) {
  state.W = W; state.H = H; state.name = name; state.bytes = size; state.sel = null;
  state.frames = list.map(function (f) { return makeFrame(f.image, f.delay); });
  preview.width = W; preview.height = H;
  $('empty').hidden = true; preview.hidden = false; $('badge').hidden = false;
  $('tools').classList.remove('off'); $('filmBar').classList.remove('off');
  renderBtn.disabled = false;
  renderStrip(); updateInfo(); restartPlayback();
}

function makeFrame(image, delay) {
  var W = image.width, H = image.height;
  var tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
  tmp.getContext('2d').putImageData(image, 0, 0);
  var t = document.createElement('canvas');
  var k = Math.min(1, 160 / Math.max(W, H));
  t.width = Math.max(1, Math.round(W * k)); t.height = Math.max(1, Math.round(H * k));
  t.getContext('2d').drawImage(tmp, 0, 0, t.width, t.height);
  return { id: nextId++, image: image, delay: delay, on: true, thumb: t.toDataURL('image/png') };
}

/* ---------- add / duplicate / delete frames ---------- */
function selIndex() {
  for (var i = 0; i < state.frames.length; i++) if (state.frames[i].id === state.sel) return i;
  return -1;
}
function selectFrame(f) {
  state.sel = f ? f.id : null;
  renderStrip(); updateInfo();
  if (f) {
    setPlaying(false); showFrame(f);
    var cell = framesEl.querySelector('.cell[data-id="' + f.id + '"]');
    if (cell) cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } else restartPlayback();
}
// Fit any image source into the current W×H canvas (contain, centered, transparent margins).
function fitToCanvas(src, sw, sh, W, H) {
  W = W || state.W; H = H || state.H;
  var c = document.createElement('canvas'); c.width = W; c.height = H;
  var g = c.getContext('2d');
  var k = Math.min(W / sw, H / sh), w = Math.round(sw * k), h = Math.round(sh * k);
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, Math.round((W - w) / 2), Math.round((H - h) / 2), w, h);
  return g.getImageData(0, 0, W, H);
}
function imagesFromFile(file, fallbackDelay, W, H) {
  W = W === undefined ? state.W : W; H = H === undefined ? state.H : H;
  if (file.type === 'image/gif' || /\.gif$/i.test(file.name)) {
    return file.arrayBuffer().then(function (buf) {
      var gif = decodeGif(buf);
      var c = document.createElement('canvas'); c.width = gif.W; c.height = gif.H;
      var g = c.getContext('2d');
      return gif.list.map(function (f) {
        if (!W || (gif.W === W && gif.H === H)) return f;
        g.clearRect(0, 0, gif.W, gif.H); g.putImageData(f.image, 0, 0);
        return { image: fitToCanvas(c, gif.W, gif.H, W, H), delay: f.delay };
      });
    });
  }
  return createImageBitmap(file).then(function (bmp) {
    var image;
    try { image = fitToCanvas(bmp, bmp.width, bmp.height, W || bmp.width, H || bmp.height); }
    finally { bmp.close(); }
    return [{ image: image, delay: fallbackDelay }];
  });
}
function addFiles(files) {
  files = Array.prototype.slice.call(files || []).filter(function (f) { return !f.type || /^image\//.test(f.type); });
  if (!files.length) return;
  if (!state.frames.length) return openFiles(files);
  var at = selIndex(), ref = state.frames[at >= 0 ? at : state.frames.length - 1];
  var delay = ref ? ref.delay : 100, failed = 0;
  toast('Добавляем кадры…');
  Promise.all(files.map(function (file) {
    return imagesFromFile(file, delay).catch(function (e) { console.error(e); failed++; return []; });
  })).then(function (groups) {
    var added = [].concat.apply([], groups).map(function (f) { return makeFrame(f.image, f.delay); });
    if (!added.length) { toast('Не удалось прочитать картинки'); return; }
    var pos = at >= 0 ? at + 1 : state.frames.length;
    Array.prototype.splice.apply(state.frames, [pos, 0].concat(added));
    selectFrame(added[0]);
    toast('Добавлено кадров: ' + added.length + (failed ? ' (не прочитано файлов: ' + failed + ')' : ''));
  });
}
function duplicateSel() {
  var i = selIndex(); if (i < 0) return;
  var f = state.frames[i];
  var copy = { id: nextId++, image: new ImageData(new Uint8ClampedArray(f.image.data), f.image.width, f.image.height), delay: f.delay, on: f.on, thumb: f.thumb };
  state.frames.splice(i + 1, 0, copy);
  selectFrame(copy);
}
function deleteSel() {
  var i = selIndex(); if (i < 0) return;
  var fr = state.frames, f = fr[i];
  if (fr.length <= 1) { toast('Нужен хотя бы один кадр'); return; }
  if (f.on && fr.filter(function (x) { return x.on; }).length <= 1) { toast('Это последний включённый кадр'); return; }
  fr.splice(i, 1);
  selectFrame(fr[Math.min(i, fr.length - 1)]);
  var del = $('delBtn'); if (!del.disabled) del.focus();
}
function updateFrameActions() {
  var has = state.sel !== null;
  $('dupBtn').disabled = !has; $('delBtn').disabled = !has;
  $('frameCount').textContent = state.frames.length ? String(state.frames.length) : '';
}
$('addFile').addEventListener('change', function () { addFiles(this.files); this.value = ''; });
$('dupBtn').addEventListener('click', duplicateSel);
$('delBtn').addEventListener('click', deleteSel);

function makeSample() {
  var W = 320, H = 200, N = 24, list = [];
  var c = document.createElement('canvas'); c.width = W; c.height = H;
  var g = c.getContext('2d');
  for (var i = 0; i < N; i++) {
    var t = i / (N - 1), x = 40 + t * (W - 80);
    var b = Math.abs(Math.sin(t * Math.PI * 3)), y = H - 46 - b * 110, sq = b < 0.12 ? 1.25 : 1;
    var sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#2b37d4'); sky.addColorStop(1, '#f2a65a');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.fillStyle = '#17202b'; g.fillRect(0, H - 30, W, 30);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(x, H - 30, 22 * (1.2 - b * 0.5), 5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(x, y, 18 * sq, 18 / sq, 0, 0, Math.PI * 2); g.fill();
    list.push({ image: g.getImageData(0, 0, W, H), delay: 60 });
  }
  setFrames(list, W, H, 'пример.gif', 0);
}

/* ---------- filmstrip ---------- */
function renderStrip() {
  framesEl.innerHTML = '';
  state.frames.forEach(function (f, idx) {
    var cell = document.createElement('div');
    cell.className = 'cell flex-none w-26 rounded-md p-1 relative cursor-pointer select-none' + (f.on ? '' : ' off') + (state.sel === f.id ? ' sel' : '');
    cell.dataset.id = f.id;
    cell.innerHTML =
      '<img class="pic w-full h-15.5 object-contain block rounded-[3px]" alt="" draggable="false" src="' + f.thumb + '">' +
      '<span class="num absolute left-[7px] top-[7px] text-[#fff] text-[11px] p-[0_5px] rounded tabular-nums">' + (idx + 1) + '</span>' +
      '<button class="eye absolute right-[7px] top-[7px] w-6 h-6 rounded-[5px] border-0 text-[#fff] grid place-items-center cursor-pointer p-0" title="' + (f.on ? 'Убрать кадр' : 'Вернуть кадр') + '" aria-label="' + (f.on ? 'Убрать' : 'Вернуть') + ' кадр ' + (idx + 1) + '">' + icon(f.on ? 'eye' : 'eyeoff') + '</button>' +
      '<button class="move l absolute top-6.5 w-6 h-6 rounded-[5px] border-0 text-[#0d1020] hidden place-items-center cursor-pointer p-0" title="Сдвинуть влево" aria-label="Сдвинуть кадр ' + (idx + 1) + ' влево"' + (idx === 0 ? ' disabled' : '') + '>' + icon('left') + '</button>' +
      '<button class="move r absolute top-6.5 w-6 h-6 rounded-[5px] border-0 text-[#0d1020] hidden place-items-center cursor-pointer p-0" title="Сдвинуть вправо" aria-label="Сдвинуть кадр ' + (idx + 1) + ' вправо"' + (idx === state.frames.length - 1 ? ' disabled' : '') + '>' + icon('right') + '</button>' +
      '<label class="delay flex items-center gap-[3px] mt-1 text-[var(--film-muted)] text-[12px]" title="Задержка кадра, мс">' + icon('clock') + '<input type="number" min="20" step="10" value="' + f.delay + '" aria-label="Задержка кадра ' + (idx + 1) + ' в миллисекундах"><span>мс</span></label>';

    cell.addEventListener('click', function (e) {
      if (e.target.closest('button, input')) return;
      state.sel = state.sel === f.id ? null : f.id;
      framesEl.querySelectorAll('.cell').forEach(function (c) { c.classList.toggle('sel', Number(c.dataset.id) === state.sel); });
      updateFrameActions();
      if (state.sel !== null) { setPlaying(false); showFrame(f); }
    });
    cell.querySelector('.eye').addEventListener('click', function () {
      var onCount = state.frames.filter(function (x) { return x.on; }).length;
      if (f.on && onCount <= 1) { toast('Нужен хотя бы один кадр'); return; }
      f.on = !f.on; renderStrip(); updateInfo(); restartPlayback();
    });
    cell.querySelector('.move.l').addEventListener('click', function () { swap(idx, idx - 1); });
    cell.querySelector('.move.r').addEventListener('click', function () { swap(idx, idx + 1); });
    var inp = cell.querySelector('input');
    inp.addEventListener('change', function () {
      var v = Math.round(Number(inp.value));
      if (!isFinite(v) || v < 20) v = 20; if (v > 60000) v = 60000;
      f.delay = v; inp.value = v; updateInfo();
    });

    framesEl.appendChild(cell);
  });
  updateFrameActions();
}
Sortable.create(framesEl, {
  draggable: '.cell',
  filter: 'button, input, .delay',
  preventOnFilter: false,
  animation: 180,
  easing: 'cubic-bezier(.2, .8, .2, 1)',
  forceFallback: true,          // own drag ghost: consistent look, doesn't trigger the page's file-drop overlay
  fallbackOnBody: true,
  fallbackTolerance: 4,         // small threshold so a click doesn't become a drag
  delay: 180, delayOnTouchOnly: true, // on touch: long press to drag, swipe scrolls the strip
  scroll: true, scrollSensitivity: 60, scrollSpeed: 14, bubbleScroll: true,
  direction: 'horizontal',
  ghostClass: 'drag-ghost',
  chosenClass: 'drag-chosen',
  dragClass: 'drag-float',
  onStart: function () { document.body.classList.add('sorting'); },
  onEnd: function (e) {
    document.body.classList.remove('sorting');
    if (e.oldIndex === e.newIndex) return;
    var fr = state.frames, item = fr.splice(e.oldIndex, 1)[0];
    fr.splice(e.newIndex, 0, item);
    renderStrip(); restartPlayback();
  }
});
function swap(a, b) {
  var fr = state.frames, t = fr[a]; fr[a] = fr[b]; fr[b] = t;
  renderStrip(); restartPlayback();
  var cell = framesEl.children[b];
  if (cell) { cell.scrollIntoView({ block: 'nearest', inline: 'nearest' }); var btn = cell.querySelector(b < a ? '.move.l' : '.move.r'); (btn && !btn.disabled ? btn : cell.querySelector('.eye')).focus(); }
}

/* ---------- playback ---------- */
function speed() { return SPEEDS[state.speedIdx]; }
function scale() { return SCALES[state.scaleIdx]; }
function sequence() {
  var on = state.frames.filter(function (f) { return f.on; });
  if (state.mode === 'reverse') return on.slice().reverse();
  if (state.mode === 'bounce') { var s = on.slice(); for (var i = on.length - 2; i > 0; i--) s.push(on[i]); return s; }
  return on;
}
function outDelay(f) { return Math.max(20, Math.round(f.delay / speed() / 10) * 10); }

var timer = null, pos = 0, nowCell = null;
function updatePlaybackPosition(f) {
  var seq = sequence(), index = seq.indexOf(f);
  if (index < 0) index = 0;
  // During bounce playback the same frame can occur twice.
  if (seq[pos % seq.length] === f) index = pos % seq.length;
  var total = seq.reduce(function (sum, frame) { return sum + outDelay(frame); }, 0);
  var elapsed = seq.slice(0, index).reduce(function (sum, frame) { return sum + outDelay(frame); }, 0);
  $('playbackSeek').max = Math.max(0, seq.length - 1);
  $('playbackSeek').value = index;
  $('playbackSeek').disabled = !seq.length;
  $('playbackSeek').setAttribute('aria-valuetext', 'Кадр ' + (seq.length ? index + 1 : 0) + ' из ' + seq.length);
  $('playbackTime').textContent = fmtSec(elapsed).replace(' с', '') + ' / ' + fmtSec(total);
}
function showFrame(f) {
  updatePlaybackPosition(f);
  pctx.clearRect(0, 0, state.W, state.H); pctx.putImageData(f.image, 0, 0);
  if (nowCell) nowCell.classList.remove('now');
  nowCell = framesEl.querySelector('.cell[data-id="' + f.id + '"]');
  if (nowCell) nowCell.classList.add('now');
}
function tick() {
  var seq = sequence(); if (!seq.length) { updatePlaybackPosition(); return; }
  var f = seq[pos % seq.length]; showFrame(f);
  pos = (pos + 1) % seq.length;
  timer = setTimeout(tick, outDelay(f));
}
function restartPlayback() {
  clearTimeout(timer); pos = 0;
  if (state.playing) tick(); else { var seq = sequence(); if (seq.length) showFrame(seq[0]); }
}
function setPlaying(on) {
  state.playing = on;
  $('playIcon').outerHTML = icon(on ? 'pause' : 'play', 'id="playIcon"');
  var b = $('playBtn'); b.title = on ? 'Пауза' : 'Играть'; b.setAttribute('aria-label', b.title);
  clearTimeout(timer);
  if (on) { state.sel = null; framesEl.querySelectorAll('.cell.sel').forEach(function (c) { c.classList.remove('sel'); }); updateFrameActions(); tick(); }
}
$('playBtn').addEventListener('click', function () { setPlaying(!state.playing); });
$('playbackSeek').addEventListener('input', function () {
  var seq = sequence(); if (!seq.length) return;
  clearTimeout(timer);
  pos = Math.min(Number(this.value), seq.length - 1);
  if (state.playing) tick();
  else { showFrame(seq[pos]); pos = (pos + 1) % seq.length; }
});
function toggleSettings(open) {
  $('playbackPanel').hidden = open;
  $('settingsPanel').hidden = !open;
  $('settingsBtn').setAttribute('aria-expanded', String(open));
  (open ? $('closeSettings') : $('settingsBtn')).focus();
}
$('settingsBtn').addEventListener('click', function () { toggleSettings(true); });
$('closeSettings').addEventListener('click', function () { toggleSettings(false); });
$('settingsPanel').addEventListener('keydown', function (e) {
  if (e.key === 'Escape') { e.preventDefault(); toggleSettings(false); }
});

function fmtBytes(n) {
  if (!n) return '';
  if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0).replace('.', ',') + ' КБ';
  return (n / 1048576).toFixed(1).replace('.', ',') + ' МБ';
}
function fmtSec(ms) { return (ms / 1000).toFixed(1).replace('.', ',') + ' с'; }
function outSize() { return { w: Math.max(1, Math.round(state.W * scale())), h: Math.max(1, Math.round(state.H * scale())) }; }
function updateInfo() {
  var seq = sequence(), total = seq.reduce(function (s, f) { return s + outDelay(f); }, 0), o = outSize();
  updatePlaybackPosition(seq[(pos + seq.length - 1) % seq.length]);
  $('badge').innerHTML = icon('layers') + seq.length + ' кадр. ' + icon('clock') + fmtSec(total) + ' ' + icon('resize') + o.w + '×' + o.h;
  $('speedVal').textContent = String(speed()).replace('.', ',') + '×';
  $('scaleVal').textContent = Math.round(scale() * 100) + '%';
  $('slower').disabled = state.speedIdx === 0; $('faster').disabled = state.speedIdx === SPEEDS.length - 1;
  $('smaller').disabled = state.scaleIdx === 0; $('bigger').disabled = state.scaleIdx === SCALES.length - 1;
}

/* ---------- controls ---------- */
$('modeSeg').addEventListener('click', function (e) {
  var b = e.target.closest('button'); if (!b) return;
  state.mode = b.dataset.mode;
  this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
  updateInfo(); if (!state.playing) setPlaying(true); else restartPlayback();
});
$('slower').addEventListener('click', function () { state.speedIdx = Math.max(0, state.speedIdx - 1); updateInfo(); });
$('faster').addEventListener('click', function () { state.speedIdx = Math.min(SPEEDS.length - 1, state.speedIdx + 1); updateInfo(); });
$('smaller').addEventListener('click', function () { state.scaleIdx = Math.max(0, state.scaleIdx - 1); updateInfo(); });
$('bigger').addEventListener('click', function () { state.scaleIdx = Math.min(SCALES.length - 1, state.scaleIdx + 1); updateInfo(); });
$('smooth').addEventListener('click', function () {
  state.smooth = !state.smooth; this.setAttribute('aria-pressed', String(state.smooth));
  toast(state.smooth ? 'Сглаживание включено: плавнее градиенты' : 'Сглаживание выключено: файл меньше');
});

$('file').addEventListener('change', function () { openFiles(this.files); this.value = ''; });
$('file2').addEventListener('change', function () { openFiles(this.files); this.value = ''; });
$('sample').addEventListener('click', makeSample);

var film = framesEl.closest('.film');
function isFileDrag(e) {
  return e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
}
function clearDropTargets() {
  stage.classList.remove('drag');
  film.classList.remove('drag');
}
function dropTarget(e) {
  return e.target instanceof Element && film.contains(e.target) ? film : stage;
}
document.addEventListener('dragover', function (e) {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  clearDropTargets();
  var target = dropTarget(e);
  target.dataset.dropHint = target === film
    ? 'Добавить изображения или GIF в кадры'
    : 'Отпустите изображения или GIF, чтобы открыть';
  target.classList.add('drag');
});
document.addEventListener('dragleave', function (e) {
  if (!e.relatedTarget) clearDropTargets();
});
window.addEventListener('blur', clearDropTargets);
document.addEventListener('dragend', clearDropTargets);
document.addEventListener('drop', function (e) {
  clearDropTargets();
  if (!isFileDrag(e)) return;
  e.preventDefault();
  var files = Array.from(e.dataTransfer.files || []);
  if (!files.length) return;
  if (dropTarget(e) === film) {
    if (!files.some(function (f) { return !f.type || /^image\//.test(f.type); })) {
      toast('Для кадров выберите изображения или GIF');
      return;
    }
    addFiles(files);
  } else {
    openFiles(files);
  }
});

document.addEventListener('keydown', function (e) {
  if (e.target.closest('input, select, dialog')) return;
  if (e.code === 'Space' && !e.target.closest('button') && state.frames.length) { e.preventDefault(); setPlaying(!state.playing); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.sel !== null) { e.preventDefault(); deleteSel(); }
});

/* ---------- render with GifWriter ---------- */
renderBtn.addEventListener('click', function () {
  if (state.rendering) return;
  var on = state.frames.filter(function (f) { return f.on; });
  if (!on.length) return;
  state.rendering = true; renderBtn.disabled = true;
  bar.style.width = '0%'; $('renderLbl').textContent = 'Собираем… 0%';
  var started = performance.now(), o = outSize();
  var src = document.createElement('canvas'); src.width = state.W; src.height = state.H;
  var sctx = src.getContext('2d');
  var gif;
  try {
    gif = new GifWriter({
      width: o.w, height: o.h,
      numWorkers: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)),
      playbackMode: state.mode,
      dithering: state.smooth ? 'floyd-steinberg' : 'nearest'
    });
    on.forEach(function (f) { sctx.clearRect(0, 0, state.W, state.H); sctx.putImageData(f.image, 0, 0); gif.addFrame(src, { delay: outDelay(f) }); });
  } catch (e) {
    console.error(e); state.rendering = false; renderBtn.disabled = false;
    $('renderLbl').textContent = 'Сохранить GIF'; toast('Не удалось собрать GIF'); return;
  }
  gif.onRenderProgress(function (p) {
    var pct = Math.round(p * 100); bar.style.width = pct + '%';
    $('renderLbl').textContent = 'Собираем… ' + pct + '%';
  });
  gif.getBlobGIF(function (blob) {
    var ms = performance.now() - started;
    gif.destroy();
    state.rendering = false; renderBtn.disabled = false;
    bar.style.width = '0%'; $('renderLbl').textContent = 'Сохранить GIF';
    showResult(blob, ms, o);
  });
});

var outUrl = null;
function showResult(blob, ms, o) {
  if (outUrl) URL.revokeObjectURL(outUrl);
  outUrl = URL.createObjectURL(blob); state.outBlob = blob;
  var base = (state.name || 'animation.gif').replace(/\.gif$/i, '');
  state.outName = base + (state.mode === 'bounce' ? '-bounce' : state.mode === 'reverse' ? '-reverse' : '-edit') + '.gif';
  $('outImg').src = outUrl;
  var seq = sequence(), total = seq.reduce(function (s, f) { return s + outDelay(f); }, 0);
  var chips = [['file', fmtBytes(blob.size) + (state.bytes ? ' (было ' + fmtBytes(state.bytes) + ')' : '')], ['layers', seq.length + ' кадр.'], ['clock', fmtSec(total)], ['resize', o.w + '×' + o.h]];
  $('chips').innerHTML = chips.map(function (c) { return '<span class="chip inline-flex gap-1.5 items-center rounded-full p-[5px_11px] text-[14px] tabular-nums">' + icon(c[0]) + c[1] + '</span>'; }).join('');
  $('saveNote').textContent = 'Собрано за ' + fmtSec(ms);
  $('resultDlg').showModal();
}

$('saveBtn').addEventListener('click', function () {
  if (!state.outBlob) return;
  var a = document.createElement('a'); a.href = outUrl; a.download = state.outName;
  document.body.appendChild(a); a.click(); a.remove();
  $('saveNote').textContent = 'Файл сохранён';
});

document.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', function () { b.closest('dialog').close(); }); });
document.querySelectorAll('dialog').forEach(function (d) { d.addEventListener('click', function (e) { if (e.target === d) d.close(); }); });
hljs.highlightElement($('devCode'));
$('copyInstall').addEventListener('click', function () {
  var btn = this;
  if (navigator.clipboard) navigator.clipboard.writeText('npm i @la-moore/gif').then(function () {
    btn.textContent = 'Скопировано'; setTimeout(function () { btn.textContent = 'Копировать'; }, 1500);
  }, function () {});
});
updateInfo();
