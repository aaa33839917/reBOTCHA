# 更新日志

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## v2.0.0 — 2026-11-29

首个公开发布版。把一个「反向人机验证」做成可嵌入的组件。

### 核心

- **四道随机数学题**，浏览器现场生成、现场判分，不预置题库：
  - 数论 · 模幂 `a^b mod m`（a、b 为 9–13 位数，只能快速幂）
  - 大数 · 数字和 `S(n!)`（n 在 130–280，结果是几百位）
  - 线性代数 · 行列式（7×7 整数矩阵，展开 5040 项）
  - 组合数学 · 取模 `C(n,k) mod 1000003`（需要 Lucas 定理）
- 四题全对机器度 100；答对三题（84 分）通过；再少判失败。
- `BigInt` 做模幂、阶乘、Bareiss 行列式；组合数逐位构造 `k`，保证结果不退化成 0。

### 组件形态

- **单文件、零依赖**：`v1/api.js`，一个 `script` + 一个 `div` 即可接入。
- **Shadow DOM 全隔离**：根元素带 `all: initial`，宿主的 `button`/`input`/`*` 规则进不来，
  组件的样式也漏不出去。实测宿主 `*{font-family:…!important}` 与 `div{line-height:2.4}` 均无法渗入。
- **两种模式**：`modal`（复选框内联、题目浮层，同 reCAPTCHA）与 `inline`（就地展开，
  适合已在自己弹窗里的场景）。
- **不需要 iframe**：不加载整页、不发网络请求、没有 sitekey。

### 外观

- 视觉语言对齐 Cloudflare Turnstile：系统字体、300×63 扁平卡片、1px 细边、
  橙色主色 `#f6821f`、等宽字体参数块。
- 明暗双主题：跟随 `prefers-color-scheme`，也可用 `data-theme="light|dark"` 强制。
- 颜色走 CSS 变量（`--rb-orange`、`--rb-ink`、`--rb-line`…），换品牌色只需覆盖变量。
- 自绘盾牌标识，未使用任何第三方商标素材。

### API

```js
reBOTCHA.render(target, options?)  // 返回 widget id
reBOTCHA.getResponse(id?)          // token
reBOTCHA.reset(id?)
reBOTCHA.remove(id?)               // 卸载后同一容器可再 render
reBOTCHA.ready(fn)
```

- 支持 `?render=explicit&onload=fn`（显式渲染，不自动扫描）。
- 自动模式扫描 `[data-rebotcha]` 与 `.rebotcha`。
- 事件：`rebotcha:success`、`rebotcha:reset`。

### 工程

- `serve.py`：本地托管服务，`/v1/api.js` 带 ETag（未改动返回 304）与 CORS。
- 示例：`index.html`、`embed-demo.html`（脏 CSS 隔离演示）、`integration.html`（只引 URL 的接入示例）。
- 附带 GitHub Pages 在线演示。

### 已知边界

- **纯前端，没有服务端校验**。token（`RB2.…`）是本地生成的凭证串，客户端可以伪造，
  服务端无法验证。它拦的是「懒得动手」的访问者，不是决心已定的攻击者。
- 答案存在于浏览器内存，打开开发者工具总能翻到。
- 没有限时。
