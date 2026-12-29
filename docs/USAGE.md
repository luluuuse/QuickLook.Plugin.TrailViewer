# 使用说明 / Usage

[中文](#中文) | [English](#english)

本文承接 [README](../README.md)，按功能场景说明 **一瞥山（TrailViewer）** 的底图、浏览分析、航点照片、轨迹编辑及工具箱详细用法。

## 中文

### 1. 打开文件与兼容边界

- 在资源管理器中选中 `.gpx`、`.kml`、`.kmz`、`.fit`、`.tcx` 或 `.geojson` 文件，按 <kbd>Space</kbd> 即可预览。
- **网页工作台（免安装）**：访问 [https://1.wtod.fun/app/](https://1.wtod.fun/app/) 可直接在浏览器中拖放或选择本地 6 种格式轨迹（含纯前端 KMZ 解压与内嵌照片还原，100% 本地解析、零上传）；一次拖入多条文件自动以主轨迹叠加对比，全屏状态下可随时点左上角文件图标或再次拖入切换轨迹。
- **格式范围**：支持 GPX 1.0/1.1、KML 2.2（含 `gx:Track`、`MultiGeometry`、`LinearRing` 多边形及 `gx:SimpleArrayData` 心率）、压缩 `.kmz`、FIT 活动/路线，以及按需懒加载的 TCX 与 GeoJSON。
- **FIT 简要模式**：读取 GPS、时间、海拔、心率、运动类型、会话用时与 `course_point` 路线点；步频、功率、温度、训练步骤等设备指标暂不展示。
- **体积与渲染上限**：GPX / KML / FIT / TCX / GeoJSON 单文件上限 `64 MB`；`.kmz` 总上限 `1088 MB`（内含 `.kml` 文档上限 `64 MB`，照片上限 `1000 张 / 1 GB`）。超限时直接提示错误，长轨迹按视口抽样航点以保持拖动流畅。

### 2. 底图、叠加层与定制图源

#### 内置底图与透明叠加层

- **四大底图分类**：顶部图层入口按 **路网 / 地形 / 卫星 / 定制** 分组，按 <kbd>Q</kbd> / <kbd>E</kbd> 循环切换分类，切回某分类时自动恢复上次所选图源：
  - **路网**：OpenStreetMap
  - **地形**：CyclOSM、OpenHikingMap、OpenTopoMap
  - **卫星**：Esri World Imagery、Esri Clarity、Sentinel-2 Cloudless
- **户外专题叠加层**：图层面板底部可自由开关 3 套透明叠加层（**徒步路网**、**骑行路网**、**滑雪雪道**），默认以 55% 透明度与轻度降饱和柔和退底以突出主轨迹；开启后点击同槽右侧百分比按钮可原地滑出透明度滑块（20%–100%，自动记忆）或直接滚轮微调，可叠加于任意底图并共用本地瓦片缓存。
- **无底图网格模式**：点击图层标题栏中的网格图标或按 <kbd>X</kbd> 一键开关，仅在本地网格上显示轨迹与测距，不请求在线瓦片；再次点击、再按 <kbd>X</kbd> 或切换底图分类即恢复原底图。
- **3D 立体地形模式**：点击右上角 **3D** 按钮或按 <kbd>3</kbd> 按需开启（首次点击才加载本地 3D 引擎，退出立即释放显存），样式就绪即先行显示并复用当前底图与叠加层贴合全球高程山体（高程瓦片共用本地缓存，保持真实 `1×` 高程比例），无底图模式下自动叠加自然海拔分层设色与四向山体阴影；左上角环标指北针实时显示方位角并支持单击回正，左键平移、右键旋转/俯仰（松手带惯性阻尼；浏览器内被右键手势拦截时可用**中键拖动**或 `Shift`/`Ctrl`+左键拖动旋转）、滚轮缩放，并与底部海拔剖面悬停游标联动；2D/3D 图源署名统一位于右下角并在 4 秒后自动收起为 `i` 图标（悬停展开、移开即收、点击可钉住）；进入编辑、测距或点位坐标时自动切回 2D 并同步视野。
- **面板互斥**：工具箱、图层面板与航点列表互斥，打开其一会自动关闭另外两个。

#### 地图设置

点击图层面板右上角齿轮进入 **地图设置**：

- **本地瓦片缓存**：默认开启，支持配置容量上限（`256 MB / 512 MB / 2 GB / 不限`）与保留时长（`7 天 / 30 天 / 90 天 / 永久`），可查看已用容量与瓦片数并二次确认清空（清空立即生效）；近期瓦片优先快速复用，过期瓦片先立即展示再后台静默刷新，断网或刷新超时时自动回退展示已缓存旧瓦片。
- **图源节点与测速**：支持为 OpenStreetMap（官方主站 / HOT / 德国镜像）、OpenTopoMap（OpenMaps 镜像 / 官方主站）和 Esri 系列（Server / Services）切换节点，并在「其他图源」中统一探测其余内置与自定义图源的连通性与延迟（区域图源自动使用本土坐标测速）。

#### 图源管理与自定义图源

- 最多保存 **20 个** HTTPS 自定义图源，全部使用当前 Windows 用户凭据加密保存于本机应用数据目录（覆盖升级不丢失）。在 **地图设置 → 图源管理** 中可统一管理内置与自定义图源：按 **全部 / 路网 / 地形 / 卫星 / 定制** 筛选、自由移动分类与调整顺序、一键测速刷新、直接删除并提供 5 秒撤销轻提示（已隐藏的内置图源可随时从「添加图源 → 内置」恢复）。
- **33 套一键预设与三标签添加**：添加表单按 **区域预设 / 专业 Key / 手动配置** 组织：内置 24 套免 Key 区域/全球预设（支持搜索、同行 **自动归类** 开关与按 **全部 / 内置 / 东亚 / 欧洲 / 北美 / 澳新 / 全球** 单行筛选一键连续添加，涵盖高德路网/卫星 GCJ-02、台湾鲁地图、香港地政总署、GSI Japan、Swisstopo、IGN France/Spain、Kartverket、Basemap.at、Freemap、PDOK、BKG、USGS、NRCan、NSW、Carto 与 Google 系列）及 9 套专业户外预设（天地图路网/卫星双层联动、Tracestrack、Thunderforest、Stadia Stamen / Outdoors 512 px、MapTiler、Mapy.com Outdoor、LINZ Topo50，填入个人 API Key 即可一键添加）。
- **配置字段**：
  - **瓦片地址**：仅接受 HTTPS，须包含 `{z}`、`{x}`、`{y}`（可选 `{s}`）；直接粘贴两步路 `{$x}`、`{$y}`、`{$z}` 会自动转换。
  - **瓦片大小**：`256` 或 `512`（地址含 `@2x` / `%402x` 自动选 512）。
  - **缩放级别与高级选项**：默认 `1–19`；使用 `{s}` 时填写子域（如 `abc`），TMS 坐标服务勾选“翻转 Y”，可填写纯文本署名。
- 加载状态显示为 **加载中 / 已加载 / 部分可用 / 不可用**；不可用时仅提示排查地址或服务限制，不会静默切回其他底图。

### 3. 轨迹浏览、剖面与分段

#### 轨迹摘要与热力着彩

- **摘要复制**：点击左上角轨迹摘要标题栏的复制图标，生成适用于聊天或攻略的纯文本摘要（含名称、里程、日期、用时、运动均速、爬升/下降、顶点海拔与点数，缺失字段自动省略）。
- **多维热力着彩**：点击工具箱左侧的轨迹图标或按 <kbd>L</kbd>，循环切换 **单色 / 海拔 / 配速 / 心率**（缺失对应字段时自动跳过）；配速着彩自动过滤超时停顿并采用 `P5–P95` 稳健分位数色阶（叠加中位数双峰封顶），偶发 GPS 飞点或长段坐车不会压扁正常徒步色阶。
- **窄窗联动精简**：窗口宽度 `≤ 720 px` 或高度 `≤ 520 px` 时，轨迹摘要、每公里入口与缩放/定位/3D 指南针控件自动收拢为紧凑左列栈。

#### 海拔剖面与 ClimbPro

- **坡度与游标**：单行紧凑标题栏展示陡坡里程、最陡坡度与垂直夸大倍率（悬停显示完整说明）；曲线按坡度着色并标注最高/最低点，底部带 25% / 50% / 75% 里程刻度；悬停查看海拔、里程、时间与当前日照阶段，全览路线时不拖动地图，放大看细节时在安全区正中 55% 舒适区内保持静止、滑出舒适区后单次连续平滑回中（停留约 120 ms 或横向扫动触发，避免划向任务栏误触跳动），点击可立即定位并固定游标。
- **昼夜日照色带**：带时间戳的轨迹在剖面底轴无缝集成昼夜/黎明/黄昏色带（零额外高度），夜间区域叠加渐变夜空底色与日出日落微光圆点；算法直接基于 UTC 与经纬度计算太阳高度角，不受电脑本地时区影响，悬停显示所处时段及距天黑/天亮倒计时。
- **重装多日行程识别（`D1 / D2 / ...`）**：含过夜扎营停顿的带时间戳长线，或含营地航点的无时间规划路书（`>= 12 km`），自动拆分并在剖面顶部悬浮紧凑 `Dx` 胶囊与虚线分日标线（单日带时间戳轨迹路过沿途客栈不会误拆）；悬停 `Dx` 查看日期、里程、爬升/下降、运动耗时与营地名，点击纯净高亮 2D/3D 地图与剖面，再次点击取消。
- **异常清洗与断点隔离**：段内短距孤立毛刺及首尾气压计冷启动归零毛刺自动修复；跨段高差或段内垂直阶跃断点在剖面图上断开留白并以细虚线连接（断点后子段保持独立全宽分辨率），不计入累计爬升、最陡坡度与 ClimbPro 主坡段，悬停摘要卡“爬升/下降”可查看按方向剔除的断点数与高度。
- **区间刷选分析**：在剖面绘图区水平拖拽框选任意区间，实时统计里程、爬升/下降、平均坡度、用时、有效运动均速与平均心率，并同步高亮地图轨迹（点击关闭按钮或画布空白处清除）。
- **ClimbPro 主坡段**：自动识别主要爬坡段并在标题栏展示横滑列表，点击任一坡段同步聚焦地图与剖面。
- **2D / 3D 轨迹动态回放**：点击剖面顶栏 **▶ 回放 ⌄** 展开内嵌单行回放抽屉，支持达芬奇同款 <kbd>H</kbd>（倒放/加速）、<kbd>J</kbd>（暂停/恢复）、<kbd>K</kbd>（正放/加速）穿梭节奏与 <kbd>[</kbd>/<kbd>]</kbd> 调速（`0.5×`–`8×`），可随时拖动细轨或剖面定位、开启循环与镜头跟随；3D 模式下默认开启**弹性跟随**（一次性锁定最优放大倍率，单击地图不打断跟随，手动拖拽/右键旋转临时观景后停顿约 1.8 秒自动平滑归位，滚轮缩放不打断并记住倍率）；右侧六宫格可切换 **导航光束、徒步者、越野跑、骑行者、星际小飞碟、越野车** 6 款微缩 3D 活态图标（3D 下以原生 WebGL 图层贴合地形高程，具备坡度倾角与过弯压弯微动画）；再次点击顶栏 **▶ 回放 ⌄** 按钮即可停止并收起。
- **心率叠加与一键折叠**：含逐点心率时可点击 **心率** 开关叠加独立纵轴曲线与全程平均心率虚线（缺失点断开不插值）；点击折叠按钮或按 <kbd>P</kbd> 可收起/展开剖面。

#### 每公里分段

- 带时间戳的轨迹在摘要下方提供独立的 **每公里** 折叠表（默认收起），点击展开查看各公里耗时、运动速度与表底总计；点击 **详细** 可展开累计时间、爬升/下降、平均心率与垂直速度。单圈运动速度与总览运动均速统一按“有效运动里程 ÷ 有效运动时间”计算，对 5–20 分钟正常徒步抽稀点段自动保留为有效运动，同时接入高程毛刺去噪与断点过滤。
- **排序与抗极值比例条**：点击任意列头循环切换降序 / 升序 / 默认顺序；数值单元格内嵌比例条，运动速度、垂直速度与单公里时间自动识别坐车/长休等异常极值（即使长段坐车超过 25% 也能基于中位数准确以满格斜纹与侧边竖条标识），保持正常徒步段对比清晰。
- **地图与剖面联动**：点击或 `Tab` 选中某一公里，地图与海拔剖面图同步青色高亮该区间；再次点击或收起表格清除高亮。

#### 多段轨迹切换

- 当文件包含 2 条及以上独立轨迹（非路网）时，左侧自动显示 **轨迹** 折叠入口；点击任一条轨迹可单独查看其视野、所属航点、摘要统计、海拔剖面、每公里分段与导出内容，其余轨迹自动降透明度作为参考线，再次点击或选择 **全部轨迹** 恢复总览。

#### 路网轨迹

- 自动识别由多条独立路线合并而成的路网 KML，完整渲染路线与航点，跳过全局用时、均速、每公里分段和合并海拔剖面。航点、照片、测距与叠加图导出（仅显示总长与段数）仍可正常使用。

### 4. 航点与照片相册

- **沿线导航与定位**：按 <kbd>←</kbd> <kbd>→</kbd> 或 <kbd>A</kbd> <kbd>D</kbd> 按累计里程顺序切换航点（重合的起终点与航点共享节点），地图自动平滑避让并居中；点击 GPS 异常或数据缺口标签可直接放大查看。
- **航点速览列表**：点击顶部 **列表** 打开航点速览，支持 **带图片** 及危险/水源/营地/补给/下撤等本地筛选、合并近点与人工修正。
- **照片卡片与全览灯箱**：
  - 带照片的航点弹出竖幅 4:3 照片卡片，点击照片进入全览灯箱，右下角箭头直接跳至下一处带照片的航点。
  - 全览灯箱采用深色模糊背板隔离底图，多张照片时底部居中提供可点击缩略图导览条；右上角显示相对原图像素的真实缩放比例，支持滚轮最高 `800%` 缩放、拖拽平移、点击百分比复原、**在浏览器中打开原图**，并在看图时自动后台预载下一张。
- **普通航点卡片**：长描述在卡片内滚动；打开时自动过滤部分 App 写入描述中的重复经纬度/海拔/时间遥测模板（保留用户手写备注），并回填缺失时间到顶栏。

### 5. 无损轨迹编辑与多格式导出

点击工具箱顶部 **编辑轨迹** 进入离线无损编辑工作区：

- **顶部控制条**：显示文件名、修改标记、里程增减徽标、撤销/重做（<kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd>）、一键复原、图层与航点快捷开关及 **保存**（<kbd>Ctrl</kbd>+<kbd>S</kbd>）。
- **六大工具模块**：
  - **剪辑拼接**：剖面双柄区间裁剪（起终点优先吸附，多段轨迹同步内置分段定位、删段与合并）、地图或剖面点击拆分删段、多段一键合并、导入本地或同目录 GPX / KML 拼接。
  - **清洗优化**：异常漂移点逐条勾选定位与清洗、高程处理（AWS Terrarium DEM 一键补全海拔支持「仅补缺失 / 全部覆盖」双模式与撤销，以及轻度/标准/强力三档海拔平滑实时预览爬升变化）、容差抽稀（自动保护显著山顶/垭口高程极值点）。
  - **路线方向**：反转方向、往返倍增、闭合环线、环线点击重设起点。
  - **绘制修点**：手绘补线（自动识别区段替换/闭合/续画/追加）、放大至 15 级以上顶点精修（拖拽/中点插点/右键删除）、框选擦除（实时统计待删点数与航点数）。
  - **时间轴**：整体时间平移、按坡度（先平滑高程并按 Naismith / Langmuir 与陡上坡修正规则）或匀速生成虚拟时间轴。
  - **航点管理**：固定顶部表单与独立滚动列表，点击轨迹吸附落点或 `Alt+点击` 自由落点，支持沿轨重排、20 米内去重及按里程间隔批量生成里程/最高点航点。
- **保存与多格式导出**：支持导出 **GPX / KML / KMZ / GeoJSON / TCX / CSV** 六种格式；导出 KML / KMZ 自动保留时间与心率，KMZ 可选下载并离线打包外链照片；GPX / KML / KMZ 支持同格式覆盖原文件并在首次覆盖前自动留存 `.bak` 备份（跨格式禁止覆盖以防损坏原文件）。

### 6. 工具箱实用工具

按工具箱内顺序排列：

#### 距离测量

- 按 <kbd>M</kbd> 开始或结束测距；左键在地图上打点（直点起点、终点或航点时同样直接落点而不弹出标记卡片），右键拖动地图、滚轮缩放，也可点击 **在地图中心打点**。
- 靠近航点、已有测距点或轨迹点（14 px 内）时自动吸附并显示对应准星，优先级为 `航点 > 测距点 > 轨迹点`。
- 支持 **结束本段** 开启新分段、**撤销打点** / <kbd>Ctrl</kbd>+<kbd>Z</kbd> 与 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> 重做、**清空**；点击顶部 **返回** 自动结束打点并保留当前测距线在地图上。测距仅保存在内存中，不修改源文件。

#### 点位坐标

- 打开即进入连续地图拾取（左键拖动与滚轮缩放不变，底部常驻轻提示胶囊），顶部支持 `WGS-84 / GCJ-02` 坐标系切换（宿主持久化，境外自动不偏移），面板固定提供 **起点 / 顶点 / 终点 / 轨迹中心** 一键复制。
- 所有结果按 6 位小数 `纬度, 经度` 复制；拾取靠近航点或轨迹点均会自动吸附（同距离航点优先），缺少海拔的点位自动异步查询 AWS Terrarium DEM 并就地刷新 `(DEM)` 海拔备注（不写入剪贴板）。结果下方提供直达 **高德地图**、**Google 地图** 与当前所选气象/山景平台的快捷按钮。

#### 叠入参考轨迹与年度轨迹总结

- 在工具箱快捷网格中点击 **叠入参考轨迹**，可多选叠入全 6 种格式的参考轨迹进行只读对比；2D 与 3D 视图同步以多色半透明虚线渲染参考路线，顶部极简悬浮对比条实时展示里程差与爬升差，支持展开逐条移除或一键全清（进入轨迹编辑时自动卸载）。
- **个人年度轨迹回顾**：当叠入 **2 条及以上** 参考轨迹（共 ≥ 3 条）时，顶部对比条自动出现 **✦ 年度报告** 按钮（每年 12 月 1 日 – 次年 1 月 31 日顶栏另提供限时入口 **`✦ YYYY`**，并支持 `Ctrl+K` 与选轨弹窗打开；模块与样式 100% 懒加载，不影响常规打开速度），全屏打开并暂停背景地图渲染，生成 8 张 9:16（`1080×1920`）年度山野总结套图：
  - **套图内容**：包含 **年度封面**（全轨迹自适应图鉴，统一 4 档里程色阶、支持「山名 / 日期 / 隐藏」三档标签切换与按 5 维综合权重排序的「走过的路线」）、**轨迹版图**（离线高精拓扑 34 省界中国地图，支持自动聚焦足迹区、分级设色、智能避让经纬刻度与角标定位小地图；含境外路线时自动切至离线 176 国高精度世界版图，支持按国家点亮、智能聚焦视口、跨国远征弧线与全球定位小窗）、**海拔爬升**（TOP 8 海拔区间图）、**四季节律**（双指标 12 月柱图 + 52 周热力图，完整点亮跨日与多日连穿天数，区分频次与里程峰值）、**巅峰一役**（复用 AWS Terrarium 30m DEM 的真实山体阴影与等高线底图、坡度热力路线、ITRA 当量与 120m 滚动窗 98 分位最大坡度，离线自动回退测绘网格）、**昼夜时段**（对齐 4 档里程色阶、支持 45 环自适应排道、四季天文日出日落扇区与程序化地形等高线底纹的 24H 轨迹星盘）、**心率记录**（含心率时自动解锁，展示点阵峰值心率、5 档强度区间、高负荷路线心率/海拔叠加剖面与上下坡心率对比）与 **终章 · 徒步画像**（360° 极坐标真比例山脊年轮、动态四季内弧与五维雷达画像）。
  - **隐私模式**：点击顶栏眼睛图标（窄窗收于显示菜单内）可一键隐藏版图地名、经纬网格与坐标，将各海报日期简化为月份，并将四季节律页的 52 周热力图切换为周一至周日出行偏好曲线（附周末占比与平均间隔），同时在里程结构中以 2×2 居中卡片展示日均里程、日均爬升、日均用时与 20km+ 长线。
  - **数据清洗与多日行程**：内置全链路轨迹清洗引擎（异常坐标与 5 点抗毛刺高程中值滤波、静止漂移过滤、平滑窗口与盘山夹心车程桥接截断及截断时段悬浮提示、跨文件时空去重、非徒步与极短测试轨迹隔离），发现异常时顶部自动浮现「数据清洗」抽屉支持逐条一键恢复或还原车程；自动区分单文件跨多天与相邻多日分段重装，准确拆分「最长多日穿越（含天数）」与「单日极限」；单击预览海报或点「放大查看」可展开 `1080×1920` 原图灯箱，支持滚轮缩放、左键拖拽平移、双击切换 1:1 原图及左右翻页。
  - **路线识别、可视化命名台与批量重命名**：默认离线优先采用用户有效文件名（自动清理方向与通用分类前缀并过滤纯地名/行政区划名），辅以简介、500+ 离线山峰库（7 点多点探测）与本地个人路线指纹学习，可选开启「路标互助」接入脱敏云端共识匹配；打开「编辑山名」可对照迷你轨迹缩略图微调、一键复制 AI 待识清单与粘贴代码块批量回填，并支持按 3 套模板批量规范重命名源文件（带跳过提示、不覆盖同名与一键撤销），结果持久化写入宿主目录 `recap-peaks.json`；支持切换 **暗夜 / 雪线 / 蓝调 / 液态** 四套主题、按年份筛选及单张/全套 PNG 导出。

#### 叠加图导出

- 导出透明背景 **PNG / SVG** 叠加图到源轨迹同级目录，支持 **方版（1536×1536）**、**竖版（1080×1920）** 和 **横版（2048×1536）**，提供实时低分辨率预览。
- 可选黑/白/瑞士三套墨色、底衬、**仅轨迹**（隐藏文字与统计，文件名追加 `-bare`）与 **海拔轮廓**（底部绘制海拔剪影，文件名追加 `-ele`）；不同组合自动生成独立文件名，不互相覆盖。

#### 附件图片导出

- 统计当前文件中的内置图片、Data URI 与 HTTPS 外链，提供 **导出全部图片** 与 **导出内置图片**（不访问外网）两个入口，输出到源轨迹同级 `<文件名>-photos` 目录。
- 外链最多 3 路并发下载，仅接受公开 HTTPS 图片并校验图片文件头；目录内隐藏清单支持断点续传（源文件修改后自动失效）。单图上限 `30 MB`，整批上限 `1000 张 / 1 GB`，重名自动追加 `-2`、`-3`。

#### 气象与山景

- 支持在 **天气** 与 **山景** 两类视图间切换（各分类自动本地记住上次所选平台，点位坐标页底部快捷按钮同步生效），在系统默认浏览器中打开所选 **起点 / 顶点 / 终点**；点击卡片左侧图标可展开零网络计算的轨迹起点当地日出、日落与民用暮光天黑时间（含极昼/极夜兜底）；无坐标或无有效高差（< 1 米）时自动禁用对应选项：
  - **天气**：**[Windy](https://www.windy.com/)**（14 级云层与逐小时点位预报）、**[Ventusky](https://www.ventusky.com/)**（直达点位实时与 14 天预报卡片）、**[Zoom Earth](https://zoom.earth/)**（9 级近实时卫星云图与逐小时卡片）。
  - **山景**：**[PeakFinder](https://www.peakfinder.com/)**（360° 真实山脊线认山与日出日落轨迹，有海拔时自动带入高度）、**[ShadeMap](https://shademap.app/)**（13 级真实地形山谷阴影与日照时长）。

### 7. 语言、快捷键、更新与隐私

- **界面主题**：点击工具箱底栏「外观主题」入口可在 **经典深灰**（默认）、**液态玻璃**、**极昼冰白**、**林海松绿**、**冷岩墨**、**荒漠琥珀** 与 **瑞士纸境** 共 7 套主题间实时预览切换并持久保存；其中 **液态玻璃** 支持随卫星/路网/地形底图明暗自动反转深透与亮透晶璃、在「外观主题」页独立调节浅/深底图玻璃浓度（`0%–150%`）、为静态卡片叠加厚玻璃边缘折射（拖图时自动暂停保流畅），并在无底图/降低透明度/高对比度模式下自动回退为实底卡片，同时联动 QuickLook 顶部标题栏深/浅明暗。
- **公制 / 英制单位切换**：点击工具箱标题栏语言按钮左侧的单位切换（`km/m` ↔ `mi/ft`）就地重绘摘要、海拔剖面、航点、测距、对比条、2D/3D 比例尺与叠加图导出，切至英制时分段同步按每英里（`1.609 km`）重算并持久记忆。
- **QuickLook 顶栏快捷能力**：窗口标题栏自动追加当前路线里程与累计爬升（`▲`），编辑未保存时显示 `* ` 标记；点击标题栏右侧 `···` 可直接触发 **复制轨迹摘要**、**导出透明叠加图** 与 **导出轨迹附件**。
- **界面语言**：点击工具箱标题栏的地球按钮（`中` / `EN`）就地切换中英文，不重载预览并自动记住选择（未手动选择时跟随系统语言）。
- **快捷键速查**：点击工具箱标题栏右侧 **?** 查看两列快捷键表（`W / S / A D / Q E / C / M / T / P / L / X / H J K / [ ]`），文本框获焦时自动暂停全局快捷键。
- **全局指令面板**：按 <kbd>Ctrl</kbd>+<kbd>K</kbd> 唤起居中面板，模糊搜索底图、叠加层、主题、航点与常用操作（编辑态改为列出编辑工具）；预览未获焦时同样可唤起。
- **撤销优于确认**：删除定制图源、移除或清空参考轨迹、清空测距、编辑器删除分段/航点均直接执行，底部轻提示带 5 秒 **撤销** 按钮（悬停暂停倒计时）。
- **编辑器工具快捷键**：编辑态按 <kbd>1</kbd>–<kbd>6</kbd> 切换左侧六大工具、<kbd>[</kbd> 折叠/展开抽屉；保存按钮直显目标格式（如 `保存 KML` / `覆盖 GPX`）。
- **上下文直达**：轨迹落在日本、台湾、香港、瑞士、法国、美国等区域时轻提示推荐对应免 Key 区域底图（可忽略并记住）；摘要卡检测到漂移点、缺失海拔或缺失时间戳时提供「一键清洗 / DEM 补全海拔 / 生成时间轴」直达编辑抽屉。
- **底图失败兜底**：在线底图连续加载失败时轻提示一键切换 **无底图模式** 或 **切换底图**；文件解析失败页提供 **复制诊断详情** 与支持格式说明。
- **内置检查更新**：工具箱底部显示当前版本与 **检查更新** 入口，后台每 24 小时最多静默竞速检测一次 **GitHub Releases + GitCode 国内镜像**（自动回退）。发现正式新版时，顶部显示柔和青蓝微光提示点、底部显示翠绿胶囊（`↑ vX.Y.Z`）；支持查看双语日志、忽略此版本，以及一键下载安装包（核对 **SHA256 哈希** 与插件清单完整性）并调起 QuickLook 原生安装。
- **隐私边界**：轨迹文件只在本地读取，从不上传服务器。在线底图仅向所选瓦片服务请求地图，气象与山景入口仅把选定点坐标（及 PeakFinder 可选海拔）随外链发送给当前所选平台（Windy / Ventusky / Zoom Earth / PeakFinder / ShadeMap），检查更新仅从 GitHub / GitCode 拉取版本信息与安装包。

---

## English

### 1. Opening files & limits

- Select a `.gpx`, `.kml`, `.kmz`, `.fit`, `.tcx` or `.geojson` file in Explorer and press <kbd>Space</kbd> to preview.
- **Web App (no install):** open [https://1.wtod.fun/app/](https://1.wtod.fun/app/) to drop or pick local files across all 6 formats directly in your browser (including pure-browser KMZ photo extraction, 100% local with zero uploads); dropping multiple files overlays them automatically, and you can switch tracks anytime via the top-left folder button or by dropping new files.
- **Supported formats:** GPX 1.0/1.1, KML 2.2 (including `gx:Track`, `MultiGeometry`, closed `LinearRing` polygons and `gx:SimpleArrayData` heart-rate arrays), zipped `.kmz` archives, FIT activities/courses, plus lazy-loaded TCX and GeoJSON.
- **FIT brief mode:** reads GPS records, timestamps, elevation, heart rate, activity types, session totals and `course_point` markers; laps, cadence, power, temperature and workout steps are not shown.
- **Size & rendering limits:** single GPX, KML, FIT, TCX and GeoJSON files are limited to `64 MB`; `.kmz` archives allow up to `1088 MB` total (`64 MB` inner `.kml`, `1000 images / 1 GB` embedded media). Oversized files report an error before WebView starts, and long tracks sample waypoints by viewport to stay responsive.

### 2. Basemaps, overlays & custom sources

#### Built-in basemaps & outdoor overlays

- **Four basemap categories:** the top layer menu groups sources into **Road**, **Terrain**, **Satellite** and **Custom** (<kbd>Q</kbd> / <kbd>E</kbd> cycles categories and restores each category's last selected provider):
  - **Road:** OpenStreetMap
  - **Terrain:** CyclOSM, OpenHikingMap, OpenTopoMap
  - **Satellite:** Esri World Imagery, Esri Clarity, Sentinel-2 Cloudless
- **Transparent outdoor overlays:** toggle 3 overlays at the bottom of the layer panel (**Waymarked Hiking**, **Waymarked Cycling**, **OpenSnowMap Pistes**) over any basemap, backed by the local tile cache. Overlays default to a softened 55% opacity with subtle desaturation so the main track stands out; click the inline percentage button to swap in the opacity slider (20%–100%, saved) or scroll the wheel on it directly.
- **No-map Grid mode:** click the grid icon in the layer header or press <kbd>X</kbd> to toggle local coordinate-grid mode without fetching online tiles; click again, press <kbd>X</kbd>, or switch categories to restore the previous basemap.
- **3D terrain preview:** click the **3D** button in the top-right controls or press <kbd>3</kbd> to launch on-demand 3D terrain (loaded lazily on first click and destroyed on exit to free GPU memory), displaying immediately once the map style is ready and draping the active basemap and overlays over global DEM tiles (cached locally, true `1×` elevation scale), with elevation color-relief and 4-direction hillshade in no-map mode; use the top-left ring compass to read heading or click to reset north, with left-drag pan, right-drag orbit/tilt with damped inertia (or **middle-drag** / `Shift`/`Ctrl`+left-drag in browsers with right-click gestures), wheel zoom, and live elevation-profile hover sync; unified bottom-right 2D/3D map attribution auto-collapses to a compact `i` badge after 4 s (hover to expand, instant collapse on leave, click to pin); entering edit, measure or coordinates automatically exits 3D and preserves the viewport.
- **Mutual exclusion:** the Toolbox, Layer panel and Waypoint list are mutually exclusive—opening one closes the others.

#### Map settings

Click the gear icon in the layer panel header to open **Map settings**:

- **Local tile cache:** enabled by default with configurable size caps (`256 MB / 512 MB / 2 GB / Unlimited`) and retention (`7 d / 30 d / 90 d / Forever`), live usage stats, instant two-step clear, fast reuse of recently viewed tiles, and immediate stale-tile display with background refresh (falling back cleanly when offline or timed out).
- **Node switcher & probing:** switch nodes for OpenStreetMap (Official CDN / HOT / DE), OpenTopoMap (OpenMaps mirror / Official) and Esri (Server / Services), and probe reachability/latency for all remaining built-in and custom sources (regional presets automatically probe local tile coordinates).

#### Source management & custom sources

- Stores up to **20** HTTPS custom raster sources encrypted locally with the current Windows user's credentials (preserved across upgrades). Manage built-in and custom sources together in **Map settings → Sources**: filter by **All / Road / Terrain / Satellite / Custom**, reassign categories, reorder entries, trigger one-click connectivity refresh, and delete immediately with a 5-second **Undo** toast (hidden built-ins can be restored anytime from **Add map source → Built-in**).
- **33 presets in a 3-tab add flow:** organized into **Presets / API Key / Manual**—24 free regional/global presets with search, an inline **Auto-sort** pill, and single-row region filters (**All / Built-in / E. Asia / Europe / N. America / ANZ / Global**) supporting consecutive one-click additions (Amap Road / Satellite GCJ-02, Taiwan RudyMap, Hong Kong LandsD, GSI Japan, Swisstopo, IGN France/Spain, Kartverket, Basemap.at, Freemap, PDOK, BKG, USGS, NRCan, NSW, Carto, and Google) plus 9 pro API-key presets (dual-layer Tianditu Road / Satellite, Tracestrack, Thunderforest, Stadia Stamen & Outdoors 512 px, MapTiler, Mapy.com Outdoor, LINZ Topo50).
- **Fields:** HTTPS URL with `{z}`, `{x}`, `{y}` (optional `{s}`; 2bulu `{$x}`/`{$y}`/`{$z}` placeholders convert automatically), tile size `256` or `512` (`@2x`/`%402x` auto-selects 512), zoom range (`1–19` default), plus optional subdomains, attribution and Flip Y for TMS sources.
- Status reads **Loading / Ready / Partially available / Unavailable**; failures warn without silently falling back to another basemap.

### 3. Track browsing, profile & splits

#### Track summary & coloring

- **Summary copy:** click the copy icon in the route summary header to copy a plain-text summary (name, distance, date, duration, moving speed, ascent/descent, peak elevation and point count; missing fields are omitted).
- **Multi-dimensional track coloring:** click the trail icon beside the Toolbox or press <kbd>L</kbd> to cycle **Single / Elevation / Speed / Heart rate** (unavailable modes are skipped automatically); Speed coloring filters long pauses and uses `P5–P95` robust quantiles (with median bimodal capping) so GPS spikes or long shuttle rides never flatten hiking color contrast.
- **Responsive compact stack:** at `≤ 720 px` width or `≤ 520 px` height, the summary pill, per-km entry and zoom/locate/3D compass controls collapse into a unified compact left column.

#### Elevation profile & ClimbPro

- **Gradient & scrub:** compact single-row header showing concise max-slope summary (`Max N%`, with steep distance in tooltip) and vertical exaggeration (`×N` with explanatory tooltip); gradient-colored terrain with high/low labels, round distance ticks and horizontal elevation grid lines; hover for live elevation, distance, time and solar phase (overview stays stationary; when zoomed in, moving inside the central 55% comfort zone keeps the map still and exiting it smoothly recenters in a single continuous pan after a ~120 ms dwell or horizontal scrub to prevent accidental jumps toward the taskbar) or click to pin and pan immediately.
- **Solar daylight/twilight/night band:** timed routes display a zero-extra-height daylight/twilight/night band integrated into the bottom distance axis with a soft night-sky gradient backdrop and sunrise/sunset glow dots; computed from UTC timestamps and coordinates independent of host timezone, with hover phase and countdown to dusk/dawn.
- **Multi-day backpacking detection (`D1 / D2 / ...`):** automatically splits multi-day routes via overnight camp pauses on timed tracks (never mis-splitting single-day timed hikes passing roadside inns) or camp waypoints on untimed long routes (`>= 12 km`); floating `Dx` pills and dashed day dividers show date, distance, ascent/descent, moving duration and camp name on hover, and cleanly highlight the day on 2D/3D map and profile on click.
- **Spike cleaning & break isolation:** isolated in-segment spikes and start/end barometer cold-start zero spikes are repaired automatically, while cross-segment or vertical step jumps break cleanly with dashed connectors (preserving full per-segment bucket resolution) and are excluded from ascent, steepest grade, and ClimbPro climbs (hover Ascent/Descent in the summary card to inspect per-direction excluded breaks).
- **Range brush analysis:** drag horizontally across the chart to inspect distance, ascent/descent, average grade, duration, moving average speed and average heart rate while highlighting the matching map segment (clear via the close button or clicking outside the chart).
- **ClimbPro major climbs:** automatically detects major climbs in a scrollable header strip; click any climb chip to focus both map and profile.
- **2D / 3D track playback:** click **▶ Play ⌄** in the profile header to open the inline single-row playback drawer with DaVinci-style <kbd>H</kbd> (reverse/accelerate), <kbd>J</kbd> (pause/resume), <kbd>K</kbd> (forward/accelerate) shuttle control and <kbd>[</kbd>/<kbd>]</kbd> speed stepping (`0.5×`–`8×`); drag the slim scrubber or profile to seek, and toggle Loop or Follow; 3D enables **elastic follow** by default (one-shot optimal auto-zoom, clicking the map never drops follow, manual pan/orbit smoothly glides back ~1.8 s after release, and wheel zoom stays in follow while remembering your zoom); pick from 6 animated miniature 3D outdoor markers (**Nav Beam, Hiker, Runner, Cyclist, UFO, Off-Roader**) rendered as terrain-locked native WebGL symbol layers in 3D with slope tilt and turn banking; click the **▶ Play ⌄** header toggle again to stop and close.
- **Heart-rate overlay & collapse:** toggle **Heart rate** when per-point data is available to plot a dual-axis curve with a whole-route average line (gaps stay broken, never interpolated); click the collapse toggle or press <kbd>P</kbd> to fold/expand the profile.

#### Per-kilometre splits

- Timed routes show a collapsible **Splits** table below the summary with distance, elapsed time, moving speed and bottom totals; toggle **Details** for cumulative time, ascent/descent, average heart rate and vertical speed. Moving speed across splits and summary uses moving distance divided by moving time, preserves 5–20 min sparse simplified hiking intervals, and applies elevation denoising and break filtering.
- **Sorting & outlier-resistant bars:** click any column header to cycle descending, ascending and default order; inline proportion bars use robust outlier capping (including median-anchored protection when >25% of splits are shuttle/car rides, marked with diagonal hatch and edge bar) so outliers never crush normal hiking splits.
- **Map & profile sync:** click or `Tab` onto a split row to spotlight that kilometre in cyan on both map and elevation profile; click again or collapse to clear.

#### Multi-track switcher

- Non-network files with 2 or more independent tracks display a collapsible **Tracks** switcher on the left; selecting a track isolates its viewport, matching waypoints, summary stats, profile, splits and exports while dimming other tracks as reference lines; click again or choose **All tracks** to restore the full view.

#### Route networks

- Merged multi-route networks are detected automatically and render all routes and waypoints while skipping whole-network duration, speed, per-km splits and combined profiles. Waypoints, photos, measurement and overlay export (showing total length and segment count) remain available.

### 4. Waypoints & photo albums

- **Route-ordered navigation:** press <kbd>←</kbd> <kbd>→</kbd> or <kbd>A</kbd> <kbd>D</kbd> to step along cumulative route distance with smooth safe-area recentering; click GPS anomaly or data-gap badges to zoom in.
- **Waypoint overview:** click **List** to open the overview with **With photos** and local semantic filters (danger/water/camp/supply/exit), nearby-point merging and manual corrections.
- **Photo cards & lightbox:**
  - Photo waypoints open a portrait 4:3 photo card; click the photo for the full-size lightbox or use the bottom-right arrow to jump directly to the next photo waypoint.
  - The lightbox uses a deepened blurred backdrop and shows a clickable bottom thumbnail strip for multi-photo waypoints, with true source-pixel percentage, wheel zoom up to `800%`, drag-to-pan, click-percentage reset, **Open in browser**, and background next-photo preloading.
- **Plain waypoint cards:** long descriptions scroll inside the card; exporter-injected coordinate, elevation or timestamp boilerplate is stripped automatically while preserving user notes and recovering missing timestamps.

### 5. Non-destructive track editor & multi-format export

Click **Edit track** at the top of the Toolbox to open the offline editor:

- **Top bar:** displays track name, modified indicator, distance delta pill, Undo/Redo (<kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd>), Reset, Layers/Pins toggles and **Save** (<kbd>Ctrl</kbd>+<kbd>S</kbd>).
- **Six tool modules:**
  - **Clip & Merge:** dual-handle profile crop (endpoint-priority snapping with inline multi-segment focus, delete and merge), click-to-split on map or profile with segment deletion, segment merge, and local/sibling GPX & KML append.
  - **Clean & Optimize:** checkable GPS drift list with map focus, Elevation tools (one-click AWS Terrarium DEM elevation fill in Missing-only or Overwrite-all mode with undo, plus three-level elevation smoothing with live ascent preview), and simplification (protecting prominent elevation summits and passes).
  - **Route Direction:** reverse, out-and-back, close loop, and click-to-rotate loop start.
  - **Draw & Refine:** hand-drawn path splicing (replace span, close loop, extend or append), zoom `>= 15` vertex editing (drag, midpoint insert, right-click delete), and live-count box erase.
  - **Timeline:** timestamp shifting and grade-adjusted (smoothed Naismith / Langmuir + steep-uphill penalty) or constant-pace virtual timeline generation.
  - **Waypoints:** pinned edit form over an independently scrollable list, snap onto the track or `Alt+Click` to place freely, sort along track, dedupe within 20 m, and batch-generate distance milestone or summit waypoints.
- **Save & multi-format export:** export to **GPX, KML, KMZ, GeoJSON, TCX or CSV**; KML/KMZ exports preserve timestamps and heart rate, and KMZ optionally downloads and packs remote HTTPS photos offline. GPX, KML and KMZ support same-format overwrite with an automatic `.bak` backup on first overwrite (cross-format overwrites are blocked).

### 6. Toolbox utilities

Listed in Toolbox menu order:

#### Measure distance

- Press <kbd>M</kbd> to start or finish measuring; left-click adds points (including directly on start/end or waypoint markers without opening popups) while right-drag pans and the wheel zooms (or use **Add at map center**).
- Snaps automatically within 14 px with priority `waypoint > measured point > track point`.
- Supports **End section**, **Undo point** / <kbd>Ctrl</kbd>+<kbd>Z</kbd> & <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> redo, and **Clear**. Clicking **Back** stops active point collection while keeping measured lines on the map. Measurements remain in memory only.

#### Point coordinates

- Enters continuous map picking immediately (pan and zoom stay active, with a bottom key-hint capsule matching the editor style), includes a persisted `WGS-84 / GCJ-02` toggle (offset applied inside mainland China only), and provides one-click copy buttons for **Start**, **Peak**, **End** and **Track center**.
- Copies six-decimal `latitude, longitude`, snaps to nearby waypoints and track points (waypoints win ties), asynchronously queries AWS Terrarium DEM elevation with `(DEM)` tagging for any point missing elevation (display-only, excluded from clipboard), and links directly to **Amap**, **Google Maps**, and the active Weather & sun service.

#### Overlay reference track & Annual Recap

- Click **Overlay reference track** in the Toolbox grid to overlay one or more read-only reference tracks (all 6 formats supported) as color-coded dashed lines in both 2D and 3D; a compact top delta banner compares distance and ascent differences with expandable per-track removal and auto-clears upon entering the editor.
- **Annual Recap:** When **2 or more** reference tracks (3+ total) are overlaid, a **✦ Recap** button appears on the banner (100% lazy-loaded with zero startup cost, opening full-screen while pausing background map rendering) to build a 9:16 (`1080×1920`) annual poster deck:
  - **Cards:** **Atlas Cover** (adaptive all-track grid with unified 4-tier distance palette, `Date / Clean / Name` label modes, and 5D prestige-weighted Notable Routes ribbon), **Footprint** (offline high-res topology-preserving 34-province China map with auto-focus, stepped choropleth, collision-free graticule ticks, and locator minimap; auto-switches to an offline 176-country world choropleth with smart viewport focus, expedition arcs, and global locator minimap for international tracks), **Elevation** (TOP 8 Swiss elevation-range dumbbells), **Rhythm** (dual-metric 12-month bars + 52-week heatmap expanding cross-day and multi-day trips, clearly distinguishing frequency vs. distance peak months), **Hardest Day** (real AWS Terrarium 30m DEM hillshade & contours with offline grid fallback, slope-colored route, ITRA telemetry, and 120m rolling-window P98 max grade), **Day & Night** (24H Solar Chronograph dial with unified 4-tier distance arcs, 45-ring adaptive packing, dawn/dusk optical glows, seasonal sunrise/sunset wedges, and procedural topographic contours), **Heart Rate** (when HR data exists), and **Finale · Profile** (360° true-scale Polar Mountain DNA Ring with dynamic seasonal arcs + calibrated 5D persona radar).
  - **Privacy mode:** click the eye icon in the top bar (or inside the compact display menu on narrow windows) to hide footprint region labels, graticule lines, and coordinates, simplify dates to month-only across cards, and replace the 52-week heatmap on the Rhythm poster with a theme-colored Mon–Sun weekday preference curve (showing weekend share and average interval).
  - **Data cleaning, multi-day accuracy & HD lightbox:** Built-in cleaning engine handles coordinate/timestamp validation, spike-aware 5-pt elevation median filtering, stationary jitter removal, smoothed vehicle-tail trimming with mountain-switchback gap bridging and trimmed time-window tooltips, cross-file spatiotemporal dedup, and non-hiking/short-test isolation with a transparent one-click restore drawer; accurately splits multi-day treks from single-day records; click any preview poster (or **Zoom HD**) to open a `1080×1920` lightbox with wheel zoom, drag pan, double-click 1:1 toggle, and card switching.
  - **Route recognition, visual naming workbench & batch rename:** Offline recognition prioritizes clean user filenames (stripping orientation/category prefixes and filtering administrative town/street names) alongside descriptions, a 500+ strict-radius peak database with 7-point probing, and local route-fingerprint learning, with opt-in **Trail Share** cloud route matching; open **Edit names** with 42×42 track thumbnails, unnamed-only filtering, one-click AI prompt copy + code-block batch paste, and batch source-file renaming across 3 templates (with skip details, overwrite protection, and one-click undo), durably persisted in host `recap-peaks.json`; supports **Night / Glacier / Navy / Glass** themes, year filters, and single or batch PNG export.

#### Export overlay

- Writes transparent **PNG / SVG** overlays beside the source track in **Square (1536×1536)**, **Portrait (1080×1920)** and **Landscape (2048×1536)** with a live low-resolution preview.
- Offers black/white/Swiss ink, backing choices, **Track only** (`-bare` suffix, hides text and stats) and **Elevation silhouette** (`-ele` suffix, bottom curve); distinct style combinations write separate file names without overwriting one another.

#### Export photo attachments

- Counts embedded files, Data URIs and HTTPS links, offering **Export all photos** and **Export embedded photos** (no network requests) into `<file name>-photos` beside the source track.
- Downloads up to 3 HTTPS images concurrently with public-host and image-signature checks; a hidden manifest enables resumable export (invalidated if the source track changes). Limited to `30 MB` per image and `1000 images / 1 GB` per batch; duplicate names receive `-2`, `-3`.

#### Weather & sun

- Switch between **Weather** and **Sun** categories (each category remembers its last chosen service locally and shares it with the shortcut in Point coordinates) to open **Start**, **Peak**, or **End** in your default browser; click the left icon on the card to expand zero-network NOAA sunrise, sunset and civil dusk times for the route start (with polar day/night handling); disabled when coordinates or reliable elevation relief (`>= 1 m`) are unavailable:
  - **Weather:** **[Windy](https://www.windy.com/)** (cloud layer at zoom 14 with hourly point forecast), **[Ventusky](https://www.ventusky.com/)** (point route with current & 14-day forecast card), and **[Zoom Earth](https://zoom.earth/)** (near-real-time satellite at zoom 9 with hourly card).
  - **Sun:** **[PeakFinder](https://www.peakfinder.com/)** (360° mountain horizon & sun/moon path, including elevation when available) and **[ShadeMap](https://shademap.app/)** (real terrain shadow and sunlight map at zoom 13).

### 7. Language, shortcuts, updates & privacy

- **Interface themes:** open **Appearance** in the Toolbox footer to preview and switch persistently between all 7 themes (**Classic Dark** default, **Liquid Glass**, **Nordic Ice**, **Alpine Forest**, **Slate Dark**, **Desert Amber**, and **Swiss Paper**); **Liquid Glass** automatically adapts between dark crystal glass (satellite) and light crystal glass (road/terrain), provides independent **Light map** and **Dark map** tint sliders (`0%–150%`) in Appearance, applies thick-slab rim refraction on static cards (paused while dragging for 60fps panning), falls back to solid surfaces in No-Map / reduced-transparency / forced-colors modes, and syncs QuickLook's native titlebar tone.
- **Metric / Imperial units:** click the unit toggle (`km/m` ↔ `mi/ft`) beside the Toolbox header language button to repaint summary, elevation profile, waypoints, measurement, comparison banner, 2D/3D scales and overlay export in place (recalculating splits per mile at `1.609 km`) with persistent preference.
- **QuickLook titlebar shortcuts:** the native titlebar appends live route distance and ascent (`▲`) with a `* ` dirty marker while editing; click `···` in the titlebar to run **Copy track summary**, **Export overlay**, or **Export photo attachments** directly.
- **Interface language:** click the language button (`中` / `EN`) in the Toolbox header to switch in place without reloading; saved automatically (defaults to system language).
- **Keyboard reference:** click **?** in the Toolbox header to open the two-column shortcut table (`W / S / A D / Q E / C / M / T / P / L / X / 3 / + - / H J K / [ ]`); global shortcuts pause automatically while typing in text inputs.
- **Command palette:** press <kbd>Ctrl</kbd>+<kbd>K</kbd> for a centered fuzzy-search palette covering basemaps, overlays, themes, waypoints and common actions (editor tools while editing); it also works before the preview has focus.
- **Undo over confirm:** removing a custom source, reference tracks, clearing a measurement, and deleting editor segments/waypoints run immediately with a 5-second **Undo** toast (hover pauses the countdown).
- **Editor hotkeys:** while editing, <kbd>1</kbd>–<kbd>6</kbd> switch the six rail tools and <kbd>[</kbd> collapses the drawer; the save button shows its target format (e.g. `Save KML` / `Overwrite GPX`).
- **Context-aware shortcuts:** tracks in Japan, Taiwan, Hong Kong, Switzerland, France, the US and more get a dismissible regional key-free basemap suggestion; the summary card offers one-click **Clean spikes / Fill elevation (DEM) / Estimate timeline** that open the matching editor drawer.
- **Map failure recovery:** repeated tile failures offer one-click **No-map grid** or **Switch map**; parse-error pages add **Copy diagnostics** and supported-format limits.
- **Built-in update checker:** the Toolbox footer displays the installed version and **Check updates**, quietly racing **GitHub Releases + GitCode mirror** at most once every 24 hours with automatic failover. New stable releases show a subtle cyan glow dot on the Toolbox toggle and an emerald footer pill (`↑ vX.Y.Z`), with bilingual release notes, version muting, **SHA256 checksum & manifest verification**, and native QuickLook installer handoff.
- **Privacy:** track files are read locally and never uploaded. Online basemaps contact only their tile providers, Weather & sun sends only the chosen point coordinate (and optional elevation for PeakFinder) to the selected site (Windy, Ventusky, Zoom Earth, PeakFinder, or ShadeMap), and update checks contact GitHub / GitCode solely for release metadata and verified packages.
