# Unstuck（破冰步）— 演示网页

一个单文件前端演示页：输入一个模糊任务，返回三个「两分钟内能做完」的动作卡，配 120 秒倒计时和进度点亮。
纯静态，无框架、无构建步骤、无依赖。

## 组员第一次拿到代码

三条路，按你需要多少来选：

| 你要干什么 | 怎么做 | 需要装什么 |
|---|---|---|
| 只想看看页面长什么样 | 双击 `index.html` | 什么都不用装 |
| 想看完整效果（真的能拆任务） | Mac 双击 `start-mac.command`，Windows 双击 `start-windows.bat` | Python 3 |
| 想改代码 | 改 `index.html`，存盘后刷新页面 | 编辑器 + Python 3 |

只双击 `index.html` 也能打开，但那一步云端拆解走不通，会回落到预置版本。想看真实效果用第二种。

Windows 装 Python：去 python.org 下载安装，第一屏记得勾 **Add python.exe to PATH**，装完重新双击 `start-windows.bat`。

界面和逻辑全在 `index.html` 一个文件里。改之前先看下面的「界面约定」，别加圆角卡片和阴影。

改代码之前先读 `CONTRIBUTING.md`（怎么存档、怎么回退、冲突怎么解），每次改完在 `CHANGELOG.md` 记一条。


## 线上地址（任何人都能打开，不需要同一 WiFi）

https://wbapp-bggwu5fsiayy6zormtwkxj.app.workbuddy.host/?sharecode=OHCJCK5YKJ

- 语言：页面右上角的开关（地球图标 + `中文` / `EN`，当前语言高亮），同一个链接、同一个页面
- 二维码：`qr-share.png`，可直接投屏或打印，扫开就是中文界面，点右上角 `EN` 那段即切英文
- 拆解模型：WorkBuddy 云模型 **DeepSeek-V4.1-Flash**（免密钥、不限次数，通常 2–4 秒）；失败会自动换 `hunyuan-chat` / `glm-5.3-flash`，全失败才回落到免密钥通道或预置版本
- 想临时换模型：链接后加 `&model=deepseek-v4-pro`（更强、约 5 秒）或其他已开通的模型 id
- 换一步（Don't like it, swap）、重排后续步骤、整批重拆，走的也是同一个云模型，不再回落到免费通道
- 切换语言会按新语言重新拆解（已开始的步骤保留原语言），中英文结果各自缓存、互不串
- 云模型只在线上域名生效（服务端校验来源），本地用 `file://` 打开会走回落通道，演示请用线上链接
- 改了本地文件要重新发布才会同步到线上

## 怎么跑起来（本地开发）

**方式一（最快）**：Mac 双击 `start-mac.command`，Windows 双击 `start-windows.bat`，浏览器自动打开 http://localhost:8000

**方式二（命令行，任意系统）**：
```bash
cd unstuck-demo
python3 server.py            # 默认 8000 端口
python3 server.py --port 8080
```

**方式三（只看界面）**：直接双击 `index.html`，用浏览器打开。没有本地服务时也能跑，只是部分接口会走浏览器直连。

## 切换中文 / English

右上角是分段式语言开关：地球图标 + `中文` / `EN` 两个选项，当前语言高亮显示，点另一个立刻整页切换（按钮、提示、预置任务、发给模型的提示词都会跟着变）。手机上这个开关会单独占顶栏一行，不会被其他按钮挤出屏幕。

- 选择记在浏览器 localStorage，下次打开还是上次的语言。
- 也可以用 URL 参数直接开：`http://localhost:8000/?lang=en` 英文版，`?lang=zh` 中文版。课堂上要临时切英文，直接用这个链接最快。
- 已经开始的这一次拆解内容不会跟着翻译（任务名和步骤是你真实输入/模型生成的内容），只有界面框架会变。

## API key 怎么配（三选一，都行）

页面默认走**免密钥通道**，什么都不填也能演示，只是每 45 秒只能请求 1 次。

1. **页面上填（推荐，最安全）**：打开页面 → 右下角「设置」→ 填入 key 与接口地址。只存在你自己浏览器的 localStorage 里，不会写进任何文件，也不会被提交。
2. **环境变量**（key 不进文件，适合本地长期用）：
   ```bash
   API_BASE=https://api.deepseek.com/chat/completions \
   API_MODEL=deepseek-flash \
   API_KEY=你的key \
   python3 server.py
   ```
3. **config.json**（本地临时用）：填 `key` 字段即可。**这个文件不要提交到 git**，见下方约定。

> 仓库里的 `config.js`、`config.json` 的 `key` 都是空字符串。这是有意的：key 不随代码走。

## 界面约定（改样式前必须先读 `DESIGN.md`）

> **后续所有 UI 改动与新功能开发，必须先阅读并严格遵守 [`DESIGN.md`](./DESIGN.md)。**
> 该文件是界面层的唯一权威规范：设计令牌、文案与降噪铁律、交互与动效标准、验收清单都在里面。
> 本节只是摘要，与 `DESIGN.md` 冲突时以 `DESIGN.md` 为准。

界面在 v3.0.0 重构为 **Apple Liquid Glass（液态玻璃）× 极简编辑排版**。所有令牌定义在 `index.html` 的 `:root`，**规则里不写死颜色、圆角、时长**。

- **材质**：玻璃 = 半透明底 + `backdrop-filter: blur(28px) saturate(180%)` + 1px 渐变描边（上亮下柔）+ 顶部内高光 + 极淡墨色环。三件缺一不可，否则只是半透明色块。统一用 `.glass` 类。
- **画布**：珍珠白（`--canvas`）+ 三团极慢呼吸的环境光晕（杏色 / 晨雾蓝 / 暖砂）。纯白背景上玻璃会"消失"，所以光晕不是装饰，是材质能成立的前提。
- **颜色**：全 OKLCH。墨色分四级（`--ink` → `--ink-4`），`--ink-4` 只许放装饰性元信息；小字对比度下限是 `--ink-3`。
- **橘子色只能当底，不能当字**：主按钮、当前步骤序号、进度条、方印是橘子底配近白字。一屏内橘子色面积不超过 5%。
- **字体**：只用系统字（PingFang SC + 系统等宽），不引外部字体。所有数字 `tabular-nums`。
- **两块屏**：左边工序（玻璃质感、可操作），右边成稿（微磨砂纸面、只增不改）。完成一步，右边落一枚倾斜 -3° 的橘子方印加一块内容——这是产品唯一的「签名」，不得删除或改成对勾。
- **动效**：只有三条曲线（`--ease-fluid` / `--ease-spring` / `--ease-spring-soft`），禁用 `linear` 和裸 `ease`。按压一律 `scale(0.96)`。入场只动 `transform` / `opacity` / `filter`。
- **降噪**：不加解释性小字、不套娃卡片、次要功能一律渐进式折叠（上传材料收进 `+ 补充要求或上传文档` 胶囊，工具收进顶栏 `⋯`）。
- **无障碍**：`prefers-reduced-motion` 下 `animation-delay` 必须和 `duration` 一起归零，否则入场元素会永远停在 `opacity: 0`（列表会直接消失）。

历史主题（Hallmark Furrow，v2.0.0）已被本次重构取代，旧的 `--color-*` 令牌不再存在。

## 文件说明

| 文件 | 作用 |
|---|---|
| `index.html` | 整个演示页（HTML + CSS + JS 全在一个文件里，改界面和逻辑都改这里） |
| `DESIGN.md` | **界面规范：改任何 UI 之前必读**（令牌、降噪铁律、动效标准、验收清单） |
| `server.py` | 可选本地服务：托管静态文件 + `/api/chat` 转发（key 留在本机，不进浏览器） |
| `config.js` | 前端直连配置（浏览器可见）。**key 保持空** |
| `config.json` | 服务端配置，供 `server.py` 读取。**不要提交带 key 的版本** |
| `start-mac.command` | macOS 双击启动脚本 |
| `start-windows.bat` | Windows 双击启动脚本 |

## 协作约定

- **不要把自己的 key 写进 `config.js` / `config.json` 再提交。** 用自己的方式配（设置面板或环境变量），提交前 `git diff` 看一眼这两个文件。
- 界面和交互都在 `index.html`；改动前先拉最新，避免两人同时改同一个文件冲突。
- 拆解动作的质量是本产品的核心：每个动作必须**两分钟内能做完、且不需要任何判断**（例：「建一个叫 Final_Project 的文件夹」而不是「整理一下思路」）。
- 已知限制：免密钥通道限流 45 秒 1 次，超了会返回 `FREE_LIMIT`（等十几秒再试，或按上面第 1 种方式填自己的 key 最稳）；演示页的生成结果会缓存在 localStorage，同一个任务重复输入不会重复请求。

## 手机扫码 / 投屏分享

**给别人用（推荐）**：扫 `qr-share.png`，指向上面的线上地址，任何网络都能打开，不需要同一 WiFi。

**只在本地演示**：扫 `qr-demo-*.png`（本地版），需要手机和电脑同一 WiFi，并且电脑上先运行 `start-mac.command` / `start-windows.bat`。

重新生成二维码：
```bash
python3 tools/make-qr.py --url "https://你的线上地址/?sharecode=xxx&v=2" --prefix qr-share --lang cn   # 公网版；改版后把 v 加一，可强制手机重新加载
python3 tools/make-qr.py                                                                  # 本地局域网版
```
依赖：`pip install qrcode pillow`。

**投放时的建议**：把 `qr-share.png` 留在投屏最后一页，讲完让听众自己扫；如果网络慢，先自己在浏览器打开一次预热，别人扫码时首屏更快。

## 不在这个包里

`deploy/`（部署用的同一份代码副本）和 `_archive/`（旧版脚本演示）留在维护者本地，没有打进分享包——它们是重复代码，多人协同时容易改一处忘另一处。需要部署时，直接用本目录的文件上传，在服务器的 `config.json` 里填 key 即可。
