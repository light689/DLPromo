# DLPromo 云端版

使用 Node.js 24，在 cloud 目录执行 `npm ci && npm run build && npm test`。构建脚本读取上级目录的页面和静态文件，加入设置页注销按钮及登录页图像，并区分云端离线缓存。测试在内存 SQLite 上运行。原 Flask 服务仍限本地可信环境使用，不含网页鉴权。

当前生产数据库已初始化。更新时先构建测试，再用已授权的 Wrangler 4 执行 `npx wrangler@4 deploy`。保留远程 ACTIVATION_HASH 变量。GitHub 推送不会自动部署。每次优化均需推送并部署，见 [项目发布技能](../.agents/skills/dlpromo-release/SKILL.md)。

新建环境时先替换 wrangler.toml 中的域名、HOST 和 D1 信息。仅在空库依次执行 schema.sql、auth.sql。用密码管理器生成 32 字节随机激活码，将不带换行的激活码的 SHA-256 小写十六进制摘要设为 Worker 变量 ACTIVATION_HASH。只把原码交给使用者，在 /setup 设置自选用户名和密码。首次设置完成后激活码无法再设置密码。没有开放注册和自助找回密码。

会话为期七天。注销会请求浏览器清理本地存储和缓存，请先同步记录。离线模式会在设备上保留数据，请仅使用可信设备。切出日志删除限额按 UTC 日期计算。
旧版数据库仅需执行一次 username.sql，已有账号保留原用户名。
