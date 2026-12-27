# 测试

## 测试层级

| 层级 | 位置 | 重点 |
|---|---|---|
| 纯单元测试 | `tests/unit/` | 格式、几何、SemVer、剖面、导航和解析算法 |
| 浏览器测试 | `tests/*-test.cjs` | 地图、图标系统、测距、分段表、交互、布局、照片、导出、语言和可访问性 |
| 夹具检测 | `tests/viewer-test.cjs`, `tests/fixtures/` | GPX/KML/KMZ/FIT 解析和格式边界 |
| 宿主自测 | `tools/Harness/SelfTests.cs` | KMZ、偏好、DPAPI 密钥、导出状态机、全局键盘钩子与缓存身份 |
| PR 浏览器分片 | `.github/workflows/build.yml` | core、map、tools、media、network 五组并行 |
| live smoke | `tests/smoke/` | CyclOSM、OpenHikingMap、OpenTopoMap 真实瓦片端点，独立于主 CI |

## 命令

```powershell
npm run verify
npm run verify -- --no-host
npm run check
npm run test:unit
$env:CHROMIUM = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
npm run test:suite -- photo focus
npm run test:suite -- --list
npm test
npm run test:host
npm run test:version
npm run test:live
```

`npm run verify` 是本地与 CI 共享的统一并行总检入口（约 8–10 秒），一次覆盖 ESLint、常规与 `strictNullChecks` 双配置类型检查（`jsconfig.json` + `jsconfig.strict.json`）、文档/官网版本同步检查（`docs:check`）、主题/品牌/密钥/死代码检查、全部单元测试（含协议契约、金标准快照与确定性模糊测试）以及 C# Release 构建与宿主自检；传 `--no-host` 可仅跑前端与脚本门禁。

`npm test` 先跑所有纯单元测试，再逐个执行浏览器套件。失败时 `tests/support/artifacts.cjs` 写入截图、
`result.json` 和 Playwright `trace.zip` 到 `test-results/<suite>/`。

浏览器性能基线覆盖 30,000 点轨迹的解析、首屏、每公里首次展开和连续缩放，并生成 5,000 个航点验证
视口标记虚拟化。阈值刻意留有余量，用于拦截数量级回归，不作为不同机器之间的精确基准。
单元测试还生成 30,001 点、约 3,300 公里的长轨迹，确保每公里统计不再按公里重复扫描所有区间。

`npm run test:suite -- <名称...>` 只运行名称中包含任一指定文本的套件；也可以传完整文件名。
名称不存在时直接失败，避免拼写错误变成“零项测试全部通过”。`--list` 只列出将要运行的套件。

## 按改动选择测试

日常迭代不必每次运行全部 30+ 个浏览器套件。每次改动后先运行 `npm run verify`，再按改动选择专项；正式发布、
修改共享样式或事件链时仍运行全量测试。

| 改动范围 | 建议专项 |
|---|---|
| 照片、附件弹窗、全览返回 | `photo focus` |
| 剖面、心率、速览或高程 | `profile ve scrub` |
| 测距、工具箱、坐标、摘要与附件导出 | `measure tools portrait`，并运行单元测试 |
| 航点、导航和列表 | `nav pins insights` |
| 图层、定制图源、缩放和定位 | `terrain custom-source zoom locate` |
| 图标 | `icons`，并运行单元测试 |
| 导出 | `export` |
| 年度轨迹回顾与液态玻璃主题 | `recap-studio liquid-glass` |
| GPX/KML/FIT 解析与轨迹标记 | `viewer route-info`，并运行单元测试 |
| 共享布局、键盘和全局状态 | 全部浏览器套件 |

给用户生成测试包时，建议顺序为：

```powershell
npm run test:quick
npm run test:suite -- photo focus
dotnet build src/QuickLook.Plugin.TrailViewer.csproj -c Release
npm run test:version
node scripts/pack.cjs
```

修改 C# 宿主时增加 `npm run test:host`。正式发布前执行 `npm run check`、`npm test`、宿主测试和版本检查。
先完成版本号与构建，再运行版本测试，避免构建元数据仍指向旧版本。
Build workflow 与 Release workflow 均使用声明的 Node 22。

当前专项入口：

- `tests/unit/icons.test.mjs`：图标注册表、尺寸、描边和未知图标回退。
- `tests/unit/geo.test.mjs`、`tests/unit/gpx.test.mjs`、`tests/unit/kml.test.mjs`、`tests/unit/waypoint-description.test.mjs`
  与 `tests/unit/host-bridge.test.mjs`：大圆距离/方位角、GPX/KML 解析边界与 HTML 图片白名单、遥测模板清洗与
  防误伤保护（含缺失时间戳回填），以及 WebMessage 桥接分发、剪贴板合并失败路径与输入框切换/输入法组合态上报保护。
- `tests/unit/weather.test.mjs`：起点、终点、顶点、无坐标文件、缩放级别和 Windy 链接格式。
- `tests/icons-test.cjs`：全部控件/数据符号、Leaflet 适配、激活态和纯文字分段列头。
  另覆盖六齿设置齿轮、四角取景框、标题栏无底图网格、四类图源 B 方案图标和分类悬停提示。
- `tests/measure-test.cjs`：多段测距、吸附、快捷键、透明标签、右侧布局、工具箱内导出页和彩色天气图钉。
- `tests/lang-test.cjs`：系统语言跟随、顶栏单个语言按钮的当前语言与目标语言文案、点击翻转、选择记忆，
  以及切换后整页就地重绘（信息卡、剖面、照片条不重新加载）。
- `tests/tools-test.cjs`：摘要复制、2×2 快捷工具格、无重复键位徽标、顶栏语言按钮的地球图标、目标语言本名
  tooltip 与 24 px 控件尺寸、两列快捷键速查子页（`W / S / A D / Q E / C / M / T`，可从任意页进入并
  返回原页）、`T` 键开关工具箱、测距页返回键保留测量状态、坐标拾取（含标准化菱形悬停吸附与图钉尖端
  居中精度）、点位海拔备注、附件清单、双导出入口和宿主协议。
- `tests/unit/copy-coordinates.test.mjs`：摘要字段降级、路网摘要和坐标目标计算。
- `tests/unit/attachments.test.mjs`：内置/Data URI/外链分类、URL 去重、外链 3 路并发、清单续传和纯内置
  导出跳过外链。
- `tools/Harness/SelfTests.cs`：消息路由分发与未知前缀告警、宿主消息格式、面板编辑态/输入法状态机跃迁、全局键盘钩子多语言输入法分流与边界状态机（含长按锁定、自注入放行、异步前置守卫、跨窗松手抑制、丢抬起自愈、弹窗关闭与编辑保护）、`TileCache` 内存 LRU / 过期回退与清空策略、结构化日志格式、失败布尔值、剪贴板占用重试、关闭取消、DNS/SSRF 范围、
  TUN 假地址例外、图片文件头、异步附件路径、共享原子文本/字节写入、清单续传、本地回退路径，以及双源更新校验与 SHA256 核对。
- `tests/editor-test.cjs`：四区无损轨迹编辑器、剖面剪与点击拆、清洗/拓扑、手绘补线、外部拼接、航点增删改与批量工具、`Ctrl+Z` / `Ctrl+S` 多格式导出、窄窗顶栏集成图层/航点图标与缩放避让、右键航点菜单边界、脏编辑态输入法组合 `Esc` 忽略与覆盖保存刷新。
- `tests/unit/track-ops.test.mjs`、`tests/unit/track-editor-store.test.mjs`、`tests/unit/gpx-serializer.test.mjs`、`tests/unit/track-serializers.test.mjs`、`tests/unit/climb-analysis.test.mjs`、`tests/unit/day-analysis.test.mjs`、`tests/unit/sun-times.test.mjs`、`tests/unit/layer-nodes.test.mjs` 与 `tests/unit/track-color.test.mjs`：裁剪/拆分/拼接/平滑/清洗/拓扑纯函数、编辑状态撤销重做栈、GPX/KML/KMZ/GeoJSON/TCX/CSV 多格式序列化（含时间与心率回环）、ClimbPro 爬坡识别、重装多日行程拆分、跨时区日照计算、图源多节点解析与热力着彩单元测试。
- `tests/unit/protocol-contract.test.mjs`、`tests/unit/golden-tracks.test.mjs`、`tests/unit/pbt-parsers.test.mjs`、`tests/unit/pbt-profile-splits.test.mjs` 与 `tests/unit/pbt-editor-roundtrip.test.mjs`：C# ↔ 前端双向消息协议契约测试、金标准轨迹解析快照，以及基于 `fast-check` 的确定性解析/高程分段/编辑器撤销重做与多格式回环模糊测试。
- `tests/unit/view-mode.test.mjs`、`tests/unit/diagnostics.test.mjs`、`tests/unit/map-layers.test.mjs`、`tests/unit/map-view.test.mjs`、`tests/unit/map-3d.test.mjs`、`tests/unit/track-layer.test.mjs` 与 `tests/unit/custom-layers.test.mjs`：2D/3D/编辑互斥视图模式状态机、有界结构化诊断与不变量断言、图层菜单/瓦片缓存/节点测速/3D 按钮/图源署名折叠状态机、暗色底图明暗判定、专题叠加层默认透明度、临界阻尼无级滚轮缩放与交互态降级、3D 旋转惯性与节流、大屏自适应 Canvas 与多色合批，以及自适应 `keepBuffer`/缩小外缘预拉/父级底图保留单测。
- `tests/zoom-test.cjs`：2D 临界阻尼无级滚轮缩放（光标锚定、快速连滚零丢格、`Alt` 精细缩放、`+`/`-` 键盘平滑缩放、单格不闪毛玻璃、中间帧抑制 `move` 风暴以及滚轮转拖拽无矢量偏移）。
- `tests/profile-test.cjs`：单路径/单渐变填充、无遮罩合成层、摘要两行六项（里程/上升/下降 + 总用时/运动均速/
  点数）与里程、总用时的蓝色竖线、可选心率开关/双轴/缺口、
  变换式悬停读数和窄窗布局。
- `tests/route-info-test.cjs`：距离标记、末端公里胶囊避让、缺口/异常聚类和重复平移时的语言节点稳定性。
- `tests/export-test.cjs`：导出版式、透明 PNG、路线名称与日期、徒步指标顺序、路网语义、工具箱内设置页、
  实时预览与画布边界、尺寸/墨色/底衬提示、连续多次导出、窄窗布局和宿主保存流程。
- `tests/terrain-test.cjs`：四类图源过滤、7 套免 Key 内置底图与 3 套透明叠加层、无底图网格入口、面板透明度、地图设置页不再保留独立天地图密钥行、语言切换与键盘可访问名称。
- 图源切换同时验证顶部入口的类别文字、类别图标和具体来源 tooltip。
- `tests/custom-source-test.cjs`：3 标签添加表单（区域预设默认打开）、Windy 512 px 图源添加、两步路占位符转换、HTTPS 校验、统一图源管理/编辑子页、
  单行四分类、非空分类的常规选择器、重新打开分流、图标操作、
  直接删除与 5 秒撤销轻提示、持久化、删除回退和主次按钮样式、跨面板文字拖动选择、320 px 面板宽度与右对齐，以及
  宿主配置注入、DPAPI 加密保存与旧存储迁移。
- `tests/floating-panels-test.cjs`：工具箱、图层和航点列表的共享顶部/标题几何、三者互斥，以及工具箱
  开合不会把手动平移后的地图拉回旧焦点；地图拖动时验证高开销面板模糊被关闭。
- `tests/focus-test.cjs`：多尺寸安全区域取景和浮层面板 `contain` 隔离；竖幅照片卡片高于安全区时
  按“水平在内 + 顶部对齐 + 完整在窗口内”校验。
- `tests/unit/map-focus.test.mjs`：舒适区、边缘居中、弹窗联合矩形，以及内容高于安全区时顶部对齐。
- `tests/runner-test.cjs`：专项筛选、套件列表、未知名称和未知参数处理。
- `tests/network-test.cjs`：生成式多路路网、时间对象跳过、拖动中视口刷新、LOD Canvas、标注点虚拟化及性能预算。
- `tests/measure-test.cjs`：测距索引懒加载、航点/手动测距点/轨迹吸附（含末点防自吸、闭合环线、跨段续接与
  撤回失效）、标准化准星与轻量标签、地图手势、快捷键、右侧布局、工具箱内导出页和彩色天气图钉。
- `tests/recap-studio-test.cjs`：年度回顾工作台端到端回归（8 条跨年轨迹导入、4 套皮肤渲染与亮度检验、中英文长路线名尾缀保留截断、年份切换与筛选抽屉联动、灯箱浏览与 `1080×1920` 单张/全套 PNG 导出）。
- `tests/liquid-glass-test.cjs`：液态玻璃（`ios`）主题端到端回归（道路/地形/卫星底图深浅自适应与 WCAG 对比度检验、浅色/深色独立浓度滑块实时调节与重置、刷新记忆与宿主配置注入）。
- `tests/unit/robustness-edge-cases.test.mjs`：空/单点轨迹、非法时间戳/心率、跨年跨时区年度回顾日期、超长/特殊字符文件名、异步连点竞态与宿主通信边界单元测试。
- `tests/photo-test.cjs`：照片卡片“整卡即照片（竖幅 4:3）+ 底部渐隐信息 + 圆形下一张箭头与位置进度”与
  无照片卡片同套外观及 `--panel` 单层透明度、卡片不再有坐标与“查看原图”按钮、点照片进入全览、“下一张”
  跨航点翻页并推进进度、选中航点的标准化菱形准星精确居中（`dx ≤ 1 px / dy ≤ 1.5 px`）与暖金发光，
  以及普通卡片、全览大图顶栏和航点列表中遥测模板清洗与缺失时间回填的端到端校验。

## 测试原则

- 不依赖系统语言：需要中文或英文标签时显式设置 Playwright locale。
- 不依赖固定等待：等待 DOM、动画、地图缩放值或明确的业务状态。
- 大文件测试使用生成夹具，真实轨迹不进入仓库。
- 修复功能时同时补充失败场景，不只修改现有断言迎合实现。
- UI 测试优先验证用户看到和操作到的结果，不直接依赖内部数组下标。
- 需 Key 图源（如天地图、Mapy 等）测试只使用假密钥；不得生成包含真实 API Key 或 `tk` 的持久 trace。

## CI

`.github/workflows/build.yml` 在 push 和 PR 上执行静态检查、夹具复现、Release 构建、宿主测试、检测测试和
五组并行浏览器测试。GitHub Release 工作流仍执行完整 `npm test`，避免分片遗漏发布门禁。live smoke
独立运行，不阻塞主 CI。
