# 云端部署

DLPromo 是单用户应用。下面的流程只会使用部署者自己的 Cloudflare 账户、Worker 和两套 D1 数据库，不依赖任何共享实例或固定域名。

## 使用 Deploy to Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Flight689%2FDLPromo)

1. 登录 Cloudflare，授权 GitHub，在设置页创建自己的仓库和 Worker。如需保密运行配置，可选择私有仓库。
2. 选择为 `DB` 和 `EXAMS` 分别创建新的 D1 数据库。保留默认构建命令 `npm run build` 与发布命令 `npm run deploy`；Cloudflare 会替换模板中的资源 ID，两个数据库的首次迁移会在发布前执行。
3. 生成 32 个随机字节的激活码，可在密码管理器中生成 64 个随机十六进制字符，或在本机运行：

   ```bash
   openssl rand -hex 32
   ```

   将结果保存到密码管理器，填入部署页面的加密变量 `ACTIVATION_CODE`。不要把真实激活码写进仓库、日志或分享给第三方。如果设置页未提供该输入，部署完成后在自己的 Worker 的 Settings → Variables and Secrets 中添加 Secret，再继续下面的步骤。
4. 部署完成后，在 Cloudflare 提供的 Worker 地址后加上 `/setup`，使用该激活码设置自己的用户名和至少 12 个字符的密码。然后正常登录。

未设置有效激活码时不能创建账号。激活成功后同一个数据库无法再次激活，不开放注册与自助找回密码。默认无需自定义域名。

## CLI 手动部署

需要 Node.js 24、npm 与自己的 Cloudflare 账户。以下命令在仓库根目录执行。

```bash
git clone https://github.com/light689/DLPromo.git
cd DLPromo
npm ci
npm run build
npm test
npx wrangler login
npx wrangler d1 create dlpromo-records
npx wrangler d1 create dlpromo-exam-data
```

复制一份不受 Git 跟踪的个人配置：

```bash
cp wrangler.toml wrangler.private.toml
```

用实际创建的两个 D1 database ID 替换复制文件的占位值。必要时修改 Worker 名称；不要将个人配置提交到公开仓库。

```bash
npx wrangler d1 migrations apply DB --remote --config wrangler.private.toml
npx wrangler d1 migrations apply EXAMS --remote --config wrangler.private.toml
npx wrangler deploy --config wrangler.private.toml
npx wrangler secret put ACTIVATION_CODE --config wrangler.private.toml
```

最后一个命令会交互式接收之前生成并保存在密码管理器中的激活码。打开部署输出的地址并进入 `/setup`。

若希望使用自己的自定义域名，可在个人配置中设置 routes；`HOST` 是可选的主机名限制，填写自己允许的域名即可。已有部署还支持用 `ACTIVATION_HASH`（激活码的 SHA-256 小写十六进制摘要）代替原始加密激活码；两者都存在时优先使用合法摘要。不要把这类配置写到公开源代码。

## 更新与迁移

- Deploy to Cloudflare 创建的项目使用 Workers Builds，默认 `npm run deploy` 按绑定名执行迁移并发布。迁移由各自 D1 的迁移记录管理，重复运行只应用待执行的版本。
- CLI 部署已有实例时始终使用对应的个人配置。确认账户、Worker、数据库身份和域名，保留已有 Secret；不要从公开模板覆盖已有资源。
- 旧版实例若 `owner` 表缺少 `username` 列，先备份并确认结构，再按需执行 [username.sql](username.sql)，不能盲目在已有实例上执行新装步骤。
- 考试库独立于专注记录库，[考试迁移](migrations/exams/0001_exams.sql) 只在 `EXAMS` 上执行。考试同步按逐场版本号解决并发写入；缺失绑定时保留本机待同步内容。
- 会话有效期七天。注销会清除浏览器本地存储和缓存，注销前先同步。离线数据仅应保留在可信设备。

[Cloudflare 官方部署按钮说明](https://developers.cloudflare.com/workers/platform/deploy-buttons/)
