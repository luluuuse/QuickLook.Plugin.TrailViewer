# 开发环境

## 前置条件

- Windows
- .NET Framework 4.6.2 构建能力与可用的 .NET SDK
- Node.js 22 或更高版本
- Microsoft Edge / Chromium，用于 Playwright
- PowerShell

首次构建：

```powershell
npm ci
pwsh scripts/get-quicklook-common.ps1
dotnet build src/QuickLook.Plugin.TrailViewer.csproj -c Release
dotnet build tools/Harness/TrailViewer.Harness.csproj -c Release
```

如果本机 PATH 上的 `dotnet` 只有宿主而没有 SDK，请直接使用已安装 SDK 的 `dotnet.exe` 完整路径。

## 本地验证

日常改动统一运行单一并行总检命令（覆盖 ESLint、常规与严格空值双配置类型检查、文档/主题/品牌/密钥/死代码检查、全部单元测试与 C# 宿主构建自检）：

```powershell
npm run verify
```

仅校验前端与脚本时可跳过宿主构建：

```powershell
npm run verify -- --no-host
```

浏览器端到端测试需要 Edge/Chromium：

```powershell
$env:CHROMIUM = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
npm test
```

开发时可以按改动范围选择套件，例如：

```powershell
node scripts/test.cjs tools floating-panels custom-source
```

PR CI 将浏览器套件分为五组并行运行；发布标签仍运行完整套件。

## 打包

```powershell
dotnet build src/QuickLook.Plugin.TrailViewer.csproj -c Release
npm run pack
```

安装包写入仓库根目录，文件名包含产品版本。`npm run pack`（与直接执行 `node scripts/pack.cjs` 等价）会在打包前自动调用
`scripts/build-viewer.cjs`，使用 `esbuild` 清空并重新输出压缩、分包后的 `bin/Pack/viewer/`（合并首屏样式为
`css/app.css`，为首屏静态模块注入 `<link rel="modulepreload">`，保留编辑器与年度回顾等懒加载 chunk 与 `css/editor.css`，不污染增量构建目录 `bin/Release/viewer/`），同时排除未使用的 `Microsoft.Web.WebView2.WinForms.dll`、
开发期文件（`.d.ts`、`versions.json`）及 `runtimes/win-arm64/`（仅支持 Windows x64/x86），并校验核心运行时产物齐全。
Debug 构建与本地测试继续直接使用源码 `viewer/`，无需预构建。

## 常用路径

| 路径 | 作用 |
|---|---|
| `viewer/` | 查看器内核（桌面插件、官网演示窗与网页工作台共用） |
| `site/` | 官网首页（`1.wtod.fun`）与全屏网页工作台（`site/app/` → `/app/`） |
| `src/` | QuickLook/WebView2 桌面宿主 |
| `tests/` | 浏览器、单元、夹具和测试支持 |
| `tools/Harness/` | 无 QuickLook UI 的宿主测试与渲染工具 |
| `scripts/` | 测试、版本、发布说明、打包（`pack.cjs`）与官网打包同步（`sync-site-demo.cjs`）脚本 |
| `Directory.Build.props` | 产品、页面协议和偏好 schema 版本 |

## 用户数据

| 数据 | 路径 |
|---|---|
| 偏好文件 | `%APPDATA%\pooi.moe\QuickLook\TrailViewer\viewer-settings.txt` |
| 自定义图源（DPAPI 加密） | `%APPDATA%\pooi.moe\QuickLook\TrailViewer\secrets\custom-sources.bin`（自动迁移旧版 `custom-sources.json`） |
| 年度回顾山名与路线库 | `%APPDATA%\pooi.moe\QuickLook\TrailViewer\recap-peaks.json` |
| WebView2 profile（非便携版） | `%LOCALAPPDATA%\TrailViewer\TrailViewer_WebView2`（便携版位于 `UserData\`） |
| 离线瓦片缓存（非便携版） | `%LOCALAPPDATA%\TrailViewer\tile-cache`（便携版位于 `UserData\TrailViewer\tile-cache`） |
| 日志 | `%LOCALAPPDATA%\TrailViewer\log.txt` |
| KMZ 临时目录 | `%TEMP%\TrailViewer\<guid>` |

首次运行会尝试从旧 `GpxViewer` 目录迁移设置和 WebView profile。Harness 使用
`TRAILVIEWER_USER_DATA` 指定独立 profile；旧的 `GPXVIEWER_USER_DATA` 仍作为迁移期回退。
天地图等需 Key 图源统一纳入自定义图源管理，全部自定义图源经当前 Windows 用户 DPAPI 加密保存于 `secrets\custom-sources.bin`，不再使用单独的天地图密钥对话框、环境变量或私有内置密钥构建。

架构和测试细节分别见 [ARCHITECTURE.md](ARCHITECTURE.md) 与 [TESTING.md](TESTING.md)。
