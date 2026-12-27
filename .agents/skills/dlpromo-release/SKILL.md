---
name: dlpromo-release
description: 完成 DLPromo 的代码或界面优化时使用。验证改动、推送本次提交到 GitHub，并发布同一版本到 Cloudflare Worker，核对远端结果。
---

# DLPromo 发布

每轮优化完成后执行，除非用户另有说明。用户指定的额度停止条件优先。若可见的 GPT 五小时额度剩余达到或低于 10%，停止增加新功能，立即收尾验证并发布。没有可靠的额度信号时，说明无法监控，优先完成必要改动与发布，不以时间或令牌数推断余量。

1. 检查 AGENTS.md、Git 工作区、分支、远端和当前线上版本，保留已有改动。云端代码在 light689/DLPromo 的 work 分支。若检出版本落后，先核实并快进到相应远端，勿用旧版覆盖。保留构成主义主题、单用户鉴权、离线队列与现有 D1 数据。
2. 修改离线资源时同步维护 static/sw.js 的版本与资源清单。按改动运行前端、API 和必要的浏览器检查。用 Node.js 24 在 cloud/ 执行 npm ci、npm run build、npm test。浏览器验证一律使用临时测试数据。
3. 只提交本轮相关文件到当前工作分支，推送到 GitHub，不强推。用 git ls-remote 核对提交。禁止提交数据库、构建产物、日志、激活信息、凭据或用户数据。
4. GitHub 推送不会自动发布。把已验证的同一提交发布到已有 Worker dlpromo。以 cloud/wrangler.toml 为准，在有认证的环境用 Wrangler 4 部署，保留远端变量。也可使用已连接的 Cloudflare 工具，以模块模式上传 cloud/dist/worker.js，保留已有绑定、兼容日期和域名。不打印或写入 ACTIVATION_HASH，勿重新初始化或迁移生产库，勿开放 workers.dev。
5. 核对当前部署的版本、流量、DB、HOST、激活变量和自定义域名 pomo.dqjl.eu.org，尽可能比较线上模块与构建文件的 SHA-256。用无登录状态的只读请求或本地构建测试核实登录保护。分别报告 GitHub 提交与 Worker 发布情况。若受限，说明具体失败环节，保留可重试的构建，勿把推送成功当作上线成功。
