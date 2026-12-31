<div align="center">
  <img src="viewer/assets/trailviewer-icon.svg" alt="一瞥山 · TrailViewer" width="104" height="104">

# 一瞥山 · QuickLook.Plugin.TrailViewer

简体中文 | [English](README.en.md) | [官网](https://wtod.tech) | [在线使用](https://wtod.tech/app/)

</div>

**一瞥山**（QuickLook.Plugin.TrailViewer）是一款 Windows QuickLook 户外轨迹预览插件，支持 GPX、KML、KMZ、FIT、TCX 和 GeoJSON。在资源管理器中选中轨迹文件按 <kbd>Space</kbd>，无需打开地图软件即可查看路线、3D 地形、航点照片、海拔剖面与年度轨迹回顾。

<table>
  <tr>
    <th width="50%" align="center">ClimbPro 主坡段与瑞士纸境</th>
    <th width="50%" align="center">航点照片卡片与液态玻璃</th>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="site/assets/case-climbpro.webp" alt="瑞士纸境主题下的地形底图、ClimbPro 主坡段识别与多日行程海拔剖面" width="100%"></td>
    <td width="50%" align="center"><img src="site/assets/case-waypoints.webp" alt="液态玻璃主题与卫星底图下的航点竖幅照片卡片与补给语义筛选列表" width="100%"></td>
  </tr>
  <tr>
    <th width="50%" align="center">无损轨迹编辑器</th>
    <th width="50%" align="center">全屏年度轨迹回顾（8 张路牌海报）</th>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="site/assets/case-editor.webp" alt="无损轨迹编辑器的剪辑拼接面板、分段列表与海拔剖面裁剪" width="100%"></td>
    <td width="50%" align="center"><img src="site/assets/case-recap.webp" alt="液态主题下的全屏个人年度轨迹回顾，展示 8 张 9:16 登山路牌海报与隐私模式" width="100%"></td>
  </tr>
</table>

## 快速开始

### 手动安装

1. 先安装宿主软件 **QuickLook**（如已安装可跳过）：可通过 [Microsoft Store](https://apps.microsoft.com/detail/9nv4bs3l1h4s)、[QuickLook GitHub Releases](https://github.com/QL-Win/QuickLook/releases) 下载安装，或在终端执行 `winget install QL-Win.QuickLook`。
2. 从 [GitHub Releases](https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/latest) 或 [GitCode 国内镜像](https://gitcode.com/luluse/QuickLook.Plugin.TrailViewer/releases) 下载最新 `.qlplugin`（支持 Windows x64 / x86）。
3. 选中 `.qlplugin` 安装包按 <kbd>Space</kbd>（或双击打开）完成安装，随后直接点击面板中的 **Restart now...** 重启 QuickLook。
4. 在资源管理器中选中 `.gpx`、`.kml`、`.kmz`、`.fit`、`.tcx` 或 `.geojson` 文件，按 <kbd>Space</kbd> 即可预览。

### 用 AI Agent 一键安装

如果你使用 Claude Code、Cursor、Codex、Antigravity 等具备终端能力的 AI 助手，直接复制下方提示词发给它即可自动完成安装与校验：

```text
请帮我在当前 Windows 电脑上安装「一瞥山（QuickLook.Plugin.TrailViewer）」轨迹预览插件：
1. 检查是否已安装 QuickLook；若未安装，先征得我同意后运行 `winget install QL-Win.QuickLook` 安装。
2. 从 GitHub Releases（https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/latest）获取最新版本的 `.qlplugin` 安装包；若网络不可达，改用 GitCode 国内镜像（https://gitcode.com/luluse/QuickLook.Plugin.TrailViewer/releases）。
3. 核对官方发布的 SHA256 校验值无误后，用 QuickLook 打开 `.qlplugin` 完成安装（或按 QuickLook 插件目录规范解压安装）并重启 QuickLook。
4. 完成后告诉我已安装的版本号，并提醒我在资源管理器中选中任意 GPX/KML/FIT 文件按空格键预览。
```

> **免安装在线体验与多端生态**：
> - **网页工作台 & PWA**：直接访问 [wtod.tech/app/](https://wtod.tech/app/) 即可在桌面或手机浏览器本地打开 6 种格式轨迹（100% 本地解析、零上传，支持添加到主屏幕离线使用、3D 地形、ClimbPro 坡度、无损编辑与实时 GPS 定位）。
> - **Android 客户端**：轻量级原生全面屏外壳（`trail-viewer-android`），支持微信/QQ/文件管理器直开轨迹与海报直存相册。
> - **两步路浏览器拓展**：Chrome / Edge MV3 扩展（`trail-viewer-2bulu-ext`），在两步路详情页零额外请求一键替换地图或直接下载 GPX / KML / TCX / GeoJSON。

### 常用操作

| 场景 | 操作 | 快捷键 / 入口 |
|---|---|---|
| **视图与底图** | 切换底图 / 无底图模式 / 回到完整轨迹 | <kbd>Q</kbd> <kbd>E</kbd> / <kbd>X</kbd> / <kbd>C</kbd> |
| | 平滑缩放地图（按住 `Alt` 滚轮微调） | 滚轮 / <kbd>+</kbd> <kbd>-</kbd> |
| | 切换 3D 立体地形 / 轨迹热力着彩 | <kbd>3</kbd> / <kbd>L</kbd> |
| | 收起或展开海拔剖面 / 隐藏界面 | <kbd>P</kbd> / <kbd>S</kbd> |
| **轨迹回放** | 倒放穿梭 / 暂停恢复 / 正放穿梭 | <kbd>H</kbd> / <kbd>J</kbd> / <kbd>K</kbd>（<kbd>[</kbd> <kbd>]</kbd> 调速） |
| **航点与测距** | 切换航点 / 显示或隐藏航点 | <kbd>←</kbd> <kbd>→</kbd>（或 <kbd>A</kbd> <kbd>D</kbd>） / <kbd>W</kbd> |
| | 开始或结束测距 | <kbd>M</kbd> |
| | 撤销 / 重做（测距与编辑通用） | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> |
| **指令面板** | 搜索底图 / 主题 / 航点 / 常用操作 | <kbd>Ctrl</kbd>+<kbd>K</kbd> |
| **工具箱与编辑** | 打开或关闭工具箱 | <kbd>T</kbd> |
| | 编辑器内切换六大工具 / 折叠抽屉 | <kbd>1</kbd>–<kbd>6</kbd> / <kbd>[</kbd> |
| | 无损轨迹编辑 / 保存导出 | 工具箱 → 编辑轨迹 / <kbd>Ctrl</kbd>+<kbd>S</kbd> |
| | 叠加图导出 / 气象与山景 | 工具箱 → 叠加图导出 / 气象与山景 |

## 功能概览

### 地图与底图

- **多图源与户外叠加层**：内置 7 套底图，覆盖路网（OpenStreetMap）、地形（CyclOSM、OpenHikingMap、OpenTopoMap）与卫星（Esri World Imagery、Esri Clarity、Sentinel-2 Cloudless），支持多节点切换、宿主直连真实网络测速（含区域图源本土坐标测速）、3 套透明户外叠加层（徒步/骑行/雪道，默认柔和退底并支持透明度调节）及本地瓦片磁盘缓存。
- **按需 3D 立体地形**：点击右上角 **3D** 或按 <kbd>3</kbd> 懒加载 3D 地形画布（零外部 CDN、退出即释放显存），复用当前底图贴合免费全球 DEM 高程（纳入本地缓存），真实 `1×` 高程比例呈现，支持复位正北、360° 旋转俯仰与海拔剖面游标联动；2D/3D 右下角图源署名统一展示 4 秒后自动收起为 `i` 图标，悬停展开、移开即收。
- **统一图源管理、火星坐标纠偏与无底图模式**：内置 33 套图源预设，按 **区域预设 / 专业 Key / 手动配置** 3 标签组织（24 套免 Key 区域预设含高德路网/卫星与 Carto 极简暗色/浅色，以及 9 套专业户外 Key 预设含天地图路网/卫星双层联动），所有自定义图源均采用当前 Windows 用户凭据本机加密保存；在 **地图设置 → 图源管理** 中统一管理、分类、排序与隐藏/恢复内置与自定义图源，支持 **GCJ-02 火星坐标纠偏**（高德/腾讯预设自动开启，底图与 WGS-84 轨迹无缝对齐且不改动原始坐标）、两步路占位符、512 px 地址与离线网格无底图模式。

### 轨迹分析与浏览

- **多维着彩、多段单选与路网识别**：按段着色并自适应显示方向箭头与公里标签，支持 **单色 / 海拔 / 配速 / 心率** 热力着彩；包含 2 条及以上独立轨迹的合集文件（如 50/70/100 km 赛事包）提供左侧 **轨迹** 折叠切换入口，可单独查看任一条轨迹的视野、所属航点、统计、剖面与导出，其余轨迹淡色保留参考；自动识别多路线合并的路网文件以提升性能。
- **路线分析与每公里分段**：计算运动时间、数据缺口、GPS 异常跳点与基于 Naismith / Langmuir / 陡上坡修正的用时估算；每公里分段与多轨选择器合并为左侧平滑展开面板，支持点击排序、抗极值比例条（自动标识坐车/长休异常段）、剖面联动聚焦及全局悬浮滚动条。
- **海拔剖面、ClimbPro、动态回放与多日行程**：紧凑单行标题栏、坡度着色、四等份里程刻度、区间拖拽刷选统计、ClimbPro 主坡段自动识别、逐点心率与平均心率虚线叠加；内置 2D/3D **动态回放** 抽屉（达芬奇同款 <kbd>H</kbd>/<kbd>J</kbd>/<kbd>K</kbd> 正倒放穿梭、`0.5×`–`8×` 倍速、循环、3D 默认弹性镜头跟随与自动最优缩放，以及 6 款 3D 活态户外图标，含 **飞碟**）；底轴集成跨时区精确计算的昼夜/黎明/黄昏日照带，重装多日轨迹自动识别 `D1 / D2 / ...` 行程分段（悬停看数据、点击高亮聚焦），支持 <kbd>P</kbd> 键一键折叠。
- **航点与照片相册**：按路线顺序切换图钉，支持竖幅 4:3 照片卡片、全览灯箱（深色模糊背板、多图底部缩略图导览条、真实像素比例、最高 800% 滚轮缩放、拖拽平移、下一张后台预载及在浏览器中打开原图）、可滚动普通航点卡片与本地危险/水源/营地/下撤语义提示。

### 编辑与导出

- **无损轨迹编辑**：工具箱顶部一键进入轨迹编辑器，覆盖 **基础信息**（顶栏点击修改标题、活动类型与简介）、**剪辑拼接**（剖面裁剪、点击拆分、分段合并、外部 GPX/KML 拼接）、**清洗优化**（漂移点清洗、高程处理含 AWS Terrarium DEM 一键补全海拔与三档平滑、抽稀）、**路线方向**（反转、往返、闭合环线、改起点）、**绘制修点**（手绘补线、顶点微调、框选擦除）、**时间轴**（时间平移、坡度估算虚拟时间轴）与 **航点批量工具**（沿轨重排、去重、自动里程点），全程支持撤销与重做。
- **多格式保存与离线打包**：支持导出 GPX / KML / KMZ（可选离线打包外链照片，完整保留时间与心率）/ GeoJSON / TCX / CSV，GPX / KML / KMZ 均支持同格式覆盖并自动留存 `.bak` 备份。
- **叠加图与附件导出**：支持导出方版、竖版和横版透明 PNG / SVG 轨迹叠加图（提供实时预览、黑/白/瑞士三套墨色与底衬、仅轨迹极简模式及底部海拔轮廓剪影）；支持将内置图片、Data URI 和 HTTPS 外链图片导出到轨迹旁（三路并发与断点续传）。
- **个人年度轨迹回顾（8 张 9:16 海报，按需懒加载）**：叠入 **2 条及以上** 参考轨迹（共 ≥ 3 条）时顶部浮现 **✦ 年度报告** 入口，每年 12 月 1 日 – 次年 1 月 31 日顶栏提供限时入口 **`✦ YYYY`**，并支持 `Ctrl+K` 与选轨弹窗打开；全屏预览并自动暂停背景地图渲染，生成 8 张 `1080×1920` 海报——年度封面（默认显示山名，支持「山名 / 日期 / 隐藏」切换）、中国省界与世界足迹地图、海拔区间图、12 月柱图与 52 周热力图、巅峰一役（带地形阴影与等高线）、24 小时出发/收尾时段图、**心率记录**（含心率轨迹时自动解锁，展示点阵峰值心率、5 档强度区间、高负荷路线心率/海拔叠加剖面与上下坡心率对比）以及徒步画像；支持一键 **隐私模式**（隐去地区、经纬网格、坐标与具体日期，并将 52 周热力图切换为周一至周日出行偏好曲线）、自动清洗与车程截断（支持一键恢复）、**暗夜 / 雪线 / 蓝调 / 液态** 四套主题、原图缩放预览及单张/批量 PNG 导出。
- **路线自动命名与源文件重命名**：优先使用有效文件名，未命名轨迹结合内置离线山峰库与本地路线匹配自动识别（可选开启「路标互助」匿名共享）；支持单轨预览快捷改名，以及在年度回顾内按 3 套模板批量规范重命名源文件（支持跳过提示、不覆盖同名与一键撤销）。

### 实用工具与体验

- **QuickLook 原生联动**：同步联动 QuickLook 标题栏深/浅明暗、动态里程与累计爬升（`▲`）以及 `···` 快捷菜单。
- **手动测距、点位坐标与参考轨迹对比**：多段左键打点测距（右键拖动平移），自动吸附航点、已有测距点或轨迹点并实时显示段距与总距；点位坐标支持 `WGS-84 / GCJ-02` 切换、高德/Google 地图导航外链与无高程点位实时 DEM 查海拔；支持预览态「叠入参考轨迹」在 2D 与 3D 同步只读对比多条路线里程与爬升差。
- **气象、山景与离线日照时刻**：支持在 **天气**（Windy / Ventusky / Zoom Earth）与 **山景**（PeakFinder / ShadeMap）间切换并本地记忆，点击卡片左侧图标可展开零网络计算的当地日出、日落与民用暮光天黑时间。
- **双源自动更新、双语界面与公英制切换**：工具箱底部内置检查更新，每 24 小时静默竞速检测 **GitHub Releases + GitCode 国内镜像**（有新版时顶部显示青蓝微光提示点、底部显示翠绿胶囊），支持双语更新日志、忽略版本、安装包 **SHA256 强校验** 与一键调起 QuickLook 原生安装；顶栏支持中英文与公制/英制（`km/m` ↔ `mi/ft`）就地切换并持久保存偏好。

完整操作、快捷键和导出说明见 [docs/USAGE.md](docs/USAGE.md)。

## 兼容范围

**预览输入格式：**

- **GPX 1.0 / 1.1**：轨迹、航点、心率扩展与外链照片
- **KML 2.2**：`LineString`、`gx:Track`、`MultiGeometry`、`LinearRing` 闭合多边形及 `gx:SimpleArrayData` 逐点心率
- **KMZ**：压缩包内嵌与外链照片，单包总上限 `1088 MB`（内嵌图片上限 `1000 张 / 1 GB`，内含 `.kml` 文档上限 `64 MB`）
- **FIT**：带 GPS 记录、压缩时间戳、海拔、心率、运动类型和路线点的活动/路线（暂停后位移 ≥ 30 米自动拆段防直线跳变，单文件打开无 GPS 室内活动时展示运动摘要；步频、功率、温度与训练步骤暂不展示）
- **TCX / GeoJSON**：支持训练中心 XML（轨迹、海拔、心率、航点）与 GeoJSON（轨迹线、点位与多边形区域）按需懒加载预览

**编辑导出格式：**

- 支持导出 **GPX / KML / KMZ / GeoJSON / TCX / CSV** 六种格式；其中 GPX / KML / KMZ 支持同格式覆盖并自动留存 `.bak` 备份。

**体积与渲染边界：**

- GPX、KML、FIT、TCX 和 GeoJSON 单个输入文件上限均为 `64 MB`（批量叠入支持多文件无总体积硬上限）。长轨迹会完整绘制路线线条、起终点及按视口抽样的航点，不再为每个原始采样点单独生成圆点标记，以保持拖动与缩放流畅。非法 XML 会显示包含解析器原始错误信息的页面。

## 隐私

插件绝不会上传你的原始轨迹文件（GPX / KML / KMZ / FIT / TCX / GeoJSON）、时间戳、心率、航点或文件名，打开文件始终在本地读取解析。

- **底图与外链**：选择在线或定制底图时会向对应瓦片服务请求地图，**无底图模式**完全由本地网格绘制；气象与山景入口仅把所选点坐标（及 PeakFinder 可选海拔）随外链发送给所选平台（Windy / Ventusky / Zoom Earth / PeakFinder / ShadeMap）。
- **路标互助（默认关闭）**：为帮助识别未命名路线，预览时仅发送裁去首尾 250 米后的匿名路线轮廓（短于 1.5 km 不发送，断网自动使用离线山峰库）；仅当你主动开启「路标互助」后，才会匿名分享脱敏轮廓与路线名，不关联账号或设备，随时可关。
- **检查更新与本地存储**：检查更新仅访问 GitHub / GitCode 获取版本信息与安装包并校验 SHA256；偏好、自定义山名与本地路线库均保存在本机应用数据中，与带版本号的 WebView 缓存无绑定关系。

## 疑难处理

- 如果预览仍显示 XML 文本，请确认插件已安装并启用。
- 升级后界面没有变化时，请从托盘完全退出并重新启动 QuickLook。
- 在线瓦片空白时检查网络，或点击图层标题栏中的网格图标开启 **无底图模式**。
- 预览内打开的浮层、工具抽屉与回放均支持逐层收起，不会误关 QuickLook 预览窗口，也可直接点击界面内关闭按钮。

更多诊断信息见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) 和 [docs/TESTING.md](docs/TESTING.md)。

## 开发

先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。主要文档：

- [架构](docs/ARCHITECTURE.md)
- [图标规范](docs/ICON_SYSTEM.md)
- [开发环境](docs/DEVELOPMENT.md)
- [测试](docs/TESTING.md)
- [发布](docs/RELEASING.md)
- [更新日志](CHANGELOG.md)

常用本地检查：

```text
npm ci
npm run verify
npm run release:check
```

产品版本遵循 Semantic Versioning；WebView 缓存身份由前端内容生成，与发布版本号解耦。

## 致谢与许可证

本项目采用 **GNU General Public License v3.0 (GPL-3.0)** 开源发布，完整条款见 [LICENSE](LICENSE)。

本项目基于 [McBenac/QuickLook.Plugin.GpxViewer](https://github.com/McBenac/QuickLook.Plugin.GpxViewer)（原采用 MIT 许可证）二次开发；上游及第三方组件的原始版权与许可声明完整保留于 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。此前已按 MIT 发布的旧版本仍遵循原 MIT 许可。
