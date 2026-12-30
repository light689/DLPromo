# DLPromo for Android

适用于 Android 8.0（API 26）及以上的手机和平板。请将 Android System WebView 或提供该组件的 Chrome 更新到设备可用的最新版。初次启动直接进入本机工作台，离线也能使用。

## 在手机上使用

- **计时**　番茄钟、正计时、倒计时、间歇和考试沿用网页版的规则。默认离开应用会暂停专注并记录中断，可以在偏好设置中关闭。倒计时按截止时间走，考试离开应用时自动暂停。
- **全屏**　进入专注全屏后隐藏系统栏。系统返回键先关闭浮层，再退出全屏。需要填写的中断理由会保留。
- **提醒**　在「偏好设置 → 提醒与中断」打开「系统通知」。Android 13 及以上需要同意通知权限。计时通知中的暂停和继续按钮会打开应用执行操作。Android 12 及以上如显示「允许准时提醒」，可按需授予「闹钟和提醒」权限。不授权也可计时，锁屏或省电状态下通知可能推迟。强行停止应用或重启设备可能取消提醒。
- **文件**　在「记录 → 日期与导出」导出当前筛选范围内的 CSV 或 JSON。正计时分段、复盘图片和本机备份也使用系统文件选择器，无需授予整个存储空间的访问权限。

### 本机与云端

本机工作台将记录、任务目标、中断和考试保存在应用私有 SQLite 数据库中。偏好、计划、当前计时和待写入操作使用应用内 WebView 的站点存储。卸载应用或清除应用数据会删除这些内容。

如需跨设备同步，请先按[部署指南](../cloud/README.md)准备自己的 DLPromo 服务。结束当前计时、暂停考试后，选择「偏好设置 → 本机与云端 → 连接云端」，输入可信服务的 HTTPS 根地址。地址可以包含端口，不含账号、路径、查询参数或片段。首次使用可在登录页激活。连接成功后，工作台会使用该服务的单用户数据和离线队列。

本机与不同服务的工作台分别保存，不会自动合并或上传本机历史记录。选择「切换到本机」会保留该服务在设备上的登录状态和待同步操作。注销会清除当前服务的本机缓存和待同步操作，请先确认同步完成。

「本机备份与恢复」保存计时设置、偏好、计划和考试快照。恢复前会请你先保存当前备份，取消保存也会取消恢复。备份不含历史专注记录、任务目标、中断日志、正在进行的计时、登录信息或待同步队列。专注记录可另行导出查看。

## 从源码构建

保留完整仓库目录结构。安装 JDK 17 或 21、Android SDK Platform 36 和 Android SDK Build-Tools 35.0.0。可直接用 Android Studio 打开本目录，或设置 `ANDROID_HOME` 后在仓库根目录执行下列命令。Windows 使用 `gradlew.bat`。

```sh
cd android
./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Gradle Wrapper 首次运行会下载依赖。构建直接读取仓库中的页面、脚本、字体、风景、登录模板和 SQL 建表文件。无需启动 Flask、安装 Node.js、部署 Worker 或复制数据库。

| 变体 | 应用 ID | 用途 |
| --- | --- | --- |
| Debug | `app.dlpromo.android.debug` | 本地调试，允许检查 WebView |
| Release | `app.dlpromo.android` | 压缩代码和资源，关闭 WebView 调试 |

运行 `./gradlew :app:assembleRelease` 可生成 `app/build/outputs/apk/release/app-release-unsigned.apk`。安装前请用自己的密钥签名，可使用 Android Studio 的 **Generate Signed Bundle / APK** 生成已签名 APK。升级时须使用相同应用 ID 和签名，并增加 `versionCode`。请妥善保存签名密钥，切勿提交到仓库。

## 实现与验证

- `app/build.gradle` 中的 `webAssets` 任务打包共享界面和数据结构。修改原页面后重新构建即可。安装包使用随包资源，无需注册 Service Worker。
- `AppSite` 仅提供随包页面和资源。云端模式由 WebView 通过同源 HTTPS 请求访问登录、注销和业务接口。登录密码及会话令牌无需经过原生消息通道。
- `MainActivity` 负责系统栏、常亮、返回键和生命周期。`LocalApi`、`Reports` 与 `LocalDatabase` 处理本机数据。`TimerAlerts` 使用系统计时通知和单次闹钟。`DeviceChrome` 使用 Android 文档选择器。

在 `android/` 目录运行下列命令。第二条命令需要已连接的测试设备或模拟器。数据库测试使用内存数据库。

```sh
./gradlew :app:lintDebug :app:assembleDebugAndroidTest
./gradlew :app:connectedDebugAndroidTest
```
