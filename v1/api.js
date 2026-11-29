/*!
 * reBOTCHA widget v2.0 —— 可嵌入的反向人机验证组件
 *
 * 一个 script + 一个 div 即可，和 reCAPTCHA 的用法同形：
 *   <script src="/rebotcha-widget.js" defer></script>
 *   <div data-rebotcha></div>
 *
 * 特点：
 *   - Shadow DOM 隔离，宿主页面的 CSS 进不来，组件的 CSS 也出不去
 *   - 不用 iframe，不加载整页，不发起任何网络请求
 *   - 复选框内联（304×78，同 reCAPTCHA），题目走页面中央的浮层
 *   - 四道随机数学题在浏览器里现场生成、现场判分
 *
 * JS API：
 *   reBOTCHA.getResponse(el?)   -> token，未通过返回 ''
 *   reBOTCHA.reset(el?)         -> 重置
 *   reBOTCHA.ready(fn)          -> DOM 就绪且已扫描后回调
 *   reBOTCHA.render(el)         -> 手动挂载（动态插入时自动挂载，一般不用）
 *   reBOTCHA.version
 *
 * 事件（挂在宿主 div 上）：
 *   rebotcha:success  e.detail = {token, score, solvedMs, results}
 *   rebotcha:reset
 *
 * 属性：
 *   data-rebotcha              标记，自动挂载
 *   data-mode="modal|inline"   默认 modal（浮层）；inline 就地展开，适合已在自己弹窗里
 *   data-callback="fnName"     通过后调用 window.fnName(token, detail)
 *   data-input="fieldName"     通过后向宿主写入同名隐藏 input
 *   data-label="我不是人类"     复选框文案
 */
(function () {
  'use strict';

  var VERSION = '2.0.0';
  if (window.reBOTCHA && window.reBOTCHA.version === VERSION) return;

  /* ================================================================== */
  /* 数学引擎                                                            */
  /* ================================================================== */
  var LUCAS_P = 1000003;
  var lucasFact = null;
  var lucasInvFact = null;

  function ri(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function bigDigits(digits) {
    var s = String(ri(1, 9));
    for (var i = 1; i < digits; i++) s += String(ri(0, 9));
    return BigInt(s);
  }

  function modPow(b, e, m) {
    b %= m;
    var r = 1n;
    while (e > 0n) {
      if (e & 1n) r = r * b % m;
      b = b * b % m;
      e >>= 1n;
    }
    return r;
  }

  function factorialBig(n) {
    var r = 1n;
    for (var i = 2; i <= n; i++) r *= BigInt(i);
    return r;
  }

  function digitSum(x) {
    var s = x.toString(), t = 0;
    for (var i = 0; i < s.length; i++) t += s.charCodeAt(i) - 48;
    return t;
  }

  function detBig(mat) {
    var n = mat.length;
    var a = mat.map(function (row) { return row.slice(); });
    var sign = 1n, prev = 1n;
    for (var k = 0; k < n - 1; k++) {
      if (a[k][k] === 0n) {
        var p = -1;
        for (var i = k + 1; i < n; i++) {
          if (a[i][k] !== 0n) { p = i; break; }
        }
        if (p < 0) return 0n;
        var t = a[k]; a[k] = a[p]; a[p] = t;
        sign = -sign;
      }
      for (var r2 = k + 1; r2 < n; r2++) {
        for (var c = k + 1; c < n; c++) {
          a[r2][c] = (a[r2][c] * a[k][k] - a[r2][k] * a[k][c]) / prev;
        }
        a[r2][k] = 0n;
      }
      prev = a[k][k];
    }
    return sign * a[n - 1][n - 1];
  }

  function powModSmall(b, e, m) {
    var r = 1;
    b %= m;
    while (e > 0) {
      if (e & 1) r = (r * b) % m;
      b = (b * b) % m;
      e = Math.floor(e / 2);
    }
    return r;
  }

  function lucasTables() {
    if (lucasFact) return;
    var p = LUCAS_P;
    var fact = new Uint32Array(p);
    fact[0] = 1;
    var acc = 1;
    for (var i = 1; i < p; i++) { acc = acc * i % p; fact[i] = acc; }
    var inv = new Uint32Array(p);
    inv[p - 1] = powModSmall(fact[p - 1], p - 2, p);
    for (var j = p - 1; j > 0; j--) inv[j - 1] = inv[j] * j % p;
    lucasFact = fact;
    lucasInvFact = inv;
  }

  function smallComb(a, b) {
    if (b < 0 || b > a) return 0;
    var p = LUCAS_P;
    return lucasFact[a] * lucasInvFact[b] % p * lucasInvFact[a - b] % p;
  }

  function combModLucas(n, k) {
    if (k < 0n || k > n) return 0n;
    lucasTables();
    var res = 1, p = LUCAS_P, base = BigInt(p);
    while (n > 0n || k > 0n) {
      var a = Number(n % base), b = Number(k % base);
      if (b > a) return 0n;
      res = res * smallComb(a, b) % p;
      n /= base;
      k /= base;
    }
    return BigInt(res);
  }

  /* ---------------- 四类题目 ---------------- */

  function buildPowmod() {
    var a = bigDigits(ri(9, 13));
    var b = bigDigits(ri(10, 13));
    var m = bigDigits(ri(9, 10));
    if (m < 100000n) m += 100000n;
    return {
      kind: 'powmod',
      short: '数论 · 模幂',
      title: '数论 · MODULAR EXPONENTIATION',
      sub: '求值并输入精确结果',
      answer: modPow(a, b, m).toString(),
      body:
        '<div class="formula">a^b mod m</div>' +
        '<pre class="pre">a = ' + a + '\nb = ' + b + '\nm = ' + m + '</pre>'
    };
  }

  function buildFactsum() {
    var n = ri(130, 280);
    var f = factorialBig(n);
    return {
      kind: 'factsum',
      short: '大数 · 数字和',
      title: '大数 · DIGIT SUM',
      sub: '求值并输入精确结果',
      answer: String(digitSum(f)),
      body:
        '<div class="formula">S( n! )</div>' +
        '<pre class="pre">n = ' + n + '</pre>' +
        '<div class="note">S(x) 表示 x 的十进制表示中所有数字之和。' +
        '本题中 n! 是一个 ' + f.toString().length + ' 位的整数。</div>'
    };
  }

  function buildDet() {
    var n = 7;
    var mat, rows, d, guard = 0;
    do {
      mat = [];
      rows = '';
      for (var i = 0; i < n; i++) {
        var row = [];
        rows += '<div class="mx-row">';
        for (var j = 0; j < n; j++) {
          var v = BigInt(ri(-99, 99));
          row.push(v);
          rows += '<span>' + v.toString() + '</span>';
        }
        rows += '</div>';
        mat.push(row);
      }
      d = detBig(mat);
      guard++;
    } while (d === 0n && guard < 20);

    return {
      kind: 'det',
      short: '线性代数 · 行列式',
      title: '线性代数 · DETERMINANT',
      sub: '计算 7×7 整数矩阵的行列式',
      answer: d.toString(),
      body: '<div class="mx">' + rows + '</div>'
    };
  }

  function buildBinom() {
    // 逐位构造 k，保证 Lucas 展开每项非零，避免答案退化成 0
    var n = bigDigits(ri(11, 12));
    var digits = [], t = n;
    var base = BigInt(LUCAS_P);
    while (t > 0n) { digits.push(Number(t % base)); t /= base; }

    var last = digits.length - 1;
    var kd = digits.map(function (d, i) {
      if (i === last) return d >= 2 ? ri(1, d - 1) : 1;
      return ri(0, d);
    });
    function rebuild(arr) {
      var acc = 0n;
      for (var i = arr.length - 1; i >= 0; i--) acc = acc * base + BigInt(arr[i]);
      return acc;
    }
    var k = rebuild(kd);
    if (k >= n) {
      for (var j = 0; j < kd.length; j++) {
        if (kd[j] > 0) { kd[j] -= 1; break; }
      }
      k = rebuild(kd);
    }

    return {
      kind: 'binom',
      short: '组合数学 · 取模',
      title: '组合数学 · BINOMIAL MOD P',
      sub: '计算组合数对质数取模的结果',
      answer: combModLucas(n, k).toString(),
      body:
        '<div class="formula">C(n, k) mod p</div>' +
        '<pre class="pre">n = ' + n + '\nk = ' + k + '\np = ' + LUCAS_P + '</pre>'
    };
  }

  var BUILDERS = [buildPowmod, buildFactsum, buildDet, buildBinom];

  function buildProblems() {
    return BUILDERS.map(function (fn) { return fn(); });
  }

  /* ---------------- 判分 ---------------- */

  function normalize(raw) {
    var s = String(raw == null ? '' : raw).trim().replace(/[\s,，_]/g, '');
    if (!s) return '';
    var neg = false;
    if (s.charAt(0) === '-' || s.charAt(0) === '−') { neg = true; s = s.slice(1); }
    else if (s.charAt(0) === '+') { s = s.slice(1); }
    if (!/^\d+$/.test(s)) return 'INVALID';
    s = s.replace(/^0+(?=\d)/, '');
    return (neg ? '-' : '') + s;
  }

  function judge(raw, answer) {
    var v = normalize(raw);
    if (!v) return { pass: false, detail: '未作答' };
    if (v === 'INVALID') return { pass: false, detail: '输入格式不是整数' };
    if (v === answer) return { pass: true, detail: '精确匹配' };
    return { pass: false, detail: '答案错误' };
  }

  /* ---------------- token ---------------- */

  function fnv1a(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  function b64url(str) {
    try {
      return btoa(unescape(encodeURIComponent(str)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } catch (e) {
      return fnv1a(str);
    }
  }

  function issueToken(score, results) {
    var payload = {
      v: 2,
      iat: Date.now(),
      score: score,
      pass: results.filter(function (r) { return r.pass; }).length,
      total: results.length,
      n: Math.random().toString(36).slice(2, 10)
    };
    var body = b64url(JSON.stringify(payload));
    return 'RB2.' + body + '.' + fnv1a(body + '|rebotcha');
  }

  /* ================================================================== */
  /* 样式（注入到每个 shadow root）                                       */
  /* ================================================================== */

  var CSS = [
    /* ---------- 设计令牌：Turnstile 式 ---------- */
    ':host{display:inline-block;contain:layout style;',
      '--rb-orange:#f6821f;--rb-orange-d:#dd6f0f;--rb-ink:#313131;--rb-sub:#6b7280;',
      '--rb-line:#e3e3e3;--rb-line-2:#cfcfcf;--rb-bg:#ffffff;--rb-soft:#f7f7f5;',
      '--rb-ok:#16a34a;--rb-bad:#dc2626;--rb-r:4px;',
      '--rb-font:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,',
      '"PingFang SC","Microsoft YaHei",sans-serif}',
    '@media (prefers-color-scheme:dark){:host{--rb-ink:#f2f2f2;--rb-sub:#9ca3af;--rb-line:#2f2f2f;',
      '--rb-line-2:#454545;--rb-bg:#1d1d1d;--rb-soft:#262626}}',
    ':host([data-theme="light"]){--rb-ink:#313131;--rb-sub:#6b7280;--rb-line:#e3e3e3;',
      '--rb-line-2:#cfcfcf;--rb-bg:#ffffff;--rb-soft:#f7f7f5}',
    ':host([data-theme="dark"]){--rb-ink:#f2f2f2;--rb-sub:#9ca3af;--rb-line:#2f2f2f;',
      '--rb-line-2:#454545;--rb-bg:#1d1d1d;--rb-soft:#262626}',

    /* ---------- 根元素重置（切断宿主继承） ---------- */
    '.card,.dialog{all:initial;display:block;box-sizing:border-box;font-family:var(--rb-font);',
      'font-size:14px;line-height:1.45;color:var(--rb-ink);text-align:left;',
      '-webkit-font-smoothing:antialiased}',
    '*{box-sizing:border-box}',

    /* ---------- 内联卡片 ---------- */
    '.card{position:relative;width:300px;max-width:100%;background:var(--rb-bg);',
      'border:1px solid var(--rb-line);border-radius:var(--rb-r);overflow:hidden;',
      'transition:border-color .15s}',
    '.card:hover{border-color:var(--rb-line-2)}',
    '.row{display:flex;align-items:center;gap:11px;min-height:63px;padding:0 12px;position:relative}',
    '.box{width:24px;height:24px;flex:0 0 24px;border:2px solid var(--rb-line-2);border-radius:3px;',
      'background:transparent;cursor:pointer;display:grid;place-items:center;padding:0;margin:0;',
      'transition:border-color .15s;appearance:none}',
    '.box:hover{border-color:var(--rb-orange)}',
    '.box.busy{border-color:var(--rb-orange)}',
    '.box.done{border-color:transparent}',
    '.box.done svg{color:var(--rb-ok)}',
    '.spin{width:15px;height:15px;border-radius:50%;border:2px solid rgba(246,130,31,.25);',
      'border-top-color:var(--rb-orange);animation:spin .7s linear infinite}',
    '@keyframes spin{to{transform:rotate(360deg)}}',
    '.txt{flex:1;min-width:0}',
    '.txt b{display:block;font-size:13px;font-weight:400;color:var(--rb-ink);letter-spacing:.1px;',
      'white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.txt small{display:block;font-size:11px;color:var(--rb-sub);margin-top:2px}',
    '.brand{display:flex;flex-direction:column;align-items:flex-end;justify-content:center;',
      'gap:2px;flex:0 0 auto;padding-left:10px}',
    '.wm{display:flex;align-items:center;gap:4px;font-size:10.5px;font-weight:600;',
      'letter-spacing:.2px;color:var(--rb-ink)}',
    '.wm svg{color:var(--rb-orange);display:block}',
    '.ln{font-size:8.5px;color:var(--rb-sub);letter-spacing:.3px;white-space:nowrap}',

    /* ---------- 浮层 ---------- */
    '.overlay{position:fixed;inset:0;z-index:2147483000;display:none;place-items:center;padding:20px;',
      'background:rgba(17,24,39,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px)}',
    '.overlay.open{display:grid;animation:fade .15s ease both}',
    '@keyframes fade{from{opacity:0}to{opacity:1}}',
    '.dialog{position:relative;width:420px;max-width:100%;max-height:92vh;overflow:auto;',
      'background:var(--rb-bg);border:1px solid var(--rb-line);border-radius:10px;',
      'box-shadow:0 20px 48px rgba(17,24,39,.28);animation:pop .18s ease both}',
    '@keyframes pop{from{opacity:0;transform:translateY(8px) scale(.99)}to{opacity:1;transform:none}}',
    ':host([data-mode="inline"]){display:block}',
    ':host([data-mode="inline"]) .card{width:100%}',

    /* ---------- 顶栏 ---------- */
    '.bar2{display:flex;align-items:center;gap:7px;padding:13px 44px 13px 16px;',
      'border-bottom:1px solid var(--rb-line)}',
    '.bar2 svg{color:var(--rb-orange);display:block}',
    '.bar2 .name{font-size:12.5px;font-weight:600;letter-spacing:.3px}',
    '.bar2 .tag{margin-left:4px;font-size:9.5px;letter-spacing:1.1px;color:var(--rb-sub);',
      'border:1px solid var(--rb-line);border-radius:3px;padding:1px 5px}',
    '.x{position:absolute;right:10px;top:10px;width:24px;height:24px;border:0;border-radius:4px;',
      'background:none;color:var(--rb-sub);font-size:13px;line-height:1;cursor:pointer;z-index:3;',
      'padding:0;appearance:none}',
    '.x:hover{background:var(--rb-soft);color:var(--rb-ink)}',

    /* ---------- 题目 ---------- */
    '.head{padding:18px 16px 10px}',
    '.head b{display:block;font-size:16px;font-weight:600;color:var(--rb-ink)}',
    '.head span{display:block;font-size:12px;color:var(--rb-sub);margin-top:5px;line-height:1.5}',
    '.bar{height:3px;background:var(--rb-line);border-radius:2px;margin-top:13px;overflow:hidden}',
    '.bar i{display:block;height:100%;background:var(--rb-orange);border-radius:2px;',
      'transition:width .35s ease}',
    '.body{padding:0 16px 14px}',
    '.qlabel{font-size:10px;letter-spacing:1.1px;text-transform:uppercase;color:var(--rb-sub);margin:0 0 8px}',
    '.formula{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;',
      'color:var(--rb-ink);background:var(--rb-soft);border:1px solid var(--rb-line);',
      'border-radius:var(--rb-r);padding:10px;text-align:center}',
    '.pre{margin:8px 0 0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;',
      'font-size:10.5px;line-height:1.85;color:var(--rb-ink);background:var(--rb-soft);',
      'border:1px solid var(--rb-line);border-radius:var(--rb-r);padding:9px 11px;',
      'white-space:pre-wrap;word-break:break-all;max-height:120px;overflow:auto}',
    '.note{font-size:10.5px;color:var(--rb-sub);line-height:1.7;margin:8px 0 0}',
    '.mx{background:var(--rb-soft);border:1px solid var(--rb-line);border-left:2px solid var(--rb-line-2);',
      'border-right:2px solid var(--rb-line-2);border-radius:var(--rb-r);padding:9px 8px;',
      'overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}',
    '.mx-row{display:grid;grid-template-columns:repeat(7,1fr);gap:3px;line-height:1.7}',
    '.mx-row span{font-size:10px;color:var(--rb-ink);text-align:right;white-space:nowrap}',
    '.in{width:100%;margin:10px 0 0;padding:10px 12px;background:var(--rb-bg);',
      'border:1px solid var(--rb-line-2);border-radius:var(--rb-r);',
      'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:14px;',
      'text-align:center;letter-spacing:1px;outline:none;color:var(--rb-ink);',
      'transition:border-color .15s,box-shadow .15s}',
    '.in:focus{border-color:var(--rb-orange);box-shadow:0 0 0 3px rgba(246,130,31,.18)}',
    '.tip{font-size:10.5px;color:var(--rb-sub);text-align:center;margin:8px 0 0}',
    '.shake{animation:shake .3s}',
    '@keyframes shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}',

    /* ---------- 按钮 ---------- */
    '.foot{display:flex;align-items:center;justify-content:space-between;gap:10px;',
      'padding:12px 16px;border-top:1px solid var(--rb-line)}',
    '.foot em{font-style:normal;font-size:11.5px;color:var(--rb-sub)}',
    '.btn{background:var(--rb-orange);color:#fff;border:1px solid var(--rb-orange);',
      'border-radius:var(--rb-r);padding:0 18px;height:34px;font-size:13px;font-weight:600;',
      'cursor:pointer;font-family:inherit;transition:background .15s,border-color .15s}',
    '.btn:hover{background:var(--rb-orange-d);border-color:var(--rb-orange-d)}',
    '.btn:disabled{background:var(--rb-soft);border-color:var(--rb-line);color:var(--rb-sub);cursor:default}',
    '.btn.ghost{background:transparent;color:var(--rb-ink);border-color:var(--rb-line-2)}',
    '.btn.ghost:hover{background:var(--rb-soft)}',

    /* ---------- 结果 ---------- */
    '.state{padding:26px 20px 22px;text-align:center}',
    '.ic{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;',
      'margin:0 auto 12px;font-size:23px;font-weight:600}',
    '.ic.ok{background:rgba(22,163,74,.1);color:var(--rb-ok);border:1px solid rgba(22,163,74,.28)}',
    '.ic.no{background:rgba(220,38,38,.08);color:var(--rb-bad);border:1px solid rgba(220,38,38,.25)}',
    '.ic.wait{background:var(--rb-soft);color:var(--rb-sub);border:1px solid var(--rb-line)}',
    '.state b{display:block;font-size:16px;font-weight:600}',
    '.state p{margin:8px 0 0;font-size:12px;color:var(--rb-sub);line-height:1.65}',
    '.acts{margin-top:18px;display:flex;gap:9px;justify-content:center}',
    '.code{display:block;margin-top:12px;padding:8px 10px;background:var(--rb-soft);',
      'border:1px solid var(--rb-line);border-radius:var(--rb-r);',
      'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:9.5px;',
      'color:var(--rb-sub);word-break:break-all;text-align:left}',
    '.list{margin:14px 0 0;text-align:left}',
    '.res{display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--rb-line)}',
    '.res:last-child{border-bottom:0}',
    '.res i{width:15px;height:15px;flex:0 0 15px;border-radius:50%;display:grid;place-items:center;',
      'font-style:normal;font-size:9px;color:#fff}',
    '.res i.y{background:var(--rb-ok)}',
    '.res i.n{background:var(--rb-bad)}',
    '.res b{font-size:11.5px;font-weight:400;color:var(--rb-ink)}',
    '.res em{margin-left:auto;font-style:normal;font-size:10px;color:var(--rb-sub)}',

    /* ---------- 判定浮层 ---------- */
    '.flash{position:absolute;inset:0;display:grid;place-items:center;align-content:center;gap:6px;',
      'background:var(--rb-bg);opacity:0;transition:opacity .18s;z-index:5;pointer-events:none}',
    '.flash.show{opacity:.97}',
    '.flash i{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;',
      'font-size:20px;font-weight:700;font-style:normal}',
    '.flash.ok i{background:rgba(22,163,74,.12);color:var(--rb-ok)}',
    '.flash.no i{background:rgba(220,38,38,.1);color:var(--rb-bad)}',
    '.flash span{font-size:11.5px;color:var(--rb-sub);padding:0 20px;text-align:center}',

    '@media (max-width:480px){.overlay{padding:12px}.dialog{width:100%;border-radius:10px}}'
  ].join('');

  /* ================================================================== */
  /* 图标                                                                */
  /* ================================================================== */

  var SVG_MARK =
    '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
    '<path d="M12 2.7l7 2.6v6.2c0 4.4-2.9 7.7-7 9.8-4.1-2.1-7-5.4-7-9.8V5.3l7-2.6z" ' +
    'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>' +
    '<path d="M8.8 12.2l2.3 2.3 4.2-4.5" fill="none" stroke="currentColor" stroke-width="1.9" ' +
    'stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var SVG_TICK =
    '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4.5 12.5l4.6 4.6L19.6 6.6" ' +
    'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var SVG_CHECK24 =
    '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">' +
    '<path d="M4.5 12.5l4.6 4.6L19.6 6.6" fill="none" stroke="currentColor" stroke-width="2.4" ' +
    'stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var SVG_X24 =
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">' +
    '<path d="M6.2 6.2l11.6 11.6M17.8 6.2L6.2 17.8" fill="none" stroke="currentColor" ' +
    'stroke-width="2.4" stroke-linecap="round"/></svg>';

  /* ================================================================== */
  /* 实例                                                                */
  /* ================================================================== */

  var instances = [];
  var active = null;      // 当前打开浮层的实例

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function injectCSS(root) {
    var style = document.createElement('style');
    style.textContent = CSS;
    root.appendChild(style);
  }

  var seq = 0;

  function mount(host, opts) {
    if (!host) return null;
    if (host.__rebotcha) return host.__rebotcha;
    if (host.hasAttribute('data-rebotcha-ready')) return host.__rebotcha || null;
    host.setAttribute('data-rebotcha-ready', '1');

    opts = opts || {};

    var inline = String(opts.mode || host.getAttribute('data-mode') || '') === 'inline';
    if (inline) host.setAttribute('data-mode', 'inline');
    var label = opts.label || host.getAttribute('data-label') || '我不是人类';
    var subLabel = opts.sublabel || host.getAttribute('data-sublabel') || 'I’m not a human';
    var callbackName = opts.callback ? '' : (host.getAttribute('data-callback') || '');
    var callbackFn = typeof opts.callback === 'function' ? opts.callback : null;
    var inputName = opts.responseFieldName || host.getAttribute('data-input') || '';

    var theme = String(opts.theme || host.getAttribute('data-theme') || '');
    if (theme === 'light' || theme === 'dark') host.setAttribute('data-theme', theme);

    // ---- 内联卡片（挂在宿主 div 里） ----
    // shadow root 不能重复 attach，移除后重新渲染时复用旧的
    var shadow = host.__rbShadow;
    if (!shadow) {
      shadow = host.attachShadow({ mode: 'open' });
      host.__rbShadow = shadow;
    } else {
      shadow.innerHTML = '';
    }
    injectCSS(shadow);

    var card = document.createElement('div');
    card.className = 'card';
    card.innerHTML =
      '<div class="row">' +
        '<button class="box" type="button" aria-label="' + esc(label) + '"></button>' +
        '<div class="txt"><b>' + esc(label) + '</b><small>' + esc(subLabel) + '</small></div>' +
        '<div class="brand">' +
          '<div class="wm">' + SVG_MARK + '<span>reBOTCHA</span></div>' +
          '<div class="ln">隐私权 · 条款</div>' +
        '</div>' +
      '</div>' +
      '<div class="panel"></div>';
    shadow.appendChild(card);

    // ---- 浮层（挂 body，避免宿主 transform/overflow 干扰） ----
    var overlay = null, overlayShadow = null, dialog = null, oHost = null;
    if (!inline) {
      oHost = document.createElement('div');
      oHost.setAttribute('aria-live', 'polite');
      oHost.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483000';
      document.body.appendChild(oHost);
      overlayShadow = oHost.attachShadow({ mode: 'open' });
      injectCSS(overlayShadow);
      overlay = document.createElement('div');
      overlay.className = 'overlay';
      overlay.innerHTML = '<div class="dialog" role="dialog" aria-modal="true" aria-label="反向人机验证"></div>';
      overlayShadow.appendChild(overlay);
      dialog = overlay.querySelector('.dialog');
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) inst.close(true);
      });
    }

    var panel = card.querySelector('.panel');
    var box = card.querySelector('.box');
    var txt = card.querySelector('.txt');

    var inst = {
      id: 'rb-' + (++seq),
      host: host,
      inline: inline,
      label: label,
      subLabel: subLabel,
      token: '',
      problems: null,
      index: 0,
      results: [],
      answers: {},
      busy: false,
      startedAt: 0,
      hiddenInput: null
    };

    if (inputName) {
      inst.hiddenInput = document.createElement('input');
      inst.hiddenInput.type = 'hidden';
      inst.hiddenInput.name = inputName;
      inst.hiddenInput.value = '';
      host.appendChild(inst.hiddenInput);
    }

    /* ---------------- 渲染 ---------------- */

    function renderIdle() {
      card.style.display = '';
      panel.style.display = 'none';
      panel.innerHTML = '';
      box.classList.remove('busy', 'done');
      box.innerHTML = '';
      txt.innerHTML = '<b>' + esc(label) + '</b><small>' + esc(subLabel) + '</small>';
      if (overlay) closeOverlay();
    }

    function renderBusy() {
      box.classList.add('busy');
      box.innerHTML = '<span class="spin"></span>';
      txt.innerHTML = '<b>正在验证</b><small>challenge in progress…</small>';
    }

    function renderDone() {
      box.classList.remove('busy');
      box.classList.add('done');
      box.innerHTML = SVG_TICK;
      txt.innerHTML = '<b>已确认：非人类</b><small>verified · not human</small>';
    }

    /* ---------------- 浮层控制 ---------------- */

    function openOverlay(html) {
      if (inline) return;
      dialog.innerHTML = html;
      overlay.classList.add('open');
      oHost.style.pointerEvents = 'auto';
      lockScroll();
      active = inst;
      bindX();
    }

    function closeOverlay() {
      if (!overlay) return;
      overlay.classList.remove('open');
      oHost.style.pointerEvents = 'none';
      unlockScroll();
      if (active === inst) active = null;
    }

    var scrollLocked = null;
    function lockScroll() {
      var de = document.documentElement;
      if (scrollLocked !== null) return;
      scrollLocked = de.style.overflow;
      de.style.overflow = 'hidden';
    }
    function unlockScroll() {
      if (scrollLocked === null) return;
      document.documentElement.style.overflow = scrollLocked;
      scrollLocked = null;
    }

    function bindX() {
      var x = (inline ? panel : dialog).querySelector('.x');
      if (x) x.addEventListener('click', function () { inst.close(true); });
    }

    function target() { return inline ? panel : dialog; }

    /* ---------------- 题目 ---------------- */

    function brandBar() {
      return '<div class="bar2">' + SVG_MARK +
        '<span class="name">reBOTCHA</span>' +
        '<span class="tag">安全验证</span>' +
        '</div>';
    }

    function problemHTML(p, pct) {
      return brandBar() +
        '<div class="head">' +
          '<b>完成安全验证</b>' +
          '<span>请计算下列题目，并输入精确的十进制结果。</span>' +
          '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
        '</div>' +
        '<div class="body">' +
          '<div class="qlabel">' + esc(p.title) + '</div>' +
          p.body +
          '<input class="in" type="text" inputmode="text" autocomplete="off" autocorrect="off" ' +
            'autocapitalize="off" spellcheck="false" maxlength="40" placeholder="输入结果"/>' +
          '<div class="tip">精确匹配，不接受近似值 · Enter 提交</div>' +
        '</div>' +
        '<div class="foot">' +
          '<em>第 ' + (inst.index + 1) + ' / ' + inst.problems.length + ' 题</em>' +
          '<button class="btn" type="button">验证</button>' +
        '</div>';
    }

    function renderQuiz() {
      var p = inst.problems[inst.index];
      var pct = Math.round(inst.index / inst.problems.length * 100);
      var html = '<button class="x" type="button" aria-label="关闭">✕</button>' + problemHTML(p, pct);

      if (inline) {
        panel.style.display = 'block';
        card.style.display = '';
        panel.innerHTML = html;
        card.querySelector('.row').style.display = 'none';
        bindX();
      } else {
        openOverlay(html);
      }

      var scope = target();
      var input = scope.querySelector('.in');
      var btn = scope.querySelector('.btn');
      setTimeout(function () { try { input.focus(); } catch (e) {} }, 50);

      function submit() {
        if (btn.disabled) return;
        var v = normalize(input.value);
        if (!v || v === 'INVALID') {
          input.classList.add('shake');
          setTimeout(function () { input.classList.remove('shake'); }, 320);
          return;
        }
        btn.disabled = true;
        btn.textContent = '校验中…';
        var res = judge(input.value, p.answer);
        inst.answers[p.id || p.kind] = normalize(input.value);

        setTimeout(function () {
          flash(res.pass, res.detail);
          setTimeout(function () {
            inst.results.push({ title: p.short, pass: res.pass, detail: res.detail });
            inst.index++;
            if (inst.index < inst.problems.length) renderQuiz();
            else finish();
          }, 620);
        }, 140);
      }

      btn.addEventListener('click', submit);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') submit();
      });
    }

    function flash(ok, text) {
      var scope = target();
      var f = document.createElement('div');
      f.className = 'flash ' + (ok ? 'ok' : 'no');
      f.innerHTML = '<i>' + (ok ? SVG_CHECK24 : SVG_X24) + '</i><span>' + esc(text) + '</span>';
      scope.appendChild(f);
      requestAnimationFrame(function () { f.classList.add('show'); });
      setTimeout(function () {
        f.classList.remove('show');
        setTimeout(function () { if (f.parentNode) f.remove(); }, 220);
      }, 620);
    }

    /* ---------------- 结束 ---------------- */

    function finish() {
      var total = inst.results.length;
      var passed = inst.results.filter(function (r) { return r.pass; }).length;
      var score = Math.min(100, 12 + inst.results.reduce(function (a, r) {
        return a + (r.pass ? 22 : 6);
      }, 0));
      var ok = passed >= 3;
      var solvedMs = Date.now() - inst.startedAt;

      if (ok) {
        inst.token = issueToken(score, inst.results);
        renderDone();
      } else {
        inst.token = '';
        if (inst.hiddenInput) inst.hiddenInput.value = '';
      }

      var rows = inst.results.map(function (r) {
        return '<div class="res"><i class="' + (r.pass ? 'y' : 'n') + '">' + (r.pass ? '✓' : '✕') + '</i>' +
          '<b>' + esc(r.title) + '</b><em>' + esc(r.detail) + '</em></div>';
      }).join('');

      var html =
        '<button class="x" type="button" aria-label="关闭">✕</button>' +
        brandBar() +
        '<div class="state">' +
          '<div class="ic ' + (ok ? 'ok' : 'no') + '">' +
            (ok ? SVG_CHECK24 : SVG_X24) + '</div>' +
          '<b>' + (ok ? '验证成功' : '验证失败') + '</b>' +
          '<p>' + (ok
            ? 'reBOTCHA 已确认本次访问由自动化程序发起。<br>机器度 ' + score +
              ' / 100 · 用时 ' + solvedMs + ' ms'
            : '检测到人类行为特征，无法完成本次验证。<br>答对 ' + passed + ' / ' + total + ' 题') + '</p>' +
          (rows ? '<div class="list">' + rows + '</div>' : '') +
          (ok && inst.token ? '<code class="code">' + esc(inst.token) + '</code>' : '') +
          '<div class="acts">' +
            (ok ? '<button class="btn" type="button" data-act="ok">完成</button>'
                : '<button class="btn ghost" type="button" data-act="close">关闭</button>' +
                  '<button class="btn" type="button" data-act="retry">重试</button>') +
          '</div>' +
        '</div>';

      if (inline) {
        panel.innerHTML = html;
        bindX();
      } else {
        openOverlay(html);
      }

      var scope = target();
      var actOk = scope.querySelector('[data-act="ok"]');
      var actClose = scope.querySelector('[data-act="close"]');
      var actRetry = scope.querySelector('[data-act="retry"]');
      if (actOk) actOk.addEventListener('click', function () { inst.close(false); });
      if (actClose) actClose.addEventListener('click', function () { inst.close(true); });
      if (actRetry) actRetry.addEventListener('click', function () { inst.start(true); });

      if (ok) {
        if (inst.hiddenInput) inst.hiddenInput.value = inst.token;
        var detail = {
          token: inst.token,
          score: score,
          solvedMs: solvedMs,
          results: inst.results.slice()
        };
        host.dispatchEvent(new CustomEvent('rebotcha:success', { detail: detail, bubbles: true }));
        if (callbackFn) {
          try { callbackFn(inst.token, detail); } catch (e) {}
        } else if (callbackName && typeof window[callbackName] === 'function') {
          try { window[callbackName](inst.token, detail); } catch (e) {}
        }
      }
    }

    /* ---------------- 对外方法 ---------------- */

    inst.start = function (retry) {
      if (inst.busy) return;
      inst.busy = true;
      inst.token = '';
      if (inst.hiddenInput) inst.hiddenInput.value = '';
      inst.index = 0;
      inst.results = [];
      inst.answers = {};
      inst.startedAt = Date.now();
      inst.problems = buildProblems();

      renderBusy();
      setTimeout(function () {
        inst.busy = false;
        renderQuiz();
      }, retry ? 60 : 420);
    };

    inst.close = function (reset) {
      if (!inline) closeOverlay();
      if (reset) inst.reset();
    };

    inst.reset = function () {
      inst.token = '';
      inst.problems = null;
      inst.index = 0;
      inst.results = [];
      inst.answers = {};
      inst.busy = false;
      if (inst.hiddenInput) inst.hiddenInput.value = '';
      if (inline) {
        var row = card.querySelector('.row');
        if (row) row.style.display = '';
        panel.style.display = 'none';
        panel.innerHTML = '';
      }
      renderIdle();
      host.dispatchEvent(new CustomEvent('rebotcha:reset', { bubbles: true }));
    };

    inst.getResponse = function () { return inst.token || ''; };

    inst.destroy = function () {
      inst.reset();
      if (oHost && oHost.parentNode) oHost.parentNode.removeChild(oHost);
      if (host.__rbShadow) host.__rbShadow.innerHTML = '';
      var idx = instances.indexOf(inst);
      if (idx >= 0) instances.splice(idx, 1);
      host.removeAttribute('data-rebotcha-ready');
      try { delete host.__rebotcha; } catch (e) { host.__rebotcha = null; }
      host.innerHTML = '';
      if (active === inst) active = null;
    };

    box.addEventListener('click', function () {
      if (inst.busy) return;
      if (inst.token) return;
      inst.start(false);
    });

    renderIdle();
    host.__rebotcha = inst;
    instances.push(inst);
    return inst;
  }

  /* ================================================================== */
  /* 全局                                                                */
  /* ================================================================== */

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (active) active.close(true);
  });

  function scan() {
    var nodes = document.querySelectorAll('[data-rebotcha], .rebotcha');
    for (var i = 0; i < nodes.length; i++) {
      if (!nodes[i].getAttribute('data-rebotcha-ready')) mount(nodes[i]);
    }
  }

  function onReady(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn);
    } else {
      setTimeout(fn, 0);
    }
  }

  function pick(arg) {
    if (arg && arg.__rebotcha) return arg.__rebotcha;
    if (typeof arg === 'string') {
      var byId = document.getElementById(arg);
      if (byId && byId.__rebotcha) return byId.__rebotcha;
      for (var i = 0; i < instances.length; i++) {
        if (instances[i].host === byId) return instances[i];
      }
    }
    if (arg && arg.nodeType === 1) return arg.__rebotcha || null;
    return instances[0] || null;
  }

  /* ---------------- 脚本参数：?render=explicit&onload=fn ---------------- */

  var selfScript = document.currentScript;
  if (!selfScript) {
    var scripts = document.getElementsByTagName('script');
    for (var si = scripts.length - 1; si >= 0; si--) {
      if (/rebotcha-widget(\.min)?\.js|api\.js/.test(scripts[si].src || '')) {
        selfScript = scripts[si];
        break;
      }
    }
  }

  var PARAMS = {};
  var SRC = (selfScript && selfScript.src) || '';
  var qs = SRC.split('?')[1];
  if (qs) {
    qs.split('&').forEach(function (pair) {
      if (!pair) return;
      var kv = pair.split('=');
      PARAMS[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
    });
  }

  var EXPLICIT = PARAMS.render === 'explicit';

  function resolve(target) {
    if (!target) return null;
    if (typeof target === 'string') {
      if (target.charAt(0) === '#' || /[.\[]/.test(target)) {
        return document.querySelector(target);
      }
      var byId = document.getElementById(target);
      if (byId) return byId;
      for (var i = 0; i < instances.length; i++) {
        if (instances[i].id === target) return instances[i].host;
      }
      return document.querySelector(target);
    }
    return target;
  }

  function pick(arg) {
    if (arg && arg.__rebotcha) return arg.__rebotcha;
    if (typeof arg === 'string') {
      for (var i = 0; i < instances.length; i++) {
        if (instances[i].id === arg || instances[i].host.id === arg) return instances[i];
      }
      var el = resolve('#' + arg);
      if (el && el.__rebotcha) return el.__rebotcha;
    }
    var node = resolve(arg);
    if (node && node.__rebotcha) return node.__rebotcha;
    return instances[0] || null;
  }

  window.reBOTCHA = {
    version: VERSION,

    /* 显式渲染：reBOTCHA.render('#slot', { theme:'dark', mode:'inline', callback }) */
    render: function (target, options) {
      var node = resolve(target);
      if (!node) return null;
      var inst = mount(node, options || {});
      return inst ? inst.id : null;
    },

    getResponse: function (arg) {
      var inst = pick(arg);
      return inst ? inst.token || '' : '';
    },

    reset: function (arg) {
      var inst = pick(arg);
      if (inst) inst.reset();
    },

    remove: function (arg) {
      var inst = pick(arg);
      if (inst && inst.destroy) inst.destroy();
    },

    ready: function (fn) {
      onReady(function () {
        if (!EXPLICIT) scan();
        try { fn(); } catch (e) {}
      });
    }
  };

  onReady(function () {
    if (!EXPLICIT) {
      scan();
      if (window.MutationObserver && document.body) {
        new MutationObserver(function () { scan(); })
          .observe(document.body, { childList: true, subtree: true });
      }
    }
    if (PARAMS.onload && typeof window[PARAMS.onload] === 'function') {
      try { window[PARAMS.onload](); } catch (e) {}
    }
  });
})();
