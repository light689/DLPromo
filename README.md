# DLPromo

**专注计时器与个人学习工作台。**

从一次番茄钟开始，安排今天的任务、记录投入的时间，或单独进行一场模拟考试。DLPromo 使用原生 Web 技术，可在本地运行，也可部署到 Cloudflare Workers，在不同设备之间同步记录。

<img src="static/valley.png" alt="DLPromo 内置的山谷慢车像素场景" width="760">

<sub>山谷慢车 · 应用内置风景之一</sub>

[Android 客户端](android/README.md) · [本地运行](#本地运行) · [云端部署](#云端部署) · [开发与测试](#开发与测试)

## 计时

| 模式 | 用法 |
| :--- | :--- |
| 番茄钟 | 以专注、短休和长休组成循环，时长可自定义 |
| 正计时 | 从零开始，支持分段计时、CSV 导出和周期提醒 |
| 倒计时 | 1 秒至 10 小时，切到后台仍按截止时间计算 |
| 间歇计时 | 自定义专注、休息与轮数，到最后一轮自动停止 |
| 考试模拟 | 独立于番茄统计，支持全屏、剩余时间提醒、暂停、跨设备继续 |

计时器在页面之间共享状态，切换到计划、任务或统计页时仍可通过迷你计时器控制。正计时、倒计时与间歇计时结束后，可自行决定是否保存为专注记录。

## 工作台

- **今日计划**：为任务安排顺序和预计番茄数，估算专注与休息时间。
- **任务与记录**：设置任务目标，补记、编辑、搜索、筛选和导出专注记录。
- **统计与复盘**：比较计划入账与实际投入，查看每日、每周、近一年热力图及 7 / 30 / 90 天的投入分布。
- **中断洞察**：记录中断原因与发生时段，发现容易分心的时间。
- **风景与时钟**：晴岬灯塔、山谷慢车、雪窗书房、云海星台均有昼夜两版；可选标准、像素、打字机、数码管时钟，以及只保留时间的纯净全屏模式。
- **主题与设备适配**：日光、月夜、系统主题、随时间明暗和构成主义主题；支持手机、平板、桌面和横屏布局。
- **离线使用**：PWA 首次联网加载完成后可离线打开；专注记录、任务目标和中断事件先写入本机，恢复网络后重试同步。

### 快捷键

| 按键 | 操作 |
| :--- | :--- |
| `Ctrl / ⌘ + K` | 快速切换页面 |
| `Space` | 开始 / 暂停 |
| `E` | 结束 |
| `F` | 全屏 |
| `L` | 正计时记录分段 |
| `N` | 随手记或延长当前番茄 |

计时快捷键在非输入状态下生效。默认切到后台会暂停专注并记录中断，可在设置中关闭；设备休眠可能延迟系统提示。

## Android 客户端

Android 8.0 及以上设备可安装独立客户端。计时器、工作台、字体和风景随 APK 安装，首次启动即可离线使用。默认将记录保存到手机上的 SQLite，也可在「偏好设置 → 本机与云端」连接自己的 HTTPS 服务。

[专注遮罩](android/README.md#专注遮罩)默认关闭。开启后，专注时打开其他应用会显示悬浮窗，点击「返回 DLPromo」即可回到计时器。桌面保持可用，无需 ROOT。

用 Android Studio 打开 [android/](android/) 目录，或在该目录运行 `./gradlew :app:assembleDebug`。安装、通知、备份和签名说明见 [Android 指南](android/README.md)。

## 本地运行

本地版本使用 Flask + SQLite，无需额外的前端构建步骤。

```bash
git clone https://github.com/light689/DLPromo.git
cd DLPromo

python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

python main.py
```

访问 [http://127.0.0.1:8000](http://127.0.0.1:8000)。

默认仅监听回环地址，本地服务没有账号鉴权。确需局域网访问时，可使用 `python main.py --lan`，但只应在可信网络中使用。

## 云端部署

云端采用 **Cloudflare Workers + D1**，使用单用户登录，不开放注册。每位部署者拥有独立的 Worker 和两个独立数据库。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Flight689%2FDLPromo)

1. 在 Cloudflare 登录并授权 GitHub，创建自己的项目与两个 D1 数据库，保留默认构建和发布命令。
2. 在部署设定中填写加密的 `ACTIVATION_CODE`（自行生成 32 个随机字节的 64 位十六进制字符串）。
3. 部署完成后，打开自己 Worker 的 `/setup`，用激活码设置用户名与密码。激活只能完成一次。

启动后可直接使用自己的 Workers 地址，无需自备域名。CLI 手动部署、激活码生成方式及安全注意事项见 [云端部署指南](cloud/README.md)。

## 同步与数据

| 数据 | 存储位置 |
| :--- | :--- |
| 专注记录、任务目标、中断日志 | 当前服务的 SQLite 或 D1 |
| 考试名称、轮次、进度与提醒 | 当前服务；云端使用独立考试库 |
| 主题、今日计划、计时设置、进行中的工作台计时 | 当前浏览器 |
| 尚未同步的操作 | 当前浏览器，联网后重试 |

考试同步使用逐场版本号与操作编号。旧轮次不会倒退，重置会创建新轮次；并发冲突会保留本机副本，删除状态会阻止迟到的离线写入重新创建记录。换设备前先暂停计时、确认同步，再在另一台设备继续。

统计区分两种时间：计划入账用于番茄统计，实际投入扣除暂停与轮间休息，并包含放弃前的运行时间。专注记录与中断事件使用唯一编号去重。

JSON 备份用于迁移计时设置、偏好、计划和考试快照，不含专注记录、登录信息及未同步队列。专注记录可独立导出 CSV / JSON。清理站点数据会移除尚未同步的本机内容；注销前应先同步。

> PWA 安装和 Service Worker 需要 HTTPS 或 localhost。离线状态可查看最近缓存，编辑或删除已有专注记录仍需联网；关闭应用后不保证后台上传。

## 开发与测试

```text
DLPromo/
├── index.html       页面结构
├── static/          样式、脚本、字体、像素风景与 PWA
├── android/         安卓客户端、本机 SQLite、系统提醒与文件选择器
├── main.py          本地 Flask API
├── cloud/           Worker 鉴权、API、D1 迁移与构建
├── wrangler.toml     可移植的公开部署模板
├── scripts/         浏览器回归与场景生成
├── test_api.py      本地 API 测试
├── test_frontend.cjs
└── test_sw.cjs
```

```bash
# 本地 API
python -m unittest -v

# 前端核心逻辑与 Service Worker
node --test test_frontend.cjs test_sw.cjs

# Worker（使用内存 SQLite，不接触生产数据库）
cd cloud
npm ci
npm run build
npm test
```

浏览器回归可在仓库根目录执行：

```bash
pip install playwright
python -m playwright install chromium
python scripts/check_browser.py
```

浏览器测试使用临时数据库。发布静态资源变更时，同时维护 [Service Worker](static/sw.js) 中的缓存版本与资源清单。

### API

| 端点 | 方法 | 用途 |
| :--- | :--- | :--- |
| `/api/health` | GET | 健康检查（云端需登录） |
| `/api/records` | GET / POST | 查询与新增专注记录 |
| `/api/records/<id>` | PATCH / DELETE | 更新与删除 |
| `/api/tasks` | GET / PUT / DELETE | 任务与目标 |
| `/api/stats` | GET | 统计及热力图 |
| `/api/focus_summary` | GET | 按任务和小时汇总 |
| `/api/insights` | GET | 中断洞察 |
| `/api/quit` | POST | 记录中断 |
| `/api/exams` | GET | 考试与删除标记 |
| `/api/exams/<id>` | PUT / DELETE | 带版本号的考试同步 |
| `/api/export?format=csv\|json` | GET | 导出当前筛选集 |

记录与导出共用 `from`、`to`、`kind`、`q`、`task`、`hour` 筛选参数，导出不受列表分页限制。具体实现见 [本地 API](main.py)、[Worker API](cloud/api.mjs) 和 [考试同步 API](cloud/exams.mjs)。

本地 SQLite 与云端 D1 是不同的数据源。本地启动自动应用 schema v7 迁移并保留记录，云端迁移由独立数据库的迁移记录管理，不应对其他实例或兼容性未知的已有数据库运行新装步骤。

---

字体和场景均由应用在本地提供。DM Sans 字体许可见 [OFL](static/dm-sans-LICENSE.txt)，DSEG7 使用 SIL OFL。内置场景可通过 Node.js 24 运行 `node scripts/illustrate.mjs` 重新生成。
