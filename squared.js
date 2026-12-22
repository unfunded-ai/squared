/* Squared · unfunded.ai/squared/ (21 Dec 2026). The engine.
 * Finds the four corners of a painting in a photograph, pulls them into a true rectangle and writes the picture.
 * Everything runs in the browser on the person's own device. Nothing is sent anywhere. No outside code, no AI service.
 *
 * Coordinates: every point is in "continuous" picture units, where the pixel in column i, row j covers the square
 * [i, i+1) x [j, j+1). A corner found on a small copy of the photo is scaled to the full photo by plain multiplication.
 * Corner order everywhere: top left, top right, bottom right, bottom left.
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.Squared = factory();
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';
	var SQ = {};

	/* ---------- picture planes ---------- */
	function box3(a, t, w, h) {
		var x, y, i;
		for (y = 0; y < h; y++) {
			i = y * w;
			t[i] = (a[i] * 2 + a[i + 1]) / 3;
			for (x = 1; x < w - 1; x++) t[i + x] = (a[i + x - 1] + a[i + x] + a[i + x + 1]) / 3;
			t[i + w - 1] = (a[i + w - 2] + a[i + w - 1] * 2) / 3;
		}
		for (x = 0; x < w; x++) {
			a[x] = (t[x] * 2 + t[x + w]) / 3;
			for (y = 1; y < h - 1; y++) { i = y * w + x; a[i] = (t[i - w] + t[i] + t[i + w]) / 3; }
			i = (h - 1) * w + x; a[i] = (t[i - w] + t[i] * 2) / 3;
		}
	}
	/* red, green and blue as three soft-focus planes (two passes of a 3 x 3 blur by default) */
	function planes(img, passes) {
		var w = img.width, h = img.height, n = w * h, d = img.data, i, j, p;
		var r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n), t = new Float32Array(n);
		for (i = 0, j = 0; i < n; i++, j += 4) { r[i] = d[j]; g[i] = d[j + 1]; b[i] = d[j + 2]; }
		if (passes == null) passes = 2;
		if (w > 2 && h > 2) for (p = 0; p < passes; p++) { box3(r, t, w, h); box3(g, t, w, h); box3(b, t, w, h); }
		return { w: w, h: h, r: r, g: g, b: b };
	}
	/* brightness one pixel further along (nx, ny) minus brightness one pixel back: above zero when the far side is the brighter one */
	function brighter(pl, x, y, nx, ny) {
		var w = pl.w, h = pl.h, ax = Math.round(x + nx - 0.5), ay = Math.round(y + ny - 0.5), bx = Math.round(x - nx - 0.5), by = Math.round(y - ny - 0.5);
		if (ax < 0 || ay < 0 || bx < 0 || by < 0 || ax >= w || bx >= w || ay >= h || by >= h) return 0;
		var i = ay * w + ax, j = by * w + bx;
		return pl.r[i] + pl.g[i] + pl.b[i] - pl.r[j] - pl.g[j] - pl.b[j];
	}
	/* the picture one step further along (nx, ny) minus the picture one step back, for red, green and blue. False when off the photo. */
	var D3 = [0, 0, 0];
	function diff3(pl, x, y, nx, ny) {
		var w = pl.w, h = pl.h, r = pl.r, g = pl.g, b = pl.b;
		var ax = x + nx - 0.5, ay = y + ny - 0.5, bx = x - nx - 0.5, by = y - ny - 0.5;
		if (ax < 0 || ay < 0 || bx < 0 || by < 0 || ax > w - 1.001 || bx > w - 1.001 || ay > h - 1.001 || by > h - 1.001) return false;
		var x0 = ax | 0, y0 = ay | 0, fx = ax - x0, fy = ay - y0, i = y0 * w + x0;
		var w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
		var r1 = r[i] * w00 + r[i + 1] * w10 + r[i + w] * w01 + r[i + w + 1] * w11;
		var g1 = g[i] * w00 + g[i + 1] * w10 + g[i + w] * w01 + g[i + w + 1] * w11;
		var b1 = b[i] * w00 + b[i + 1] * w10 + b[i + w] * w01 + b[i + w + 1] * w11;
		x0 = bx | 0; y0 = by | 0; fx = bx - x0; fy = by - y0; i = y0 * w + x0;
		w00 = (1 - fx) * (1 - fy); w10 = fx * (1 - fy); w01 = (1 - fx) * fy; w11 = fx * fy;
		D3[0] = r1 - (r[i] * w00 + r[i + 1] * w10 + r[i + w] * w01 + r[i + w + 1] * w11);
		D3[1] = g1 - (g[i] * w00 + g[i + 1] * w10 + g[i + w] * w01 + g[i + w + 1] * w11);
		D3[2] = b1 - (b[i] * w00 + b[i + 1] * w10 + b[i + w] * w01 + b[i + w + 1] * w11);
		return true;
	}
	/* How different the picture is on the two sides of the point (x, y), looking along the direction (nx, ny).
	   On a rough wall (stucco, brick; pl.T is set) the same is asked of a short stretch along the edge: the grain of the wall points
	   every which way and cancels out, while a real edge adds up. */
	function across(pl, x, y, nx, ny, d) {
		if (d) { nx *= d; ny *= d; }
		if (!diff3(pl, x, y, nx, ny)) return -1;
		if (!pl.T) return Math.abs(D3[0]) + Math.abs(D3[1]) + Math.abs(D3[2]);
		var sr = D3[0], sg = D3[1], sb = D3[2], cnt = 1, k, len = Math.sqrt(nx * nx + ny * ny) || 1, tx = -ny / len * 1.5, ty = nx / len * 1.5;
		for (k = 1; k <= pl.T; k++) {
			if (diff3(pl, x + tx * k, y + ty * k, nx, ny)) { sr += D3[0]; sg += D3[1]; sb += D3[2]; cnt++; }
			if (diff3(pl, x - tx * k, y - ty * k, nx, ny)) { sr += D3[0]; sg += D3[1]; sb += D3[2]; cnt++; }
		}
		return (Math.abs(sr) + Math.abs(sg) + Math.abs(sb)) / cnt;
	}

	/* ---------- geometry ---------- */
	function cross(o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }
	function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
	function quadArea(q) {
		var s = 0, i, a, b;
		for (i = 0; i < 4; i++) { a = q[i]; b = q[(i + 1) % 4]; s += a.x * b.y - b.x * a.y; }
		return Math.abs(s) / 2;
	}
	function hullOf(pts) {
		var p = pts.slice().sort(function (a, b) { return a.x - b.x || a.y - b.y; }), n = p.length, k = 0, h = [], i, t;
		if (n < 3) return p;
		for (i = 0; i < n; i++) { while (k >= 2 && cross(h[k - 2], h[k - 1], p[i]) <= 0) k--; h[k++] = p[i]; }
		for (i = n - 2, t = k + 1; i >= 0; i--) { while (k >= t && cross(h[k - 2], h[k - 1], p[i]) <= 0) k--; h[k++] = p[i]; }
		h.length = k - 1;
		return h;
	}
	/* thin a hull to at most max corners, always dropping the corner that changes the shape least */
	function thinHull(h, max) {
		h = h.slice();
		while (h.length > max) {
			var best = -1, ba = Infinity, n = h.length, i, a;
			for (i = 0; i < n; i++) {
				a = Math.abs(cross(h[(i + n - 1) % n], h[i], h[(i + 1) % n]));
				if (a < ba) { ba = a; best = i; }
			}
			h.splice(best, 1);
		}
		return h;
	}
	/* the four hull corners that span the largest four-sided shape */
	function bigQuad(h) {
		var n = h.length, best = null, ba = 0, i, k, j, l, d, dj, dl, bj, bl;
		if (n < 4) return null;
		for (i = 0; i < n; i++) for (k = i + 2; k < n; k++) {
			if (i === 0 && k === n - 1) continue;
			dj = 0; bj = -1; dl = 0; bl = -1;
			for (j = i + 1; j < k; j++) { d = Math.abs(cross(h[i], h[k], h[j])); if (d > dj) { dj = d; bj = j; } }
			for (l = k + 1; l < n + i; l++) { d = Math.abs(cross(h[i], h[k], h[l % n])); if (d > dl) { dl = d; bl = l % n; } }
			if (bj < 0 || bl < 0) continue;
			if (dj + dl > ba) { ba = dj + dl; best = [h[i], h[bj], h[k], h[bl]]; }
		}
		return best;
	}
	/* put four corners in the order top left, top right, bottom right, bottom left */
	function order(q) {
		var cx = 0, cy = 0, i;
		for (i = 0; i < 4; i++) { cx += q[i].x / 4; cy += q[i].y / 4; }
		var s = q.map(function (p) { return { x: p.x, y: p.y, a: Math.atan2(p.y - cy, p.x - cx) }; }).sort(function (a, b) { return a.a - b.a; });
		var first = 0, bs = Infinity;
		for (i = 0; i < 4; i++) if (s[i].x + s[i].y < bs) { bs = s[i].x + s[i].y; first = i; }
		var out = [];
		for (i = 0; i < 4; i++) out.push({ x: s[(first + i) % 4].x, y: s[(first + i) % 4].y });
		return out;
	}
	SQ.order = order;
	function isConvex(q) {
		var sgn = 0, i, c;
		for (i = 0; i < 4; i++) {
			c = cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4]);
			if (Math.abs(c) < 1e-9) return false;
			if (sgn === 0) sgn = c > 0 ? 1 : -1; else if ((c > 0 ? 1 : -1) !== sgn) return false;
		}
		return true;
	}
	SQ.isConvex = isConvex;
	function rectish(q) {
		if (!isConvex(q)) return 0;
		var i, a, b, c, v1x, v1y, v2x, v2y, cs;
		for (i = 0; i < 4; i++) {
			a = q[(i + 3) % 4]; b = q[i]; c = q[(i + 1) % 4];
			v1x = a.x - b.x; v1y = a.y - b.y; v2x = c.x - b.x; v2y = c.y - b.y;
			cs = (v1x * v2x + v1y * v2y) / (Math.sqrt(v1x * v1x + v1y * v1y) * Math.sqrt(v2x * v2x + v2y * v2y) + 1e-9);
			if (Math.abs(cs) > 0.62) return 0.3;                      // a corner sharper than about 52 or wider than 128 degrees
		}
		var t = dist(q[0], q[1]), bt = dist(q[3], q[2]), l = dist(q[0], q[3]), r = dist(q[1], q[2]);
		if (Math.min(t, bt) / Math.max(t, bt) < 0.45 || Math.min(l, r) / Math.max(l, r) < 0.45) return 0.3;
		return 1;
	}

	/* ---------- the edges: slide each side onto the strongest straight edge near it ---------- */
	function lineHit(p1, d1, p2, d2) {
		var den = d1.x * d2.y - d1.y * d2.x;
		if (Math.abs(den) < 1e-9) return null;
		var t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / den;
		return { x: p1.x + d1.x * t, y: p1.y + d1.y * t };
	}
	/* Fit one side. A and B are its two corners, (nx, ny) points away from the middle of the painting, R is how far the real edge may be.
	   outer = true: take the first clear edge coming in from the wall (a soft shadow is passed over, a stronger line further in is paint).
	   outer = false: stay close, take the strongest edge. Returns the fitted line, how much of the side it explains, and its contrast. */
	function fitSide(pl, A, B, nx, ny, R, N, minC, outer) {
		var len = dist(A, B), dx = (B.x - A.x) / len, dy = (B.y - A.y) / len, i, j;
		var px = [], py = [], pw = [], csum = 0;
		for (i = 0; i < N; i++) {
			var t = 0.1 + 0.8 * i / (N - 1), bx0 = A.x + (B.x - A.x) * t, by0 = A.y + (B.y - A.y) * t;
			var vals = [], s, D, mxv = 0, cur = -1;
			for (s = -R; s <= R + 1e-6; s += 0.5) { D = across(pl, bx0 + nx * s, by0 + ny * s, nx, ny); vals.push(D); if (D > mxv) mxv = D; }
			if (mxv < minC) continue;
			if (outer) {
				// every clear edge in reach, and how sharp each one is (a soft shadow on the wall changes slowly, the edge of a canvas at once)
				var th = Math.max(minC, mxv * 0.5), cand = [], best = 0, sh, wide;
				for (j = vals.length - 1; j >= 0; j--) {
					if (vals[j] >= th && (j === vals.length - 1 || vals[j] >= vals[j + 1]) && (j === 0 || vals[j] >= vals[j - 1])) {
						s = -R + j * 0.5; wide = across(pl, bx0 + nx * s, by0 + ny * s, nx, ny, 4);
						sh = wide > 0 ? vals[j] / wide : 1; cand.push([j, sh]); if (sh > best) best = sh;
					}
				}
				for (j = 0; j < cand.length; j++) if (cand[j][1] >= best * 0.6) { cur = cand[j][0]; break; }   // the first sharp one coming in from the wall
			} else {
				var bestSc = -1, sc;
				for (j = 0; j < vals.length; j++) { s = (-R + j * 0.5) / R; sc = vals[j] * (1 - 0.4 * s * s); if (sc > bestSc) { bestSc = sc; cur = j; } }
			}
			if (cur < 0) continue;
			D = vals[cur];
			var bs = -R + cur * 0.5;
			if (cur > 0 && cur < vals.length - 1 && vals[cur - 1] >= 0 && vals[cur + 1] >= 0) {   // a finer position between the half steps
				var den = vals[cur - 1] - 2 * D + vals[cur + 1];
				if (den < -1e-6) bs += 0.25 * (vals[cur - 1] - vals[cur + 1]) / den;
			}
			px.push(bx0 + nx * bs); py.push(by0 + ny * bs); pw.push(D); csum += D;
		}
		var line = { p: { x: A.x, y: A.y }, d: { x: dx, y: dy } }, good = 0, fit;
		if (px.length >= Math.max(4, N * 0.25)) {
			if (outer) {
				// two parallel rows (canvas side and front, or hard shadow and canvas): keep the outer one, never a line that leans between them
				var rws = bestRows(px, py, pw, dx, dy, nx, ny);
				if (rws && rws.rows.length) { line = rws.rows[0].line; good = rws.good; }
			} else {
				fit = fitLine(px, py, pw, A, dx, dy, nx, ny, R);
				line = fit.line; good = fit.good;
			}
			if (line.d.x * dx + line.d.y * dy < 0.94) { line = { p: { x: A.x, y: A.y }, d: { x: dx, y: dy } }; good = 0; }   // never let a side swing more than about 20 degrees
		}
		return { line: line, support: good / N, contrast: px.length ? csum / px.length : 0 };
	}
	/* The points along a side often lie in two parallel rows: the outer edge of the canvas side and its front edge, or a hard shadow and the canvas.
	   A single line through such points can lean from one row to the other. So look for the direction in which the points line up best in one row
	   or in two rows side by side, and return both. rows[0] is the outer one (furthest along nx, ny). */
	function bestRows(px, py, pw, dx, dy, nx, ny) {
		var n = px.length, i, j, k, a, b, ux, uy, l, e = new Float64Array(n), srt, best = -1, bux = dx, buy = dy, be1 = 0, be2 = null, bax = 0, bay = 0;
		if (n < 4) return null;
		var step = Math.max(1, Math.round(n / 36)), minSpan = Math.max(2, Math.floor(n / 3)), need2 = Math.max(5, n * 0.15);
		function rowAt(arr, skip) {                    // the fullest two-pixel band of offsets, leaving out those within a pixel of skip
			var m = arr.length, lft = 0, r, top = 0, at = 0, cnt, sum, q;
			for (lft = 0; lft < m; lft++) {
				if (skip !== null && Math.abs(arr[lft] - skip) <= 1) continue;
				cnt = 0; sum = 0;
				for (r = lft; r < m && arr[r] - arr[lft] <= 2; r++) { q = arr[r]; if (skip !== null && Math.abs(q - skip) <= 1) continue; cnt++; sum += q; }
				if (cnt > top) { top = cnt; at = sum / cnt; }
			}
			return [top, at];
		}
		function tryDir(ax, ay, vx, vy) {
			var c = vx * dx + vy * dy; if (c < 0) { vx = -vx; vy = -vy; c = -c; }
			if (c < 0.985) return;                                                                  // within about ten degrees of the side
			for (k = 0; k < n; k++) e[k] = (px[k] - ax) * -vy + (py[k] - ay) * vx;
			srt = Array.prototype.slice.call(e).sort(function (p, q) { return p - q; });
			var r1 = rowAt(srt, null), r2 = rowAt(srt, r1[1]), sc = r1[0], two = null;
			if (r2[0] >= need2 && Math.abs(r2[1] - r1[1]) >= 2) { sc += r2[0]; two = r2[1]; }
			if (sc > best) { best = sc; bux = vx; buy = vy; be1 = r1[1]; be2 = two; bax = ax; bay = ay; }
		}
		tryDir(px[n >> 1], py[n >> 1], dx, dy);
		for (i = 0; i < n; i += step) for (j = i + minSpan; j < n; j += step) {
			ux = px[j] - px[i]; uy = py[j] - py[i]; l = Math.sqrt(ux * ux + uy * uy); if (l < 1e-6) continue;
			tryDir(px[i], py[i], ux / l, uy / l);
		}
		if (best < 0) return null;
		// settle the direction on the points of both rows together, and each row on its own points
		var offs = be2 === null ? [be1] : [be1, be2], cen = [], it, r, w, u, v;
		for (it = 0; it < 3; it++) {
			var sxx = 0, sxy = 0, syy = 0; cen = [];
			for (r = 0; r < offs.length; r++) {
				var sw = 0, mx = 0, my = 0, cnt = 0;
				for (k = 0; k < n; k++) { if (Math.abs((px[k] - bax) * -buy + (py[k] - bay) * bux - offs[r]) < 1.1) { w = Math.sqrt(pw[k]); sw += w; mx += w * px[k]; my += w * py[k]; cnt++; } }
				if (sw < 1e-6) { cen.push(null); continue; }
				mx /= sw; my /= sw; cen.push({ x: mx, y: my, good: cnt });
				for (k = 0; k < n; k++) { if (Math.abs((px[k] - bax) * -buy + (py[k] - bay) * bux - offs[r]) < 1.1) { w = Math.sqrt(pw[k]); u = px[k] - mx; v = py[k] - my; sxx += w * u * u; sxy += w * u * v; syy += w * v * v; } }
			}
			if (!cen[0]) return null;
			var ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ddx = Math.cos(ang), ddy = Math.sin(ang);
			if (ddx * dx + ddy * dy < 0) { ddx = -ddx; ddy = -ddy; }
			bux = ddx; buy = ddy; bax = cen[0].x; bay = cen[0].y;
			for (r = 0; r < offs.length; r++) offs[r] = cen[r] ? (cen[r].x - bax) * -buy + (cen[r].y - bay) * bux : offs[r];
		}
		var rows = [], total = 0, inl = [];
		for (k = 0; k < n; k++) inl.push(false);
		for (r = 0; r < offs.length; r++) {
			if (!cen[r]) continue;
			var g = 0;
			for (k = 0; k < n; k++) if (Math.abs((px[k] - bax) * -buy + (py[k] - bay) * bux - offs[r]) < 1.25) { g++; inl[k] = true; }
			rows.push({ line: { p: { x: cen[r].x, y: cen[r].y }, d: { x: bux, y: buy } }, good: g, out: cen[r].x * nx + cen[r].y * ny }); total += g;
		}
		rows.sort(function (p, q) { return q.out - p.out; });
		return { rows: rows, good: total, inl: inl };
	}
	/* The straight row that most of the points lie on (within one pixel), looking only at lines that run nearly the way the side runs (dx, dy).
	   only = the indexes of the points to use, or null for all. Returns the line, how many points lie on it, and which. */
	function bestRow(px, py, pw, dx, dy, only) {
		var idx = only || px.map(function (_, i) { return i; }), n = idx.length, i, j, k, a, b, ux, uy, l, c, e, sc, best = -1, bi = -1, bj = -1;
		if (n < 4) return null;
		var step = Math.max(1, Math.round(n / 60)), minSpan = Math.max(2, Math.floor(n / 4));
		for (i = 0; i < n; i += step) for (j = i + minSpan; j < n; j += step) {
			a = idx[i]; b = idx[j]; ux = px[b] - px[a]; uy = py[b] - py[a]; l = Math.sqrt(ux * ux + uy * uy); if (l < 1e-6) continue;
			ux /= l; uy /= l; c = ux * dx + uy * dy; if (Math.abs(c) < 0.985) continue;               // within about ten degrees of the side
			sc = 0;
			for (k = 0; k < n; k++) { e = (px[idx[k]] - px[a]) * -uy + (py[idx[k]] - py[a]) * ux; if (e < 1 && e > -1) sc += 1 - e * e * 0.5; }
			if (sc > best) { best = sc; bi = a; bj = b; }
		}
		if (bi < 0) return null;
		ux = px[bj] - px[bi]; uy = py[bj] - py[bi]; l = Math.sqrt(ux * ux + uy * uy); ux /= l; uy /= l;
		var line = { p: { x: px[bi], y: py[bi] }, d: { x: ux, y: uy } }, it, inl = [];
		for (it = 0; it < 3; it++) {                                                                 // settle the line on its own points
			var sw = 0, mx = 0, my = 0, sxx = 0, sxy = 0, syy = 0, u, v, w;
			var lnx = -line.d.y, lny = line.d.x, ws = [];
			for (k = 0; k < n; k++) { e = (px[idx[k]] - line.p.x) * lnx + (py[idx[k]] - line.p.y) * lny; w = Math.abs(e) < 1.1 ? Math.sqrt(pw[idx[k]]) : 0; ws.push(w); sw += w; mx += w * px[idx[k]]; my += w * py[idx[k]]; }
			if (sw < 1e-6) break;
			mx /= sw; my /= sw;
			for (k = 0; k < n; k++) { u = px[idx[k]] - mx; v = py[idx[k]] - my; sxx += ws[k] * u * u; sxy += ws[k] * u * v; syy += ws[k] * v * v; }
			var ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ddx = Math.cos(ang), ddy = Math.sin(ang);
			if (ddx * dx + ddy * dy < 0) { ddx = -ddx; ddy = -ddy; }
			line = { p: { x: mx, y: my }, d: { x: ddx, y: ddy } };
		}
		var fnx = -line.d.y, fny = line.d.x, good = 0;
		for (k = 0; k < px.length; k++) inl.push(false);
		for (k = 0; k < n; k++) if (Math.abs((px[idx[k]] - line.p.x) * fnx + (py[idx[k]] - line.p.y) * fny) < 1.25) { inl[idx[k]] = true; good++; }
		return { line: line, good: good, inl: inl };
	}
	/* a straight line through points, ignoring the ones that do not belong. Starts from the middle of the points, so a side can move as a whole. */
	function fitLine(px, py, pw, A, dx, dy, nx, ny, R) {
		var offs = [], i, it;
		for (i = 0; i < px.length; i++) offs.push((px[i] - A.x) * nx + (py[i] - A.y) * ny);
		var so = offs.slice().sort(function (a, b) { return a - b; }), med = so[so.length >> 1];
		var line = { p: { x: A.x + nx * med, y: A.y + ny * med }, d: { x: dx, y: dy } }, good = 0;
		for (it = 0; it < 7; it++) {
			var c = Math.max(R * 0.7 * Math.pow(0.55, it), 1.2), lnx = -line.d.y, lny = line.d.x;
			var sw = 0, mx = 0, my = 0, u, wt, e, ws = [];
			for (i = 0; i < px.length; i++) {
				e = ((px[i] - line.p.x) * lnx + (py[i] - line.p.y) * lny) / c;
				wt = Math.abs(e) < 1 ? Math.sqrt(pw[i]) * (1 - e * e) * (1 - e * e) : 0;
				ws.push(wt); sw += wt; mx += wt * px[i]; my += wt * py[i];
			}
			if (sw < 1e-6) break;
			mx /= sw; my /= sw;
			var sxx = 0, sxy = 0, syy = 0;
			for (i = 0; i < px.length; i++) { u = px[i] - mx; e = py[i] - my; sxx += ws[i] * u * u; sxy += ws[i] * u * e; syy += ws[i] * e * e; }
			var ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ddx = Math.cos(ang), ddy = Math.sin(ang);
			if (ddx * dx + ddy * dy < 0) { ddx = -ddx; ddy = -ddy; }
			line = { p: { x: mx, y: my }, d: { x: ddx, y: ddy } };
		}
		var fnx = -line.d.y, fny = line.d.x;
		for (i = 0; i < px.length; i++) if (Math.abs((px[i] - line.p.x) * fnx + (py[i] - line.p.y) * fny) < 1.25) good++;
		return { line: line, good: good };
	}
	function outward(q, k) {
		var A = q[k], B = q[(k + 1) % 4], len = dist(A, B) || 1, nx = -(B.y - A.y) / len, ny = (B.x - A.x) / len, cx = 0, cy = 0, i;
		for (i = 0; i < 4; i++) { cx += q[i].x / 4; cy += q[i].y / 4; }
		if (nx * ((A.x + B.x) / 2 - cx) + ny * ((A.y + B.y) / 2 - cy) < 0) { nx = -nx; ny = -ny; }
		return { x: nx, y: ny };
	}
	function fromLines(lines, q) {
		var out = [], k, hit;
		for (k = 0; k < 4; k++) {
			hit = lineHit(lines[(k + 3) % 4].p, lines[(k + 3) % 4].d, lines[k].p, lines[k].d);
			out.push(hit && isFinite(hit.x) && isFinite(hit.y) ? hit : { x: q[k].x, y: q[k].y });
		}
		return out;
	}
	function refineOnce(pl, q, R, N, minC, outer) {
		var lines = [], sup = [], con = [], k, n, f;
		for (k = 0; k < 4; k++) {
			var A = q[k], B = q[(k + 1) % 4];
			if (dist(A, B) < 4) { lines.push({ p: A, d: { x: B.x - A.x, y: B.y - A.y } }); sup.push(0); con.push(0); continue; }
			n = outward(q, k);
			f = fitSide(pl, A, B, n.x, n.y, R, N, minC, outer);
			lines.push(f.line); sup.push(f.support); con.push(f.contrast);
		}
		return { quad: fromLines(lines, q), support: sup, contrast: con, lines: lines };
	}
	/* The side of the canvas. Photographed from an angle, a stretched canvas shows one of its sides as a plain strip beside the front.
	   It shows on the side nearer the camera, which is the longer of two opposite sides in the photo. If that side has a second straight
	   edge just inside it, with nothing in between, and the opposite side has none (so it is not a frame), the corners move in to the front. */
	function innerEdge(pl, q, k, maxIn, N, minC) {
		var A = q[k], B = q[(k + 1) % 4], n = outward(q, k), i, j, S = Math.floor((maxIn - 1) * 2) + 1, E = [], v;
		if (S < 8) return null;
		// how strong the picture changes at every half pixel coming in from the outer edge, at N places along the side
		for (i = 0; i < N; i++) {
			var t = 0.1 + 0.8 * i / (N - 1), bx0 = A.x + (B.x - A.x) * t, by0 = A.y + (B.y - A.y) * t, row = new Float32Array(S);
			for (j = 0; j < S; j++) { v = across(pl, bx0 - n.x * (1 + j * 0.5), by0 - n.y * (1 + j * 0.5), n.x, n.y); row[j] = v > 0 ? v : 0; }
			E.push(row);
		}
		// the mean change along a straight line that starts a steps in at one end and b steps in at the other.
		// Paint inside the painting crosses such a line here and there; the front edge of the canvas lies along it from end to end.
		function along(a, b, each) {
			var sum = 0, f, j0, fr, m;
			for (m = 0; m < N; m++) {
				f = a + (b - a) * m / (N - 1); if (f < 0) f = 0; if (f > S - 1.001) f = S - 1.001;
				j0 = f | 0; fr = f - j0; v = E[m][j0] * (1 - fr) + E[m][j0 + 1] * fr; sum += v; if (each) each.push(v);
			}
			return sum / N;
		}
		var G = [], a, b, lo = 3, hi = S - 3, top = 0, pick = null, c;
		for (a = 0; a < S; a++) { G.push(new Float32Array(S)); if (a >= lo - 1 && a <= hi + 1) for (b = lo - 1; b <= hi + 1; b++) G[a][b] = along(a, b); }
		var ridges = [];
		for (a = lo; a <= hi; a++) for (b = lo; b <= hi; b++) {
			if (Math.abs(a - b) > 4 + 0.3 * Math.max(a, b)) continue;                                          // the strip is about as wide at both ends
			c = G[a][b];
			if (c < minC) continue;
			if (c < G[a - 1][b] || c < G[a + 1][b] || c < G[a][b - 1] || c < G[a][b + 1] || c < G[a - 1][b - 1] || c < G[a + 1][b + 1] || c < G[a - 1][b + 1] || c < G[a + 1][b - 1]) continue;
			if (c < 1.25 * along(a - 3, b - 3) || c < 1.15 * along(a + 3, b + 3)) continue;                       // it has to stand out from what lies beside it
			ridges.push([a, b, c]); if (c > top) top = c;
		}
		ridges.sort(function (x, y) { return (x[0] + x[1]) - (y[0] + y[1]); });
		for (i = 0; i < ridges.length; i++) if (ridges[i][2] >= top * 0.6) { pick = ridges[i]; break; }       // the first clear one coming in
		if (!pick) return null;
		var each = [], sc = along(pick[0], pick[1], each), need = Math.max(minC * 0.5, sc * 0.3), px = [], py = [], pw = [], between = 0, bn = 0;
		for (i = 0; i < N; i++) {
			var f = pick[0] + (pick[1] - pick[0]) * i / (N - 1), j1 = Math.round(f), jb = j1, row2 = E[i];
			for (j = Math.max(1, j1 - 2); j <= Math.min(S - 2, j1 + 2); j++) if (row2[j] > row2[jb]) jb = j;
			for (j = 3; j < f - 3; j++) { between += row2[j]; bn++; }
			if (row2[jb] < need || jb < 1 || jb > S - 2) continue;
			var off = 1 + jb * 0.5, den = row2[jb - 1] - 2 * row2[jb] + row2[jb + 1];
			if (den < -1e-6) off += 0.25 * (row2[jb - 1] - row2[jb + 1]) / den;
			var t3 = 0.1 + 0.8 * i / (N - 1);
			px.push(A.x + (B.x - A.x) * t3 - n.x * off); py.push(A.y + (B.y - A.y) * t3 - n.y * off); pw.push(row2[jb]);
		}
		if (px.length < N * 0.6) return null;
		if (bn > N && between / bn > sc * 0.5) return null;                                                   // the strip between is not plain
		var len = dist(A, B), dx = (B.x - A.x) / len, dy = (B.y - A.y) / len;
		var fit = bestRow(px, py, pw, dx, dy, null);
		if (!fit || fit.good < N * 0.5 || fit.line.d.x * dx + fit.line.d.y * dy < 0.995) return null;
		var depth = 1 + (pick[0] + pick[1]) / 4;
		// is the strip a shadow on the wall? Then it has the wall's own colour, only darker.
		var wr = 0, wg = 0, wb = 0, sr = 0, sg = 0, sb = 0, cnt = 0, w = pl.w, h = pl.h;
		for (i = 0; i < N; i += 2) {
			var t2 = 0.1 + 0.8 * i / (N - 1), cx = A.x + (B.x - A.x) * t2, cy = A.y + (B.y - A.y) * t2;
			var ox = Math.round(cx + n.x * 4 - 0.5), oy = Math.round(cy + n.y * 4 - 0.5), ix = Math.round(cx - n.x * depth * 0.5 - 0.5), iy = Math.round(cy - n.y * depth * 0.5 - 0.5);
			if (ox < 0 || oy < 0 || ix < 0 || iy < 0 || ox >= w || ix >= w || oy >= h || iy >= h) continue;
			var o = oy * w + ox, ii = iy * w + ix;
			wr += pl.r[o]; wg += pl.g[o]; wb += pl.b[o]; sr += pl.r[ii]; sg += pl.g[ii]; sb += pl.b[ii]; cnt++;
		}
		var shadow = false;
		if (cnt) {
			var wl = wr + wg + wb, sl = sr + sg + sb;
			if (wl > 0 && sl > 0 && sl < wl * 0.93) shadow = Math.abs(wr / wl - sr / sl) + Math.abs(wg / wl - sg / sl) + Math.abs(wb / wl - sb / sl) < 0.035;
		}
		return { line: fit.line, depth: depth, shadow: shadow, dark: cnt > 0 && sl < wl * 0.45 };
	}
	function canvasSide(pl, res, minC) {
		var q = res.quad, lines = res.lines.slice(), changed = false, pair, a, b, k, inn = [];
		for (k = 0; k < 4; k++) {
			var other = (dist(q[(k + 1) % 4], q[(k + 2) % 4]) + dist(q[(k + 3) % 4], q[k])) / 2;                 // the painting's size in the other direction
			var maxIn = Math.max(4, other * 0.04), N = Math.max(40, Math.min(120, Math.round(dist(q[k], q[(k + 1) % 4]) / 8)));
			inn.push(innerEdge(pl, q, k, maxIn, N, minC));
			if (inn[k] && inn[k].depth < 2.5) inn[k] = null;
			if (inn[k] && inn[k].shadow) { lines[k] = inn[k].line; changed = true; }                             // a hard shadow beside the canvas: the canvas is the edge
		}
		for (pair = 0; pair < 2; pair++) {
			a = pair; b = pair + 2;                                                                              // top and bottom, then right and left
			// A dark plain strip on one of the two sides only: a black canvas side, or the dark gap under a canvas standing on a shelf.
			// The front of the canvas is the edge. (The same strip on both sides is a frame or a border, and stays.)
			[[a, b], [b, a]].forEach(function (ab) {
				var me = inn[ab[0]], other2 = inn[ab[1]];
				if (me && me.dark && !me.shadow && !(other2 && Math.abs(other2.depth / me.depth - 1) < 0.25)) { lines[ab[0]] = me.line; changed = true; me.used = true; }
			});
			var la = dist(q[a], q[(a + 1) % 4]), lb = dist(q[b], q[(b + 1) % 4]);
			if (Math.max(la, lb) / Math.min(la, lb) < 1.006) continue;                                          // seen straight on: no side shows
			var near = la > lb ? a : b, far = la > lb ? b : a;
			if (!inn[near] || inn[near].shadow) continue;
			if (inn[far] && !inn[far].shadow && Math.abs(inn[far].depth / inn[near].depth - 1) < 0.25) continue;  // the same strip on both sides: a frame or a border, leave it
			lines[near] = inn[near].line; changed = true;
		}
		return changed ? fromLines(lines, q) : null;
	}
	var ROUGH = 8;                                  // a wall whose grain alone gives this much change from pixel to pixel is rough
	function noiseFloor(pl) {
		// a typical "nothing here" difference, so a real edge can be told from grain
		var w = pl.w, h = pl.h, v = [], x, y, st = Math.max(1, Math.round(Math.min(w, h) / 60)), d;
		for (y = 2; y < h - 2; y += st) for (x = 2; x < w - 2; x += st) { d = across(pl, x + 0.5, y + 0.5, 1, 0); if (d >= 0) v.push(d); }
		v.sort(function (a, b) { return a - b; });
		return v.length ? v[v.length >> 1] : 0;
	}
	function refineQuad(pl, quad, R, N, minC, rounds, outer) {
		var q = quad, res = null, i;
		for (i = 0; i < (rounds || 3); i++) {
			res = refineOnce(pl, q, Math.max(R * Math.pow(0.6, i), 2), N, minC, outer);
			if (!isConvex(res.quad)) { res.quad = q; break; }
			q = res.quad;
		}
		return res;
	}

	/* ---------- finding the painting ---------- */
	/* wall and floor: everything that can be reached from the edge of the photo without crossing a clear change of colour */
	function floodBg(pl, tl, tg) {
		var w = pl.w, h = pl.h, n = w * h, r = pl.r, g = pl.g, b = pl.b;
		var bg = new Uint8Array(n), q = new Int32Array(n), or = new Float32Array(n), og = new Float32Array(n), ob = new Float32Array(n);
		var head = 0, tail = 0, tl2 = tl * tl, tg2 = tg * tg, x, y, p, px, k, qi, d1, d2, d3;
		function seed(i) { if (!bg[i]) { bg[i] = 1; or[i] = r[i]; og[i] = g[i]; ob[i] = b[i]; q[tail++] = i; } }
		for (x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
		for (y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
		while (head < tail) {
			p = q[head++]; px = p % w;
			for (k = 0; k < 4; k++) {
				if (k === 0) { if (px === 0) continue; qi = p - 1; }
				else if (k === 1) { if (px === w - 1) continue; qi = p + 1; }
				else if (k === 2) { qi = p - w; if (qi < 0) continue; }
				else { qi = p + w; if (qi >= n) continue; }
				if (bg[qi]) continue;
				d1 = r[qi] - r[p]; d2 = g[qi] - g[p]; d3 = b[qi] - b[p];
				if (d1 * d1 + d2 * d2 + d3 * d3 > tl2) continue;
				d1 = r[qi] - or[p]; d2 = g[qi] - og[p]; d3 = b[qi] - ob[p];
				if (d1 * d1 + d2 * d2 + d3 * d3 > tg2) continue;
				bg[qi] = 1; or[qi] = or[p]; og[qi] = og[p]; ob[qi] = ob[p]; q[tail++] = qi;
			}
		}
		return bg;
	}
	function solve(A, bvec, n) {
		var i, j, k, piv, t, m;
		for (i = 0; i < n; i++) {
			piv = i;
			for (j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[piv][i])) piv = j;
			if (Math.abs(A[piv][i]) < 1e-12) return null;
			t = A[i]; A[i] = A[piv]; A[piv] = t; t = bvec[i]; bvec[i] = bvec[piv]; bvec[piv] = t;
			for (j = i + 1; j < n; j++) {
				m = A[j][i] / A[i][i];
				if (m === 0) continue;
				for (k = i; k < n; k++) A[j][k] -= m * A[i][k];
				bvec[j] -= m * bvec[i];
			}
		}
		var x = new Array(n);
		for (i = n - 1; i >= 0; i--) { t = bvec[i]; for (k = i + 1; k < n; k++) t -= A[i][k] * x[k]; x[i] = t / A[i][i]; }
		return x;
	}
	/* how far each pixel is from the wall colour, where the wall is read off the rim of the photo and allowed to change smoothly with the light */
	function wallDistance(pl) {
		var w = pl.w, h = pl.h, r = pl.r, g = pl.g, b = pl.b, m = Math.max(3, Math.round(Math.min(w, h) * 0.05));
		var xs = [], ys = [], idx = [], x, y, i, k, c, it;
		for (y = 0; y < h; y += 2) for (x = 0; x < w; x += 2) if (x < m || y < m || x >= w - m || y >= h - m) { xs.push(x / w - 0.5); ys.push(y / h - 0.5); idx.push(y * w + x); }
		var n = xs.length, wt = new Float32Array(n), coef = [null, null, null], ch = [r, g, b];
		for (i = 0; i < n; i++) wt[i] = 1;
		function fit() {
			for (c = 0; c < 3; c++) {
				var A = [], bv = [], f, a, bb;
				for (a = 0; a < 6; a++) { A.push([0, 0, 0, 0, 0, 0]); bv.push(0); }
				for (i = 0; i < n; i++) {
					f = [1, xs[i], ys[i], xs[i] * ys[i], xs[i] * xs[i], ys[i] * ys[i]];
					for (a = 0; a < 6; a++) { bv[a] += wt[i] * f[a] * ch[c][idx[i]]; for (bb = 0; bb < 6; bb++) A[a][bb] += wt[i] * f[a] * f[bb]; }
				}
				for (a = 0; a < 6; a++) A[a][a] += 1e-6;
				coef[c] = solve(A, bv, 6) || [0, 0, 0, 0, 0, 0];
			}
		}
		function at(cf, u, v) { return cf[0] + cf[1] * u + cf[2] * v + cf[3] * u * v + cf[4] * u * u + cf[5] * v * v; }
		for (it = 0; it < 5; it++) {
			fit();
			var res = new Float32Array(n), sorted;
			for (i = 0; i < n; i++) {
				var e = 0, dd;
				for (c = 0; c < 3; c++) { dd = ch[c][idx[i]] - at(coef[c], xs[i], ys[i]); e += dd * dd; }
				res[i] = Math.sqrt(e);
			}
			sorted = Array.prototype.slice.call(res).sort(function (a, b2) { return a - b2; });
			var sc = 1.5 * sorted[n >> 1] + 2;
			for (i = 0; i < n; i++) { k = res[i] / (2.5 * sc); wt[i] = 1 / (1 + k * k); }
		}
		fit();
		var D = new Float32Array(w * h), u, v, d0, d1, d2;
		for (y = 0; y < h; y++) {
			v = y / h - 0.5;
			for (x = 0; x < w; x++) {
				u = x / w - 0.5; i = y * w + x;
				d0 = r[i] - at(coef[0], u, v); d1 = g[i] - at(coef[1], u, v); d2 = b[i] - at(coef[2], u, v);
				D[i] = Math.sqrt(d0 * d0 + d1 * d1 + d2 * d2);
			}
		}
		return D;
	}
	function otsu(D) {
		var hist = new Float64Array(128), n = D.length, i, v, total = 0, sum = 0;
		for (i = 0; i < n; i++) { v = D[i] | 0; if (v > 127) v = 127; hist[v]++; }
		for (i = 0; i < 128; i++) { total += hist[i]; sum += i * hist[i]; }
		var sumB = 0, wB = 0, best = 0, thr = 20, wF, mB, mF, between;
		for (i = 0; i < 128; i++) {
			wB += hist[i]; if (!wB) continue;
			wF = total - wB; if (!wF) break;
			sumB += i * hist[i]; mB = sumB / wB; mF = (sum - sumB) / wF;
			between = wB * wF * (mB - mF) * (mB - mF);
			if (between > best) { best = between; thr = i; }
		}
		return thr;
	}
	/* take away thin bridges and specks: shrink by one pixel, then grow back */
	function openMask(fg, w, h) {
		var n = w * h, t = new Uint8Array(n), o = new Uint8Array(n), x, y, i;
		for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) { i = y * w + x; t[i] = fg[i] & fg[i - 1] & fg[i + 1] & fg[i - w] & fg[i + w]; }
		for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) { i = y * w + x; o[i] = t[i] | t[i - 1] | t[i + 1] | t[i - w] | t[i + w]; }
		return o;
	}
	/* the larger separate shapes in a mask, each as the points along its outline */
	function blobs(fg, w, h, minArea) {
		var n = w * h, lab = new Int32Array(n), q = new Int32Array(n), out = [], cur = 0, s, head, tail, p, px, k, qi, area, edge, x, y;
		for (s = 0; s < n; s++) {
			if (!fg[s] || lab[s]) continue;
			cur++; head = 0; tail = 0; q[tail++] = s; lab[s] = cur; area = 0; edge = [];
			var minx = w, maxx = 0, miny = h, maxy = 0;
			while (head < tail) {
				p = q[head++]; px = p % w; y = (p - px) / w; area++;
				if (px < minx) minx = px; if (px > maxx) maxx = px; if (y < miny) miny = y; if (y > maxy) maxy = y;
				var rim = false;
				for (k = 0; k < 4; k++) {
					if (k === 0) { if (px === 0) { rim = true; continue; } qi = p - 1; }
					else if (k === 1) { if (px === w - 1) { rim = true; continue; } qi = p + 1; }
					else if (k === 2) { qi = p - w; if (qi < 0) { rim = true; continue; } }
					else { qi = p + w; if (qi >= n) { rim = true; continue; } }
					if (!fg[qi]) { rim = true; continue; }
					if (!lab[qi]) { lab[qi] = cur; q[tail++] = qi; }
				}
				if (rim) edge.push(p);
			}
			if (area >= minArea) out.push({ area: area, edge: edge, box: [minx, miny, maxx, maxy] });
		}
		out.sort(function (a, b) { return b.area - a.area; });
		return out.slice(0, 2).map(function (bl) {
			var pts = [], i;
			for (i = 0; i < bl.edge.length; i++) { x = bl.edge[i] % w; y = (bl.edge[i] - x) / w; pts.push({ x: x, y: y }, { x: x + 1, y: y }, { x: x, y: y + 1 }, { x: x + 1, y: y + 1 }); }
			return { area: bl.area, pts: pts, box: bl.box };
		});
	}

	/* ---------- long straight edges: a second way to find the painting ---------- */
	/* For photos where the wall is not one plain surface (bricks, a shelf, other pictures, a tube of paint): list the long straight edges
	   in the small copy, then look for four of them that close into a four-sided shape. The sides of a painting are edges from corner to
	   corner, and they stop at the corners; a floor line or the edge of a shelf runs on. Returns up to `keep` shapes, best first,
	   each { quad (top left, top right, bottom right, bottom left), score, cover (per side), runs (how many side ends run on) }. */
	function lineQuads(pl, minC, keep) {
		var w = pl.w, h = pl.h, n = w * h, r = pl.r, g = pl.g, b = pl.b, x, y, i, k, t;
		var NT = 180, diag = Math.ceil(Math.sqrt(w * w + h * h)), NR = 2 * diag + 1;
		var mag = new Uint8Array(n), ori = new Uint8Array(n), acc = new Int32Array(NT * NR), cs = [], sn = [];
		for (k = 0; k < NT; k++) { cs.push(Math.cos(k * Math.PI / 180)); sn.push(Math.sin(k * Math.PI / 180)); }
		var thr = Math.max(3, minC * 0.4);
		// every pixel on an edge votes for the straight lines that could pass through it in the direction of that edge
		for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
			i = y * w + x;
			var rx = r[i + 1] - r[i - 1], ry = r[i + w] - r[i - w], gx = g[i + 1] - g[i - 1], gy = g[i + w] - g[i - w], bx = b[i + 1] - b[i - 1], by = b[i + w] - b[i - w];
			var jxx = rx * rx + gx * gx + bx * bx, jyy = ry * ry + gy * gy + by * by, jxy = rx * ry + gx * gy + bx * by;
			var df = Math.sqrt((jxx - jyy) * (jxx - jyy) + 4 * jxy * jxy);
			if (Math.sqrt((jxx + jyy + df) / 2) < thr) continue;
			var deg = Math.round(0.5 * Math.atan2(2 * jxy, jxx - jyy) * 180 / Math.PI); if (deg < 0) deg += 180; if (deg >= 180) deg -= 180;
			mag[i] = 1; ori[i] = deg;
			for (k = -3; k <= 3; k++) { t = deg + k; if (t < 0) t += 180; else if (t >= 180) t -= 180; acc[t * NR + Math.round(x * cs[t] + y * sn[t]) + diag]++; }
		}
		var minVotes = Math.max(20, Math.min(w, h) * 0.1), cand = [], rr;
		for (t = 0; t < NT; t++) for (rr = 1; rr < NR - 1; rr++) {
			var v = acc[t * NR + rr]; if (v < minVotes) continue;
			if (v < acc[t * NR + rr - 1] || v < acc[t * NR + rr + 1]) continue;
			cand.push([v, t, rr - diag]);
		}
		cand.sort(function (a2, b2) { return b2[0] - a2[0]; });
		// where along a line there really is an edge
		function profile(t2, rho) {
			var nx = cs[t2], ny = sn[t2], dx = -ny, dy = nx, x0 = rho * nx, y0 = rho * ny, P = new Int32Array(NR + 1), s2, xx, yy, o, hit, cnt = 0, sum = 0, dd, pi;
			for (s2 = -diag; s2 <= diag; s2++) {
				xx = x0 + s2 * dx; yy = y0 + s2 * dy; hit = 0;
				if (xx >= 1 && yy >= 1 && xx <= w - 2 && yy <= h - 2) for (o = -1; o <= 1 && !hit; o++) {
					pi = Math.round(yy + o * ny) * w + Math.round(xx + o * nx);
					if (mag[pi]) { dd = Math.abs(ori[pi] - t2); if (dd > 90) dd = 180 - dd; if (dd <= 12) hit = 1; }
				}
				if (hit) { cnt++; sum += s2; }
				P[s2 + diag + 1] = P[s2 + diag] + hit;
			}
			var sm = cnt ? sum / cnt : 0;
			return { t: t2, rho: rho, nx: nx, ny: ny, dx: dx, dy: dy, x0: x0, y0: y0, P: P, n: cnt, mx: x0 + sm * dx, my: y0 + sm * dy };
		}
		var lines = [];
		for (i = 0; i < cand.length && lines.length < 60 && i < 4000; i++) {
			var ct = cand[i][1], cr = cand[i][2], dup = false;
			for (k = 0; k < lines.length && !dup; k++) {
				var da = Math.abs(lines[k].t - ct); if (da > 90) da = 180 - da;
				if (da <= 5 && Math.abs(lines[k].mx * cs[ct] + lines[k].my * sn[ct] - cr) <= 4) dup = true;       // the same edge again, turned a little
			}
			if (dup) continue;
			var L = profile(ct, cr); if (L.n < minVotes) continue;
			lines.push(L);
		}
		var H = [], V = [];
		lines.forEach(function (L2) {
			if (Math.abs(L2.ny) >= 0.766) { L2.c = (L2.rho - (w / 2) * L2.nx) / L2.ny; if (H.length < 20) H.push(L2); }       // lies flat: where it crosses the middle of the photo
			else if (Math.abs(L2.nx) >= 0.766) { L2.c = (L2.rho - (h / 2) * L2.ny) / L2.nx; if (V.length < 20) V.push(L2); }  // stands up
		});
		H.sort(function (a2, b2) { return a2.c - b2.c; }); V.sort(function (a2, b2) { return a2.c - b2.c; });
		if (SQ.dbgLines) { H.forEach(function (L2) { SQ.dbgLines.push({ kind: 'flat', t: L2.t, c: L2.c, n: L2.n }); }); V.forEach(function (L2) { SQ.dbgLines.push({ kind: 'upright', t: L2.t, c: L2.c, n: L2.n }); }); }
		function meet(a2, b2) { var det = a2.nx * b2.ny - a2.ny * b2.nx; return Math.abs(det) < 1e-6 ? null : { x: (a2.rho * b2.ny - b2.rho * a2.ny) / det, y: (a2.nx * b2.rho - b2.nx * a2.rho) / det }; }
		// the share of the stretch from p to q that is an edge; lo and hi are places along it (0 = p, 1 = q, beyond that = past the corner)
		function cover(L2, p, q, lo, hi) {
			var sp = (p.x - L2.x0) * L2.dx + (p.y - L2.y0) * L2.dy, sq = (q.x - L2.x0) * L2.dx + (q.y - L2.y0) * L2.dy;
			var a2 = Math.round(sp + (sq - sp) * lo) + diag, b2 = Math.round(sp + (sq - sp) * hi) + diag, tmp;
			if (a2 > b2) { tmp = a2; a2 = b2; b2 = tmp; }
			a2 = Math.max(0, Math.min(NR, a2)); b2 = Math.max(0, Math.min(NR, b2));
			return b2 > a2 ? (L2.P[b2] - L2.P[a2]) / (b2 - a2) : 0;
		}
		var out = [], a, bb, c, d, minGap = Math.min(w, h) * 0.12;
		for (a = 0; a < H.length; a++) for (bb = a + 1; bb < H.length; bb++) {
			if (H[bb].c - H[a].c < minGap) continue;
			for (c = 0; c < V.length; c++) for (d = c + 1; d < V.length; d++) {
				if (V[d].c - V[c].c < minGap) continue;
				var q = [meet(H[a], V[c]), meet(H[a], V[d]), meet(H[bb], V[d]), meet(H[bb], V[c])], okq = true;
				for (k = 0; k < 4 && okq; k++) if (!q[k] || q[k].x < -w * 0.03 || q[k].y < -h * 0.03 || q[k].x > w * 1.03 || q[k].y > h * 1.03) okq = false;
				if (!okq || rectish(q) !== 1) continue;
				var frac = quadArea(q) / n; if (frac < 0.04) continue;
				var sides = [[H[a], q[0], q[1]], [V[d], q[1], q[2]], [H[bb], q[2], q[3]], [V[c], q[3], q[0]]], cv = [], mn = 1, mean = 0, runs = 0, cvr;
				for (k = 0; k < 4; k++) {
					cvr = cover(sides[k][0], sides[k][1], sides[k][2], 0.06, 0.94); cv.push(cvr); mean += cvr / 4; if (cvr < mn) mn = cvr;
					if (cover(sides[k][0], sides[k][1], sides[k][2], -0.14, -0.04) > 0.6) runs++;
					if (cover(sides[k][0], sides[k][1], sides[k][2], 1.04, 1.14) > 0.6) runs++;
				}
				if (mn < 0.45) continue;
				out.push({ quad: q, score: mean * (0.4 + 0.6 * mn) * Math.pow(Math.min(frac, 0.9), 0.3) * Math.pow(0.85, runs), cover: cv, runs: runs });
			}
		}
		out.sort(function (a2, b2) { return b2.score - a2.score; });
		var top = [];
		for (i = 0; i < out.length && top.length < keep; i++) {
			var same = false;
			for (k = 0; k < top.length && !same; k++) { var far = 0; for (a = 0; a < 4; a++) far = Math.max(far, dist(top[k].quad[a], out[i].quad[a])); if (far < 4) same = true; }
			if (!same) top.push(out[i]);
		}
		return top;
	}

	/* Find the painting in a small copy of the photo (about 480 pixels on its long side works well).
	   Returns { found, confidence, corners } with the corners in that small copy's own units. */
	SQ.detect = function (img) {
		var pl = planes(img, 2), w = pl.w, h = pl.h, n = w * h;
		var floor = noiseFloor(pl), minC = Math.max(5, floor * 3 + 3), R = 3;
		var masks = [], i, j, k;
		var tls = [5, 9, 15], tgs = [28, 48, 80];
		for (i = 0; i < tls.length; i++) for (j = 0; j < tgs.length; j++) {
			var bg = floodBg(pl, tls[i], tgs[j]), fg = new Uint8Array(n);
			for (k = 0; k < n; k++) fg[k] = bg[k] ? 0 : 1;
			masks.push(fg);
		}
		var D = wallDistance(pl), t0 = otsu(D), ths = [t0, t0 * 0.55, 16, 30];
		for (i = 0; i < ths.length; i++) {
			var m = new Uint8Array(n);
			for (k = 0; k < n; k++) m[k] = D[k] > ths[i] ? 1 : 0;
			masks.push(m);
		}
		var best = null, byLine = null, seen = [];
		function consider(q0, fill, runs, tag) {
			var dup = false, a, k2;
			for (a = 0; a < seen.length && !dup; a++) {
				var mx = 0;
				for (k2 = 0; k2 < 4; k2++) mx = Math.max(mx, dist(seen[a][k2], q0[k2]));
				if (mx < 1.5) dup = true;
			}
			if (dup) return;
			seen.push(q0);
			var res = refineQuad(pl, q0, R, 44, minC, 2, false), qd = order(res.quad), sup = res.support;
			var mean = (sup[0] + sup[1] + sup[2] + sup[3]) / 4, mn = Math.min(sup[0], sup[1], sup[2], sup[3]);
			var frac = quadArea(qd) / n;
			if (frac < 0.03) return;
			for (k2 = 0; k2 < 4; k2++) if (qd[k2].x < -w * 0.05 || qd[k2].y < -h * 0.05 || qd[k2].x > w * 1.05 || qd[k2].y > h * 1.05) return;
			var score = mean * (0.4 + 0.6 * mn) * Math.pow(Math.min(frac, 0.9), 0.3) * rectish(qd) * (fill > 0.93 ? 1 : Math.pow(fill / 0.93, 4)) * Math.pow(0.85, runs);
			if (SQ.debug) SQ.debug.push({ mask: tag, score: score, mean: mean, min: mn, frac: frac, fill: fill, runs: runs, quad: qd, q0: q0 });
			if (tag === 'lines') { if (!byLine || score > byLine.score) byLine = { score: score, quad: qd, mean: mean, min: mn }; }
			else if (!best || score > best.score) best = { score: score, quad: qd, mean: mean, min: mn };
		}
		for (i = 0; i < masks.length; i++) {
			var bl = blobs(openMask(masks[i], w, h), w, h, n * 0.03);
			for (j = 0; j < bl.length; j++) {
				if (bl[j].area > n * 0.97) continue;
				var hl = thinHull(hullOf(bl[j].pts), 70), q0 = bigQuad(hl);
				if (!q0) continue;
				q0 = order(q0);
				consider(q0, Math.min(1, bl[j].area / Math.max(1, quadArea(q0))), 0, i);
			}
		}
		// And the shapes that four long straight edges close into, for a wall that is not one plain surface (bricks, a shelf, other pictures).
		// Asked only when the first way is not already sure of itself, and it has to be clearly better to win.
		if (SQ.debug || !best || best.mean < 0.95 || best.min < 0.9) {
			var lq = lineQuads(pl, minC, 3);
			seen = [];
			for (i = 0; i < lq.length; i++) consider(order(lq[i].quad), 1, lq[i].runs, 'lines');
			if (byLine && (!best || best.min < 0.5 || best.mean < 0.7 || byLine.score > best.score * 1.25)) best = byLine;
		}
		if (!best) return { found: false, confidence: 0, corners: SQ.inset(w, h) };
		var conf = Math.max(0, Math.min(1, best.mean * (0.4 + 0.6 * best.min) * 1.25));
		var ok = best.min >= 0.3 && best.mean >= 0.5 && rectish(best.quad) === 1;
		return { found: ok, confidence: ok ? conf : Math.min(conf, 0.3), corners: ok ? best.quad : SQ.inset(w, h), guess: best.quad };
	};
	/* where the four dots start when the corners could not be found */
	SQ.inset = function (w, h) {
		var mx = w * 0.14, my = h * 0.14;
		return [{ x: mx, y: my }, { x: w - mx, y: my }, { x: w - mx, y: h - my }, { x: mx, y: h - my }];
	};
	/* Sharpen corners on a larger copy of the photo. radius is how far (in that copy's pixels) an edge may be from the starting corners. */
	SQ.refine = function (img, corners, radius) {
		var pl = planes(img, 1), floor = noiseFloor(pl);
		if (floor >= ROUGH) { pl.T = Math.min(8, Math.max(3, Math.round(floor / 3))); floor = noiseFloor(pl); }   // a rough wall: measure edges over a short stretch
		var minC = Math.max(5, floor * 3 + 3);
		var len = Math.max(dist(corners[0], corners[1]), dist(corners[1], corners[2]));
		var res = refineQuad(pl, corners, radius, Math.max(40, Math.min(160, Math.round(len / 8))), minC, 3, true);
		var mn = Math.min.apply(null, res.support), i, moved = 0;
		for (i = 0; i < 4; i++) moved = Math.max(moved, dist(res.quad[i], corners[i]));
		if (mn < 0.25 || moved > radius * 2.5 || !isConvex(res.quad)) return { corners: corners, improved: false };
		var front = canvasSide(pl, res, minC);
		if (front && isConvex(front)) return { corners: front, improved: true, side: true };
		return { corners: res.quad, improved: true };
	};

	/* ---------- frames ---------- */
	/* A framed work shows several edges, one inside the other: the outer edge of the frame, its inner edge, the edge of the canvas or the mat.
	   On each side these edges run side by side, and the strip between two of them is about equally wide on all four sides.
	   ridges() lists the straight edges that run along one side; SQ.frame() looks for strips that all four sides share. */
	function ridges(pl, q, k, win, N, minC, inWin) {
		var A = q[k], B = q[(k + 1) % 4], n = outward(q, k), S = Math.floor((win + (inWin == null ? win : inWin)) * 2) + 1, E = [], Z = [], i, j, v, D = 12;
		for (i = 0; i < N; i++) {
			var t = 0.12 + 0.76 * i / (N - 1), bx0 = A.x + (B.x - A.x) * t, by0 = A.y + (B.y - A.y) * t, row = new Float32Array(S), sg = new Float32Array(S);
			for (j = 0; j < S; j++) {                                                                        // from win pixels outside to win pixels inside
				var o = win - j * 0.5; v = across(pl, bx0 + n.x * o, by0 + n.y * o, n.x, n.y); row[j] = v > 0 ? v : 0;
				sg[j] = v > 0 ? brighter(pl, bx0 + n.x * o, by0 + n.y * o, n.x, n.y) : 0;                       // which side is the brighter one
			}
			E.push(row); Z.push(sg);
		}
		function along(a, b) {
			var sum = 0, f, j0, fr, m;
			for (m = 0; m < N; m++) {
				f = a + (b - a) * m / (N - 1); if (f < 0) f = 0; if (f > S - 1.001) f = S - 1.001;
				j0 = f | 0; fr = f - j0; sum += E[m][j0] * (1 - fr) + E[m][j0 + 1] * fr;
			}
			return sum / N;
		}
		var G = [], a, d, c, found = [];
		for (a = 0; a < S; a++) { G.push(new Float32Array(2 * D + 1)); for (d = -D; d <= D; d++) G[a][d + D] = along(a, a + d); }
		for (a = 1; a < S - 1; a++) for (d = -D; d <= D; d++) {
			c = G[a][d + D]; if (c < minC) continue;
			if (c < G[a - 1][d + D] || c < G[a + 1][d + D]) continue;
			if (d > -D && (c < G[a][d + D - 1] || c < G[a - 1][d + D - 1] || c < G[a + 1][d + D - 1])) continue;
			if (d < D && (c < G[a][d + D + 1] || c < G[a - 1][d + D + 1] || c < G[a + 1][d + D + 1])) continue;
			found.push({ a: a, b: a + d, s: c, o: win - (a + d / 2) * 0.5 });
		}
		found.sort(function (x, y) { return y.s - x.s; });
		var keep = [];
		// One per edge, the clearest. A slanted line that touches or crosses a clearer one is that same edge seen askew, not a second edge.
		found.forEach(function (r) { if (!keep.some(function (u) { return Math.abs(u.o - r.o) < 2.5 || Math.abs(u.a - r.a) < 3 || Math.abs(u.b - r.b) < 3 || (u.a - r.a) * (u.b - r.b) < 0; })) keep.push(r); });
		var len = dist(A, B), dx = (B.x - A.x) / len, dy = (B.y - A.y) / len, out = [];
		keep.slice(0, 14).forEach(function (r) {
			var px = [], py = [], pw = [], need = Math.max(minC * 0.5, r.s * 0.3);
			for (i = 0; i < N; i++) {
				var f = r.a + (r.b - r.a) * i / (N - 1), j1 = Math.round(f), jb = j1, row2 = E[i];
				for (j = Math.max(1, j1 - 2); j <= Math.min(S - 2, j1 + 2); j++) if (row2[j] > row2[jb]) jb = j;
				if (row2[jb] < need || jb < 1 || jb > S - 2) continue;
				var off = win - jb * 0.5, den = row2[jb - 1] - 2 * row2[jb] + row2[jb + 1];
				if (den < -1e-6) off -= 0.25 * (row2[jb - 1] - row2[jb + 1]) / den;
				var t3 = 0.12 + 0.76 * i / (N - 1);
				px.push(A.x + (B.x - A.x) * t3 + n.x * off); py.push(A.y + (B.y - A.y) * t3 + n.y * off); pw.push(row2[jb]);
			}
			if (px.length < N * 0.6) return;                                                                 // it has to run along most of the side
			var fit = bestRow(px, py, pw, dx, dy, null);
			if (!fit || fit.good < N * 0.45 || fit.line.d.x * dx + fit.line.d.y * dy < 0.99) return;
			// A real edge keeps the same side brighter all the way along (even = 1). Brushwork changes from place to place (even near 0).
			var plus = 0, tot = 0, ff, jj;
			for (i = 0; i < N; i++) { ff = r.a + (r.b - r.a) * i / (N - 1); jj = Math.max(0, Math.min(S - 1, Math.round(ff))); plus += Z[i][jj]; tot += Math.abs(Z[i][jj]); }
			r.even = tot > 0 ? Math.abs(plus) / tot : 0;
			// and it stands out from what lies just beside it
			var near = [], aa; for (aa = Math.max(0, r.a - 20); aa <= Math.min(S - 1, r.a + 20); aa += 2) if (Math.abs(aa - r.a) >= 5) near.push(G[aa][Math.max(0, Math.min(2 * D, (r.b - r.a) + D))]);
			near.sort(function (x, y) { return x - y; }); r.clear = near.length ? r.s / Math.max(1, near[near.length >> 1]) : 9;
			if (r.clear < 2) return;                                                                         // brushwork and soft shadows do not stand out; the edges of a frame do
			var mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, L = fit.line;
			var tt = ((mx - L.p.x) * L.d.x + (my - L.p.y) * L.d.y);                                           // where the fitted line passes the middle of the side
			r.o = (L.p.x + L.d.x * tt - mx) * n.x + (L.p.y + L.d.y * tt - my) * n.y; r.line = L; out.push(r);
		});
		out.sort(function (x, y) { return y.o - x.o; });                                                    // from the outside in
		return out;
	}
	/* The frame of a framed work, if it has one. Give it the photo copy and the corners found so far.
	   Returns null, or { outer: the four corners of the frame, inner: the four corners of what the frame holds }. */
	/* From the edges along each of the four sides (R), the rings that go all the way round: returns the outermost and the innermost, or null. */
	function ringsOf(R, q, wMin, wMax, minC, outOnly) {
		var k, i, j;
		if (R.some(function (r) { return r.length < 2; })) return null;
		// every strip width seen on any side is tried: does each of the four sides have two clear edges that far apart, with nothing as clear between them?
		var widths = [], fams = [];
		for (k = 0; k < 4; k++) for (i = 0; i < R[k].length; i++) for (j = i + 1; j < R[k].length; j++) { var w = R[k][i].o - R[k][j].o; if (w >= wMin && w <= wMax) widths.push(w); }
		widths.sort(function (x, y) { return x - y; });
		var last = -9;
		widths.forEach(function (w0) {
			if (w0 - last < 0.75) return; last = w0;
			var pick = [], score = 0, weakest = 1e9, tol = Math.max(2.5, w0 * 0.3);
			for (k = 0; k < 4; k++) {
				var best = null;
				for (i = 0; i < R[k].length; i++) for (j = i + 1; j < R[k].length; j++) {
					var w = R[k][i].o - R[k][j].o; if (Math.abs(w - w0) > tol) continue;
					var m = Math.min(R[k][i].s, R[k][j].s), between = 0, u;
					for (u = i + 1; u < j; u++) if (R[k][u].s > between) between = R[k][u].s;
					if (between >= 0.8 * m) continue;                                                           // another edge as clear lies between: these two are not neighbours
					var sc = m - Math.abs(w - w0) * 0.5;
					if (!best || sc > best.sc) best = { i: i, j: j, m: m, sc: sc };
				}
				if (!best) return;
				pick.push(best); score += best.m; if (best.m < weakest) weakest = best.m;
			}
			if (weakest < Math.max(minC * 1.5, 10)) return;
			fams.push({ w: w0, pick: pick, score: score });
		});
		if (!fams.length) return null;
		// Start from the strip all four sides show most clearly. Its two edges are two rings round the work.
		var seed = fams[0]; fams.forEach(function (f) { if (f.score > seed.score) seed = f; });
		function ringOf(side) { var r = []; for (k = 0; k < 4; k++) { var m = R[k][seed.pick[k][side]]; r.push({ o: m.o, s: m.s, line: m.line }); } return r; }
		// Then look for the next ring further out (dir = 1) or further in (dir = -1): an edge the same step away on at least three sides.
		function step(ring, dir) {
			var gaps = [], best = null, strong = Math.max(minC * 1.5, 10);
			for (k = 0; k < 4; k++) R[k].forEach(function (r) { var g = (r.o - ring[k].o) * dir; if (g >= 3 && g <= wMax) gaps.push(g); });
			gaps.sort(function (x, y) { return x - y; });
			var prev = -9;
			gaps.forEach(function (g0) {
				if (g0 - prev < 0.75) return; prev = g0;
				var tol = Math.max(2.5, g0 * 0.3), mem = [], n = 0, score = 0;
				for (k = 0; k < 4; k++) {
					var pickd = null;
					R[k].forEach(function (r) { if (r.s < strong) return; var g = (r.o - ring[k].o) * dir; if (Math.abs(g - g0) > tol) return; var sc = r.s - Math.abs(g - g0); if (!pickd || sc > pickd.sc) pickd = { r: r, sc: sc, g: g }; });   // a faint edge is as good as none: that side gets a line the same step away
					mem.push(pickd); if (pickd) { n++; score += pickd.r.s; }
				}
				if (n < 3) return;
				if (!best || n > best.n || (n === best.n && score > best.score)) best = { mem: mem, n: n, score: score };
			});
			if (!best) return null;
			var gs = best.mem.filter(Boolean).map(function (m) { return m.g; }).sort(function (x, y) { return x - y; }), med = gs[gs.length >> 1], out = [];
			for (k = 0; k < 4; k++) {
				if (best.mem[k]) { out.push({ o: best.mem[k].r.o, s: best.mem[k].r.s, line: best.mem[k].r.line }); continue; }
				var nn = outward(q, k), L = ring[k].line;                                                   // the side that shows no such edge gets one the same step away
				out.push({ o: ring[k].o + med * dir, s: 0, line: { p: { x: L.p.x + nn.x * med * dir, y: L.p.y + nn.y * med * dir }, d: L.d } });
			}
			return out;
		}
		var outerR = ringOf('i'), innerR = ringOf('j'), nx2, guard;
		for (guard = 0; guard < 4 && (nx2 = step(outerR, 1)); guard++) outerR = nx2;
		if (!outOnly) for (guard = 0; guard < 4 && (nx2 = step(innerR, -1)); guard++) innerR = nx2;
		return { outer: outerR, inner: innerR };
	}
	SQ.frame = function (img, corners) {
		var pl = planes(img, 1), floor = noiseFloor(pl), minC = Math.max(6, floor * 3 + 3), k, R = [], q = corners;
		if (!isConvex(q)) return null;
		var wide = Math.min(dist(q[0], q[1]), dist(q[2], q[3])), high = Math.min(dist(q[1], q[2]), dist(q[3], q[0])), small = Math.min(wide, high);
		var win = Math.max(14, Math.min(90, small * 0.075));
		for (k = 0; k < 4; k++) R.push(ridges(pl, q, k, win, Math.max(48, Math.min(110, Math.round(dist(q[k], q[(k + 1) % 4]) / 8))), minC));
		var rg = ringsOf(R, q, 5, small * 0.085, minC, false);
		if (!rg) return null;
		var outer = fromLines(rg.outer.map(function (r) { return r.line; }), q), inner = fromLines(rg.inner.map(function (r) { return r.line; }), q), deep = 0;
		if (!isConvex(outer) || !isConvex(inner)) return null;
		for (k = 0; k < 4; k++) { var dd = rg.outer[k].o - rg.inner[k].o; if (dd < 3) return null; if (dd > deep) deep = dd; }
		if (deep > small * 0.16) return null;                                                             // wider than any frame this is meant for: leave it to the person
		return { outer: outer, inner: inner, width: deep };
	};
	/* A picture behind a mat sits well inside its frame, and Squared may have found the picture itself. SQ.around looks round it for the frame.
	   The photo is first pulled straight by the picture's own corners, with room on all sides; in that straight view the frame's edges run level and upright,
	   however far out they are. Returns null, or { outer: the four corners of the frame, in the photo }. */
	SQ.around = function (img, corners) {
		var q = corners, k;
		if (!isConvex(q)) return null;
		var w0 = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2, h0 = (dist(q[1], q[2]) + dist(q[0], q[3])) / 2;
		if (w0 < 60 || h0 < 60) return null;
		var sc = Math.min(1, Math.sqrt(2.4e6 / ((w0 * 2.6) * (h0 * 2.6))));                                // the straight view stays a manageable size
		var pw = w0 * sc, ph = h0 * sc, mx = Math.round(pw * 0.8), my = Math.round(ph * 0.8), W = Math.round(pw + 2 * mx), H = Math.round(ph + 2 * my);
		var Hm = SQ.homography(q, pw, ph); if (!Hm) return null;
		var T = Hm.slice(); T[2] = Hm[2] - Hm[0] * mx - Hm[1] * my; T[5] = Hm[5] - Hm[3] * mx - Hm[4] * my; T[8] = Hm[8] - Hm[6] * mx - Hm[7] * my;   // the picture sits mx, my inside the view
		function back(u, v) { var Z = T[6] * u + T[7] * v + T[8]; return Z > 1e-6 ? { x: (T[0] * u + T[1] * v + T[2]) / Z, y: (T[3] * u + T[4] * v + T[5]) / Z } : null; }
		if (!back(0, 0) || !back(W, 0) || !back(W, H) || !back(0, H)) return null;
		var flat = new Uint8ClampedArray(W * H * 4);
		SQ.warpRows(img.data, img.width, img.height, T, flat, W, 0, H, 'linear');
		var pl = planes({ width: W, height: H, data: flat }, 1), floor = noiseFloor(pl), minC = Math.max(6, floor * 3 + 3), R = [];
		var rq = [{ x: mx, y: my }, { x: mx + pw, y: my }, { x: mx + pw, y: my + ph }, { x: mx, y: my + ph }];
		for (k = 0; k < 4; k++) R.push(ridges(pl, rq, k, (k % 2 ? mx : my) - 4, Math.max(48, Math.min(110, Math.round((k % 2 ? ph : pw) / 8))), minC, 3));
		// an edge only counts where the straight view still shows the photo itself
		for (k = 0; k < 4; k++) R[k] = R[k].filter(function (r) { var nn = outward(rq, k), m = { x: (rq[k].x + rq[(k + 1) % 4].x) / 2 + nn.x * r.o, y: (rq[k].y + rq[(k + 1) % 4].y) / 2 + nn.y * r.o }, p = back(m.x, m.y); return p && p.x > 2 && p.y > 2 && p.x < img.width - 2 && p.y < img.height - 2; });
		var small = Math.min(pw, ph), rg = ringsOf(R, rq, 4, small * 0.3, minC, true);
		if (!rg) return null;
		var lines = [], far = 0;
		for (k = 0; k < 4; k++) {
			var L = rg.outer[k].line, a = back(L.p.x, L.p.y), b = back(L.p.x + L.d.x * 100, L.p.y + L.d.y * 100);
			if (!a || !b) return null;
			var len = dist(a, b) || 1; lines.push({ p: a, d: { x: (b.x - a.x) / len, y: (b.y - a.y) / len } }); far += rg.outer[k].o / 4;
		}
		if (far < small * 0.08) return null;                                                              // that close it is an ordinary frame, which SQ.frame handles
		var outer = fromLines(lines, q);
		if (!isConvex(outer)) return null;
		for (k = 0; k < 4; k++) if (outer[k].x < -2 || outer[k].y < -2 || outer[k].x > img.width + 2 || outer[k].y > img.height + 2) return null;
		var snap = SQ.frame(img, outer);                                                                  // settle it on the frame's own outer edge in the photo
		return { outer: snap ? snap.outer : outer };
	};

	/* ---------- the true shape ---------- */
	/* Width divided by height of the real rectangle, worked out from how the photo leans (needs the whole uncropped photo). */
	SQ.aspect = function (c, W, H) {
		var cx = W / 2, cy = H / 2;
		function m(p) { return [p.x - cx, p.y - cy, 1]; }
		function cr(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
		function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
		var m1 = m(c[0]), m2 = m(c[1]), m3 = m(c[3]), m4 = m(c[2]);
		var flatW = (dist(c[0], c[1]) + dist(c[3], c[2])) / 2, flatH = (dist(c[0], c[3]) + dist(c[1], c[2])) / 2, flat = flatW / flatH;
		var den2 = dot(cr(m2, m4), m3), den3 = dot(cr(m3, m4), m2);
		if (Math.abs(den2) < 1e-9 || Math.abs(den3) < 1e-9) return flat;
		var k2 = dot(cr(m1, m4), m3) / den2, k3 = dot(cr(m1, m4), m2) / den3;
		var n2 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 - 1], n3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 - 1];
		var diag = Math.sqrt(W * W + H * H);
		if (Math.abs(n2[2]) < 0.004 || Math.abs(n3[2]) < 0.004) {               // seen almost straight on: the sides say it all
			return Math.sqrt(n2[0] * n2[0] + n2[1] * n2[1]) / Math.sqrt(n3[0] * n3[0] + n3[1] * n3[1]) || flat;
		}
		var f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
		if (!(f2 > 0) || Math.sqrt(f2) < diag * 0.35 || Math.sqrt(f2) > diag * 12) return flat;   // not a believable camera: fall back
		var r2 = (n2[0] * n2[0] / f2 + n2[1] * n2[1] / f2 + n2[2] * n2[2]) / (n3[0] * n3[0] / f2 + n3[1] * n3[1] / f2 + n3[2] * n3[2]);
		var r = Math.sqrt(r2);
		return isFinite(r) && r > 0.05 && r < 20 ? r : flat;
	};
	/* The size of the finished picture in pixels: no detail of the photo is thrown away, and the shape is exactly ratio (width / height). */
	SQ.outSize = function (c, ratio, maxPixels, maxSide) {
		var w0 = Math.max(dist(c[0], c[1]), dist(c[3], c[2])), h0 = Math.max(dist(c[0], c[3]), dist(c[1], c[2]));
		var w = Math.max(w0, h0 * ratio), h = w / ratio, k;
		if (maxPixels && w * h > maxPixels) { k = Math.sqrt(maxPixels / (w * h)); w *= k; h *= k; }
		if (maxSide && Math.max(w, h) > maxSide) { k = maxSide / Math.max(w, h); w *= k; h *= k; }
		w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
		return { width: w, height: h };
	};

	/* ---------- pulling it straight ---------- */
	/* the mapping from the finished picture (0..W, 0..H) back into the photo */
	SQ.homography = function (c, W, H) {
		var src = [[0, 0], [W, 0], [W, H], [0, H]], A = [], b = [], i, u, v, x, y;
		for (i = 0; i < 4; i++) {
			u = src[i][0]; v = src[i][1]; x = c[i].x; y = c[i].y;
			A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
			A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
		}
		var hh = solve(A, b, 8);
		return hh ? hh.concat([1]) : null;
	};
	/* Draw rows y0..y1 of the finished picture into out (RGBA). src is the photo's RGBA data. smooth: 'cubic' (sharpest) or 'linear' (fast, for previews). */
	/* the same map the other way round: from the photo back onto the straightened picture. Null when it cannot be turned round. */
	SQ.invert = function (m) {
		var a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
		var A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
		if (!isFinite(det) || Math.abs(det) < 1e-12) return null;
		return [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det];
	};
	SQ.warpRows = function (src, sw, sh, Hm, out, W, y0, y1, smooth) {
		var cubic = smooth !== 'linear', x, y, o = y0 * W * 4, X, Y, Z, sx, sy, ix, iy, fx, fy, i, k, c;
		var wx = [0, 0, 0, 0], wy = [0, 0, 0, 0], maxx = sw - 1, maxy = sh - 1;
		for (y = y0; y < y1; y++) {
			var v = y + 0.5, ax = Hm[1] * v + Hm[2], ay = Hm[4] * v + Hm[5], az = Hm[7] * v + Hm[8];
			for (x = 0; x < W; x++, o += 4) {
				var u = x + 0.5;
				Z = Hm[6] * u + az; X = (Hm[0] * u + ax) / Z; Y = (Hm[3] * u + ay) / Z;
				sx = X - 0.5; sy = Y - 0.5;
				ix = Math.floor(sx); iy = Math.floor(sy); fx = sx - ix; fy = sy - iy;
				if (!cubic) {
					var x0 = ix < 0 ? 0 : ix > maxx ? maxx : ix, x1 = ix + 1 < 0 ? 0 : ix + 1 > maxx ? maxx : ix + 1;
					var yy0 = iy < 0 ? 0 : iy > maxy ? maxy : iy, yy1 = iy + 1 < 0 ? 0 : iy + 1 > maxy ? maxy : iy + 1;
					var i00 = (yy0 * sw + x0) * 4, i10 = (yy0 * sw + x1) * 4, i01 = (yy1 * sw + x0) * 4, i11 = (yy1 * sw + x1) * 4;
					var a = (1 - fx) * (1 - fy), b2 = fx * (1 - fy), c2 = (1 - fx) * fy, d2 = fx * fy;
					out[o] = src[i00] * a + src[i10] * b2 + src[i01] * c2 + src[i11] * d2 + 0.5;
					out[o + 1] = src[i00 + 1] * a + src[i10 + 1] * b2 + src[i01 + 1] * c2 + src[i11 + 1] * d2 + 0.5;
					out[o + 2] = src[i00 + 2] * a + src[i10 + 2] * b2 + src[i01 + 2] * c2 + src[i11 + 2] * d2 + 0.5;
					out[o + 3] = 255;
					continue;
				}
				// Catmull-Rom: keeps fine brushwork crisp
				wx[0] = ((-0.5 * fx + 1) * fx - 0.5) * fx; wx[1] = (1.5 * fx - 2.5) * fx * fx + 1; wx[2] = ((-1.5 * fx + 2) * fx + 0.5) * fx; wx[3] = (0.5 * fx - 0.5) * fx * fx;
				wy[0] = ((-0.5 * fy + 1) * fy - 0.5) * fy; wy[1] = (1.5 * fy - 2.5) * fy * fy + 1; wy[2] = ((-1.5 * fy + 2) * fy + 0.5) * fy; wy[3] = (0.5 * fy - 0.5) * fy * fy;
				var r = 0, g = 0, bl = 0, yy, xx, row, wgt;
				for (k = 0; k < 4; k++) {
					yy = iy - 1 + k; if (yy < 0) yy = 0; else if (yy > maxy) yy = maxy;
					row = yy * sw;
					var rr = 0, gg = 0, bb = 0;
					for (c = 0; c < 4; c++) {
						xx = ix - 1 + c; if (xx < 0) xx = 0; else if (xx > maxx) xx = maxx;
						i = (row + xx) * 4; wgt = wx[c];
						rr += src[i] * wgt; gg += src[i + 1] * wgt; bb += src[i + 2] * wgt;
					}
					r += rr * wy[k]; g += gg * wy[k]; bl += bb * wy[k];
				}
				out[o] = r < 0 ? 0 : r > 255 ? 255 : r + 0.5;
				out[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g + 0.5;
				out[o + 2] = bl < 0 ? 0 : bl > 255 ? 255 : bl + 0.5;
				out[o + 3] = 255;
			}
		}
	};
	/* Move each corner a little towards the middle (px = how far, in the photo's pixels), so no thread of wall or shadow is left along an edge of the saved picture. */
	/* ---------- colour: take the tint of the light out, and a little lighter or darker ---------- */
	function toLin(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
	function toSrgb(v) { return v <= 0 ? 0 : v >= 1 ? 255 : 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); }
	/* A spot that is white or grey in real life shows what tint the light gave the photo. Reads a small round patch at (x, y) and returns
	   { gains: [red, green, blue] }: how much each colour is turned up or down so that the spot comes out without a tint and as light as
	   it was. Or { why } when the spot cannot be read: 'dark', 'bright' (burnt out white, nothing left to measure) or 'colour'
	   (far too coloured to be something white or grey). */
	var DARK = 80;                                                // darker than this (of 255) is too dark to take as white or grey
	SQ.tintOf = function (img, x, y, radius) {
		var w = img.width, h = img.height, d = img.data, r = Math.max(1, Math.round(radius)), cx = Math.round(x), cy = Math.round(y), px = [], xx, yy, i;
		for (yy = cy - r; yy <= cy + r; yy++) for (xx = cx - r; xx <= cx + r; xx++) {
			if (xx < 0 || yy < 0 || xx >= w || yy >= h || (xx - cx) * (xx - cx) + (yy - cy) * (yy - cy) > r * r) continue;
			i = (yy * w + xx) * 4; px.push([d[i] + d[i + 1] + d[i + 2], d[i], d[i + 1], d[i + 2]]);
		}
		if (px.length < 4) return { why: 'dark' };
		px.sort(function (a, b) { return a[0] - b[0]; });
		var lo = Math.floor(px.length * 0.15), hi = Math.ceil(px.length * 0.85), R = 0, G = 0, B = 0, n = 0, sr = 0, sg = 0, sb = 0;   // specks and glints are left out
		for (i = lo; i < hi; i++) { R += toLin(px[i][1]); G += toLin(px[i][2]); B += toLin(px[i][3]); sr += px[i][1]; sg += px[i][2]; sb += px[i][3]; n++; }
		R /= n; G /= n; B /= n; sr /= n; sg /= n; sb /= n;
		if (Math.max(sr, sg, sb) >= 250) return { why: 'bright' };
		if (0.299 * sr + 0.587 * sg + 0.114 * sb < DARK || Math.min(R, G, B) <= 0.002) return { why: 'dark' };   // a dark spot is refused: black paint is hardly ever without a colour, and it would dull the whole picture
		var L = 0.2126 * R + 0.7152 * G + 0.0722 * B, gains = [L / R, L / G, L / B];
		if (Math.max(gains[0], gains[1], gains[2]) > 2.6 || Math.min(gains[0], gains[1], gains[2]) < 0.4) return { why: 'colour' };
		return { gains: gains };
	};
	/* The wall around the painting, read without a touch. quads: what is not wall (the painting, and its frame when it has one), each as
	   four corners in img's own pixels. Looks at the wall close around them, clear of the shadow beside the painting, because the light
	   on that wall is the light on the painting (further away the light is often another). Takes the middle tint of all that wall, so a
	   thing hanging beside the painting does not count. Returns { gains } as SQ.tintOf does, but only when the wall is light and close
	   to white or grey, so that it is fair to take it as a white wall in tinted light. Otherwise { why }: 'nowall' (too little wall in
	   the photo), 'dark', 'bright' (burnt out white), 'colour' (the wall has a colour of its own, or a tint too strong to tell from
	   one), 'mixed' (the wall is not one colour). A cream wall and a white wall in lamp light look the same in a photo: this cannot tell
	   them apart, and the person is told so. */
	SQ.wallTint = function (img, quads) {
		var w = img.width, h = img.height, d = img.data, close = [], wide = [], i, j, x, y;
		function grown(q, f) { var cx = 0, cy = 0, k; for (k = 0; k < 4; k++) { cx += q[k].x / 4; cy += q[k].y / 4; } return q.map(function (p) { return { x: p.x + (p.x - cx) * f, y: p.y + (p.y - cy) * f }; }); }
		for (i = 0; i < (quads || []).length; i++) if (quads[i] && quads[i].length === 4) { close.push(grown(quads[i], 0.1)); wide.push(grown(quads[i], 0.6)); }   // a tenth out: past the shadow and the edge of a frame
		function inside(q, px, py) {
			var pos = 0, neg = 0, k;
			for (k = 0; k < 4; k++) { var a = q[k], b = q[(k + 1) % 4], c = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x); if (c > 0) pos++; else if (c < 0) neg++; }
			return !(pos && neg);
		}
		function any(list, px, py) { for (var k = 0; k < list.length; k++) if (inside(list[k], px, py)) return true; return false; }
		var step = Math.max(2, Math.round(Math.sqrt(w * h / 12000))), mx = Math.max(2, Math.round(w * 0.015)), my = Math.max(2, Math.round(h * 0.015));
		var grid = 0, near = [], far = [];
		for (y = my; y < h - my; y += step) for (x = mx; x < w - mx; x += step) {
			grid++;
			if (any(close, x, y)) continue;
			var r = 0, g = 0, b = 0, n = 0, xx, yy, o;                // a small patch, so grain counts for less
			for (yy = y - 1; yy <= y + 1; yy++) for (xx = x - 1; xx <= x + 1; xx++) { o = (yy * w + xx) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++; }
			(any(wide, x, y) ? near : far).push([r / n, g / n, b / n]);
		}
		var all = near.length + far.length;
		if (all < 80 || all < grid * 0.05) return { why: 'nowall' };
		var px = near.length >= 150 ? near : near.concat(far), dark = 0, bright = 0, A = [], Bq = [], Y = [];
		for (i = 0; i < px.length; i++) {
			var p = px[i], lum = 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
			if (Math.max(p[0], p[1], p[2]) >= 250) { bright++; continue; }
			if (lum < 60) { dark++; continue; }
			var lg = toLin(p[1]); A.push(Math.log(toLin(p[0]) / lg)); Bq.push(Math.log(toLin(p[2]) / lg)); Y.push(lum);
		}
		if (bright > px.length * 0.5) return { why: 'bright' };
		if (A.length < Math.max(40, px.length * 0.25)) return { why: dark > px.length * 0.4 ? 'dark' : 'mixed' };
		function mid(v, f) { var s = Array.prototype.slice.call(v).sort(function (a, b) { return a - b; }); return s[Math.min(s.length - 1, Math.floor(s.length * f))]; }
		var ma = mid(A, 0.5), mb = mid(Bq, 0.5), ml = mid(Y, 0.5), spread = Math.max(mid(A, 0.75) - mid(A, 0.25), mid(Bq, 0.75) - mid(Bq, 0.25));
		if (spread > 0.4) return { why: 'mixed' };
		var R = Math.exp(ma), G = 1, Bl = Math.exp(mb), L = 0.2126 * R + 0.7152 * G + 0.0722 * Bl, gains = [L / R, L / G, L / Bl];
		if (Math.max(gains[0], gains[1], gains[2]) > 1.5 || Math.min(gains[0], gains[1], gains[2]) < 0.66) return { why: 'colour' };
		if (ml < 110) return { why: 'dark' };
		var gl = toLin(ml) / L;
		return { gains: gains, n: A.length, spread: spread, rgb: [Math.round(toSrgb(gl * R)), Math.round(toSrgb(gl * G)), Math.round(toSrgb(gl * Bl))] };
	};
	/* Three tables, for red, green and blue: what each value from 0 to 255 becomes. gains comes from SQ.tintOf (or null for no change),
	   light runs from -1 (darker) to 1 (lighter) and bends the middle tones, so black stays black and white stays white. */
	SQ.toneTables = function (gains, light) {
		var out = [], c, v, gam = Math.pow(2, -(light || 0) * 0.7);
		for (c = 0; c < 3; c++) {
			var t = new Uint8ClampedArray(256), g = gains ? gains[c] : 1;
			for (v = 0; v < 256; v++) t[v] = Math.round(255 * Math.pow(toSrgb(toLin(v) * g) / 255, gam));
			out.push(t);
		}
		return out;
	};
	/* put the tables to work on a run of pixels (red, green, blue, alpha bytes) */
	SQ.applyTone = function (data, tables, from, to) {
		var r = tables[0], g = tables[1], b = tables[2], i, end = to == null ? data.length : to;
		for (i = from || 0; i < end; i += 4) { data[i] = r[data[i]]; data[i + 1] = g[data[i + 1]]; data[i + 2] = b[data[i + 2]]; }
	};
	SQ.tuck = function (c, px) {
		var cx = 0, cy = 0, i;
		for (i = 0; i < 4; i++) { cx += c[i].x / 4; cy += c[i].y / 4; }
		return c.map(function (p) {
			var dx = cx - p.x, dy = cy - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1, k = Math.min(px * 1.4142, d * 0.2) / d;
			return { x: p.x + dx * k, y: p.y + dy * k };
		});
	};
	/* turn the corner order a quarter turn clockwise: what was the left side becomes the top */
	SQ.turn = function (c) { return [c[3], c[0], c[1], c[2]]; };

	/* ---------- the file ---------- */
	var CRC = null;
	function crc32(u8) {
		var i, k, c;
		if (!CRC) { CRC = new Uint32Array(256); for (i = 0; i < 256; i++) { c = i; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[i] = c >>> 0; } }
		c = 0xFFFFFFFF;
		for (i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8);
		return (c ^ 0xFFFFFFFF) >>> 0;
	}
	function utf8(s) {
		if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
		var e = unescape(encodeURIComponent(s)), u = new Uint8Array(e.length), i;
		for (i = 0; i < e.length; i++) u[i] = e.charCodeAt(i);
		return u;
	}
	function fromUtf8(u) {
		if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(u);
		var s = '', i; for (i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
		return decodeURIComponent(escape(s));
	}
	/* Write the real size into a JPEG: pixels per inch in its header, and the size itself as a short note our other tools can read.
	   meta = { h, w, d, unit } (numbers, unit 'in' or 'cm'). Nothing else is added: no name, no place, no credit. */
	SQ.stampJpeg = function (u8, meta, pxW) {
		if (!u8 || u8.length < 4 || u8[0] !== 0xFF || u8[1] !== 0xD8) return u8;
		var hasSize = meta && meta.w > 0 && meta.h > 0, inches = hasSize ? (meta.unit === 'cm' ? meta.w / 2.54 : meta.w) : 0;
		var dpi = hasSize ? Math.max(1, Math.min(65535, Math.round(pxW / inches))) : 0;
		var parts = [], pos = 2, jfif = null;
		if (u8[2] === 0xFF && u8[3] === 0xE0 && u8[6] === 0x4A && u8[7] === 0x46 && u8[8] === 0x49 && u8[9] === 0x46) {
			var len = (u8[4] << 8) | u8[5];
			jfif = u8.slice(2, 4 + len); pos = 4 + len;
		}
		if (!jfif) jfif = new Uint8Array([0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
		if (dpi) { jfif[11] = 1; jfif[12] = dpi >> 8; jfif[13] = dpi & 255; jfif[14] = dpi >> 8; jfif[15] = dpi & 255; }
		parts.push(new Uint8Array([0xFF, 0xD8]), jfif);
		if (hasSize) {
			var note = { size: { h: meta.h, w: meta.w, unit: meta.unit === 'cm' ? 'cm' : 'in' } };
			if (meta.d > 0) note.size.d = meta.d;
			if (meta.painting && meta.painting.h > 0 && meta.painting.w > 0) note.size.painting = { h: meta.painting.h, w: meta.painting.w };   // the painting alone, when the size above includes its frame
			var body = utf8('size ' + JSON.stringify(note.size)), seg = new Uint8Array(4 + body.length);
			seg[0] = 0xFF; seg[1] = 0xFE; seg[2] = (body.length + 2) >> 8; seg[3] = (body.length + 2) & 255; seg.set(body, 4);
			parts.push(seg);
		}
		parts.push(u8.subarray(pos));
		var total = 0, i, out, o = 0;
		for (i = 0; i < parts.length; i++) total += parts[i].length;
		out = new Uint8Array(total);
		for (i = 0; i < parts.length; i++) { out.set(parts[i], o); o += parts[i].length; }
		return out;
	};
	/* Read the size note back out of a JPEG made by Squared. Returns { h, w, d, unit } or null. */
	SQ.readSize = function (u8) {
		if (!u8 || u8[0] !== 0xFF || u8[1] !== 0xD8) return null;
		var pos = 2, len, mk;
		while (pos + 4 <= u8.length && u8[pos] === 0xFF) {
			mk = u8[pos + 1];
			if (mk === 0xDA || mk === 0xD9) break;
			len = (u8[pos + 2] << 8) | u8[pos + 3];
			if (mk === 0xFE) {
				try {
					var s = fromUtf8(u8.subarray(pos + 4, pos + 2 + len));
					if (s.indexOf('size ') === 0) { var o = JSON.parse(s.slice(5)); if (o && o.w > 0 && o.h > 0) return o; }
				} catch (e) {}
			}
			pos += 2 + len;
		}
		return null;
	};
	/* a plain zip file (the pictures are stored as they are, JPEGs do not get smaller). files = [{ name, data: Uint8Array }] */
	SQ.zip = function (files, when) {
		var d = when || new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
		var date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
		var chunks = [], central = [], offset = 0, i;
		function u16(a, p, v) { a[p] = v & 255; a[p + 1] = (v >>> 8) & 255; }
		function u32(a, p, v) { a[p] = v & 255; a[p + 1] = (v >>> 8) & 255; a[p + 2] = (v >>> 16) & 255; a[p + 3] = (v >>> 24) & 255; }
		for (i = 0; i < files.length; i++) {
			var name = utf8(files[i].name), data = files[i].data, crc = crc32(data);
			var lh = new Uint8Array(30 + name.length);
			u32(lh, 0, 0x04034b50); u16(lh, 4, 20); u16(lh, 6, 0x0800); u16(lh, 8, 0); u16(lh, 10, time); u16(lh, 12, date);
			u32(lh, 14, crc); u32(lh, 18, data.length); u32(lh, 22, data.length); u16(lh, 26, name.length); u16(lh, 28, 0); lh.set(name, 30);
			var ch = new Uint8Array(46 + name.length);
			u32(ch, 0, 0x02014b50); u16(ch, 4, 20); u16(ch, 6, 20); u16(ch, 8, 0x0800); u16(ch, 10, 0); u16(ch, 12, time); u16(ch, 14, date);
			u32(ch, 16, crc); u32(ch, 20, data.length); u32(ch, 24, data.length); u16(ch, 28, name.length); u32(ch, 42, offset); ch.set(name, 46);
			chunks.push(lh, data); central.push(ch); offset += lh.length + data.length;
		}
		var csize = 0; for (i = 0; i < central.length; i++) csize += central[i].length;
		var end = new Uint8Array(22);
		u32(end, 0, 0x06054b50); u16(end, 8, files.length); u16(end, 10, files.length); u32(end, 12, csize); u32(end, 16, offset);
		var all = chunks.concat(central, [end]), total = 0, out, o = 0;
		for (i = 0; i < all.length; i++) total += all[i].length;
		out = new Uint8Array(total);
		for (i = 0; i < all.length; i++) { out.set(all[i], o); o += all[i].length; }
		return out;
	};
	/* a tidy file name from the photo's own name: letters, digits, spaces, dots, dashes and underscores only */
	SQ.fileName = function (original, tail) {
		var base = String(original || '').replace(/\.[A-Za-z0-9]{2,5}$/, '');
		try { base = base.replace(/[^\p{L}\p{N} ._-]+/gu, ' '); } catch (e) { base = base.replace(/[^A-Za-z0-9 ._-]+/g, ' '); }
		base = base.replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '');
		if (base.length > 60) { base = base.slice(0, 60); var sp = base.lastIndexOf(' '); if (sp > 30) base = base.slice(0, sp); }
		base = base.replace(/[ ._-]+$/, '');
		return (base || 'painting') + ' ' + tail + '.jpg';
	};
	SQ._ = { lineQuads: lineQuads, noiseFloor: noiseFloor, planes: planes, floodBg: floodBg, wallDistance: wallDistance, hullOf: hullOf, bigQuad: bigQuad, refineQuad: refineQuad, quadArea: quadArea, crc32: crc32 };
	return SQ;
});
