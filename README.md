# NJU Helper

当前版本：`v0.4.0`

Chrome/Edge Manifest V3 扩展，支持南京大学统一身份认证自动登录与网上评教辅助。

## 下载

- [下载 ZIP（推荐，解压后加载，无“损坏/侧载”警告）](https://github.com/Insouciant21/NJU-Auto-Login-Helper/releases/download/v0.4.0/nju-helper-v0.4.0.zip)
- [查看完整 Release](https://github.com/Insouciant21/NJU-Auto-Login-Helper/releases/tag/v0.4.0)

### 关于安装包与“损坏”提示的说明

Release 只发布 ZIP 安装包（自 `v0.4.0` 起不再提供 `.crx`）。此前提供的 `.crx` 虽然格式和签名本身有效，但会触发 **Google Chrome 对非 Chrome 应用商店来源 `.crx` 的侧载限制**：外部安装后扩展卡片会提示“该扩展程序未列在 Chrome 应用商店中 / 开启开发者模式即可使用”（并带有“此扩展程序可能已损坏”的提示文本），启用开关被禁用。ZIP 解压加载不受此限制。

## 功能

- 自动填充学号和密码
- 使用本地 ddddocr 模型识别文字验证码（所有推理在浏览器本地完成）
- 自动识别并拖动新版滑块验证码；识别置信度不足时自动刷新重试
- 点击扩展图标弹出面板，可直接输入/修改账号信息
- 在 `https://authserver.nju.edu.cn/authserver/login*` 提供自动登录
- 在「网上办事服务大厅 → 网上评教 → 待我评教」（`https://ehallapp.nju.edu.cn/jwapp/sys/wspjyyapp/*`）提供自动评教：
  - 支持「理论课程评估问卷」（含多人授课）和「助教评价问卷」
  - 打开「网上评教」应用后点击页面上的「开始评教」按钮启动；不在列表页时插件会先自动点进「待我评教」（`#/xspj`），可在面板中选择评分（默认「很好」）和评语
  - 自动处理提交确认、「推荐我最喜爱老师」（选「暂不推荐」）和跳转助教询问（选「暂时不评」）
  - **提交后无法撤回**；题数/题干/选项/教师有变化、已有非空评语或已预选其他答案时保守中止或跳过，不覆盖已有答案
  - 仅处理标记为「待参加」的标准问卷，其他模板自动跳过并在右下角面板中列出供手动核对

自动登录流程如下：填充账号密码 → 点击登录 → 获取滑块验证码 → 本地识别并模拟拖动 → 等待服务端确认。

## 安装

### 方式一：下载 Release ZIP 安装（推荐）

1. 下载并解压上文链接中的 `nju-helper-v0.4.0.zip`。
2. 打开 `chrome://extensions/`（Edge 为 `edge://extensions/`），开启右上角的「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择解压出来的 `nju-helper-v0.4.0` 文件夹（确保该文件夹内直接包含 `manifest.json`）。
4. 点击扩展图标，填写学号和密码并保存。

### 方式二：从源码构建安装

1. 安装依赖：`npm install`
2. 构建扩展：`npm run build`
3. 检查构建产物：`npm test`
4. 打开 `chrome://extensions/`，启用开发者模式
5. 选择“加载已解压的扩展程序”，选中本目录
6. 点击扩展图标，填写学号和密码，保存

如果已经加载过旧版本扩展，修改代码或重新构建后需要在扩展管理页点击“重新加载”，仅刷新登录网页不会更新扩展脚本。

开发期间可以使用 `npm run watch` 持续构建；扩展代码更新后仍需在扩展管理页重新加载扩展。

## 开发环境

项目使用 [mise](https://mise.jdx.dev) 管理 Node.js（版本声明在 `mise.toml`）。首次使用：

```sh
mise install
npm ci
```

Windows 下无需额外安装 Node.js，`mise` 提供的 shim 会解析到 `mise.toml` 指定的版本；未启用 shim 的终端可用 `mise exec -- npm run build`。

## 发布

推送与 `manifest.json` / `package.json` 版本一致的 `v*` 标签（例如 `manifest.json` 为 `0.4.0` 时推送 `v0.4.0`）会触发发布工作流，自动执行构建、产物检查，并用 `scripts/pack-release.mjs` 生成 `nju-helper-v<版本>.zip` 发布到 GitHub Release。

## 评教功能使用说明

1. 更新并重新构建扩展后，在 `chrome://extensions/` 点击「重新加载」（新增域名权限需确认授权）。
2. 自行登录南京大学网上办事服务大厅，搜索打开「网上评教」应用即可（插件不会代你新开评教标签页，也不会在未点击按钮时自动跳转或提交）。
3. 在「网上评教」应用任意页面，右下角都会显示评教面板（也可点击「收起」后再点「NJU 评教助手」展开）。确认评分（默认「很好」）和评语后，点击「开始评教」：若尚未进入「待我评教」列表（`#/xspj`），插件会自动点击页面上的「待我评教」菜单并等待列表打开，然后开始运行。若当前有未关闭的问卷，请先手动关闭再点击「开始评教」。
4. 运行中可随时点击「停止」中止后续操作。点击过提交但结果未确认的问卷会在当前页面会话中被锁定以防重复提交；刷新页面后请人工核对未评列表。

## 致谢

- ddddocr 的模型和滑块匹配所用的 Canny / 模板匹配算法来自 [ddddocr-node](https://github.com/renhaoyeh/ddddocr-node)（MIT License，模型文件已内置于 `ddddocr/`，算法已内联在 `src/cv-utils.js`）
- 评教功能参考了 [NJU-Pingjiao](https://github.com/ianchiou28/NJU-Pingjiao) 的问卷范围、DOM 结构约定与提交后弹窗处理流程（原仓库未附带许可证，本扩展的评教模块为独立实现）
- ONNX 运行时使用 [onnxruntime-web](https://github.com/Microsoft/onnxruntime)（MIT License）
