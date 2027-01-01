/* Squared · unfunded.ai/squared/ (21 Dec 2026). The app: add photos, Squared straightens them, save the picture.
 * Everything happens on this device. No photo, no size and no name is ever sent anywhere. */
(function () {
	'use strict';
	var SQ = window.Squared;
	var app = document.getElementById('app'), pick = document.getElementById('pick');
	var sheetWrap = document.getElementById('sheet-wrap'), sheet = document.getElementById('sheet');
	var UA = navigator.userAgent || '';
	var IOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	var TOUCH = window.matchMedia && window.matchMedia('(pointer:coarse)').matches;
	var MAXPX = IOS ? 16e6 : 40e6;            // the most pixels a picture may have on this device
	var PREV = 1600, SMALL = 480, WEB = 2000;
	var DEMO = /[?&]demo\b/.test(location.search);     // the phone on the website: opens on the first screen like the real app, and remembers nothing
	/* one column, on a phone or a tablet held upright: photo and finished picture are never in view together */
	function narrow() { return window.matchMedia ? window.matchMedia('(max-width:980px)').matches : window.innerWidth <= 980; }

	/* ---------- words (English here; other languages replace them by the English text) ---------- */
	/* What Squared remembers between visits: the language, Full or Web size, inches or centimeters. Never a photo, a size or a name. */
	var KEY = 'unfunded-squared', kept = {};
	if (!DEMO) try { kept = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { kept = {}; }
	function keep(k, v) { kept[k] = v; if (!DEMO) try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch (e) {} }
	var asked = (/[?&]lang=(en|es)\b/.exec(location.search) || [])[1];
	var LANG = asked || (kept.lang === 'en' || kept.lang === 'es' ? kept.lang : /^es/i.test(navigator.language || '') ? 'es' : 'en'), WORDS = null;
	function setLang(l) {
		LANG = l; WORDS = l === 'es' ? window.SQUARED_ES : null; document.documentElement.lang = l;
		var hb = document.getElementById('helpbtn'); if (hb) hb.setAttribute('aria-label', T('Help'));
		var hm = document.getElementById('home'); if (hm) hm.setAttribute('aria-label', T('Squared, to the first screen'));
		Array.prototype.forEach.call(document.querySelectorAll('#langsw button'), function (b) { b.setAttribute('aria-pressed', String(b.dataset.lang === l)); });
		var ls = document.getElementById('langsw'); if (ls) ls.setAttribute('aria-label', T('Language'));
	}
	/* who made the app: near the top of Help, in quiet grey. Never on the first screen and never on a saved picture. */
	function credit() { return '<p class="credit">' + T('Made by {1}', '<a href="https://unfunded.ai/' + (LANG === 'es' ? 'es/' : '') + '" target="_blank" rel="noopener">unfunded.ai</a>') + '</p>'; }
	/* The credit link in the app on an iPhone or iPad Home Screen. There the phone shows an outside link in a sheet over the app.
	   This hands the link to Safari instead, so the app stays as it was. Everywhere else the link opens a new tab by itself.
	   iOS 17.4 and later know the address x-safari-https. If Safari did not come up, the next tap opens the link the old way. */
	var creditOldWay = false;
	document.addEventListener('click', function (e) {
		var a = e.target.closest ? e.target.closest('.credit a') : null;
		if (!a || creditOldWay || navigator.standalone !== true || typeof Promise.withResolvers !== 'function') return;
		e.preventDefault();
		var left = false, signs = [[document, 'visibilitychange'], [window, 'pagehide'], [window, 'blur']];
		function gone() { left = true; }
		signs.forEach(function (s) { s[0].addEventListener(s[1], gone); });
		setTimeout(function () {
			signs.forEach(function (s) { s[0].removeEventListener(s[1], gone); });
			if (!left && !document.hidden) creditOldWay = true;
		}, 1500);
		location.href = 'x-safari-' + a.href;
	}, true);
	function T(s) {
		var t = WORDS && WORDS[s] != null ? WORDS[s] : s, i;
		for (i = 1; i < arguments.length; i++) t = t.split('{' + i + '}').join(arguments[i]);
		return t;
	}
	function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

	var S = { items: [], cur: -1, web: kept.web === true, busy: false, unit: kept.unit === 'cm' ? 'cm' : 'in', note: '', noteBad: false, pending: null, undo: null, okStretch: '', lastDone: 0, frame: 'cut', pickTint: false, pickMsg: '', pickWhy: '' };   // frame: leave a frame out of the picture ('cut') or keep it in ('keep')
	var cur = null;                           // the open photo: { id, src, prev, prevData }
	var nextId = 1, queue = Promise.resolve();

	/* ---------- pictures ---------- */
	function canvasOf(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
	function sizeOf(src) { return { w: src.naturalWidth || src.videoWidth || src.width, h: src.naturalHeight || src.videoHeight || src.height }; }
	/* a smaller copy, halved step by step so fine detail turns into a clean average and not into speckle */
	function scaled(src, sw, sh, tw, th) {
		var c, w = sw, h = sh, from = src, g;
		while (w / 2 >= tw * 1.0001 && h / 2 >= th * 1.0001) {
			w = Math.max(tw, Math.round(w / 2)); h = Math.max(th, Math.round(h / 2));
			c = canvasOf(w, h); g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
			g.drawImage(from, 0, 0, w, h); from = c;
		}
		c = canvasOf(tw, th); g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
		g.drawImage(from, 0, 0, tw, th);
		return c;
	}
	function fit(w, h, long) { var k = Math.min(1, long / Math.max(w, h)); return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }; }
	function decode(file) {
		function viaImg() {
			return new Promise(function (ok, no) {
				var url = URL.createObjectURL(file), img = new Image();
				img.onload = function () { ok(img); };
				img.onerror = function () { URL.revokeObjectURL(url); no(new Error('unreadable')); };
				img.src = url;
			});
		}
		if (window.createImageBitmap) {
			return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return createImageBitmap(file); }).catch(viaImg);
		}
		return viaImg();
	}
	function release(src) { try { if (src && src.close) src.close(); else if (src && src.src && src.src.indexOf('blob:') === 0) URL.revokeObjectURL(src.src); } catch (e) {} }
	function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }
	function copyQ(q) { return q ? scaleQ(q, 1) : null; }
	function copyF(f) { return f ? { outer: copyQ(f.outer), inner: copyQ(f.inner) } : null; }
	function scaleQ(q, k) { return q.map(function (p) { return { x: p.x * k, y: p.y * k }; }); }

	/* open a photo, find its corners, and keep only what is needed */
	function prepare(item) {
		return decode(item.file).then(function (src) {
			var n = sizeOf(src);
			if (!n.w || !n.h) throw new Error('unreadable');
			var k = Math.min(1, Math.sqrt(MAXPX / (n.w * n.h)));
			item.W = Math.max(1, Math.round(n.w * k)); item.H = Math.max(1, Math.round(n.h * k));
			var p = fit(item.W, item.H, PREV), prev = scaled(src, n.w, n.h, p.w, p.h);
			var prevData = prev.getContext('2d').getImageData(0, 0, p.w, p.h);
			var th = fit(p.w, p.h, 160), tc = scaled(prev, p.w, p.h, th.w, th.h);
			item.thumb = tc.toDataURL('image/jpeg', 0.8);
			return tick().then(function () {
				findCorners(item, prev, prevData);
				item.first = { corners: copyQ(item.corners), frame: copyF(item.frame), frameMode: item.frameMode };          // Undo all changes comes back to this
				item.state = 'ready';
				if (S.items[S.cur] === item) { if (cur) release(cur.src); cur = { id: item.id, src: src, prev: prev, prevData: prevData }; }
				else release(src);
			});
		}).catch(function () { item.state = 'bad'; });
	}
	function findCorners(item, prev, prevData) {
		var s = fit(prev.width, prev.height, SMALL), small = scaled(prev, prev.width, prev.height, s.w, s.h);
		var det = SQ.detect(small.getContext('2d').getImageData(0, 0, s.w, s.h));
		var q = scaleQ(det.corners, prev.width / s.w);
		var fr = null, up = item.W / prev.width;
		if (det.found) { var r = SQ.refine(prevData, q, Math.max(8, prev.width * 0.01)); q = r.corners; fr = SQ.frame(prevData, q);
			if (!fr) { var ar = SQ.around(prevData, q); if (ar) fr = { outer: ar.outer, inner: q }; }   // a picture behind a mat: the frame stands well outside it
		}
		// a framed work: Squared knows the frame's outer corners and the corners of what it holds, and uses the ones the person last chose
		item.frame = fr ? { outer: scaleQ(fr.outer, up), inner: scaleQ(fr.inner, up) } : null; item.frameMode = S.frame;
		item.corners = item.frame ? item.frame[S.frame === 'keep' ? 'outer' : 'inner'] : scaleQ(q, up);
		item.found = det.found; item.touched = false; item.turns = 0;
		var m = Math.max(item.W, item.H) * 0.004;                                                     // a corner right at the edge of the photo: the painting may be cut off
		item.edge = det.found && item.corners.some(function (c) { return c.x < m || c.y < m || c.x > item.W - m || c.y > item.H - m; });
	}
	function open(i, keepNote) {
		S.cur = i; S.pending = null; S.pickTint = false; S.pickMsg = ''; S.pickWhy = ''; endOver();
		if (!keepNote) { S.note = ''; S.noteBad = false; }
		var item = S.items[i];
		if (!item) { if (cur) release(cur.src); cur = null; render(); return; }
		if (cur && cur.id === item.id) { render(); return; }
		if (cur) release(cur.src); cur = null;
		render();
		if (item.state !== 'ready') return;
		decode(item.file).then(function (src) {
			if (S.items[S.cur] !== item) { release(src); return; }
			var n = sizeOf(src), p = fit(item.W, item.H, PREV), prev = scaled(src, n.w, n.h, p.w, p.h);
			cur = { id: item.id, src: src, prev: prev, prevData: prev.getContext('2d').getImageData(0, 0, p.w, p.h) };
			render();
		}).catch(function () { item.state = 'bad'; render(); });
	}
	function addFiles(list, sample) {
		var files = Array.prototype.slice.call(list || []).filter(function (f) { return f && (/^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|avif|gif|bmp|tiff?)$/i.test(f.name || '')); });
		if (!files.length) { if (list && list.length) toast(T('Those files are not photos.')); return; }
		if (S.busy) { setTimeout(function () { addFiles(files, sample); }, 400); return; }        // dropped while a picture is being made: they come in as soon as it is done
		var added = [], failed = [];
		S.note = ''; S.noteBad = false; S.pending = null; endUndo();                                   // adding photos closes any Undo, so Undo can never take a new photo away
		if (!sample) S.items = S.items.filter(function (x) { return !x.sample; });                     // the example leaves as soon as the person's own photos come in: it is never one of the pictures to save
		files.forEach(function (f) {
			var it = { sample: !!sample, id: nextId++, file: f, name: f.name || 'photo', state: 'loading', corners: null, found: false, edge: false, touched: false, turns: 0, frame: null, frameMode: 'cut', h: '', w: '', d: '', unit: S.unit, thumb: '', saved: false };
			S.items.push(it); added.push(it);
		});
		if (cur) { release(cur.src); cur = null; }
		S.cur = S.items.indexOf(added[0]);                             // the first new photo opens
		render();
		added.forEach(function (it) {
			queue = queue.then(function () { return prepare(it); }).then(function () {
				if (it.state === 'bad') {
					var i = S.items.indexOf(it), wasCur = i === S.cur;
					if (i >= 0) S.items.splice(i, 1);
					if (S.cur >= S.items.length) S.cur = S.items.length - 1; else if (i >= 0 && i < S.cur) S.cur--;
					failed.push(it.name);
					S.note = failed.length > 1 ? T('{1} files could not be opened as photos: {2}. Try JPEG or PNG files.', failed.length, failed.join(', '))
						: /\.hei[cf]$/i.test(it.name) ? T('“{1}” is an iPhone photo in the HEIC format, and this browser cannot open those. Open Squared on the iPhone and add it there, or save it as a JPEG first.', it.name)
						: T('“{1}” could not be opened as a photo. Try a JPEG or a PNG.', it.name);
					S.noteBad = true;
					if (wasCur) { open(S.cur, true); return; }
				}
				render();
			});
		});
	}

	/* ---------- colour ---------- */
	/* it.tone = { g: [red, green, blue] while True color is on, or null, light: -1..1 from the slider }. it.lastG: what True color did last, for the next press */
	function toned(it) { return !!(it && it.tone && (it.tone.g || it.tone.light)); }
	function tablesOf(it) {                                       // null when the picture is shown, and saved, as it was
		if (!toned(it)) return null;
		var key = (it.tone.g ? it.tone.g.join(',') : '') + '|' + it.tone.light;
		if (it._tk !== key) { it._tt = SQ.toneTables(it.tone.g, it.tone.light); it._tk = key; }
		return it._tt;
	}
	function paintPhoto(it) {                                     // the photo on the screen, in the colour as it is set now
		if (!stage || !stage.base) return;
		var c = stage.el.querySelector('canvas.photo'); if (!c) return;
		var g = c.getContext('2d'), tb = tablesOf(it);
		if (!tb) { g.putImageData(stage.base, 0, 0); return; }
		var d = g.createImageData(stage.base.width, stage.base.height); d.data.set(stage.base.data);
		SQ.applyTone(d.data, tb); g.putImageData(d, 0, 0);
	}
	var SUN = function (r, cls) { var a = '', i; for (i = 0; i < 8; i++) { var t = i * Math.PI / 4; a += 'M' + (12 + Math.cos(t) * (r + 2.6)).toFixed(1) + ' ' + (12 + Math.sin(t) * (r + 2.6)).toFixed(1) + 'L' + (12 + Math.cos(t) * (r + 5)).toFixed(1) + ' ' + (12 + Math.sin(t) * (r + 5)).toFixed(1); } return '<svg class="sun ' + cls + '" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="' + r + '"/><path d="' + a + '"/></svg>'; };
	function turnHTML(ready) { return '<button type="button" class="chip" data-act="turn"' + (ready ? '' : ' disabled') + ' aria-label="' + T('Turn the picture a quarter turn') + '">' + T('Turn') + '<svg class="round-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M15.9 7.2A6.6 6.6 0 1 0 16.6 10"/><path d="M16.4 3.4v4.1h-4.1"/></svg></button>'; }
	/* On a computer the color buttons sit under the photo: photo and picture are both in view. In one column they sit under the finished picture,
	   next to Turn, because that is where one sees whether the color is right. Save follows right under them, in the same card: nothing is
	   fixed to the bottom of the screen, so the whole screen is there to work in. */
	/* True color is a switch, and looks like one: on takes the tint out, off puts the photo back as it was. The line under it is always there and says, in plain words,
	   what the switch is for while it is off, and that it is on, with the other way, while it is on: show Squared something white. */
	function toneHTML(it, ready) {
		var on = colorOn(it), dis = ready ? '' : ' disabled';
		return '<button type="button" class="chip" data-act="tint" role="switch" aria-describedby="tonemsg" aria-checked="' + (S.pickTint || on) + '"' + dis + '>' + T('True color') + '<i class="switch" aria-hidden="true"></i></button>' + (narrow() ? turnHTML(ready) : '') +
			'<label class="light"><span class="vh">' + T('Darker or lighter') + '</span>' + SUN(2.6, 'dim') + '<input type="range" data-f="light" min="-100" max="100" step="5" value="' + Math.round(((it && it.tone && it.tone.light) || 0) * 100) + '"' + dis + '>' + SUN(4.2, '') + '</label>' +
			'<p class="tone-msg" id="tonemsg">' + (S.pickTint ? T('Tap something white in the photo') + '.' :
				on ? '<button type="button" data-act="tintpick"' + dis + '>' + T('True color is on. Colors still wrong?') + ' <br><u>' + T('Tap something white in the photo') + '</u></button>' :
				T('Too yellow or too blue?') + ' <br>' + T('True color fixes it.')) + '</p>';
	}
	function colorOn(it) { return !!(it && it.tone && it.tone.g); }
	/* in one column: bring a part of the screen up, right under the header */
	function goTo(el) {
		if (!el || !narrow()) return;
		var head = document.querySelector('.top'), calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion:reduce)').matches;
		var y = Math.max(0, el.getBoundingClientRect().top + window.pageYOffset - (head ? head.offsetHeight : 0) - 8);
		try { window.scrollTo({ top: y, behavior: calm ? 'auto' : 'smooth' }); } catch (e) { window.scrollTo(0, y); }
	}
	function toPhoto() { var s = document.getElementById('stage'); if (s) goTo(s.parentNode); }
	function toPicture() { goTo(document.querySelector('.result')); }
	/* why Squared did not take the wall as white by itself, said before it asks for a tap */
	var WHY = { colour: 'Your wall has a color of its own.', nowall: 'This photo shows too little wall.', dark: 'Your wall is too dark to read.', bright: 'Your wall is burnt out white.', mixed: 'Squared cannot read the wall here.' };
	function pickLine() {
		var lead = S.pickMsg ? S.pickMsg + ' ' + T('Tap another one.') : S.pickWhy ? T(WHY[S.pickWhy]) + ' ' + T('Tap something else that should be white.') : T('Tap a spot in the photo that should be white, like a frame or paper.');
		return esc(lead) + ' <button type="button" class="textbtn" data-act="tintcancel">' + T('Cancel') + '</button>';
	}
	/* the wall around the painting, read without a tap: what is not wall is the painting and, when it has one, its frame */
	function readWall(it) {
		if (!it.found && !it.touched) return { why: 'mixed' };          // the corners are not known, so neither is what is wall and what is painting
		var k = cur.prev.width / it.W, qs = [scaleQ(it.corners, k)];
		if (it.frame) qs.push(scaleQ(it.frame.outer, k));
		return SQ.wallTint(cur.prevData, qs);
	}
	function startPick(it, why) {
		S.pickTint = true; S.pickMsg = ''; S.pickWhy = why || ''; toneChanged(it);
		say((why ? T(WHY[why]) + ' ' : '') + T(why ? 'Tap something else that should be white.' : 'Tap a spot in the photo that should be white, like a frame or paper.'));
		toPhoto();                                                     // the spot is tapped in the photo, and in one column that is further up
	}
	/* after any change of colour: the photo, the straightened picture and the row of colour buttons follow; nothing else is drawn again */
	function toneChanged(it, keepFocus) {
		it.saved = false; S.pending = null; S.lastDone = 0;
		if (it.tone && !it.tone.g && !it.tone.light) it.tone = null;
		paintPhoto(it); drawResult(it);
		var row = document.getElementById('tone'), h = document.getElementById('hint'), key = keepFocus ? null : focusKey(app);
		if (row && !keepFocus) { row.innerHTML = toneHTML(it, true); refocus(key, app); }        // while the slider is being dragged the row is left alone
		if (h && !S.undo) h.innerHTML = hintHTML(it);
		if (stage) stage.el.classList.toggle('picking', S.pickTint);
		refreshSave(); setNote('', false);
	}
	function pickTint(it, x, y) {                                 // x, y in the photo's own pixels
		var k = cur.prev.width / it.W, res = SQ.tintOf(cur.prevData, x * k, y * k, Math.max(2, Math.min(cur.prev.width, cur.prev.height) * 0.008));
		if (res.why) {
			S.pickMsg = res.why === 'dark' ? T('That spot is too dark to read.') : res.why === 'bright' ? T('That spot is burnt out white in the photo.') : T('That spot has a strong color of its own.');
			var h = document.getElementById('hint'); if (h) h.innerHTML = hintHTML(it);
			say(S.pickMsg); return;
		}
		if (!it.tone) it.tone = { g: null, light: 0 };
		it.tone.g = it.lastG = res.gains; S.pickTint = false; S.pickMsg = ''; S.pickWhy = '';
		toneChanged(it); say(T('The tint is out of the picture.')); toPicture();
	}

	/* ---------- the numbers ---------- */
	/* a typed size: 30, 30.5, 30,5, 30 1/2, 30-1/2, 30½ or ½; 0 when it is not one (fractions since 31 Dec 2026) */
	function num(s) {
		var t = String(s || '').replace(/[\u00BC-\u00BE\u2150-\u215E]/g, function (c) { return ' ' + c.normalize('NFKD'); })
			.replace(/\u2044/g, '/').replace(/[\u00A0\u2000-\u200A\u202F]/g, ' ').replace(/[\u2010-\u2015]/g, '-').trim(), v, m;
		if (/^(\d+[.,]?\d*|[.,]\d+)$/.test(t)) { v = parseFloat(t.replace(',', '.')); return isFinite(v) && v > 0 ? v : 0; }
		m = /^(?:(\d+)(?:\s+|\s*-\s*))?(\d+)\s*\/\s*(\d+)$/.exec(t);
		return m && +m[2] && +m[2] < +m[3] ? Math.round(((+m[1] || 0) + m[2] / m[3]) * 10000) / 10000 : 0;
	}
	function pad(it) { return it.unit === 'cm' ? ' inputmode="decimal"' : ''; }   // inches get the full keyboard: a phone's number pad has no space and no / for 30 1/2
	function typedRatio(it) { var h = num(it.h), w = num(it.w); return h && w ? w / h : 0; }
	function photoRatio(it) { return SQ.aspect(it.corners, it.W, it.H); }
	/* A framed work with the frame in the picture. The size typed is the painting's own, and the picture shows the painting with its frame.
	   Pull the photo straight by the painting (the corners of what the frame holds) at the typed size and measure the four dots in that
	   straight view: that is how large the picture is with the frame. Null when this is not such a photo, or the dots do not lie round the painting. */
	function withFrame(it) {
		if (!it || !it.frame || it.frameMode !== 'keep' || !it.corners) return null;
		var h = num(it.h), w = num(it.w); if (!h || !w) return null;
		var Hm = SQ.homography(it.frame.inner, w, h), inv = Hm && SQ.invert(Hm); if (!inv) return null;
		var p = it.corners.map(function (c) { var z = inv[6] * c.x + inv[7] * c.y + inv[8]; return { x: (inv[0] * c.x + inv[1] * c.y + inv[2]) / z, y: (inv[3] * c.x + inv[4] * c.y + inv[5]) / z }; });
		if (!(p[0].x < 0 && p[0].y < 0 && p[1].x > w && p[1].y < 0 && p[2].x > w && p[2].y > h && p[3].x < 0 && p[3].y > h)) return null;
		var fw = ((p[1].x - p[0].x) + (p[2].x - p[3].x)) / 2, fh = ((p[3].y - p[0].y) + (p[2].y - p[1].y)) / 2;
		return isFinite(fw) && isFinite(fh) && fw < w * 2.5 && fh < h * 2.5 ? { w: fw, h: fh } : null;
	}
	function paintRatio(it) { return withFrame(it) ? SQ.aspect(it.frame.inner, it.W, it.H) : photoRatio(it); }   // the shape of the painting itself in the photo
	function ratioOf(it) { var f = withFrame(it); return f ? f.w / f.h : typedRatio(it) || photoRatio(it); }
	function tenth(v) { return String(Math.round(v * 10) / 10); }
	function fullSize(it) { return SQ.outSize(it.corners, ratioOf(it), MAXPX, 8192); }
	function webSize(it) { var f = fullSize(it), k = Math.min(1, WEB / Math.max(f.width, f.height)); return { width: Math.max(1, Math.round(f.width * k)), height: Math.max(1, Math.round(f.height * k)) }; }
	function nice(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

	/* ---------- screens ---------- */
	function focusKey(root) {
		var a = document.activeElement; if (!a || !root.contains(a) || !a.dataset) return null;
		var d = a.dataset;
		return d.act ? '[data-act="' + d.act + '"]' : d.f ? '[data-f="' + d.f + '"]' : d.web != null ? '[data-web="' + d.web + '"]' : d.open != null ? '[data-open="' + d.open + '"]' : d.i != null ? '.dot[data-i="' + d.i + '"]' : null;
	}
	function refocus(key, root) {
		if (!key) return;
		var el = root.querySelector(key);
		if (!el || el.disabled) el = root.querySelector('.thumb[aria-current="true"]') || root.querySelector('[data-act="add"]');
		if (el) try { el.focus({ preventScroll: true }); } catch (e) {}
	}
	function render() {
		var key = focusKey(app);                                       // the keyboard stays where it was after the screen is drawn again
		if (!S.items.length) renderStart(); else renderWork();
		refocus(key, app);
	}
	function renderStart() {
		var canDrop = !TOUCH;
		app.innerHTML =
			'<section class="start"><div>' +
			'<h1 class="big">' + T('Straighten a photo of your painting.') + '</h1>' +
			'<p class="sub">' + T('Take the photo any way you can, even crooked on the studio wall. Squared makes the four edges straight and square, and cuts the wall away.') + '</p>' +
			'<p class="tip"><b>' + T('Photograph your work on a plain white wall.') + '</b> ' + T('It gives the cleanest corners and the truest color.') + '</p>' +
			'<div class="start-act"><button class="btn go" data-act="add">' + T('Add photos') + '</button>' +
			'<button class="btn" data-act="example">' + T('Try it with an example') + '</button>' +
			'<p class="small">' + T('Your photos never leave this device. No account.') + (canDrop && !DEMO ? ' ' + T('You can also drop photos anywhere on this page.') : '') + '</p>' +
			(S.undo ? '<p class="msg" id="undoline">' + undoLine() + '</p>' : '') +
			(S.note ? '<p class="msg' + (S.noteBad ? ' bad' : '') + '" role="alert">' + esc(S.note) + '</p>' : '') + '</div></div>' +
			'<div class="drop"><div class="pair">' +
			'<figure><div class="ph"><img src="example-small.jpg" alt="' + T('A painting photographed crooked on a wall') + '"></div><figcaption>' + T('Your photo') + '</figcaption></figure>' +
			'<figure><div class="ph after"><img src="example-squared.jpg" alt="' + T('The same painting, straight and square') + '"></div><figcaption>' + T('Straightened') + '</figcaption></figure>' +
			'</div></div></section>' +
			'<section class="steps">' +
			'<div><b>' + T('Add your photos') + '</b><span>' + T('One, or many at a time.') + '</span></div>' +
			'<div><b>' + T('Squared straightens them') + '</b><span>' + T('It finds the corners by itself. Nothing to draw, nothing to line up.') + '</span></div>' +
			'<div><b>' + T('Save the picture') + '</b><span>' + T('Straight and square, with the wall cut away.') + '</span></div></section>';
	}
	/* the line under the photo; for a framed work it carries the one-tap choice between frame in and frame out */
	function hintHTML(it) {
		if (S.pickTint) return pickLine();
		var h = esc(hintFor(it));
		if (it && it.state === 'ready' && it.frame && !it.touched && !(it.edge) && it.found) h += ' <button type="button" class="textbtn" data-act="frame">' + (it.frameMode === 'keep' ? T('Leave the frame out') : T('Keep the frame')) + '</button>';
		return h;
	}
	function hintFor(it) {
		if (it.state === 'loading') return T('Opening the photo…');
		if (!it.found && !it.touched) return T('Squared could not find the corners in this photo. Drag the four dots onto the corners of the painting.');
		if (it.edge && !it.touched) return T('A corner of the painting seems to be at the edge of the photo. Check the four dots. If the painting is cut off, take the photo again with some wall on all four sides.');
		if (!it.touched && it.frame) return it.frameMode === 'keep' ? T('The frame is in the picture. Drag a dot only if one is off.') : T('Squared left the frame out. Drag a dot only if one is off.');
		if (!it.touched) return T('Squared found the corners by itself. Drag a dot only if one is off.');
		if (it.frame && it.frameMode === 'keep') return T('Put each dot on an outside corner of the frame.');
		return T('Put each dot on a corner of the painting.');
	}
	/* After Remove photo or Undo all changes, the way back is offered for a few seconds in the line under the photo. */
	var undoT = 0;
	function undoText() { return S.undo.was ? T('Your changes are gone.') : S.undo.n === 1 ? T('Photo removed from Squared.') : T('{1} photos removed from Squared.', S.undo.n); }
	function undoLine() { return esc(undoText()) + ' <button type="button" class="textbtn" data-act="undo">' + (S.undo.was ? T('Bring them back') : T('Undo')) + '</button>'; }
	function offerUndo(wait) {
		clearTimeout(undoT);
		(function arm(ms) {
			undoT = setTimeout(function () {
				var b = document.querySelector('[data-act="undo"]');
				if (b && (b === document.activeElement || b.matches(':hover'))) { arm(3000); return; }   // not while someone is reaching for it
				endUndo();
			}, ms);
		})(wait || 8000);
		say(undoText() + ' ' + (S.undo.was ? T('They can be brought back.') : T('Undo brings it back.')));
	}
	function endUndo() {                                              // the offer is over: the usual words come back
		clearTimeout(undoT);
		if (!S.undo) return;
		S.undo = null;
		var h = document.getElementById('hint'), it = S.items[S.cur], u = document.getElementById('undoline');
		if (h && it) h.innerHTML = hintHTML(it);
		if (u) u.remove();
	}
	function endOver() { if (S.undo && S.undo.was) endUndo(); }      // a new change to the photo closes the way back
	function needsLook(x) { return x.state === 'ready' && !x.touched && (!x.found || x.edge); }
	function stripNote() {
		var n = S.items.length, flagged = S.items.filter(needsLook).length;
		if (n < 2) return '';                                         // one photo: one sees that
		var note = T('{1} photos', n);
		if (flagged) note += ' · ' + T('{1} to check', flagged);
		return note;
	}
	function restNote() { return T('Saves to this device. No photo leaves it.'); }
	function sizeLine() { return S.web ? T('No side longer than 2,000 pixels. Good for websites and email.') : T('The largest picture your photo and this device allow.'); }
	function renderWork() {
		var it = S.items[S.cur], n = S.items.length, ready = it && it.state === 'ready' && cur && cur.id === it.id, one = S.one = narrow();
		var tone = '<div class="tone" id="tone" role="group" aria-label="' + T('Color') + '">' + toneHTML(it, ready) + '</div>';
		var save = '<div class="fields savef"><div class="save' + (n > 1 ? ' two' : '') + '" id="save">' + saveButtons(n, ready) + '</div>' +
			'<p class="msg' + (S.noteBad ? ' bad' : '') + '" id="savemsg">' + esc(S.note || restNote()) + '</p></div>';
		var strip = S.items.map(function (x, i) {
			return '<button class="thumb' + (x.thumb ? '' : ' wait') + '" data-open="' + i + '"' + (i === S.cur ? ' aria-current="true"' : '') + ' aria-label="' + esc(T('Photo {1} of {2}', i + 1, n) + (needsLook(x) ? ', ' + T('to check') : '')) + '">' +
				(x.thumb ? '<img src="' + x.thumb + '" alt="">' : '') + (needsLook(x) ? '<i class="flag"></i>' : '') + '</button>';
		}).join('') + '<button class="thumb add" data-act="add" aria-label="' + T('Add more photos') + '">+</button>';
		app.innerHTML =
			'<section class="work"><div class="stage-col">' +
			'<div class="stage-panel"><div class="stage" id="stage"></div></div>' +
			'<p class="hint" id="hint">' + (S.undo ? undoLine() : hintHTML(it)) + '</p>' +
			(one ? '' : tone) +
			'<div class="tools"><button class="chip" data-act="over"' + (ready && changed(it) ? '' : ' disabled') + '>' + T('Undo all changes') + '</button>' +
			'<button class="chip" data-act="remove">' + T('Remove photo') + '</button></div>' +
			'<div class="strip">' + strip + '</div>' +
			'<p class="strip-note" id="stripnote" aria-live="polite">' + esc(stripNote()) + '</p>' +
			'</div><aside class="side">' +
			'<div class="result"><div class="result-head"><span class="label">' + T('The finished picture') + '</span>' + (one ? '' : turnHTML(ready)) + '</div>' +
			'<div class="result-box"><canvas id="res" role="img" aria-label="' + T('The finished picture') + '"></canvas></div>' +
			'<p class="small dims" id="dims"></p>' + (one ? tone + save : '') + '</div>' +
			'<div class="fields"><p class="label">' + T('Size of the painting, optional') + '</p><div class="size">' +
			'<label><span>' + T('Height') + '</span><input class="field" data-f="h"' + pad(it) + ' autocomplete="off" maxlength="10" value="' + esc(it.h) + '"></label>' +
			'<label><span>' + T('Width') + '</span><input class="field" data-f="w"' + pad(it) + ' autocomplete="off" maxlength="10" value="' + esc(it.w) + '"></label>' +
			'<label><span>' + T('Depth (thickness)') + '</span><input class="field" data-f="d"' + pad(it) + ' autocomplete="off" maxlength="10" value="' + esc(it.d) + '"></label>' +
			'<label><span>' + T('Unit') + '</span><select class="field" data-f="unit"><option value="in"' + (it.unit === 'in' ? ' selected' : '') + '>' + T('inches') + '</option><option value="cm"' + (it.unit === 'cm' ? ' selected' : '') + '>' + T('centimeters') + '</option></select></label>' +
			'</div><div id="sizemsg" aria-live="polite"></div></div>' +
			'<div class="fields"><div class="seg" role="group" aria-label="' + T('Picture size') + '">' +
			'<button type="button" data-web="0" aria-pressed="' + (!S.web) + '">' + T('Full size') + '</button><button type="button" data-web="1" aria-pressed="' + (!!S.web) + '">' + T('Web size') + '</button></div>' +
			'<p class="msg" id="sizeline">' + esc(sizeLine()) + '</p></div>' +
			(one ? '' : save) +
			'</aside></section>';
		app.classList.toggle('busy', !!S.busy);
		if (ready) { buildStage(it); drawResult(it); sizeNote(it); }
		else if (it) { document.getElementById('stage').innerHTML = '<p class="small" style="line-height:1.45;padding:60px 20px">' + T('Opening the photo…') + '</p>'; }
	}
	function saveButtons(n, ready) {
		var off = !ready ? ' disabled' : S.busy ? ' aria-disabled="true"' : '';
		if (S.pending) return '<button class="btn go" data-act="hand">' + (S.pending.length > 1 ? T('Ready. Tap to save {1} pictures', S.pending.length) : T('Ready. Tap to save it')) + '</button>';
		var fl = flashKind(), said = function (k) { return OK_MARK + (k === 'saveall' ? T('Saved all {1}', n) : T('Saved')); };
		if (fl && S.flashOne) return '<button class="btn go saved" data-act="' + fl + '"' + off + '>' + said(fl) + '</button>';      // saved from the share sheet: where the Ready button was
		var ok = function (k, words) { return fl === k ? said(k) : words; };       // the button that saved says so, for a moment
		return '<button class="btn go' + (fl === 'save' ? ' saved' : '') + '" data-act="save"' + off + '>' + ok('save', n > 1 ? T('Save this one') : T('Save picture')) + '</button>' +
			(n > 1 ? '<button class="btn' + (fl === 'saveall' ? ' saved' : '') + '" data-act="saveall"' + off + '>' + ok('saveall', T('Save all {1}', n)) + '</button>' : '');
	}

	/* ---------- the photo with its four dots ---------- */
	var stage = null;                                             // { el, k, dots, poly, shade, loupe }
	function buildStage(it) {
		var el = document.getElementById('stage'), panel = el.parentNode, pw = cur.prev.width, ph = cur.prev.height;
		el.style.width = '0px'; el.style.height = '0px';                                             // so an old size cannot hold the panel wide
		var wide = window.innerWidth > 980, cs = getComputedStyle(panel), padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
		var availW = panel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
		var maxH = wide ? Math.max(260, Math.min(window.innerHeight - 470, 680)) : Math.max(260, Math.min(window.innerHeight * 0.56, 680));
		panel.style.height = wide ? Math.round(maxH + padY) + 'px' : '';                              // on a computer the panel keeps one height, so nothing below it jumps
		var k = Math.min(availW / pw, maxH / ph), dw = Math.max(1, Math.round(pw * k)), dh = Math.max(1, Math.round(ph * k));
		var dpr = Math.min(window.devicePixelRatio || 1, 2), cw = Math.min(pw, Math.round(dw * dpr)), ch = Math.min(ph, Math.round(dh * dpr));
		el.innerHTML = ''; el.style.width = dw + 'px'; el.style.height = dh + 'px';
		var c = scaled(cur.prev, pw, ph, cw, ch); c.className = 'photo'; c.style.width = dw + 'px'; c.style.height = dh + 'px';
		c.setAttribute('role', 'img'); c.setAttribute('aria-label', T('Your photo, with a dot on each corner of the painting'));
		el.appendChild(c);
		var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 ' + dw + ' ' + dh); svg.setAttribute('aria-hidden', 'true');
		var shade = document.createElementNS(ns, 'path'); shade.setAttribute('fill', 'rgba(11,11,15,.26)'); shade.setAttribute('fill-rule', 'evenodd');
		var under = document.createElementNS(ns, 'polygon'); under.setAttribute('fill', 'none'); under.setAttribute('stroke', 'rgba(0,0,0,.45)'); under.setAttribute('stroke-width', '3.5'); under.setAttribute('stroke-linejoin', 'round');
		var poly = document.createElementNS(ns, 'polygon'); poly.setAttribute('fill', 'none'); poly.setAttribute('stroke', '#fff'); poly.setAttribute('stroke-width', '1.5'); poly.setAttribute('stroke-linejoin', 'round');
		svg.appendChild(shade); svg.appendChild(under); svg.appendChild(poly); el.appendChild(svg);
		var names = [T('Top left corner'), T('Top right corner'), T('Bottom right corner'), T('Bottom left corner')], dots = [];
		names.forEach(function (nm, i) {
			var d = document.createElement('button'); d.type = 'button'; d.className = 'dot'; d.setAttribute('aria-label', nm + '. ' + T('Drag it, or move it with the arrow keys.'));
			d.dataset.i = i; el.appendChild(d); dots.push(d);
			d.addEventListener('pointerdown', function (e) { startDrag(e, it, i); });
			d.addEventListener('keydown', function (e) { keyMove(e, it, i); });
		});
		stage = { el: el, k: dw / it.W, dw: dw, dh: dh, dots: dots, poly: poly, under: under, shade: shade, loupe: null, base: c.getContext('2d').getImageData(0, 0, cw, ch) };
		paintPhoto(it); el.classList.toggle('picking', S.pickTint);
		var dn = null; el.onpointerdown = function (e) { dn = [e.clientX, e.clientY]; };
		el.onclick = function (e) { if (!S.pickTint || S.busy || !cur || (dn && Math.abs(e.clientX - dn[0]) + Math.abs(e.clientY - dn[1]) > 12)) return;   // a drag is not a tap
			 var bx = el.getBoundingClientRect(), now = S.items[S.cur]; if (now) pickTint(now, (e.clientX - bx.left) / stage.k, (e.clientY - bx.top) / stage.k); };
		placeDots(it);
	}
	function placeDots(it) {
		if (!stage) return;
		var k = stage.k, pts = it.corners.map(function (p) { return (p.x * k).toFixed(1) + ',' + (p.y * k).toFixed(1); }).join(' ');
		stage.poly.setAttribute('points', pts); stage.under.setAttribute('points', pts);
		stage.shade.setAttribute('d', 'M0 0H' + stage.dw + 'V' + stage.dh + 'H0Z M' + pts.split(' ').join(' L') + 'Z');
		it.corners.forEach(function (p, i) { stage.dots[i].style.left = (p.x * k) + 'px'; stage.dots[i].style.top = (p.y * k) + 'px'; });
	}
	function moveCorner(it, i, x, y) {
		var old = it.corners[i], q = it.corners.slice();
		q[i] = { x: Math.max(0, Math.min(it.W, x)), y: Math.max(0, Math.min(it.H, y)) };
		if (!SQ.isConvex(q)) return false;                           // a corner may not cross over to the other side
		it.corners = q; it.touched = true; it.saved = false;
		return old.x !== q[i].x || old.y !== q[i].y;
	}
	var raf = 0;
	function later(it) { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; placeDots(it); drawResult(it); }); }
	function startDrag(e, it, i) {
		if (S.busy || S.pickTint) return;
		S.pending = null; endUndo();
		e.preventDefault();
		var dot = stage.dots[i], box = stage.el.getBoundingClientRect(), k = stage.k;
		var offX = e.clientX - (box.left + it.corners[i].x * k), offY = e.clientY - (box.top + it.corners[i].y * k);
		dot.classList.add('on'); try { dot.setPointerCapture(e.pointerId); } catch (x) {}
		try { dot.focus({ preventScroll: true }); } catch (x) {}                                       // so the arrow keys work straight after a click
		showLoupe(it, i, e.pointerType === 'touch');
		var head = document.querySelector('.top'), roof = (head ? head.getBoundingClientRect().bottom : 0) + 14, floor = window.innerHeight - 14;
		function mv(ev) {
			box = stage.el.getBoundingClientRect();
			var cy = Math.max(roof, Math.min(floor, ev.clientY - offY));        // the dot stays where it can be seen
			moveCorner(it, i, (ev.clientX - offX - box.left) / k, (cy - box.top) / k);
			later(it); showLoupe(it, i, ev.pointerType === 'touch');
		}
		function up() {
			dot.classList.remove('on'); dot.removeEventListener('pointermove', mv); dot.removeEventListener('pointerup', up); dot.removeEventListener('pointercancel', up);
			hideLoupe(); afterMove(it);
		}
		dot.addEventListener('pointermove', mv); dot.addEventListener('pointerup', up); dot.addEventListener('pointercancel', up);
	}
	function keyMove(e, it, i) {
		var dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
		if (!dx && !dy) return;
		e.preventDefault();
		if (S.busy) return;
		S.pending = null; endUndo();
		var step = (e.shiftKey ? 10 : 1) / stage.k;                  // one screen pixel, or ten with Shift
		moveCorner(it, i, it.corners[i].x + dx * step, it.corners[i].y + dy * step);
		placeDots(it); drawResult(it); showLoupe(it, i, false);
		var hl = document.getElementById('hint'); if (hl) hl.innerHTML = hintHTML(it);        // the line under the photo follows at once (the frame choice ends with the first move)
		clearTimeout(keyMove.t); keyMove.t = setTimeout(function () { hideLoupe(); afterMove(it); }, 900);
	}
	function afterMove(it) {
		var h = document.getElementById('hint'); if (h) h.innerHTML = hintHTML(it);
		var f = app.querySelector('.thumb[aria-current="true"] .flag'); if (f) f.remove();
		var sn = document.getElementById('stripnote'); if (sn) sn.textContent = stripNote();
		sizeNote(it); refreshSave(); setNote('', false);
	}
	/* the magnifying glass: the finger hides the corner, so the corner is shown, four times larger, just above it */
	function showLoupe(it, i, touch) {
		if (!stage || !cur) return;
		var L = stage.loupe, size = 132, zoom = 4, k = stage.k, p = it.corners[i];
		if (!L) {
			L = document.createElement('div'); L.className = 'loupe'; L.setAttribute('aria-hidden', 'true');
			var c = canvasOf(size * 2, size * 2); L.appendChild(c); stage.el.appendChild(L); stage.loupe = L;
		}
		var g = L.firstChild.getContext('2d'), n = sizeOf(cur.src), fk = n.w / it.W, span = size / zoom / k;          // how much of the photo the glass shows
		g.fillStyle = '#1c1c1e'; g.fillRect(0, 0, size * 2, size * 2);
		g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
		try { g.drawImage(cur.src, (p.x - span / 2) * fk, (p.y - span / 2) * fk, span * fk, span * fk, 0, 0, size * 2, size * 2); } catch (e) {}
		var ltb = tablesOf(it); if (ltb) { try { var ld = g.getImageData(0, 0, size * 2, size * 2); SQ.applyTone(ld.data, ltb); g.putImageData(ld, 0, 0); } catch (e2) {} }   // the glass shows the colour as it is set
		// the two sides that meet at this corner, and a small cross on the corner itself
		var a = it.corners[(i + 3) % 4], b = it.corners[(i + 1) % 4], m = size * 2 / span;
		function line(q, w, col) { g.beginPath(); g.moveTo(size, size); g.lineTo(size + (q.x - p.x) * m, size + (q.y - p.y) * m); g.lineWidth = w; g.strokeStyle = col; g.stroke(); }
		line(a, 5, 'rgba(0,0,0,.45)'); line(b, 5, 'rgba(0,0,0,.45)'); line(a, 2, '#fff'); line(b, 2, '#fff');
		g.beginPath(); g.arc(size, size, 9, 0, Math.PI * 2); g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.45)'; g.stroke();
		g.beginPath(); g.arc(size, size, 9, 0, Math.PI * 2); g.lineWidth = 2.5; g.strokeStyle = '#E8402F'; g.stroke();
		var x = p.x * k - size / 2, y = p.y * k - size - (touch ? 46 : 30), box = stage.el.getBoundingClientRect();
		var head = document.querySelector('.top'), roof = (head ? head.getBoundingClientRect().bottom : 0) + 6;
		if (box.top + y < roof) y = Math.max(p.y * k + (touch ? 46 : 30), roof - box.top);              // no room above: show it below the finger, and never under the header
		x = Math.max(8 - box.left, Math.min(window.innerWidth - 8 - size - box.left, x));               // and never off the side of the screen
		L.style.left = x + 'px'; L.style.top = y + 'px'; L.hidden = false;
	}
	function hideLoupe() { if (stage && stage.loupe) stage.loupe.hidden = true; }

	/* ---------- the straightened picture, small, as you go ---------- */
	/* the picture is cut a hair inside the dots, so no thin line of wall is left along an edge */
	function tucked(corners, W, H) { return SQ.tuck(corners, Math.max(1.5, Math.max(W, H) / 650)); }
	function drawResult(it) {
		if (S.flash && !flashKind()) endFlash();
		var c = document.getElementById('res'); if (!c || !cur) return;
		var r = ratioOf(it), box = c.parentNode, bw = box.clientWidth - 28, bh = box.clientHeight - 28, dpr = Math.min(window.devicePixelRatio || 1, 2);
		var w = bw, h = w / r; if (h > bh) { h = bh; w = h * r; }
		var W = Math.max(8, Math.round(w * dpr)), H = Math.max(8, Math.round(h * dpr));
		var q = scaleQ(tucked(it.corners, it.W, it.H), cur.prev.width / it.W), Hm = SQ.homography(q, W, H);
		c.width = W; c.height = H; c.style.width = Math.round(w) + 'px'; c.style.height = Math.round(h) + 'px';
		if (!Hm) return;
		var g = c.getContext('2d'), out = g.createImageData(W, H);
		SQ.warpRows(cur.prevData.data, cur.prev.width, cur.prev.height, Hm, out.data, W, 0, H, 'linear');
		var tb = tablesOf(it); if (tb) SQ.applyTone(out.data, tb);
		g.putImageData(out, 0, 0);
		var s = S.web ? webSize(it) : fullSize(it), dm = document.getElementById('dims');
		if (dm) dm.textContent = T('{1} × {2} pixels', nice(s.width), nice(s.height));
	}
	function whyBad(v) { return /^\s*-?(\d+[.,]?\d*|[.,]\d+)\s*$/.test(String(v)) ? T('Use a number above zero.') : T('Type just a number, like 48, 48.5 or 48 1/2.'); }
	function stretch(it) { var t = typedRatio(it); return t ? Math.abs(Math.log(t / paintRatio(it))) : 0; }      // how far the typed shape is from the shape in the photo
	function sizeNote(it) {
		var box = document.getElementById('sizemsg'); if (!box) return;
		var hEl = app.querySelector('[data-f="h"]'), wEl = app.querySelector('[data-f="w"]'), dEl = app.querySelector('[data-f="d"]');
		var bad = function (el, v) { if (el) el.setAttribute('aria-invalid', String(v).trim() !== '' && !num(v) ? 'true' : 'false'); return String(v).trim() !== '' && !num(v); };
		var b1 = bad(hEl, it.h), b2 = bad(wEl, it.w), b3 = bad(dEl, it.d), html = '';
		if (b1 || b2 || b3) html = '<p class="msg bad" role="alert">' + whyBad(b1 ? it.h : b2 ? it.w : it.d) + '</p>';
		else {
			var t = typedRatio(it);
			if (t) {
				var p = paintRatio(it), off = Math.abs(Math.log(t / p)), flip = Math.abs(Math.log((1 / t) / p)), wf = withFrame(it);
				if (off > 0.2 && flip < 0.12) {
					var fine = window.matchMedia && window.matchMedia('(min-width:981px) and (hover:hover) and (pointer:fine)').matches;   // a mouse: the swap is a word in the sentence; a finger: a full button under it
					var swapWords = fine ? '<button type="button" class="textbtn" data-act="swap">' + T('swap height and width') + '</button>' : T('swap height and width');
					html = '<p class="msg warn">' + ((it.turns || 0) % 2
						? T('The picture has been turned, and the size you typed does not fit it this way round. Turn it until it stands right, or {1}.', swapWords)
						: T('In the photo the painting is {1}, but the size you typed is {2}. Turn the picture, or {3}.', p > 1 ? T('wider than tall') : T('taller than wide'), t > 1 ? T('wider than tall') : T('taller than wide'), swapWords)) + '</p>' +
						(fine ? '' : '<button class="chip swap" data-act="swap">' + T('Swap height and width') + '</button>');
				}
				else if (off > 0.2) html = '<p class="msg warn">' + T('That size is a different shape from the painting in the photo. Check the numbers, and that each dot sits on a corner.') + '</p>';
				else if (off > 0.085) html = '<p class="msg warn">' + T('That size is a little different from the shape in the photo. Check the numbers. The picture comes out in the shape you typed.') + '</p>';
				else if (wf) html = '<p class="msg">' + T('With the frame, the picture is about {1} {3} high and {2} wide. That size is saved inside the file.', tenth(wf.h), tenth(wf.w), it.unit === 'cm' ? T('centimeters') : T('inches')) + '</p>';
				else html = '<p class="msg">' + T('The picture comes out in exactly this shape, and the size is saved inside the file.') + '</p>';
			} else if (num(it.h) || num(it.w)) html = '<p class="msg">' + T('Type both height and width.') + '</p>';
			else if (it.frame && it.frameMode === 'keep') html = '<p class="msg">' + T('Type the size of the painting itself, without the frame. Squared adds the frame.') + '</p>';
			else html = '<p class="msg">' + T('Type the size and the picture comes out in exactly that shape.') + '</p>';
		}
		box.innerHTML = html;
	}
	var OK_MARK = '<svg class="ok" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
	function savedFlash(kind, one) {                                            // the Save button itself says it is saved, for a moment: where the finger and the eyes are
		var it = S.items[S.cur]; S.flash = kind || 'save'; S.flashOne = !!one; S.flashId = it ? it.id : null; refreshSave(); say(T('Saved'));
		clearTimeout(savedFlash.t); savedFlash.t = setTimeout(endFlash, 2500);
	}
	function flashKind() {                                                      // changed since, or another photo: it no longer says Saved
		if (!S.flash) return null; var it = S.items[S.cur];
		return (S.flash === 'saveall' ? S.items.length > 1 && S.items.every(function (x) { return x.saved; }) : !!(it && it.id === S.flashId && it.saved)) ? S.flash : null;
	}
	function endFlash() { if (!S.flash) return; S.flash = null; S.flashOne = false; clearTimeout(savedFlash.t); refreshSave(); }
	function setNote(text, bad) {
		S.note = text; S.noteBad = !!bad;
		if (text) say(text);
		var m = document.getElementById('savemsg'); if (!m) return;
		m.textContent = text || restNote(); m.className = 'msg' + (bad ? ' bad' : '');
	}
	function say(text) { var el = document.getElementById('say'); if (el) el.textContent = text; }       // read out by screen readers
	function refreshSave() {
		var box = document.getElementById('save'); if (!box) return;
		var it = S.items[S.cur], ready = it && it.state === 'ready' && cur && cur.id === it.id, key = focusKey(box);
		box.innerHTML = saveButtons(S.items.length, ready);
		if (key) { var el = box.querySelector(key) || box.querySelector('button'); if (el && !el.disabled) try { el.focus({ preventScroll: true }); } catch (e) {} }
		app.classList.toggle('busy', !!S.busy);
		var ov = app.querySelector('[data-act="over"]'); if (ov) ov.disabled = !(ready && changed(it));          // nothing changed yet: nothing to undo
	}

	/* ---------- making the real picture ---------- */
	function toBlob(c, q) { return new Promise(function (ok) { c.toBlob(function (b) { ok(b); }, 'image/jpeg', q); }); }
	function bytes(blob) {
		if (blob.arrayBuffer) return blob.arrayBuffer().then(function (b) { return new Uint8Array(b); });
		return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(new Uint8Array(r.result)); }; r.onerror = no; r.readAsArrayBuffer(blob); });
	}
	function makePicture(it, web, progress) {
		var own = !(cur && cur.id === it.id);
		var corners = tucked(it.corners, it.W, it.H), size = fullSize(it), ws = webSize(it), tbl = tablesOf(it), wfr = withFrame(it), meta = wfr ? { h: Math.round(wfr.h * 100) / 100, w: Math.round(wfr.w * 100) / 100, d: num(it.d), unit: it.unit, painting: { h: num(it.h), w: num(it.w) } } : { h: num(it.h), w: num(it.w), d: num(it.d), unit: it.unit };   // as they are now, whatever is tapped while the picture is made
		return (own ? decode(it.file) : Promise.resolve(cur.src)).then(function (src) {
			var n = sizeOf(src), c = canvasOf(it.W, it.H), g = c.getContext('2d', { willReadFrequently: true });
			g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, n.w, n.h, 0, 0, it.W, it.H);
			if (own) release(src);
			var data = g.getImageData(0, 0, it.W, it.H); c.width = c.height = 1;
			var W = size.width, H = size.height, Hm = SQ.homography(corners, W, H);
			if (!Hm) throw new Error('shape');
			var oc = canvasOf(W, H), og = oc.getContext('2d'), out = og.createImageData(W, H), y = 0, step = Math.max(8, Math.round(400000 / W));
			function rows() {
				var t0 = Date.now();
				while (y < H && Date.now() - t0 < 40) { var y1 = Math.min(H, y + step); SQ.warpRows(data.data, it.W, it.H, Hm, out.data, W, y, y1, 'cubic'); if (tbl) SQ.applyTone(out.data, tbl, y * W * 4, y1 * W * 4); y = y1; }
				if (progress) progress(y / H);
				if (y < H) return tick().then(rows);
			}
			return Promise.resolve(rows()).then(function () {
				data = null; og.putImageData(out, 0, 0); out = null;
				var fc = oc;
				if (web) fc = scaled(oc, W, H, ws.width, ws.height);
				return toBlob(fc, web ? 0.88 : 0.95).then(function (blob) {
					if (!blob) throw new Error('blob');
					return bytes(blob).then(function (u8) {
						var done = SQ.stampJpeg(u8, meta.h && meta.w ? meta : null, fc.width);
						var name = SQ.fileName(it.name, web ? T('squared web') : T('squared'));
						oc.width = oc.height = 1;
						return { name: name, data: done };
					});
				});
			});
		});
	}
	function download(u8, name, type) {
		var url = URL.createObjectURL(new Blob([u8], { type: type })), a = document.createElement('a');
		a.href = url; a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click();
		setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 4000);
	}
	// unfunded.ai counts openings and saved pictures: the app asks for one empty address, and nothing about you or the photo is in it. A copy anywhere else counts nothing.
	function count(w) { try { if (!DEMO && self === top && /(^|\.)unfunded\.ai$/.test(location.hostname)) new Image().src = '/' + w; } catch (e) {} }
	function hand(files) {
		// iPhone and iPad: the share sheet has "Save Image", which puts the picture in Photos. It has to open from a tap.
		var list = files.map(function (f) { return new File([f.data], f.name, { type: 'image/jpeg' }); });
		return navigator.share({ files: list }).then(function () { return 'shared'; }, function (e) { return e && e.name === 'AbortError' ? 'cancel' : 'failed'; });
	}
	function canHand(files) {
		if (!IOS || !navigator.canShare || !window.File) return false;
		try { return navigator.canShare({ files: [new File([files[0].data], files[0].name, { type: 'image/jpeg' })] }); } catch (e) { return false; }
	}
	function deliver(files) {
		count('count/squared-picture');
		if (window.SQUARED_SAVE) {                                      // another way to save, where a plain download is not allowed
			return window.SQUARED_SAVE(files.length === 1 ? files : [{ name: T('Squared pictures') + '.zip', data: SQ.zip(uniqueNames(files)), type: 'application/zip' }]).then(function () {
				setNote(files.length === 1 ? T('Saved “{1}”.', files[0].name) : T('Saved {1} pictures in one zip file.', files.length), false); savedFlash(files.length > 1 ? 'saveall' : 'save');
			}, function (e) { setNote(e && e.squaredText ? e.squaredText : T('The picture was not saved. Try again.'), true); });
		}
		if (canHand(files)) { S.pending = files; refreshSave(); setNote(files.length > 1 ? T('The pictures are ready.') : T('The picture is ready.'), false); return; }
		if (files.length === 1) { download(files[0].data, files[0].name, 'image/jpeg'); setNote(T('Saved “{1}”. Look in your Downloads.', files[0].name), false); savedFlash('save'); }
		else { download(SQ.zip(uniqueNames(files)), T('Squared pictures') + '.zip', 'application/zip'); setNote(T('Saved {1} pictures in one zip file. Look in your Downloads.', files.length), false); savedFlash('saveall'); }
	}
	function uniqueNames(files) {
		var seen = {};
		return files.map(function (f) {
			var n = f.name, k = n.toLowerCase(), i = 2;
			while (seen[k]) { n = f.name.replace(/\.jpg$/, ' ' + i + '.jpg'); k = n.toLowerCase(); i++; }
			seen[k] = 1; return { name: n, data: f.data };
		});
	}
	function save(all) {
		if (S.busy) return;
		var list = all ? S.items.filter(function (x) { return x.state === 'ready'; }) : [S.items[S.cur]];
		if (!list.length || !list[0]) return;
		if (Date.now() - S.lastDone < 1200) return;                                          // a second press right after a save is a slip of the finger
		function show(x) { if (S.items[S.cur] !== x) open(S.items.indexOf(x), true); }       // open the photo that needs attention
		var lost = list.filter(function (x) { return !x.found && !x.touched; });
		if (lost.length) { show(lost[0]); setNote(T('Squared could not find the corners in this photo. Drag the four dots onto the corners of the painting first.'), true); return; }
		var bad = list.filter(function (x) { return (String(x.h).trim() && !num(x.h)) || (String(x.w).trim() && !num(x.w)) || (String(x.d).trim() && !num(x.d)); });
		if (bad.length) { show(bad[0]); setNote(T('Fix the size of this photo first.'), true); return; }
		var odd = list.filter(function (x) { return stretch(x) > 0.2; }), key = odd.map(function (x) { return x.id + ':' + x.h + 'x' + x.w + ':' + x.corners.map(function (c) { return Math.round(c.x) + ',' + Math.round(c.y); }).join(' '); }).join('|');
		if (odd.length && S.okStretch !== key) {
			S.okStretch = key; show(odd[0]);
			setNote(T('The size you typed does not match the painting in the photo, so the picture would come out stretched. Check the size, or press Save again to save it as it is.'), true); return;
		}
		S.busy = true; S.pending = null; endUndo(); refreshSave();
		var files = [], i = 0;
		function next() {
			if (i >= list.length) return;
			var it = list[i], label = list.length > 1 ? T('Picture {1} of {2}', i + 1, list.length) + ' · ' : '';
			return makePicture(it, S.web, function (p) { setNote(label + T('Making the picture… {1}%', Math.round(p * 100)), false); }).then(function (f) { files.push(f); it.saved = true; i++; return tick().then(next); });
		}
		Promise.resolve(next()).then(function () { S.busy = false; S.lastDone = Date.now(); S.okStretch = ''; refreshSave(); deliver(files); }, function () {
			S.busy = false; refreshSave(); setNote(T('That picture could not be made. This device may be short of memory. Close other apps and try again.'), true);
		});
	}

	/* ---------- help ---------- */
	/* The answers are in squared-help.js. Search looks at the question, at other words people use for it, and at the answer. Accents and endings do not matter. */
	var SKIP = ' a an and are at be but by can cannot could do does for from get got has have how i if in is it its me my no not of on or so that the them this to was what when which why will with you your one as use using please help want need el la los las un una unos unas de del en y o que como mi mis tu es son se no si por para con al lo me esta este esto cuando mas ayuda quiero necesito favor ';
	function plain(s) { return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').replace(/colour/g, 'color').replace(/\bgray\b/g, 'grey').replace(/[^a-z0-9ñ]+/g, ' ').trim(); }
	function helpText(h) { return [h.a || ''].concat(h.s || [], h.z || '').join(' '); }
	function near(word, q) {                                         // 1 the same word, less for the beginning of a word or another ending of it
		if (word === q) return 1;
		if (q.length > 1 && word.indexOf(q) === 0) return word.length - q.length < 3 ? 0.85 : 0.6;
		if (q.length < 6 || word.length < 5) return 0;
		var n = q.length - 3; return n >= 4 && word.slice(0, n) === q.slice(0, n) && Math.abs(word.length - q.length) <= 4 ? 0.6 : 0;
	}
	function best(words, q) { return words.reduce(function (m, w) { return Math.max(m, near(w, q)); }, 0); }
	function searchHelp(text) {
		var all = window.SQUARED_HELP[LANG], full = plain(text).split(' ').filter(Boolean), qs = full.filter(function (w) { return SKIP.indexOf(' ' + w + ' ') < 0; });
		if (!qs.length) qs = full.filter(function (w) { return w.length > 2; });
		if (!String(text).trim()) return null;
		var rows = all.map(function (h, i) { return { h: h, i: i, score: 0, q: plain(h.q).split(' '), k: plain(h.k).split(' '), a: plain(helpText(h)).split(' ') }; });
		qs.forEach(function (q) {
			var got = rows.map(function (r) { return 4 * best(r.q, q) + 3 * best(r.k, q) + best(r.a, q); }), n = got.filter(function (s) { return s > 1; }).length || got.filter(Boolean).length;
			if (n) got.forEach(function (s, i) { rows[i].score += s * (0.35 + 1 / Math.sqrt(n)); });       // a word that many answers share, like photo, says less than a rare one
		});
		var top = rows.reduce(function (m, r) { return Math.max(m, r.score); }, 0);
		return top ? rows.filter(function (r) { return r.score >= top * 0.45; }).sort(function (x, y) { return y.score - x.score || x.i - y.i; }).slice(0, 8).map(function (r) { return r.h; }) : [];
	}
	function answerHTML(h, open) {
		return '<details name="sq-help"' + (open ? ' open' : '') + ' data-id="' + h.id + '"><summary>' + esc(h.q) + '</summary><div class="ans">' + (h.a ? '<p>' + esc(h.a) + '</p>' : '') +
			(h.s ? '<ol>' + h.s.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>' : '') + (h.z ? '<p>' + esc(h.z) + '</p>' : '') + '</div></details>';
	}
	function helpList(text) {
		var all = window.SQUARED_HELP[LANG], hits = searchHelp(text || ''), en = window.SQUARED_HELP.en;
		var foot = '<p class="help-foot"><a class="textbtn" href="https://unfunded.ai/' + (LANG === 'es' ? 'es/' : '') + 'contact/" target="_blank" rel="noopener">' + T('Still stuck? Write to us') + '</a>' + '</p>';
		if (!hits) return ['how', 'fix'].map(function (g) {
			return '<section><h3>' + (g === 'how' ? T('How to') : T('When something goes wrong')) + '</h3><div class="qa">' + all.filter(function (h, i) { return en[i].g === g; }).map(function (h) { return answerHTML(h); }).join('') + '</div></section>';
		}).join('') + foot;
		if (!hits.length) return '<p class="none">' + esc(T('Nothing found for “{1}”. Try one simple word, like corner, color or save.', text.trim())) + '</p>' + foot;
		return '<div class="qa">' + hits.map(function (h, i) { return answerHTML(h, i === 0); }).join('') + '</div>' + foot;    // the best answer is open already
	}
	function openHelp() {
		var last = document.activeElement;
		sheet.innerHTML = '<div class="sheet-top"><div class="sheet-head"><h2 id="sheet-title">' + T('Help') + '</h2><button class="chip" data-act="close">' + T('Done') + '</button></div>' +
			'<div class="find"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="M12.7 12.7L17 17"/></svg><input type="search" id="find" placeholder="' + T('Search help') + '" aria-label="' + T('Search help') + '" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"><button type="button" class="find-x" data-act="findclear" aria-label="' + T('Clear') + '" hidden><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8"/></svg></button></div></div>' +
			credit() + '<div id="answers">' + helpList('') + '</div>';
		sheet.scrollTop = 0; sheetWrap.hidden = false; sheetWrap._last = last; behind(true);
		var b = TOUCH ? sheet.querySelector('[data-act="close"]') : document.getElementById('find'); if (b) try { b.focus({ preventScroll: true }); } catch (e) {}   // a computer can type at once; a phone's keyboard stays down until it is wanted
	}
	var findT = 0;
	function findNow() {
		var f = document.getElementById('find'); if (!f) return;
		document.getElementById('answers').innerHTML = helpList(f.value); sheet.scrollTop = 0;
		sheet.querySelector('.find-x').hidden = !f.value;
		clearTimeout(findT); findT = setTimeout(function () {
			if (!f.value.trim() || sheetWrap.hidden) return;
			var n = sheet.querySelectorAll('#answers details').length; say(n === 1 ? T('1 answer') : n ? T('{1} answers', n) : document.querySelector('#answers .none').textContent);
		}, 600);
	}
	sheet.addEventListener('input', function (e) { if (e.target.id === 'find') findNow(); });
	sheet.addEventListener('keydown', function (e) { if (e.target.id === 'find' && e.key === 'Enter') { e.preventDefault(); clearTimeout(findT); var s1 = sheet.querySelector('#answers summary'); if (s1) s1.focus(); else e.target.blur(); } });
	function behind(on) { var h = document.querySelector('.top'); if (h) h.inert = on; app.inert = on; }   // what lies behind an open sheet cannot be reached
	function closeSheet() { sheetWrap.hidden = true; behind(false); if (sheetWrap._last && sheetWrap._last.focus) sheetWrap._last.focus(); }
	sheet.addEventListener('toggle', function (e) {                    // one answer open at a time, also in browsers that do not do it by themselves
		if (e.target.tagName === 'DETAILS' && e.target.open) Array.prototype.forEach.call(sheet.querySelectorAll('details[open]'), function (d) { if (d !== e.target) d.open = false; });
	}, true);
	/* a short notice, shown where the other messages are (under the buttons on the first screen, under Save while working), never on top of anything */
	function toast(text) { S.note = text; S.noteBad = true; if (S.items.length) setNote(text, true); else render(); }
	function undoNow() {
		if (!S.undo || S.busy) return;
		var u = S.undo; S.undo = null; clearTimeout(undoT);
		if (u.was) {                                                  // the photo gets its changes again
			Object.keys(u.was).forEach(function (k) { u.item[k] = u.was[k]; });
			S.pending = null; S.note = ''; S.noteBad = false; render(); say(T('Your changes are back.')); return;
		}
		S.items = u.items; if (cur) { release(cur.src); cur = null; } open(Math.min(u.cur, S.items.length - 1));
		var th = app.querySelector('.thumb[aria-current="true"]'); if (th) try { th.focus({ preventScroll: true }); } catch (e) {}
		say(T('The photos are back.'));
	}

	/* Undo all changes: this photo goes back to how it was when it was added. The corners as Squared found them, no color, not turned, no size typed.
	   One stays on the same screen, with the same photo. Bring them back takes that back. */
	function changed(it) {
		return !!(it && it.first && (it.touched || it.turns || toned(it) || it.h || it.w || it.d || it.frameMode !== it.first.frameMode));
	}
	function startOver(it) {
		if (!changed(it)) return;
		endUndo();
		var was = { corners: copyQ(it.corners), frame: copyF(it.frame), frameMode: it.frameMode, touched: it.touched, turns: it.turns, tone: it.tone, lastG: it.lastG, h: it.h, w: it.w, d: it.d };
		it.corners = copyQ(it.first.corners); it.frame = copyF(it.first.frame); it.frameMode = it.first.frameMode; it.touched = false; it.turns = 0; it.tone = null; it.lastG = null; it.h = it.w = it.d = ''; it.saved = false;
		S.undo = { was: was, item: it, n: 0 }; S.pending = null; S.note = ''; S.noteBad = false; S.okStretch = ''; S.pickTint = false; S.pickMsg = ''; S.pickWhy = '';
		render(); offerUndo();
	}
	/* the logo: back to the first screen, with nothing open. Undo brings the photos back, and stays longer than usual. */
	function toFirst() {
		endOver();
		if (!S.undo) S.undo = { items: S.items.slice(), cur: S.cur, n: 0 };
		S.undo.n = S.undo.items.length;
		S.items = []; if (cur) { release(cur.src); cur = null; }
		S.cur = -1; S.note = ''; S.noteBad = false; S.pending = null; S.pickTint = false; S.pickMsg = ''; S.pickWhy = ''; render(); window.scrollTo(0, 0);
		offerUndo(20000);
	}

	/* ---------- taps ---------- */
	function example() {
		fetch('example.jpg').then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (b) {
			addFiles([new File([b], T('example') + '.jpg', { type: 'image/jpeg' })], true);
		}).catch(function () { toast(T('The example could not be opened.')); });
	}
	document.addEventListener('click', function (e) {
		var t = e.target.closest('[data-act],[data-open],[data-web]'); if (!t || t.disabled) return;
		var it = S.items[S.cur], act = t.dataset.act;
		if (act !== 'save' && act !== 'saveall') S.lastDone = 0;        // only a second press of Save itself counts as a slip
		if (S.pickTint && act !== 'lang' && act !== 'tint' && act !== 'tintcancel' && act !== 'help' && !S.busy) { S.pickTint = false; S.pickMsg = ''; S.pickWhy = ''; if (it && cur && cur.id === it.id) toneChanged(it); }   // any other button ends the picking of a white or grey spot
		if (S.busy && (t.dataset.open != null || t.dataset.web != null || /^(add|example|home|over|turn|swap|remove|undo|frame|tint|tintpick|tintcancel)$/.test(act || ''))) return;   // while a picture is being made, nothing may change under it
		if (t.dataset.open != null) { open(+t.dataset.open); return; }
		if (t.dataset.web != null) { S.web = t.dataset.web === '1'; keep('web', S.web); S.pending = null; Array.prototype.forEach.call(app.querySelectorAll('[data-web]'), function (b) { b.setAttribute('aria-pressed', String((b.dataset.web === '1') === S.web)); }); var sl = document.getElementById('sizeline'); if (sl) sl.textContent = sizeLine(); if (it) drawResult(it); refreshSave(); setNote('', false); return; }
		switch (t.dataset.act) {
			case 'tint': if (it && cur && cur.id === it.id) {           // on, off, on. The first time the wall is taken as white; when the wall cannot be read, Squared asks for something white
				endUndo();
				if (S.pickTint) { S.pickTint = false; S.pickMsg = ''; S.pickWhy = ''; toneChanged(it); say(T('No spot was picked.')); }
				else if (colorOn(it)) { it.tone.g = null; toneChanged(it); say(T('True color is off. The color is as it was.')); }
				else {
					var wl = it.lastG ? { gains: it.lastG } : readWall(it);
					if (wl.gains) { if (!it.tone) it.tone = { g: null, light: 0 }; it.tone.g = it.lastG = wl.gains; toneChanged(it); say(T('True color is on. The tint is out of the picture. Press again to go back.')); }
					else startPick(it, wl.why);
				}
			} break;
			case 'tintpick': if (it && cur && cur.id === it.id) { endUndo(); startPick(it, ''); var tp = app.querySelector('[data-act="tint"]'); if (tp) tp.focus({ preventScroll: true }); } break;
			case 'tintcancel': if (it) { S.pickTint = false; S.pickMsg = ''; S.pickWhy = ''; toneChanged(it); say(T('No spot was picked.')); var tc = app.querySelector('[data-act="tint"]'); if (tc) tc.focus({ preventScroll: true }); toPicture(); } break;
			case 'add': pick.value = ''; pick.click(); break;
			case 'example': example(); break;
			case 'help': openHelp(); break;
			case 'findclear': var fd = document.getElementById('find'); fd.value = ''; findNow(); fd.focus(); break;
			case 'lang':
				if (S.busy || t.dataset.lang === LANG) break;
				keep('lang', t.dataset.lang); setLang(kept.lang); S.pickMsg = ''; S.note = ''; S.noteBad = false; S.pending = null; render();   // photos, sizes, colors and an open Undo stay
				break;
			case 'close': closeSheet(); break;
			case 'save': save(false); break;
			case 'saveall': save(true); break;
			case 'hand':
				if (S.pending) hand(S.pending).then(function (r) {
					if (r === 'shared') { var many = S.pending.length > 1; S.pending = null; setNote('', false); savedFlash(many ? 'saveall' : 'save', true); }
					else if (r === 'failed') { var f = S.pending; S.pending = null; refreshSave(); if (f.length === 1) download(f[0].data, f[0].name, 'image/jpeg'); else download(SQ.zip(uniqueNames(f)), T('Squared pictures') + '.zip', 'application/zip'); setNote(IOS ? T('Saved. Look in the Files app, under Downloads.') : T('Saved. Look in your Downloads.'), false); }
				});
				break;
			case 'over': if (it && cur && cur.id === it.id && changed(it)) { startOver(it); if (e.detail === 0) { var ub = app.querySelector('[data-act="undo"]'); if (ub) ub.focus({ preventScroll: true }); } } break;      // pressed with the keyboard: the keyboard goes to Undo
			case 'frame':                                                   // frame in or frame out, for this photo and every other framed photo not yet touched
				if (it && it.frame) {
					S.frame = it.frameMode === 'keep' ? 'cut' : 'keep'; S.pending = null; S.note = ''; endUndo();
					S.items.forEach(function (x) { if (x.frame && !x.touched) { x.frameMode = S.frame; x.corners = x.frame[S.frame === 'keep' ? 'outer' : 'inner']; x.saved = false; } });
					render();
					say(hintFor(it));
				}
				break;
			case 'turn': if (it && it.corners) { endOver(); it.corners = SQ.turn(it.corners); if (it.frame) { it.frame.outer = SQ.turn(it.frame.outer); it.frame.inner = SQ.turn(it.frame.inner); } it.turns = ((it.turns || 0) + 1) % 4; it.saved = false; S.pending = null; S.note = ''; render(); } break;   // the picture turns; the painting's size stays as typed
			case 'swap':
				if (it) {
					endOver(); var y = it.h; it.h = it.w; it.w = y; S.pending = null; render();
					if (e.detail === 0) { var hf = app.querySelector('[data-f="h"]'); if (hf) hf.focus(); }   // pressed with the keyboard: the keyboard goes to Height
				}
				break;
			case 'remove':
				if (it) {
					endOver();
					if (!S.undo) S.undo = { items: S.items.slice(), cur: S.cur, n: 0 };  // Undo brings back everything removed since the offer appeared
					S.items.splice(S.cur, 1); if (cur) { release(cur.src); cur = null; }
					S.undo.n = S.undo.items.length - S.items.length;
					open(Math.min(S.cur, S.items.length - 1)); offerUndo();
				}
				break;
			case 'home': if (S.items.length) toFirst(); else window.scrollTo(0, 0); break;      // the logo goes to the first screen
			case 'undo': undoNow(); break;
		}
	});
	sheetWrap.addEventListener('click', function (e) { if (e.target === sheetWrap) closeSheet(); });
	document.addEventListener('keydown', function (e) {
		if (e.key === 'Escape' && !sheetWrap.hidden) { closeSheet(); return; }
		if (e.key === 'Escape' && S.pickTint) { var pit = S.items[S.cur]; S.pickTint = false; S.pickMsg = ''; S.pickWhy = ''; if (pit) toneChanged(pit); say(T('No spot was picked.')); toPicture(); return; }   // Escape ends the picking of a white or grey spot
		if (e.key === 'Tab' && !sheetWrap.hidden) {                       // Tab goes round inside an open sheet
			var f = Array.prototype.filter.call(sheet.querySelectorAll('button,summary,[href],input,select'), function (x) { return !x.hidden; }), first = f[0], last = f[f.length - 1];
			if (!sheet.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
			else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
			else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
			return;
		}
		var tag = (e.target && e.target.tagName) || '';
		if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z') && S.undo && tag !== 'INPUT' && tag !== 'TEXTAREA') { e.preventDefault(); undoNow(); }   // Undo, the usual way
	});
	pick.addEventListener('change', function () { addFiles(pick.files); });
	app.addEventListener('focusin', function (e) {
		if (!(e.target.classList && e.target.classList.contains('field') && e.target.tagName === 'INPUT')) return;
		app.classList.add('typing');
		if (window.innerWidth <= 980) {                                  // one column: bring the size boxes up under the header, so nothing is left half hidden behind it
			var blk = e.target.closest('.fields');
			if (blk) setTimeout(function () { try { blk.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (x) {} }, 80);
		}
	});
	/* the page gets its usual shape back only when the finger is up again: otherwise a button would move away under the very tap that left the size box */
	var down = false;
	function typed() { setTimeout(function () { var a = document.activeElement; if (!down && !(a && a.classList && a.classList.contains('field') && a.tagName === 'INPUT')) app.classList.remove('typing'); }, 60); }
	document.addEventListener('pointerdown', function () { down = true; }, true);
	['pointerup', 'pointercancel'].forEach(function (n) { document.addEventListener(n, function () { down = false; typed(); }, true); });
	app.addEventListener('focusout', typed);
	var toneRaf = 0;
	app.addEventListener('input', function (e) {
		var f = e.target.dataset && e.target.dataset.f, it = S.items[S.cur]; if (!f || !it) return;
		if (f === 'light') {                                        // darker or lighter: the photo and the picture follow the slider
			if (S.busy) return;
			if (!it.tone) it.tone = { g: null, light: 0 };
			endOver();
			if (down && Math.abs(+e.target.value) < 10) e.target.value = 0;      // near the middle a finger or a mouse catches the middle: the light as it was
			it.tone.light = Math.max(-1, Math.min(1, (+e.target.value || 0) / 100)); S.pickTint = false;
			if (!toneRaf) toneRaf = requestAnimationFrame(function () { toneRaf = 0; var now = S.items[S.cur]; if (now) toneChanged(now, true); });
			return;
		}
		endOver(); it[f] = e.target.value; it.saved = false; S.pending = null; S.lastDone = 0;
		if (f === 'unit') {
			S.unit = it.unit; keep('unit', S.unit);
			['h', 'w', 'd'].forEach(function (k) { var el = app.querySelector('[data-f="' + k + '"]'); if (el) { if (it.unit === 'cm') el.setAttribute('inputmode', 'decimal'); else el.removeAttribute('inputmode'); } });
		}
		if (cur && cur.id === it.id) drawResult(it);
		sizeNote(it); refreshSave(); setNote('', false);
	});
	// photographs dropped anywhere on the page (computers)
	var over = 0;
	document.addEventListener('dragenter', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { over++; document.body.classList.add('over'); } });
	document.addEventListener('dragleave', function () { over = Math.max(0, over - 1); if (!over) document.body.classList.remove('over'); });
	document.addEventListener('dragover', function (e) { e.preventDefault(); });
	document.addEventListener('drop', function (e) { e.preventDefault(); over = 0; document.body.classList.remove('over'); if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files); });
	var rs = 0;
	window.addEventListener('resize', function () { clearTimeout(rs); rs = setTimeout(function () { var it = S.items[S.cur]; if (it && S.one !== narrow()) { render(); return; }     // a tablet was turned: the color buttons change places
			if (it && cur && cur.id === it.id && it.state === 'ready') { var key = focusKey(app); buildStage(it); drawResult(it); sizeNote(it); refocus(key, app); } }, 150); });

	try {
		if (!window.SQUARED_SAVE && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !DEMO) {
			window.addEventListener('load', function () { try { navigator.serviceWorker.register('sw.js').catch(function () {}); } catch (e) {} });
		}
	} catch (e) {}
	setLang(LANG);
	count('opened/squared');
	window.SquaredApp = { search: searchHelp, state: S, addFiles: addFiles, example: example };
	render();
})();
