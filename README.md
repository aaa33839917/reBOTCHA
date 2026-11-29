# reBOTCHA · 反向人机验证组件

一个反过来的 reCAPTCHA：**不证明你是人，而是证明你不是人。**

它是**一个可嵌入的组件**，不是一个页面：一个 `script` + 一个 `div`，复选框内联在宿主页面里，
点下去题目浮在遮罩上，四道随机数学题在浏览器里现场生成、现场判分。

```
reBOTCHA/
├── v1/api.js            组件本体（唯一实现，单文件、零依赖）
├── serve.py             托管服务：把组件暴露成 /v1/api.js
├── index.html           示例页
├── embed-demo.html      样式隔离演示（宿主页面故意写脏）
├── integration.html     "第三方项目接入"示例：只引用 URL，无源码副本
├── preview/             截图
└── LICENSE              MIT
```

## 版本

当前版本 **v2.0.0**，变更记录见 [CHANGELOG.md](CHANGELOG.md)，
下载见 [Releases](https://github.com/aaa33839917/reBOTCHA/releases)。

## 在线演示

| 页面 | 地址 |
| --- | --- |
| 示例页 | https://aaa33839917.github.io/reBOTCHA/ |
| 接入示例（只引 URL） | https://aaa33839917.github.io/reBOTCHA/integration.html |
| 样式隔离演示 | https://aaa33839917.github.io/reBOTCHA/embed-demo.html |

托管脚本可以直接引用 GitHub Pages 上的这份：

```html
<script src="https://aaa33839917.github.io/reBOTCHA/v1/api.js" async defer></script>
```

## 运行托管服务

```bash
python3 serve.py --port 3099
```

| 地址 | 用途 |
| --- | --- |
| `http://<host>:3099/v1/api.js` | **组件本体**，唯一需要引用的东西 |
| `http://<host>:3099/integration.html` | 接入示例（只引 URL） |
| `http://<host>:3099/embed-demo.html` | 样式隔离演示 |
| `http://<host>:3099/v1` | 接入元信息（JSON） |

接入方不要复制任何源码，只写两个标签：

```html
<script src="http://localhost:3099/v1/api.js" async defer></script>

<div class="rebotcha" data-callback="onPassed"></div>
```

```js
function onPassed(token, detail) {
  // 拿到 token 再提交表单 / 调自己的接口
}
```

自动模式会在脚本加载后扫描 `[data-rebotcha]` 和 `.rebotcha`。
组件更新时改 `v1/api.js` 一处，所有接入方下次加载自动同步（响应带 ETag，未变则 304）。

不用 iframe，不加载整页，不发起任何网络请求，也不需要 sitekey。

## 显式渲染（推荐给弹窗类场景）

脚本地址加 `?render=explicit`，由代码决定挂载时机：

```html
<script src="http://localhost:3099/v1/api.js?render=explicit&onload=initWidget"></script>

<div id="rebotcha-slot"></div>

<script>
  function initWidget() {
    const id = reBOTCHA.render('#rebotcha-slot', {
      mode: 'inline',            // modal（默认）| inline
      theme: 'light',            // light | dark | 省略跟随系统
      callback: (token) => { /* 通过 */ }
    });
    // 需要时：reBOTCHA.reset(id) / reBOTCHA.remove(id)
  }
</script>
```

`?onload=函数名` 在组件就绪后调用，等价于 `reBOTCHA.ready(fn)`。

## 两种模式

| 模式 | 写法 | 行为 |
| --- | --- | --- |
| `modal`（默认） | `<div data-rebotcha></div>` | 复选框内联，题目浮在页面中央的遮罩上（同 reCAPTCHA） |
| `inline` | `<div data-rebotcha data-mode="inline"></div>` | 就地展开，不弹浮层 —— 适合已经在自己弹窗里的场景 |

`modal` 模式关闭方式：`Esc`、右上角 `✕`、点遮罩。`inline` 模式点 `✕` 收起。

## 外观

视觉语言对齐 Cloudflare Turnstile：系统字体、300×63 的扁平卡片、1px 细边、橙色品牌色（`#f6821f`）、
灰色辅助文案、克制的圆角与阴影。验证弹窗有顶栏（盾牌标记 + reBOTCHA + 「安全验证」）、
进度条、等宽字体参数块，以及橙色主按钮。

主题跟随 `prefers-color-scheme`，也可以用属性强制：

```html
<div data-rebotcha data-theme="dark"></div>   <!-- 或 "light" -->
```

设计令牌（shadow 内自定义属性，可按需覆盖）：

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `--rb-orange` | `#f6821f` | 主色（按钮、进度条、盾牌、聚焦环） |
| `--rb-ink` | `#313131` | 正文 |
| `--rb-sub` | `#6b7280` | 辅助文案 |
| `--rb-line` / `--rb-line-2` | `#e3e3e3` / `#cfcfcf` | 边框 |
| `--rb-ok` / `--rb-bad` | `#16a34a` / `#dc2626` | 成功 / 失败 |

## 属性

| 属性 | 说明 |
| --- | --- |
| `data-rebotcha` | 标记，脚本加载后自动挂载 |
| `data-mode` | `modal`（默认）或 `inline` |
| `data-theme` | `light` / `dark`，缺省跟随系统 |
| `data-callback` | 通过后调用 `window[名字](token, detail)` |
| `data-input` | 通过后向宿主写入同名隐藏 input（用于传统表单提交） |
| `data-label` / `data-sublabel` | 复选框文案，默认「我不是人类 / I’m not a human」 |

## JS API

```js
reBOTCHA.render(target, options?)  // 挂载，返回 widget id（'rb-1'）
reBOTCHA.getResponse(id?)          // token，未通过返回 ''
reBOTCHA.reset(id?)                // 重置，可重复验证
reBOTCHA.remove(id?)               // 卸载；同一容器可再 render
reBOTCHA.ready(fn)                 // 就绪回调
reBOTCHA.version
```

`target` 可以是 CSS 选择器、DOM 元素或容器 id；`id` 是 `render()` 的返回值，省略取第一个实例。

`options`：`mode`、`theme`、`label`、`sublabel`、`callback(token, detail)`、
`responseField`、`responseFieldName`。

事件挂在宿主元素上：

- `rebotcha:success` → `detail = { token, score, solvedMs, results }`
- `rebotcha:reset`

## 四道题

| 题目 | 形式 | 为什么人类做不了 |
| --- | --- | --- |
| 数论 · 模幂 | `a^b mod m`，a、b 是 9–13 位数 | 幂有上万亿位，只能靠快速幂 |
| 大数 · 数字和 | `S(n!)`，n 在 130–280 | n! 是几百位的大数，逐位相加无从下手 |
| 线性代数 · 行列式 | 7×7 整数矩阵（−99…99） | 展开有 5040 项，手算以小时计 |
| 组合数学 · 取模 | `C(n, k) mod 1000003`，n 到 12 位 | 需要 Lucas 定理，直接算不可能 |

四道全对机器度 100；答对三道（84 分）也算通过；再少判为失败。

## 样式隔离

组件挂在 **Shadow DOM** 里，并且根元素带 `all: initial`：

- 宿主页面的 `button`、`input`、`*` 等规则进不来
- 组件的样式也不会漏到宿主页面
- 宿主的 `!important` **也只能通过继承影响**（`:host` 规则优先级低于宿主），
  所以组件在 `.card` / `.dialog` 上重置了一遍字体、行高、颜色，实测宿主的
  `*{font-family:...!important}` 和 `div{line-height:2.4}` 都进不来

唯一的例外是宿主元素自身若带 `transform` / `filter` / `perspective`，会让 `position:fixed`
的浮层被包含；`inline` 模式不受影响。

组件整体尺寸 300×63（边框内），与 Turnstile 常规尺寸一致，默认左对齐内联，可以直接放进表单。

## 应用到已有项目（例：cloud-drive/panresolve）

原来是把整页 HTML 复制进项目、再用 iframe 加载：

```html
<!-- 旧：iframe 加载一整页，还得靠 .embed 补丁隐藏标题和页脚 -->
<iframe id="rebotcha-frame" src="/static/rebotcha.html?embed=1"></iframe>
<script>
  window.addEventListener('message', function (ev) { /* postMessage 通信 */ });
</script>
```

换成托管引用后，项目里**不再有任何组件源码**：

```html
<!-- app/templates/index.html 里一行 -->
<script src="http://localhost:3099/v1/api.js?render=explicit&onload=initRebotcha"></script>
```

```html
<!-- 删除确认弹窗里留一个空容器 -->
<div id="rebotcha-slot"></div>
```

```js
let rebotchaId = null;

function initRebotcha() {
  rebotchaId = reBOTCHA.render('#rebotcha-slot', {
    mode: 'inline',
    theme: 'light',
    callback: onRebotchaPassed,
  });
}

function openDeleteCheck(id) {
  deleteTaskId = id;
  modal.hidden = false;
  reBOTCHA.reset(rebotchaId);      // 每次打开重置，不用重新渲染
}

function onRebotchaPassed(token) { // 通过后直接删，不需要 postMessage
  const id = deleteTaskId;
  closeDeleteCheck();
  deleteTask(id);
}
```

`static/rebotcha.html` 和 `onRebotchaMessage` 的 postMessage 监听都可以删掉。
以后组件升级只改本仓库的 `v1/api.js`，接入方刷新即生效。

## 实现要点

- **随机生成**：`Math.random` 现场生成，不预置题库。
- **精确计算**：`BigInt` 做模幂、阶乘、Bareiss 行列式；组合数用 Lucas 展开，
  逐位构造 k 保证结果非零（随机取 n、k 时约七成概率直接得 0）。
- **本地判分**：答案只在闭包里，不写进 DOM、不发请求。
- **输入宽松**：允许空格、逗号、前导零、全角负号，其余精确匹配。

## 已知边界

- **纯前端，没有服务端校验**：token 只是一个本地生成的凭证串（`RB2.…`），
  客户端可以伪造，服务端无法验证。它拦的是「懒得动手」的访问者，不是决心已定的攻击者。
  要真正可信，必须由服务端出题并验签——那是另一套东西。
- 答案存在于浏览器内存，打开开发者工具总能翻到。
- 没有限时。

## 许可

MIT，见 [LICENSE](LICENSE)。组件不含任何第三方依赖，也没有复制 Cloudflare 的商标素材：
配色与版式对齐 Turnstile，标识是自绘的盾牌。
