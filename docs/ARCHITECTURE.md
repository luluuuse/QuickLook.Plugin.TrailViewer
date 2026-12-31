# 架构

## 总览

QuickLook 宿主通过 C# 加载 WebView2，再把页面消息和文件路径连接起来。页面只依赖本地静态资源，在线内容
仅限于用户选择的底图瓦片。

```text
QuickLook
  → TrailViewerPanel / WebView2
  → viewer/index.html
  → GPX/KML/FIT/TCX/GeoJSON parser
  → summary + per-kilometre splits + track layer + waypoint controller + measurement + profile
  → map focus / safe-area layout
```

## 前端模块

| 模块 | 职责 |
|---|---|
| `viewer/app.js`, `viewer/single-track-recog.js`, `viewer/compare-session.js`, `viewer/editor-session.js`, `viewer/lazy-tools.js`, `viewer/view-mode.js`, `viewer/diagnostics.js` | 解析、模块装配、单轨自动认名、多轨对比与年度回顾入口、编辑器会话与按需工具/回放装配层、宿主消息、2D/3D/编辑互斥视图模式状态机与有界结构化诊断/不变量断言 |
| `viewer/gpx.js`, `viewer/kml.js`, `viewer/fit.js`, `viewer/tcx.js`, `viewer/geojson.js` | 文件解析与统一模型；FIT 使用受限原生二进制读取器，TCX 与 GeoJSON 按需懒加载 |
| `viewer/waypoint-description.js` | 航点描述中 App 自动生成的遥测模板清洗与缺失时间戳回填 |
| `viewer/route-model.js` | 共享只读轨迹几何、分段累计里程和起止偏移 |
| `viewer/track-analysis.js` | 运动时间、断点、GPS 异常、用时估算和里程切片 |
| `viewer/split-analysis.js`, `viewer/split-view.js` | 首次展开时计算的逐公里时间/速度模型、表格及详细版列契约 |
| `viewer/track-layer.js` | 轨迹线、多色轨迹合批、视口自适应 Canvas 像素上限、路网分级 LRU 缓存、方向/公里标记、异常与起终点 |
| `viewer/waypoint-controller.js` | 沿线导航、图钉、相册和速览联动 |
| `viewer/waypoint-insights.js` | 本地航点语义分类 |
| `viewer/profile-*.js` | 剖面数据、坡度着色、可选心率双轴、SVG 和地图光标 |
| `viewer/playback-controller.js`, `viewer/playback-marker-meta.js`, `viewer/playback-marker.js` | 2D/3D 轨迹动态回放状态机（`H/J/K` 穿梭、平滑相机轨迹）、轻量图标元数据与按需懒加载的 6 款微缩 3D 活态图标（含 4 帧关键动作预烘） |
| `viewer/map-3d.js`, `viewer/view-3d-controller.js` | 按需懒加载 MapLibre GL JS 3D 地形画布（`style.load` 提前呈图、高分屏 `pixelRatio <= 2` 限幅、右键旋转惯性阻尼、退出平滑衔接 2D 缩放）、原生 WebGL 回放符号层与弹性跟随镜头控制 |
| `viewer/map-view.js`, `viewer/map-focus.js` | 临界阻尼弹簧无级滚轮与 `+`/`-` 缩放、缩放/拖拽交互态降级与 GPU 合成提升、一步坐标居中、安全区域、取景、选中点避让和三态布局 |
| `viewer/map-controls.js` | 底图类别、图源选择与切换、无底图模式、图源菜单状态机、地图设置页、3D 控件与 2D/3D 统一右下角自动收起图源署名 |
| `viewer/layer-registry.js` | 7 套内置图源注册表、3 套透明叠加层定义、旧分类归一化、内置/定制统一布局（分类、排序与隐藏）与自定义图源注册 |
| `viewer/layer-nodes.js` | 图源多节点解析、偏好持久化、4 路限流并发与按需单节点连通性探测（桌面端优先走宿主直连，区域预设采用本土坐标） |
| `viewer/layer-providers.js` | 内置瓦片、定制图源和无底图经纬网格的 Leaflet 图层构造（接入自适应 `keepBuffer`、缩小外缘预拉与父级底图保留） |
| `viewer/layer-custom-form.js` | 定制图源三标签添加表单（24 套区域免 Key 预设 + 9 套专业需 Key 预设 + 手动配置）、自动归类与实时模板校验 |
| `viewer/layer-custom-manager.js` | 内置与定制图源统一管理（分类筛选、排序、改类、隐藏/恢复内置、状态标记、保存与直接删除 + 5 秒撤销轻提示） |
| `viewer/layer-menu-render.js` | 图层菜单按钮、提供商选择与中英文重绘 |
| `viewer/layer-settings-view.js` | 图层设置（图源管理 / 节点与缓存双标签页）、叠加层透明度滑块与菜单 DOM |
| `viewer/custom-layers.js` | 用户定制图源的模板校验、双层注记叠加（`overlayUrl`）、GCJ-02 原地平移像素纠偏、自适应瓦片增强（`keepBuffer` / 缩小预拉 / 有界父级底图保留）、本地存储与 Leaflet 图层构造 |
| `viewer/measure.js` | 多段手动测距、屏幕像素吸附（含已打测距点）、测距图层和实时距离 |
| `viewer/snap-indicator.js` | 标准化地图吸附准星（标记菱形/测距方块/轨迹十字）与轻量化吸附标签，供测距和坐标拾取共用 |
| `viewer/coordinates.js` | 起点、终点、顶点与轨迹中心坐标目标计算；任意点由地图拾取并复用航点与轨迹点吸附 |
| `viewer/attachments.js` | 内置图片本地直拷、Data URI 分块、HTTPS 外链三路并发调度 |
| `viewer/toolbox.js` | 地图分析、分享导出和环境信息的统一工具箱入口 |
| `viewer/toolbox-coordinates.js` | 坐标目标、任意点拾取、吸附和高亮提示 |
| `viewer/toolbox-attachments.js` | 附件导出入口、进度和结果状态 |
| `viewer/toolbox-main.js` | 编辑轨迹置顶通栏、2×2 快捷格、天气入口和工具箱主页面 |
| `viewer/toolbox-measure.js` | 测距总览、分段列表和操作按钮 |
| `viewer/editor-shell.js`, `viewer/editor-drawers.js` | 四区无损轨迹编辑器的顶栏（含集成图层/航点图标）、工具轨、六类抽屉模块与快捷键 |
| `viewer/editor-overlay.js` | 编辑态高精度轨迹、剖面裁剪预览、手绘补线、顶点微调、框选擦除与航点右键交互图层 |
| `viewer/track-ops.js`, `viewer/activity-presets.js` | 纯函数轨迹裁剪、拆分删段、分段合并、外部拼接、漂移清洗、海拔平滑、抽稀、方向变换、时间轴、航点批量工具与运动类型预设/双语名称映射 |
| `viewer/track-editor-store.js` | 无损编辑状态栈（多步撤销/重做、复原与里程差值快照） |
| `viewer/gpx-serializer.js`, `viewer/track-serializers.js` | UTF-8 GPX 1.1、KML/KMZ（含 `<gx:Track>` 时间与心率数组）、GeoJSON、TCX 与 CSV 多格式序列化 |
| `viewer/toolbox-update.js` | 工具箱内置双源检查更新入口、双语日志子页与下载进度展示 |
| `src/TrailViewerPanel.Messages.cs`, `Tiles.cs`, `Save.cs`, `Import.cs`, `Updates.cs`, `Rename.cs` | 宿主端 WebView2 消息分发与按业务域拆分的瓦片缓存、保存导出、多轨导入、更新下载和重命名分部模块 |
| `src/TrackSaveService.cs`, `src/TrackPickerDialog.cs`, `TrackPickerSaveDialog.cs`, `TrackPickerModel.cs`, `TrackPickerStyles.cs` | 宿主端多格式另存为弹窗、KMZ 离线照片后台打包、同格式覆盖自动备份与外部轨迹拼接选择器（按视图/模型/样式拆分） |
| `src/UpdateChecker.cs` | GitHub + GitCode 双源竞速更新检测、自动回退下载、SHA256 强校验与 QuickLook 原生安装唤起 |
| `viewer/host-bridge.js` | WebView2 消息、剪贴板和定制图源持久化桥接 |
| `viewer/test-api.js` | 浏览器测试与 Harness 诊断 API 装配 |
| `viewer/weather.js`, `viewer/sun-times.js` | 起点、终点、顶点的目标点计算、海拔可用性判断、天气（Windy / Ventusky / Zoom Earth）与山景（PeakFinder / ShadeMap）外链生成及离线日照时刻计算 |
| `viewer/icons.js` | 统一 UI 图标与地图数据符号注册表、Leaflet 原生控件图标适配 |
| `viewer/export*.js` | 离屏画布、版式、PNG / SVG 叠加图生成与分块传输 |
| `viewer/overlay-scrollbars.js` | 全局零占位悬浮滚动条、鼠标阶梯滚轮平滑阻尼、观察者子树增量扫描与弹窗遮罩检测（保留原生 `<textarea>`/`<select>` 滚动条） |
| `viewer/recap-*.js`, `viewer/recap-render-{core,atlas,terrain,bio}.js`, `viewer/css/recap.css`, `src/RecapPeakStore.cs` | 按需动态懒加载的个人年度轨迹回顾（叠入 ≥2 条参考轨迹、季节入口或选轨弹窗/命令面板触发）：全链路轨迹数据清洗引擎、多日行程归并与路线排序，500+ 离线分级半径山峰库、自适应路线指纹匹配引擎（`recap-fingerprint.js`）、受显式开关门控的云端批量匹配与 250 m 首尾脱敏匿名上报（`recap-cloud.js`）、单轨自动认名与宿主安全源文件重命名及跨版本持久化存储（`recap-peaks.json`，含 `cloudSent` 去重记录），按需动态加载的 34 省中国与 176 国世界矢量版图，按核心基座与模板族拆分的 9:16（`1080×1920`，4 张 LRU 上限）套图 Canvas 渲染与可视化 AI 批量命名台 |

`viewer/index.html` 在开发与测试期并行加载 `viewer/css/` 下的 tokens、panels、profile、layers 与 map-data 共 5 份首屏样式文件，不再经过串行 `@import` 瀑布；`toolbox.css`、`layer-settings.css`、`photos.css`、`command-palette.css`、`editor.css`、`recap.css` 以及 `vendor/maplibre/maplibre-gl.css` 等全部二级样式统一由 `viewer/lazy-css.js` 在对应面板首次打开前按需注入（加载失败时自动清理缓存与节点以便重试）。Release 打包时由 `scripts/pack.cjs` 调用 `scripts/build-viewer.cjs`（`esbuild`）将首屏 5 份样式合并压缩为 `css/app.css`，其余 6 份二级样式独立压缩输出；入口脚本执行分包压缩并注入首屏 `<link rel="modulepreload">` 输出到隔离目录 `bin/Pack/viewer/`（独立调用 `build-viewer.cjs` 默认输出到 `bin/Release/viewer/`），双语词典按语言与功能域（`core` / `editor` / `recap`）拆包，GPX/KML/FIT/TCX/GeoJSON 解析器与工具箱、自定义图源表单、多轨对比、分段表、回放、测距、坐标/DEM、命令面板、编辑器、照片灯箱、年度回顾均保持按需动态 `import()` 懒加载边界。主要浮层间距、面板和模态层级通过 `--z-*` 变量统一约束。云端共识匹配与匿名上报（`recap-cloud.js`）均严格受用户显式开启的联网共享开关约束，默认关闭时不发起外网路线匹配请求。
浮层使用 `contain: layout style paint`；地图拖动期间临时关闭模糊。剖面色阶为低饱和松绿、暖琥珀、
焦糖橙和暗绯红，并对密集航点做像素抽稀。剖面填充固定为一条 SVG 路径和一个横向渐变；静态 SVG 独立
包含并提升为合成层，参考线、圆点和读数只更新 `translate3d`，鼠标移动不读取图表边界。

模块通过显式参数注入依赖，不共享可变全局状态。`jsconfig.strict.json` 已对全部 121 个前端源码模块（100% 覆盖 `viewer/**/*.js`，不含 `viewer/vendor/**`）启用 `strictNullChecks` 检查。`window.trailViewer` 仅用于浏览器测试和宿主诊断。

气象与山景不内嵌第三方网页，也不请求第三方气象接口：`weather.js` 根据所选点位计算坐标和缩放级别——起点/终点
取首末记录点，顶点取海拔最大的记录点——按用户选定的分类与平台（天气：Windy / Ventusky / Zoom Earth；山景：PeakFinder / ShadeMap）拼出目标分享链接，
再由宿主的 `NavigationStarting` 处理把 https 链接交给系统浏览器；当地日出、日落与民用暮光由 `sun-times.js` 基于 NOAA 太阳高度角公式零网络计算。以 Windy 为例，其查询串只解析
`?[overlay,]lat,lon,zoom`，其余参数会被丢弃；**只有把同一个点同时写进路径（`/lat/lon?...`）才会展开
点位天气面板**，纯查询串形式只移动地图中心，因此固定使用路径形式并搭配 `clouds` 云量图层。

顶点只认可信的海拔：路网 KML 会主动跳过海拔，部分 2D 轨迹根本没有 `ele`，而全 0 的平坦导出虽然带着
高度字段却没有峰顶可言。因此 `highestPoint` 要求至少两个有效读数且全程高差 ≥ 1 米，否则该分段禁用，
不把任意采样点当作顶点。页面 CSP 保持 `default-src 'none'` 且不放行 `frame-src`；`connect-src 'self' blob: https:` 与 `worker-src 'self' blob:` 仅服务按需 3D 地形引擎/DEM 瓦片及用户主动开启的云端路线匹配。

定制图源由 `custom-layers.js` 负责：只接受 HTTPS 且必须含 `{z}`/`{x}`/`{y}` 的模板，读取时逐条
重新校验，任何损坏或过期的条目会被丢弃而不会让预览失败。插件**不内置任何第三方私人凭据**，也不代理请求：
地址是否可用、是否被服务方允许（来源校验、白名单、配额）由用户自行确认，因此加载失败时只提示、不降级。
内置与定制图源统一整合进地图设置的“图源管理”分段标签页（另一标签为“节点与缓存”），支持按分类筛选、重分类、排序、隐藏/恢复内置图源，以及按 **区域预设（24 套免 Key） / 专业 Key（9 套含天地图双层联动） / 手动配置** 三标签添加，保存时替换当前活动图层；署名按纯文本转义。入口统一收口于右上角设置齿轮：空列表点击“定制”分类时自动跳转至“地图设置 → 图源管理”，非空列表在主面板直接展示选择列表。
列表行负责选择，图标按钮负责排序、编辑（内置图源切换分类）与直接删除/隐藏（底部提供 5 秒撤销轻提示）；瓦片加载成功/失败事件聚合成“加载中 / 已加载 / 部分可用
/ 不可用”状态。图源列表由宿主经当前 Windows 用户 DPAPI 加密写入应用数据目录的 `secrets/custom-sources.bin`（首次读取自动迁移并清理旧版明文 `custom-sources.json`），通过运行时配置注入页面；页面保存
后发送完整列表并由宿主原子写入。浏览器运行时继续使用 `localStorage`，首次升级会从旧存储迁移到宿主文件。
两步路 `{$x}`/`{$y}`/`{$z}` 在唯一校验入口中归一化，含 `@2x`/`%402x` 的地址同时选择 512 px；支持双层注记叠加（`overlayUrl`，如天地图底图 + 注记同步更新 `tk`）与高德/腾讯等国内图源的 GCJ-02 动态像素纠偏。无底图是
低频显示模式，不占地图类别，由图层面板标题栏中、设置齿轮左侧的网格图标切换，`Q` / `E` 只循环四个
在线/定制类别。

工具箱、测距、叠加图导出和地图图层面板统一使用半透明工具表面，避免面板完全遮断底图上下文。测距的点新增、
分段、清空、撤回和重做使用内部快照历史；宿主只在测距激活时接管 `Ctrl+Z` / `Ctrl+Shift+Z`，
避免覆盖资源管理器的普通撤回。叠加图导出是工具箱内部页面，与测距、坐标和附件导出共享标题栏、返回键
和关闭逻辑。工具箱主菜单把四个高频工具排成 2×2 图标格，轨迹天气保留为下方完整功能条；标题栏的问号
进入共享返回栏的快捷键速查页，主菜单和航点控制不再重复键位徽标。图源列表只渲染当前地图类型的来源。
工具箱、图层面板和航点列表的顶部位置由地图布局统一写出的 `--floating-panel-top` 决定；任一窗口打开
时会先关闭另外两个，航点列表因互斥被关闭时不恢复自己的按钮焦点。工具箱自身的开合不重放历史焦点，
因为用户可能已经手动平移；摘要展开和窗口缩放等布局变化仍会让当前点位保持在安全地图区域内。
顶部图层入口由 `updateMenuButton` 更新类别文字和类别图标，具体图源名称只进入 tooltip 和无障碍名称；
图源切换只走这一入口。界面语言由工具箱标题栏的单个语言按钮切换：地球图标（`UI_ICONS.globe`）说明这是
语言开关，旁边的 `中` / `EN` 说明当前用哪种，点击翻转；`title` 只写目标语言的本名（中文界面是
`English`，英文界面是 `中文`），`aria-label` 保留完整句子「界面语言：X，点击切换到 Y」。刷新语言时
工具箱通过 `relabel()` 就地重绘，不重建面板。标题栏不再有“快速启动”说明文字，空间留给标题和三个控件。

两种图钉卡片共用一套外壳（`.photo-popup` / `.place-popup`）：224 px 固定宽度、`--radius-md` 圆角、
Leaflet 自带关闭按钮隐藏后由卡片自己画在右上角、同一个入场动画，宽度与语言无关，切换语言不会让同一个
图钉弹出不同尺寸的卡片。照片卡片由 `waypoint-content.js` 的 `photoPreview` 构建，卡片本体是
`.photo-frame`（4:3，照片铺满），信息压在 `.photo-scrim` 渐隐层上，关闭按钮是 `.photo-card-close`。
没有照片的图钉由同一文件的 `renderPointPopup` 构建 `.place-card`：`.place-head` 里是名称和“时间 · 海拔”，
字级与照片卡片的 `.photo-card-title` / `.photo-card-meta` 完全一致（只在颜色上区分为面板文字色），
描述用 `.place-text` 在卡内滚动；`.place-card-close` 与照片卡片共用同一组样式。卡片**不再显示经纬度**：
图钉已经标出位置，六位小数的经纬度是 224 px 卡片里最宽也最少被读的一行。针对部分户外客户端把经纬度、海拔和
时间硬写入 `<description>` 的导出文件，解析阶段通过 `waypoint-description.js` 在存在有效坐标字段时剥离这些
遥测模板（保留用户真实备注），并优先从 KML `ExtendedData` `Time` 或被剥离的时间字段回填缺失的航点时间戳。
卡片的类名用
`photo-card-*` / `place-card-*` 前缀，与全览查看器的 `photo-title`/`photo-meta` 区分开——两者同名会让
`querySelector` 命中和样式互相串台。“下一张”在 popup 打开时才解析 `photoStops`（它由 `buildNavigation`
在此后填充），避免绑定 marker 时读到空数组。选中航点与测距/坐标拾取共用 `viewer/snap-indicator.js`
的标准化双描边准星（航点为菱形 `snap-marker`，起终点为十字 `snap-track`），锚定在图钉尖端真实坐标
（`iconAnchor: [12, 28]`）并与图钉本体的暖金 `drop-shadow` 配合，不再使用模糊蓝光晕或地图单位描边圈。

竖幅照片卡片（299 px）常高于短窗口的安全区（178–292 px），因此 `map-focus.js` 的 `focusOffset`
在内容高于安全区时改为顶部对齐而不是居中；布局刷新走 `focusSelection`，只做最小移动的
`revealPoint` 会让卡片跨在摘要卡上。`map-view.js` 的 `popupRect()` 跳过 `.photo-popup` 和
`.place-popup`，不给它们写内联 `max-height`：照片卡片会截断底部，普通卡片的描述已有自己的滚动区域，
再套一层会出现双层滚动条。

轨迹摘要复制只在 `summary-view.js` 生成缺失字段安全省略的纯文本，再由宿主写入 Windows 剪贴板。
信息卡的两行六项由 `statRow` 的 `primary`（字号层级）和 `accent`（左侧蓝色竖线）两个独立标记控制：
`primary` 表示这一项比同排更重，`accent` 表示这一项是卡片最先回答的数值。两者分开，行内重要性和
全局优先级才不会互相绑架。
点位坐标复用天气的顶点有效性规则，起点/终点取轨迹或路线首末记录点；地图拾取与测距模式均在地图容器捕获阶段消费左键单击，避免起终点或航点标记弹窗拦截落点，并保持工具箱打开。吸附同时支持航点与轨迹点（同距离航点优先）并保留源点海拔供地图提示和结果卡显示；底部提示胶囊与编辑模式共享紧凑键帽风格。
剪贴板协议仍只发送经纬度，没有可靠海拔时使用显式空状态。附件图片清单在打开文件时按 URL 去重，
相对图片只向宿主发送经过验证的相对路径并直接复制，Data URI 仍由页面分块发送；HTTPS 外链交给宿主
下载，页面最多同时调度 3 张，宿主也以 3 个下载槽限流，并缓存同一域名的公共地址检查。所有结果都经过
原子写入、重名后缀和大小/数量限制。
DNS 校验只缓存成功结果，瞬时失败会从缓存移除。下载完成后再按文件头识别 JPEG、PNG、GIF、WebP、BMP
或 AVIF，不把响应的 `Content-Type` 作为唯一可信依据。Clash/Mihomo TUN 常见的公开域名假地址
`198.18.0.0/15` 仅在域名解析阶段放行，URL 直接写该地址仍按 SSRF 风险拒绝。

附件目录中的隐藏清单 `.trailviewer-photo-export.json` 绑定原轨迹路径、长度和修改时间。每次图片成功
发布后，宿主原子更新已完成项和文件大小。重新打开同一源文件时，页面先查询清单，已完成且大小匹配的项目
不会重新复制、上传或下载；文件删除或大小改变时该项会重新调度。清单损坏或源文件变化时直接忽略旧清单。

### 网页工作台与纯前端运行（`!hasQuickLookHost`）

桌面插件与官网网页工作台（`site/app/index.html` → `https://wtod.tech/app/`）共用同一套 `viewer/` 内核，通过 `scripts/sync-site-demo.cjs` 复用 `scripts/build-viewer.cjs` 打包压缩并加内容哈希同步至 `site/demo/viewer/`：

- `viewer/kmz-browser.js`：纯浏览器零依赖 ZIP/KMZ 解压器（支持 Store 与 `DecompressionStream('deflate-raw')`），校验路径穿越与解压炸弹上限，将内嵌栅格图片转为 `blob:` URL 还原航点相册。
- `viewer/web-bridge.js`：仅在 `!hasQuickLookHost` 时启用的安全 `postMessage` 桥接，支持同源父页面二进制传输（`mode=local`，含 `extraFiles` 多文件叠加对比与 `trailviewer:open-local` 换轨）及受限来源协议通信。
- 网页端降级与性能：无宿主时自动隐藏磁盘覆写、瓦片磁盘缓存、更新器等桌面专属项；编辑器保存直接触发浏览器文件下载；3D 模式支持中键及 `Shift`/`Ctrl`+左键旋转以避开浏览器右键手势，并在 2D 就绪后空闲/悬停预取 3D 引擎脚本。

## 宿主边界

`src/TrailViewerPanel.cs` 负责 WebView2、文件读取和快捷键路由；`OverlayTransfer.cs` 负责导出分块状态机；
`AttachmentExport.cs` 负责附件写入、外链下载和网络安全边界；
`ViewerPreferences.cs` 负责跨版本偏好文件；`CustomSourceStore.cs` 负责校验模板与 SSRF 边界，并使用当前 Windows 用户的 DPAPI 原子加密保存定制图源（`secrets/custom-sources.bin`，兼容迁移旧版明文 `custom-sources.json`）；
`KmzArchive.cs` 负责受限解包：保留 KML 的内部相对目录，
并把 KML 引用的本地图片按同一目录结构写入临时文件夹，让虚拟文件主机可以直接响应照片 URL。
`ViewerBridge.cs` 统一 Dispatcher 封送和字符串 WebMessage，
`NodeProber.cs` 在显式启用 TLS 1.2 / 1.3 后直接向白名单及已保存的图源发起无缓存探测；`TileCache.cs` 仅对已注册的内置与定制图源域名注册 WebView2 图片拦截（内置 64 MB 进程内内存 LRU 优先命中、通过 `CoreWebView2Deferral` 将磁盘缓存读写卸载至后台线程池、过期瓦片采用 Stale-While-Revalidate 立即返回旧图并后台刷新、对新鲜命中响应返回短效 `Cache-Control: private, max-age=60` 并在清空缓存时联动清理 WebView2 `DiskCache`，同时对天地图等缓存键自动剔除个人令牌参数），不干扰本地 KMZ 照片和外部航点图片加载。
`ViewerMessageRouter.cs` 统一分发 38 路页面消息，`TrailViewerPanel` 的 WebView 生命周期和各业务域消息处理位于
单独 partial 文件，主文件只保留加载、状态和清理编排。
宿主保留原始输入路径用于导出定位，KMZ 解包路径只供页面预览；创建 WebView 前统一校验文件体积上限：GPX / KML / FIT / TCX / GeoJSON 单文件上限 `64 MB`，`.kmz` 压缩包总上限 `1088 MB`（内含 `.kml` 文档上限 `64 MB`，内嵌图片上限 `1000 张 / 1 GB`）。
WebView2 共享环境在插件初始化时预热；每个面板仍拥有自己的文档、生命周期取消源和消息订阅。KMZ 解包、
附件复制、续传和落盘在后台执行，关闭只结束当前预览。
宿主在页面创建前注入当前预览的运行时配置（含 DPAPI 解密后的自定义图源列表），页面直接请求各图源瓦片端点；宿主不代理瓦片，也没有逐瓦片 WebMessage 往返。
Windows 剪贴板被其他进程短暂占用时，宿主对 `CLIPBRD_E_CANT_OPEN` 做短间隔有界重试，再向页面报告结果。
重试异步等待，不占用 WPF 界面线程。页面保证同一时刻只有一个写入在途；坐标工具还会把 150 ms 内的
连续拾取合并为最后一次剪贴板写入，避免快速点选挤占宿主消息队列。

前端到宿主的主要消息：

```text
ready    <summary>
error:<text>
settings <query-string>
custom-sources <json-array>
recap-peaks <json>
recap-peaks-load
measure-state <0|1>
playback-state <0|1>
recap-state <0|1>
editor-state <0|1>
editor-dirty <0|1>
title-meta <text>
text-input   <0|1>
text-composing <0|1>
tile-cache   stats|clear
probe-node   <id> <encoded-url> <timeout-ms>
trackbegin/trackchunk/trackdone
track-import-list / track-import-read
update-check / update-download / update-ignore / update-open
rename-tracks <json>
export   <id> <count> <name>
exportchunk <id> <index> <count> <base64>
exportdone / exportclipboarddone <id> <count>
clipboard <id> <encoded-text>
attachmentlocal <batch> <index> <name> <relative-path>
attachmentresume <batch> <index-list>
attachmentbegin <batch> <index> <id> <count> <name>
attachmentchunk <id> <index> <count> <base64>
attachmentdone  <batch> <index> <id> <count>
attachmentlink  <batch> <index> <name> <encoded-url>
```

页面协议版本位于 `Directory.Build.props`，与产品版本独立。

宿主向页面返回剪贴板、附件、续传、叠加图结果、瓦片缓存统计、节点探测、保存/导入/重命名、更新状态和快捷键通知时统一使用 `PostWebMessageAsString`
的制表符消息，生产路径不再把参数值拼入 `ExecuteScriptAsync` 源码；布尔值由页面按显式 `'1'` 解析。

`text-input` 与 `text-composing` 上报页面内文本字段的焦点与输入法组合态（两输入框直接切焦点时同步重置组合态并忽略前一个输入框迟到的结束事件），`playback-state`、`recap-state` 与 `editor-state` 分别上报回放、年度轨迹回顾和编辑器的激活状态。宿主的全局键盘钩子在操作系统层拦截 `W/Q/E/S/C/M/T/P/L/X/H/J/K/[/]`，
比 WebView 更早拿到按键，因此输入框里打字会被当成快捷键；钩子读到 `text-input` 为 1 时放行字母输入，组合态按空格时按当前焦点子窗口的输入语言动态分流（简体中文沿用数字键 `1` 防误关并首候选上屏，日文发送转换键，日文 `Shift+Space`、繁体中文、韩文与其他输入法安全转发空格兜底），并带有自注入标记防重入、异步注入前全条件校验、单次长按锁定、跨窗松手禁误投及丢抬起自愈；同时全局接管预览态的 `Esc`（组合态优先透传取消候选词，含未保存编辑态，其余按灯箱/弹窗/工具/回放逐层退出）与 `Enter`（透传输入框、触发聚焦控件或切换回放），模态文件弹窗打开及关闭瞬间单独收敛转发与吞咽状态，避免误关 QuickLook 窗口，
页面关闭预览时宿主也会复位，避免状态残留。

直连模式需要页面在请求需 Key 图源（如天地图、Mapy 等）瓦片时携带用户配置的凭据参数，因此密钥会存在于当前 WebView 的内存和对应瓦片请求 URL 中。
自定义图源在磁盘上统一由 Windows DPAPI 加密（`secrets/custom-sources.bin`）；瓦片缓存键会剔除天地图 `tk` 等个人参数，宿主不会把明文凭据写入 viewer 地址、LocalStorage、日志或安装包。

## 产品身份与迁移

当前产品英文标识是 `TrailViewer`（中文品牌名 **一瞥山**）。宿主数据、WebView profile、日志和 KMZ 临时目录都使用该名称；浏览器测试接口
是 `window.trailViewer`。`GpxViewer` 只保留在上游项目署名、历史归档和一次发布周期的兼容迁移逻辑中。

兼容迁移：

- `GpxViewer/viewer-settings.txt` → `TrailViewer/viewer-settings.txt`
- `GpxViewer_WebView2/` → `TrailViewer_WebView2/`
- LocalStorage `gpxviewer.*` → `trailviewer.*`
- `GPXVIEWER_USER_DATA` → `TRAILVIEWER_USER_DATA`

## 地图聚焦

`map-view.js` 测量信息卡、顶部工具、工具箱、速览、剖面、比例尺和版权行的实际矩形，得到可用地图区域。
`map-focus.js` 提供纯几何计算：舒适区、居中位移和最小避让。所有初始取景、图钉切换、弹窗和剖面光标共用
这套规则。

布局只在 `ResizeObserver`、窗口尺寸和面板状态变化时重新测量；地图平移和缩放不再触发整套 DOM 尺寸扫描。
布局更新分两阶段执行：先读取一次矩形快照并写入 CSS/布局类，下一帧再读取最终几何、计算安全区域和取景，
避免同帧 Read → Write → Read。
`track-layer.js` 按缩放级别缓存距离采样，普通平移只从缓存更新视口内标记。
摘要中的距离、高程和时间范围共用一次逐点扫描；默认缺口诊断按解析后的轨迹数组缓存，供摘要和地图图层
复用。分段长度在绘制图层时计算一次，后续缩放不再重新扫描全部点求总里程。

`route-model.js` 在文件打开时为每段轨迹和路线建立累计里程，摘要、地图、剖面、导航、每公里分析和导出
共享同一份几何结果。航点使用 `spatial.js` 的视口范围查询；只有当前屏幕采样需要的图钉会加入 Leaflet
图层，因此大量航点不再一次性创建全部 DOM，但导航列表仍保留完整数据。

两步路等工具导出的路网 KML 可通过 `segment_count`、`duration_seconds` 和 `distance_meters` 识别。路网
不生成统一行程时间、运动速度、每公里表或合并剖面；KML 解析跳过轨迹点时间对象，地图使用共享 Canvas
渲染器，并关闭逐点圆点、公里数字与路网级异常标记。路网只为当前视口内的路线创建 Leaflet 折线，
并按当前缩放级别简化绘制点；原始轨迹模型仍保留完整数据供测距、照片和导出使用。路线名称提示继续由
Leaflet Canvas 命中。拖动过程中按动画帧增量更新当前视口，避免跨区拖动结束后集中创建大量折线。
标注点图钉同样只更新可见集合的差异。标注点、照片、测距和叠加图导出保持可用。路网导出只使用路线总长
和轨迹段数，不绘制并无统一语义的起终点，也不生成用时、速度或海拔统计。

普通长轨迹的每公里分析按里程单调推进区间游标，时间边界使用二分定位；总复杂度由“公里数 × 区间数”
降为接近线性的单次区间遍历。路网模式不需要沿途排序，因此不创建重复的轨迹点导航索引。

测距的轨迹吸附 k-d tree 不在文件打开时创建，而是在首次吸附或开始测距时按需构建。航点吸附复用航点
控制器已有的视口空间索引，同一批标注点不会为测距再建第二份索引。

心率只使用源文件中的逐点读数：FIT `record.heart_rate`、常见 GPX TrackPointExtension 以及 KML `gx:SimpleArrayData` 心率数组。剖面控制器按缺失点
和轨迹分段拆成连续序列；开启开关后使用独立 bpm 纵轴绘制，不改变海拔数值与坡度颜色。全程平均值为所有
有效读数的算术平均值，用横虚线标出；每公里平均心率使用同一算术平均口径。

摘要和每公里分析共用 `MOVEMENT_RULES` 中的起步、停止和记录间隔阈值，并在每个记录段边界重置运动状态。
每公里统计在面板首次展开时才计算；收起状态只使用摘要中的总里程与时间可用性。

## 缓存与版本

- 产品版本来自 `Directory.Build.props`，遵循 Semantic Versioning。
- WebView2 虚拟主机名来自 `viewer/` 内容哈希和页面协议版本。
- 共享 WebView2 环境降低连续预览的冷启动成本，页面与文件映射仍按每个预览重新建立。
- C# 或文档变化不会无意义地刷新前端缓存；前端内容变化会自动获得新缓存身份。
- 偏好文件使用独立 schema 版本，避免被 WebView origin 生命周期绑定。

## 网页工作台、PWA 与移动端外壳

`viewer/` 核心引擎同时服务于桌面端 QuickLook 与线上官网/网页工作台（`site/app/`，由 `scripts/sync-site-demo.cjs` 构建同步至 `site/demo/viewer/` 并附加内容哈希查询串防缓存）。当运行在浏览器环境（`!hasQuickLookHost`）时：

- **同源载荷直传与 PWA 离线缓存**：`site/app/index.html` 通过同源 iframe 以结构化克隆直传二进制轨迹字节，配合 Service Worker 缓存核心静态资源，支持离线安装、IndexedDB 最近本地轨迹记录与编辑器草稿自动恢复。
- **桌面端能力优雅降级**：自动隐藏依赖 Windows 宿主的原位覆盖保存、本机磁盘瓦片缓存与桌面自动更新入口，导出统一走浏览器下载、Web Share API 或 Android 原生存储桥接。
- **移动端独立外壳（Mobile Shell）**：窄屏触控设备启用隔离的竖屏底部抽屉与横屏侧边抽屉布局，集成实时 GPS 定位/跟随/指南针、屏幕常亮（Wake Lock）、触控剖面擦洗与系统返回键逐层关闭。
- **外部宿主桥接**：
  - **两步路浏览器扩展**：通过版本化 `postMessage` 桥接协议（`v1`）支持新标签全屏（`mode=ext`）与原地嵌入（`mode=embed`）。
  - **Android 原生外壳（`trail-viewer-android`）**：通过 `window.TrailNative` 与全局钩子（`__tvSetNativeInsets` / `__tvOpenNativeFiles` / `__tvHandleNativeBack`）完成全面屏安全区首帧握手、状态栏明暗同步、系统文件直开与 MediaStore 保存/分享。
