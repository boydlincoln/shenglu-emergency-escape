# Git 仓库说明与上传步骤

这份文档面向第一次把「生路」推送到 Gitee / GitHub 的维护者。项目本身的完整介绍见 [`README.md`](README.md)。

## 一、推荐仓库信息

创建仓库或填写“About / 仓库介绍”时可以直接使用：

- **仓库名**：`shenglu-emergency-escape`
- **一句话简介**：语音优先的紧急安全逃生助手：支持手机与车载模式、6 种语音模式与方言播报，覆盖 8 类险情 32 个困境。
- **仓库介绍（长）**：

  > 「生路」是一款语音优先的紧急安全逃生指南。支持火灾、泥石流、地震、洪水内涝、溺水、踩踏、燃气泄漏、电梯困人 8 类险情、32 个困境；内置确定性分类器和离线知识库，可用语音/文字/险情卡快速获取“先做什么、别做什么、怎么求救”。Web 端为可安装 PWA，支持 6 种语音模式与在线方言播报；Android 端为离线 WebView 应用，带原生语音识别/TTS 桥接、内置方言指令音频以及独立的“生路 · 车载”入口。

- **Topics 建议**：`emergency-response`、`escape-guide`、`pwa`、`android`、`webview`、`speech-recognition`、`tts`、`offline-first`、`car-mode`、`javascript`、`java`、`safety`
- **推荐勾选**：仓库 README、`.gitignore`（已提供）、许可证（见下文“许可证与第三方内容”）
- **主页**：暂时没有线上地址可不填；以后部署 PWA 后再补。

## 二、上传前检查

先进入你的项目目录（下面用 `<项目目录>` 表示），再确认：

```powershell
cd <项目目录>
git config user.name
git config user.email
git status --short
```

- Node.js ≥ 18；构建 Android 版另需 JDK 17 与 Android SDK。
- 本仓库的 `.gitignore` 已忽略：
  - `node_modules/`、`.cache/`、`dist/`；
  - Android 构建目录和 `android-app/local.properties`；
  - 由脚本生成的 `android-app/app/src/main/assets/web/`（含 99 段内置方言音频与 APK 所需 Web 资源）。
- `package-lock.json`、`data/`、`scripts/`、`tests/`、`tests/screenshots/` 与 Android 源工程需要提交。
- **不要提交**：个人访问令牌、密码、`.env`、手机号/密钥等敏感信息；`dist/` 里的 APK 和 zip 也不进源码历史。
- 当前工作区已经初始化为本地 Git 仓库，并关联了 GitHub 远端 `origin`；`main` 跟踪 `origin/main`。正常情况下**不需要再执行 `git init`**，日常在项目目录执行 `npm run privacy:check`、`git add`、`git commit`、`git push` 即可；下面的完整流程仅作为全新克隆/重新初始化时的参考。

### 推送前隐私检查

仓库内置了推送前隐私检查：

- 检查器：`scripts/check-privacy.mjs`，也会扫描**本次推送涉及的新提交**，不只当前工作区。
- 本地钩子：`.githooks/pre-push`。启用一次后，每次 `git push` 会自动运行检查；发现本机绝对路径、用户主目录、个人邮箱/手机号、令牌/私钥、本地代理地址、DSH Session ID、`local.properties` 等内容会中止推送。
- 钩子不会自动进入其他克隆，需要在每个克隆中执行一次：

  ```powershell
  git config core.hooksPath .githooks
  ```

- 手动扫描当前 `HEAD`：

  ```powershell
  npm run privacy:check
  ```

- 扫描一个待检查文件：

  ```powershell
  node scripts/check-privacy.mjs --file path/to/file
  ```

检查有误报或确需绕过时，可以在明确风险后临时使用 `git push --no-verify`；但不要把密钥、令牌、本机凭据或带个人信息的截图提交进仓库。图片/音视频、提交作者邮箱等不在自动检查范围内，仍需人工确认。

## 三、推送到 Gitee

先在 Gitee 创建一个**空仓库**（不要同时生成 README、.gitignore 或许可证，避免首次推送冲突）。

**当前仓库直接推送：**

```powershell
cd <项目目录>
git remote add origin https://gitee.com/<你的用户名>/shenglu-emergency-escape.git
git push -u origin main
```

如果后续新增/修改了文件，再执行 `git add .`、`git commit -m "..."`。全新初始化仓库的完整流程如下（已有 `.git` 时跳过）：

```powershell
cd <项目目录>
git init -b main
git add .
git status --short
git commit -m "feat: 生路 v1.3.0（手机/车载模式、方言播报与 Android 工程）"

# 把下面的 <你的用户名> 和仓库路径换成实际地址
git remote add origin https://gitee.com/<你的用户名>/shenglu-emergency-escape.git
git push -u origin main
```

- 如果 Gitee 仓库默认分支是 `master`，可以先执行 `git branch -M master`，再推送 `git push -u origin master`；或者首次推送后在 Gitee 把默认分支改为 `main`。
- 如果仓库初始化时已经生成了 README 或 `.gitignore`，先执行 `git pull --rebase origin main` 再推送。
- HTTPS 推送会要求登录。Gitee 若提示密码方式不可用，请使用个人访问令牌（私有令牌），不要把令牌写进仓库；也可以配置 SSH 公钥后把远程地址换成 `git@gitee.com:<用户名>/<仓库>.git`。
- 推送后在 Gitee 仓库页打开「管理 → 基本信息」：
  - 填写仓库介绍与 Topics；
  - 如需公开：把仓库公开性改为「公开」（公开前请确认没有敏感信息，并完成许可证选择）；
  - 把 `main` 设为默认分支。

GitHub 的步骤相同，只需把远程地址换成：

```powershell
git remote add origin https://github.com/<你的用户名>/shenglu-emergency-escape.git
git push -u origin main
```

## 四、提交后建议做的检查

```powershell
git status
git log --oneline -3
git ls-files | Measure-Object
git ls-files | Select-String -Pattern 'node_modules|dist/|\.env|local\.properties'
```

最后一条命令应没有输出；如果看到 `node_modules` 或 `dist/`，说明忽略规则没有生效，先修正再推送。

## 五、构建与发布

Web / PWA：

```powershell
npm install
npm start          # http://127.0.0.1:4173/
npm test
npm run test:e2e   # 需要 Playwright 与 Edge/Chrome
```

Android（生成资源与 APK 均需要本机 JDK 17、Android SDK 和网络）：

```powershell
npm run mobile:assets   # 同步 Web 资源到 android-app
npm run mobile:audio    # 重新生成内置方言 MP3（输出不进入 Git）
$env:JAVA_HOME = '<你的 JDK 17 安装目录>'
$env:ANDROID_HOME = '<你的 Android SDK 目录>'
cd android-app
.\gradlew.bat assembleDebug
```

产物在 `android-app/app/build/outputs/apk/debug/app-debug.apk`。**建议把构建好的 APK 放到 Gitee/GitHub 的 Releases（发行版）中，而不是提交到源码仓库**；线上有 APK 后可以在 README 的“Android 移动版”部分补上发布页链接。

## 六、许可证与第三方内容

- 仓库目前**没有添加 LICENSE**。公开前请作者明确选择许可证（常见的 MIT / Apache-2.0 都适用于本项目代码）；未添加前默认保留所有权利，不建议直接声明为开源。
- 指导内容为通用应急科普，不能替代专业救援、现场指挥或医生诊断；README 已写明安全边界。
- Android 内置方言音频由脚本调用微软 Edge 公共“大声朗读”服务预生成；该生成资源默认不提交到 Git。若你将它们打包进公开 APK 或再分发，需自行确认微软相关服务条款；正式商用建议改用已授权的 Azure Speech 或其他 TTS 重新生成。
- 引入第三方代码或素材时，请在 README 中补充来源与许可证信息。
