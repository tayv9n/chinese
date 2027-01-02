/* Scheduler. Anki's classic SM-2 rules, kept free of any page code so it can be tested on its own.
   A card's state is one object:
   s: 0 new, 1 learning, 2 review, 3 relearning, 4 already known, 5 binned
   d: due. A timestamp (ms) while learning or relearning, a day number while in review
   v: interval in days   e: ease   r: reviews   l: lapses   p: learning step
   f: day first seen     t: last change (ms), used to merge two devices */
(function (root) {
  "use strict";
  var NEW = 0, LEARN = 1, REVIEW = 2, RELEARN = 3, KNOWN = 4, BINNED = 5;
  var MIN = 60000, DAY = 86400000;
  var CFG = {
    learnSteps: [1, 10], relearnSteps: [10], gradDays: 1, easyDays: 4,
    startEase: 2.5, minEase: 1.3, hardMul: 1.2, easyMul: 1.3, lapseMul: 0,
    maxDays: 36500, leech: 8, aheadMin: 20, rolloverHour: 0, matureDays: 21
  };

  // Local calendar day as a whole number. The study day turns over at local midnight (Anki waits until 4 am, which hides the new day from anyone up late).
  function dayOf(ms) {
    var d = new Date(ms - CFG.rolloverHour * 3600000);
    return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
  }
  function dayKey(n) { return new Date(n * DAY).toISOString().slice(0, 10); } // n is already a local day
  function keyDay(k) { return Math.round(Date.parse(k + "T00:00:00Z") / DAY); }

  function blank() { return { s: NEW, d: 0, v: 0, e: CFG.startEase, r: 0, l: 0, p: 0, f: 0, t: 0 }; }

  // Spread intervals a little so cards learned together drift apart. Same card, same answer every time.
  function fuzz(v, seed) {
    if (v < 3) return v;
    var range = v < 7 ? 1 : v < 20 ? Math.max(1, Math.round(v * 0.15)) : Math.max(2, Math.round(v * 0.08));
    var x = Math.sin(seed * 12.9898 + v * 78.233) * 43758.5453;
    x -= Math.floor(x);
    return v - range + Math.floor(x * (2 * range + 1));
  }

  function review(c, days, day) {
    c.s = REVIEW; c.v = Math.min(CFG.maxDays, Math.max(1, Math.round(days))); c.d = day + c.v; c.p = 0;
  }
  function inMinutes(c, state, step, min, now) { c.s = state; c.p = step; c.d = now + min * MIN; }

  function reviewDays(c, day, seed) {
    var late = Math.max(0, day - c.d);
    var hard = Math.max(c.v + 1, Math.round(c.v * CFG.hardMul));
    var good = Math.max(hard + 1, Math.round((c.v + late / 2) * c.e));
    var easy = Math.max(good + 1, Math.round((c.v + late) * c.e * CFG.easyMul));
    hard = Math.max(c.v + 1, fuzz(hard, seed));
    good = Math.max(hard + 1, fuzz(good, seed + 1));
    easy = Math.max(good + 1, fuzz(easy, seed + 2));
    return [0, hard, good, easy];
  }

  // grade: 0 again, 1 hard, 2 good, 3 easy. Returns a new state and leaves the old one alone, so undo is exact.
  function answer(card, grade, now, seed) {
    var c = Object.assign(blank(), card), day = dayOf(now);
    c.t = now; c.r += 1;
    if (!c.f) c.f = day;
    if (c.s === NEW) { c.s = LEARN; c.p = 0; }
    if (c.s === LEARN) {
      var st = CFG.learnSteps;
      if (grade === 0) inMinutes(c, LEARN, 0, st[0], now);
      else if (grade === 1) inMinutes(c, LEARN, c.p, c.p === 0 && st.length > 1 ? (st[0] + st[1]) / 2 : st[c.p], now);
      else if (grade === 2) { if (c.p + 1 < st.length) inMinutes(c, LEARN, c.p + 1, st[c.p + 1], now); else review(c, CFG.gradDays, day); }
      else review(c, fuzz(CFG.easyDays, seed), day);
    } else if (c.s === RELEARN) {
      var rs = CFG.relearnSteps;
      if (grade === 0) inMinutes(c, RELEARN, 0, rs[0], now);
      else if (grade === 1) inMinutes(c, RELEARN, c.p, rs[c.p] * 1.5, now);
      else if (grade === 2) { if (c.p + 1 < rs.length) inMinutes(c, RELEARN, c.p + 1, rs[c.p + 1], now); else review(c, c.v, day); }
      else review(c, c.v + 1, day);
    } else if (c.s === REVIEW) {
      if (grade === 0) {
        c.l += 1; c.e = Math.max(CFG.minEase, c.e - 0.2);
        c.v = Math.max(1, Math.round(c.v * CFG.lapseMul));
        inMinutes(c, RELEARN, 0, CFG.relearnSteps[0], now);
      } else {
        var d = reviewDays(c, day, seed + c.r);
        if (grade === 1) c.e = Math.max(CFG.minEase, c.e - 0.15);
        if (grade === 3) c.e += 0.15;
        review(c, d[grade], day);
      }
    }
    c.e = Math.round(c.e * 100) / 100;
    return c;
  }

  function label(card, grade, now, seed) {
    var c = answer(card, grade, now, seed);
    if (c.s === LEARN || c.s === RELEARN) { var m = Math.round((c.d - now) / MIN); return (m < 1 ? "<1" : m) + "m"; }
    var v = c.v;
    return v < 30 ? v + "d" : v < 365 ? (v / 30.4).toFixed(1).replace(/\.0$/, "") + "mo" : (v / 365).toFixed(1).replace(/\.0$/, "") + "y";
  }

  /* What is waiting. cards: array of states in teaching order (null when never seen).
     opt: {newLeft, revLeft, now, skip: {index: true}, words: how many of the cards are the word deck, first: new cards to
     teach before any new word and outside the daily number (an opened grammar lesson)} */
  function queues(cards, opt) {
    var now = opt.now, day = dayOf(now), skip = opt.skip || {}, learn = [], rev = [], fresh = [], words = opt.words === undefined ? cards.length : opt.words;
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (skip[i]) continue;
      if (!c || c.s === NEW) { if (i < words && fresh.length < opt.newLeft) fresh.push(i); }
      else if (c.s === LEARN || c.s === RELEARN) learn.push(i);
      else if (c.s === REVIEW && c.d <= day) rev.push(i);
    }
    fresh = (opt.first || []).filter(function (i) { return !skip[i]; }).concat(fresh);
    learn.sort(function (a, b) { return cards[a].d - cards[b].d; });
    // Most overdue first, relative to interval, so a backlog costs as little memory as possible.
    rev.sort(function (a, b) { return (day - cards[b].d) / cards[b].v - (day - cards[a].d) / cards[a].v || a - b; });
    rev = rev.slice(0, Math.max(0, opt.revLeft));
    return { learn: learn, rev: rev, fresh: fresh };
  }

  // Next card: learning cards that are ready, then reviews with new cards spread among them, then learn ahead.
  function next(cards, opt) {
    var q = queues(cards, opt), now = opt.now, last = opt.last;
    var ready = q.learn.filter(function (i) { return cards[i].d <= now; });
    var pick = function (a) { return a.length > 1 && a[0] === last ? a[1] : a[0]; };
    if (ready.length && !(ready.length === 1 && ready[0] === last && (q.rev.length || q.fresh.length))) return { i: pick(ready), q: q };
    if (q.rev.length || q.fresh.length) {
      var takeNew;
      if (!q.rev.length) takeNew = true;
      else if (!q.fresh.length) takeNew = false;
      else { var gap = Math.max(1, Math.round(q.rev.length / q.fresh.length)); takeNew = (opt.sinceNew || 0) >= gap; }
      return { i: pick(takeNew ? q.fresh : q.rev), q: q };
    }
    var ahead = q.learn.filter(function (i) { return cards[i].d <= now + CFG.aheadMin * MIN; });
    if (ahead.length) return { i: pick(ahead), q: q };
    return { i: -1, q: q };
  }

  root.SRS = { NEW: NEW, LEARN: LEARN, REVIEW: REVIEW, RELEARN: RELEARN, KNOWN: KNOWN, BINNED: BINNED, CFG: CFG,
    dayOf: dayOf, dayKey: dayKey, keyDay: keyDay, blank: blank, answer: answer, label: label, queues: queues, next: next };
})(typeof window !== "undefined" ? window : globalThis);
