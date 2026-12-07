(() => {
  'use strict';

  const STRINGS = {
    zh: {
      pageTitle: '一瞥山 · TrailViewer — 按一下空格，山野即现',
      brandName: '一瞥山',
      barBrand: '一瞥山',
      navFormats: 'v1.40.2 · 6 种格式',
      popTitle: '支持的轨迹格式',
      popGpx: '轨迹、航点、心率扩展、外链照片与原地覆写',
      popKml: '折线、gx:Track、闭合多边形与逐点心率',
      popKmz: '最高 1088 MB 离线图文包，内置与外链照片直览',
      popFit: '运动手表 GPS 记录、压缩时间戳、海拔与心率',
      popTcx: '训练轨迹、海拔、心率与航点按需解析',
      popGeo: '轨迹线、点位与多边形区域即时渲染',
      popRelease: '下载最新版 ↗',
      popUsage: '完整手册 ↗',
      heroTitle:
        '按一下空格，别再打开 <span class="circled">笨重软件<svg viewBox="0 0 240 84" fill="none" aria-hidden="true"><ellipse cx="120" cy="43" rx="112" ry="34" stroke="#e34234" stroke-width="4.2" stroke-linecap="round" filter="url(#rough2)"/></svg></span>',
      heroSub:
        '一瞥山（QuickLook.Plugin.TrailViewer）— 在 Windows 资源管理器中按一下空格，即时浏览、分析与轻编辑户外轨迹。',
      heroMetaLocal: '100% 本地解析 · MIT 开源',
      linkDownload: '下载插件',
      linkCode: 'GitHub 源码',
      linkInstall: '快速安装',
      scrollCue: '向下滑动，看 5 幕手绘故事 ↓',
      comicHeading: '一图看懂',
      pinHint: '继续向下滚动 ↓',
      svgHeavyLid: '启动大型软件 · 上传云端 · 手动导入 · 切换图层',
      svgHeavyNote: '只是想看一眼，却要绕 4 步',
      svgStep1: '等待启动',
      svgStep2: '导入解析',
      svgStep3: '登录/上传',
      svgStep4: '关窗重找',
      svgCall3d: '按需 3D 立体地形',
      svgCall3dSub: '全球 DEM · 360° 俯仰',
      svgCallWp: '瑞士路书航点与相册',
      svgCallWpSub: '补给语义 · 800% 灯箱',
      svgCallMap: '多图源与户外叠层',
      svgCallMapSub: '10+21 图源 · 离线缓存',
      svgCallHr: '每公里分段与心率',
      svgCallHrSub: 'Naismith 用时 · 异常识别',
      svgFinalTag: '一瞥山 · 一屏闭环',
      svgTool1: '无损剪辑 & DEM',
      svgTool1Sub: '裁剪补海拔 · 自动 .bak',
      svgTool2: '多段吸附测距',
      svgTool2Sub: '坐标查海拔 · 导航外链',
      svgTool3: '参考轨迹对比',
      svgTool3Sub: '2D/3D 叠入 · 爬升差值',
      svgTool4: '透明叠加图导出',
      svgTool4Sub: 'PNG / SVG · 视频直出',
      stages: [
        {
          title: '1. 文件夹里的盲盒轨迹',
          sub: '几十上百个 .gpx、.kmz、.fit 躺在同一目录下，长着一模一样的图标，根本分不清哪条是哪条。',
        },
        {
          title: '2. 只是想看一眼，却要绕一大圈',
          sub: '打开桌面 GIS 软件太重，传到在线地图又要登录上传，切一条路线就得重复四五步。',
        },
        {
          title: '3. 选中文件，轻按一下 Space',
          sub: '不用离开资源管理器，QuickLook 窗口毫秒级展开整条轨迹、坡度着彩与里程爬升。',
        },
        {
          title: '4. 行前研判，一屏看透',
          sub: 'ClimbPro 与日照带、按需 3D 地形、瑞士路书航点相册、多图源叠层与每公里心率分段全在手边。',
        },
        {
          title: '5. 一瞥山：预览即轻量工作台',
          sub: '无损剪辑与 DEM 补海拔、多段吸附测距、参考轨迹叠入对比、透明 PNG/SVG 叠加导出——不切软件，一屏闭环。',
          accent: true,
        },
      ],
      whyHeading: '为什么做它',
      whyP1:
        '走过几条线之后，电脑里总会攒下几十上百个 GPX、KML、KMZ 或手表导出的 FIT 文件。很多时候你并不是要精修整趟行程，只是想确认「这是不是上次武功山反穿那条」、「营地水源标在哪」、或者「总爬升到底有多虐」。',
      whyP2:
        '为此专门打开笨重的桌面地图软件，或是把私人轨迹上传到网页端，都太打断节奏了。一瞥山把完整的户外地形浏览、海拔心率分析、照片灯箱与无损轻量编辑直接装进 Windows QuickLook——选中文件，按一下 Space，看完即走。',
      tagline: '按一下空格，山野即现！',
      pillarsHeading: '三个坚持',
      p1Title: '毫秒级空格直览',
      p1Desc: '不离开文件资源管理器，按 Space 秒开预览，方向键切换相邻轨迹文件，高频操作全键盘可达。',
      p2Title: '主流格式一站通吃',
      p2Desc: '直接兼容 GPX、KML、KMZ、FIT、TCX 与 GeoJSON，大体积图文包与多轨赛事合集即选即看，告别来回转格式。',
      p3Title: '轻量壳里的工作台',
      p3Desc: '不止于「看」：内置 ClimbPro、按需 3D 地形、无损剪辑与 DEM 补高程、透明 PNG 叠加图导出。',
      wfOldTitle: '传统方式：看一条轨迹绕四步',
      wfOld1: '1. 打开桌面/网页工具',
      wfOld2: '2. 拖入或上传轨迹',
      wfOld3: '3. 手动切底图与剖面',
      wfOld4: '4. 换条轨迹再来一遍…',
      wfNewTitle: '一瞥山：一步空格，全部就位',
      wfNew1: '选中文件 + 按 Space',
      wfNew2: '地图 + 3D 地形 + ClimbPro 剖面 + 航点照片 + 测距 + 无损编辑 + 叠加图导出',
      wfCaption: '把重复的文件切换成本压缩为一次按键，把 80% 常用的户外路线整理留在预览窗口内完成。',
      figHeading: '轻量壳里的硬核能力',
      figLead: '不靠云端服务器，单靠本地离线引擎与按需懒加载，覆盖户外路线整理全链路。',
      kpi1Label: '格式',
      kpi1Code: 'FORMAT',
      kpi1: 'GPX · KML · KMZ · FIT · TCX · GeoJSON',
      kpi2Label: '图源',
      kpi2Code: 'MAPS',
      kpi2: '10 套内置 + 21 套预设 + 3 套叠层',
      kpi3Label: '图文',
      kpi3Code: 'KMZ',
      kpi3: '最高 1000 张内嵌照片离线直览',
      kpi4Label: '地形',
      kpi4Code: 'RELIEF',
      kpi4: '全球 DEM 按需加载，退出释显存',
      c1Title: '查看单条轨迹的操作步数',
      c1Sub: '越少越顺手（从文件夹选中到看到地图与海拔剖面）',
      c1Bar1: '网页上传',
      c1Bar2: '桌面软件',
      c2Title: '内置户外分析与编辑能力项',
      c2Sub: '涵盖格式解析、ClimbPro、3D、照片灯箱、测距、无损编辑与导出',
      c2Bar1: '默认文本预览',
      c2Bar2: '基础轨迹查看',
      casesHeading: '四个场景，近看细节',
      casesLead: '以下均为 Windows 实机预览截图，点击任意图片可放大查看全分辨率细节。',
      case1Title: '主坡段一眼看穿，不必猜哪里最虐',
      case1Tag: 'ClimbPro · 坡度着彩 · 多日行程 D1/D2',
      case1Cap:
        '海拔剖面自动识别 ClimbPro 主爬坡段并按坡度着彩，支持区间拖拽刷选统计、日照/暮光带与重装多日分段；搭配每公里分段表与逐点心率虚线叠加，出发前就能把难点路段摸透。',
      case2Title: '航点相册与语义筛选，补给下撤不漏看',
      case2Tag: '竖幅 4:3 照片卡 · 800% 灯箱 · 语义提示',
      case2Cap:
        '按路线顺序浏览航点图钉与竖幅照片卡片，点击进入最高 800% 缩放的全览灯箱；自动识别水源、营地、危险与下撤点语义，整理老轨迹或行前做功课都省心。',
      case3Title: '原地无损编辑，告别为剪一段线开专业软件',
      case3Tag: '裁剪拆分 · DEM 补海拔 · 自动留存 .bak',
      case3Cap:
        '工具箱一键切入编辑器：支持剖面裁剪、点击拆分、外部轨迹拼接、漂移清洗、AWS Terrarium DEM 一键补全海拔、手绘补线与航点重排，全程撤销重做，覆写原文件自动留存 .bak 备份。',
      case4Title: '多图源、户外专题叠加与按需 3D 地形',
      case4Tag: '10 套底图 · 3 套叠加层 · 7 套手工主题',
      case4Cap:
        '内置路网、地形、卫星三类底图与徒步/骑行/雪道透明叠加层，支持多节点真实网络测速与本地瓦片缓存；按 3 懒加载 3D 立体地形（退出即释放显存），并可在经典深灰、瑞士纸境与液态玻璃等七套主题间即时切换。',
      tableHeading: '格式与能力全览',
      tableLead: '主流户外与运动记录格式即选即看，并支持跨格式无损导出。',
      tableSwipe: '← 左右滑动查看完整能力 →',
      thFmt: '格式',
      thLimit: '单文件上限',
      thTrack: '轨迹与海拔',
      thHr: '逐点心率',
      thPhoto: '航点与照片',
      thSave: '编辑导出 / 原地覆写',
      tdGpxPhoto: '航点 + 外链照片',
      tdKmlPhoto: '航点 + 外链照片',
      tdKmzPhoto: '内嵌 (1000 张) + 外链',
      tdFitPhoto: '路线点 / 压缩时间',
      tdTcxPhoto: '航点 (CoursePoint)',
      tdGeoHr: '✓ (扩展属性)',
      tdGeoPhoto: '点位与多边形区域',
      tdOverwrite: '导出 + 原地覆写 (.bak)',
      tdKmzSave: '离线打包覆写 (.bak)',
      tdExportOther: '另存为 GPX / KML 等',
      tdExportSelf: '另存为 TCX（需含时间戳）',
      tdExportGeo: '另存为 GeoJSON',
      closingHeading: '出发之前',
      closingP:
        '好工具不该抢戏。当你整理周末的重装计划、回看去年翻过的垭口，或者筛选比赛提供的多组 GPX 文件包时，它就在资源管理器的空格键下面安静等着你。',
      closingQuote: '「最好的轨迹工具，是让你<em>不用打开</em>的那个。」',
      installHeading: '一分钟安装',
      step1:
        '先安装宿主软件 <strong>QuickLook</strong>（已安装可跳过），在终端运行下方命令，或从 Microsoft Store 安装。',
      step2:
        '前往 <a href="https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/latest" target="_blank" rel="noopener">GitHub Releases</a> 下载最新 <code>.qlplugin</code> 安装包。',
      step3:
        '选中 <code>.qlplugin</code> 按 <kbd>Space</kbd> 安装并重启 QuickLook，之后选中任意轨迹文件按 <kbd>Space</kbd> 即可预览。',
      copyBtn: '复制命令',
      copiedBtn: '已复制 ✓',
      footLeft: '一瞥山 · QuickLook.Plugin.TrailViewer · MIT 开源协议',
      footReleases: '发布页',
      footDocs: '使用文档',
    },
    en: {
      pageTitle: 'TrailViewer — One Spacebar, No Heavy App',
      brandName: 'TrailViewer',
      barBrand: 'TrailViewer',
      navFormats: 'v1.40.2 · 6 formats',
      popTitle: 'Supported trail formats',
      popGpx: 'Tracks, waypoints, HR extensions, linked photos & in-place save',
      popKml: 'LineString, gx:Track, polygons & per-point heart rate',
      popKmz: 'Up to 1088 MB offline archives with embedded & linked photos',
      popFit: 'GPS watch activities, compressed timestamps, elevation & HR',
      popTcx: 'Training Center tracks, elevation, heart rate & waypoints',
      popGeo: 'Instant rendering for lines, points & polygon regions',
      popRelease: 'Latest Release ↗',
      popUsage: 'User Guide ↗',
      heroTitle:
        'One Spacebar, No <span class="circled">Heavy App<svg viewBox="0 0 240 84" fill="none" aria-hidden="true"><ellipse cx="120" cy="43" rx="112" ry="34" stroke="#e34234" stroke-width="4.2" stroke-linecap="round" filter="url(#rough2)"/></svg></span>',
      heroSub:
        'QuickLook.Plugin.TrailViewer — Press Space in Windows File Explorer to preview, analyze, and lightly edit outdoor trails instantly.',
      heroMetaLocal: '100% Local Parsing · MIT Open Source',
      linkDownload: 'Download',
      linkCode: 'GitHub',
      linkInstall: 'Quick Install',
      scrollCue: 'scroll down for the 5-panel story ↓',
      comicHeading: 'The idea, drawn',
      pinHint: 'keep scrolling ↓',
      svgHeavyLid: 'Boot heavy GIS · Upload · Import · Switch layers',
      svgHeavyNote: 'Just a quick glance, four steps away',
      svgStep1: 'Wait to boot',
      svgStep2: 'Import file',
      svgStep3: 'Sign in / Upload',
      svgStep4: 'Close & repeat',
      svgCall3d: 'On-Demand 3D Relief',
      svgCall3dSub: 'Global DEM · 360° Tilt',
      svgCallWp: 'Timeline & 4:3 Photos',
      svgCallWpSub: 'Supply Tags · 800% Zoom',
      svgCallMap: 'Maps & Trail Overlays',
      svgCallMapSub: '10+21 Maps · Disk Cache',
      svgCallHr: 'Per-km Splits & HR',
      svgCallHrSub: 'Naismith ETA · HR Curve',
      svgFinalTag: 'TrailViewer · All-in-One',
      svgTool1: 'Trim & DEM Fill',
      svgTool1Sub: 'Lossless edit · .bak safety',
      svgTool2: 'Snap Measure',
      svgTool2Sub: 'Live DEM · Map handoff',
      svgTool3: 'Ref Track Diff',
      svgTool3Sub: '2D/3D overlay · Ascent Δ',
      svgTool4: 'PNG/SVG Overlay',
      svgTool4Sub: 'Transparent · Video-ready',
      stages: [
        {
          title: '1. A folder full of mystery tracks',
          sub: 'Dozens of .gpx, .kmz, and .fit files sit side by side with identical icons—impossible to tell which ridge is which.',
        },
        {
          title: '2. A heavy detour just for a quick look',
          sub: 'Booting desktop GIS feels heavy, uploading private tracks to web viewers breaks flow, and switching files repeats the chore.',
        },
        {
          title: '3. Select a file, press Space',
          sub: 'Without leaving File Explorer, QuickLook opens in a blink with slope-colored trails, distance, and elevation gain.',
        },
        {
          title: '4. Read every ridge before you go',
          sub: 'ClimbPro & solar bands, on-demand 3D relief, Alpine timeline & photo lightbox, multi-source overlays, and per-km HR splits.',
        },
        {
          title: '5. TrailViewer: preview becomes a workbench',
          sub: 'Non-destructive trim & DEM fill, snap measurement, reference track diff, and transparent PNG/SVG overlays—all in one window.',
          accent: true,
        },
      ],
      whyHeading: 'Why TrailViewer',
      whyP1:
        'After a few seasons on the trail, your disk collects dozens of GPX, KML, KMZ, and watch-exported FIT files. Most of the time you are not planning a full GIS edit—you just want to check which pass a file crosses, where water and camp waypoints sit, or how steep the climbs really are.',
      whyP2:
        'Booting a heavyweight desktop suite or uploading private tracks to a browser breaks your flow. TrailViewer packs outdoor topo browsing, elevation and heart-rate analysis, a photo lightbox, and non-destructive editing right into Windows QuickLook—select a file, press Space, and move on.',
      tagline: 'Press Space, see the mountains!',
      pillarsHeading: 'What TrailViewer keeps',
      p1Title: 'Instant Spacebar Preview',
      p1Desc: 'Stay inside File Explorer: press Space to inspect, step through adjacent tracks, and drive daily actions from the keyboard.',
      p2Title: 'Every Trail Format, Native',
      p2Desc: 'Open GPX, KML, KMZ, FIT, TCX, and GeoJSON directly—from photo-heavy KMZ archives to multi-track race bundles, with zero format conversion.',
      p3Title: 'Workbench Inside Preview',
      p3Desc: 'Beyond viewing: ClimbPro climbs, on-demand 3D relief, non-destructive editing with DEM elevation fill, and PNG overlays.',
      wfOldTitle: 'Traditional workflow: four detours per track',
      wfOld1: '1. Launch desktop / web app',
      wfOld2: '2. Drag or upload track',
      wfOld3: '3. Switch maps & profile',
      wfOld4: '4. Repeat for the next file…',
      wfNewTitle: 'TrailViewer: one Spacebar, everything ready',
      wfNew1: 'Select file + press Space',
      wfNew2: 'Maps + 3D Relief + ClimbPro + Photos + Measure + Edit + Overlays',
      wfCaption: 'Compress repetitive file switching into a single keystroke, and finish 80% of trail prep inside the preview window.',
      figHeading: 'Built for real trail archives',
      figLead: 'No cloud backend required—local parsing, tile caching, and lazy-loaded 3D cover the entire trail workflow.',
      kpi1Label: 'Formats',
      kpi1Code: 'NATIVE',
      kpi1: 'GPX · KML · KMZ · FIT · TCX · GeoJSON',
      kpi2Label: 'Maps',
      kpi2Code: 'GLOBAL',
      kpi2: '10 basemaps + 21 presets + 3 overlays',
      kpi3Label: 'Photo KMZ',
      kpi3Code: 'OFFLINE',
      kpi3: 'Up to 1,000 embedded photos',
      kpi4Label: 'Terrain',
      kpi4Code: 'DEM',
      kpi4: 'Lazy-loaded relief, zero idle GPU',
      c1Title: 'Steps to inspect a single track',
      c1Sub: 'Lower is smoother (from File Explorer to map + elevation profile)',
      c1Bar1: 'Web Upload',
      c1Bar2: 'Desktop GIS',
      c2Title: 'Built-in outdoor analysis & edit capabilities',
      c2Sub: 'Multi-format parsing, ClimbPro, 3D, photo lightbox, measure, edit & export',
      c2Bar1: 'Raw XML Text',
      c2Bar2: 'Basic GPX View',
      casesHeading: 'Four scenes, up close',
      casesLead: 'Real Windows QuickLook preview captures—click any figure to inspect at full resolution.',
      case1Title: 'Spot the hardest climbs before you go',
      case1Tag: 'ClimbPro · Slope coloring · Multi-day D1/D2',
      case1Cap:
        'The elevation profile detects ClimbPro main climbs with slope coloring, drag-to-brush range stats, daylight/twilight bands, and multi-day D1/D2 segments—paired with per-km splits and heart-rate overlays.',
      case2Title: 'Waypoint photo cards & supply semantics',
      case2Tag: '4:3 Photo cards · 800% Lightbox · Supply tags',
      case2Cap:
        'Step through route-ordered pins and portrait 4:3 photo cards, open an 800% zoom lightbox, and filter local water, camp, hazard, and bailout semantics at a glance.',
      case3Title: 'Non-destructive editing without leaving preview',
      case3Tag: 'Trim & split · DEM elevation fill · .bak safety',
      case3Cap:
        'Jump straight into the editor from the toolbox: trim on the profile, click-to-split, splice external tracks, clean GPS drift, fill missing elevation via AWS Terrarium DEM, and overwrite safely with automatic .bak backups.',
      case4Title: 'Multi-source maps, overlays & on-demand 3D',
      case4Tag: '10 Basemaps · 3 Overlays · 7 Themes',
      case4Cap:
        'Switch road, topo, and satellite basemaps plus transparent hiking, cycling, and ski overlays with live node speed tests and disk cache; press 3 for lazy-loaded 3D relief and toggle between 7 handcrafted themes.',
      tableHeading: 'Format & capability matrix',
      tableLead: 'Preview major outdoor and fitness formats immediately, and export cleanly across formats.',
      tableSwipe: '← Swipe horizontally for all columns →',
      thFmt: 'Format',
      thLimit: 'Max Size',
      thTrack: 'Track & Elev',
      thHr: 'Heart Rate',
      thPhoto: 'Waypoints & Photos',
      thSave: 'Edit Export / Overwrite',
      tdGpxPhoto: 'Waypoints + Linked photos',
      tdKmlPhoto: 'Waypoints + Linked photos',
      tdKmzPhoto: 'Embedded (1000) + Linked',
      tdFitPhoto: 'Course pts / Timestamps',
      tdTcxPhoto: 'Waypoints (CoursePoint)',
      tdGeoHr: '✓ (heartRates)',
      tdGeoPhoto: 'Points & Polygons',
      tdOverwrite: 'Export + In-place (.bak)',
      tdKmzSave: 'Offline archive (.bak)',
      tdExportOther: 'Save as GPX / KML…',
      tdExportSelf: 'Save as TCX (timestamps req.)',
      tdExportGeo: 'Save as GeoJSON',
      closingHeading: 'Before you hit the trail',
      closingP:
        'Great tools stay out of the way. Whether you are planning a weekend traverse, revisiting last autumn’s pass, or sorting a race GPX bundle, TrailViewer waits quietly behind your Spacebar.',
      closingQuote: '“The best trail viewer is the one you <em>never have to open</em>.”',
      installHeading: 'Install in one minute',
      step1:
        'Install <strong>QuickLook</strong> first (skip if already installed) via the command below or Microsoft Store.',
      step2:
        'Download the latest <code>.qlplugin</code> package from <a href="https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/latest" target="_blank" rel="noopener">GitHub Releases</a>.',
      step3:
        'Select the <code>.qlplugin</code>, press <kbd>Space</kbd> to install and restart QuickLook—then press <kbd>Space</kbd> on any trail file.',
      copyBtn: 'Copy command',
      copiedBtn: 'Copied ✓',
      footLeft: 'MIT License · QuickLook.Plugin.TrailViewer · Zero telemetry, zero track uploads',
      footReleases: 'Releases',
      footDocs: 'Docs',
    },
  };

  let currentLang = 'zh';
  let activeStage = 0;

  // ---------- Language Switcher ----------
  const langZhBtn = document.getElementById('langZh');
  const langEnBtn = document.getElementById('langEn');

  function applyLang(lang) {
    currentLang = lang === 'en' ? 'en' : 'zh';
    document.documentElement.lang = currentLang;
    const dict = STRINGS[currentLang];
    document.title = dict.pageTitle;

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (dict[key] !== undefined) {
        el.textContent = dict[key];
      }
    });

    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const key = el.getAttribute('data-i18n-html');
      if (dict[key] !== undefined) {
        el.innerHTML = dict[key];
      }
    });

    langZhBtn.classList.toggle('active', currentLang === 'zh');
    langEnBtn.classList.toggle('active', currentLang === 'en');
    renderStageCaption(activeStage, false);
    updateTopoLabels();

    try {
      localStorage.setItem('tv_site_lang', currentLang);
    } catch (_) {
      // ignore storage errors in restricted contexts
    }
  }

  langZhBtn.addEventListener('click', () => applyLang('zh'));
  langEnBtn.addEventListener('click', () => applyLang('en'));

  // ---------- Top Format Directory Popover ----------
  const seriesBtn = document.getElementById('seriesBtn');
  const seriesPanel = document.getElementById('seriesPanel');

  function setSeriesOpen(open) {
    seriesBtn.setAttribute('aria-expanded', String(open));
    seriesPanel.classList.toggle('open', open);
  }

  seriesBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setSeriesOpen(!seriesPanel.classList.contains('open'));
  });

  document.addEventListener('click', (e) => {
    if (!seriesPanel.contains(e.target) && e.target !== seriesBtn) {
      setSeriesOpen(false);
    }
  });

  // ---------- 5-Stage Continuous Scroll-Linked Morphing Comic ----------
  const pin = document.getElementById('pin');
  const stepButtons = Array.from(document.querySelectorAll('#comicSteps button'));
  const capWrap = document.getElementById('capWrap');
  const capTitle = document.getElementById('capTitle');
  const capSub = document.getElementById('capSub');
  const pinHint = document.getElementById('pinHint');

  const cmWindow = document.getElementById('cmWindow');
  const cmWinTitleOld = document.getElementById('cmWinTitleOld');
  const cmWinTitleNew = document.getElementById('cmWinTitleNew');
  const cmFiles = document.getElementById('cmFiles');
  const cmHiker = document.getElementById('cmHiker');
  const cmQuestion = document.getElementById('cmQuestion');
  const cmCageLeft = document.getElementById('cmCageLeft');
  const cmCageRight = document.getElementById('cmCageRight');
  const cmCageLid = document.getElementById('cmCageLid');
  const cmSpace = document.getElementById('cmSpace');
  const cmTrailGroup = document.getElementById('cmTrailGroup');
  const cmTrailPath = document.getElementById('cmTrailPath');
  const cmPinStart = document.getElementById('cmPinStart');
  const cmPinEnd = document.getElementById('cmPinEnd');
  const cmProfile = document.getElementById('cmProfile');
  const cmCallTL = document.getElementById('cmCallTL');
  const cmCallTR = document.getElementById('cmCallTR');
  const cmCallBL = document.getElementById('cmCallBL');
  const cmCallBR = document.getElementById('cmCallBR');
  const cmEditOverlay = document.getElementById('cmEditOverlay');
  const cmFinalHeader = document.getElementById('cmFinalHeader');
  const cmToolRail = document.getElementById('cmToolRail');

  const trailLen = cmTrailPath ? cmTrailPath.getTotalLength() : 520;
  if (cmTrailPath) {
    cmTrailPath.style.strokeDasharray = String(trailLen);
    cmTrailPath.style.strokeDashoffset = String(trailLen);
  }

  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const seg = (p, a, b) => clamp01((p - a) / (b - a));
  const smooth = (t) => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutBack = (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };

  const STAGE_POINTS = [0.05, 0.30, 0.54, 0.785, 0.96];

  function renderStageCaption(stageIdx, animate) {
    const info = STRINGS[currentLang].stages[stageIdx];
    if (!info) return;
    const update = () => {
      capTitle.textContent = info.title;
      capTitle.classList.toggle('accent', Boolean(info.accent));
      capSub.textContent = info.sub;
    };
    if (!animate) {
      update();
      return;
    }
    capWrap.classList.add('swap');
    window.setTimeout(() => {
      update();
      capWrap.classList.remove('swap');
    }, 120);
  }

  function setStageMeta(idx, animate) {
    const clamped = Math.max(0, Math.min(4, idx));
    if (clamped === activeStage && animate) return;
    activeStage = clamped;
    stepButtons.forEach((btn, i) => btn.classList.toggle('on', i === clamped));
    pinHint.classList.toggle('done', clamped === 4);
    renderStageCaption(clamped, animate);
  }

  function renderComicAt(p) {
    // 1. Central Window morphing:
    //    Stage 1-3: scale 1.00 centered at (380, 193)
    //    Stage 4:   shrinks smoothly to scale 0.80 centered for 4 surrounding analysis callouts
    //    Stage 5:   evolves smoothly into workbench state (scale 0.98, shifted left by -108px, down +30px) alongside right tool rail!
    const shrink4 = smooth(seg(p, 0.62, 0.73));
    const evolve5 = smooth(seg(p, 0.82, 0.93));
    const winScale = lerp(lerp(1, 0.80, shrink4), 0.98, evolve5);
    const winX = lerp(0, -108, evolve5);
    const winY = lerp(lerp(0, -10, shrink4), 30, evolve5);
    cmWindow.setAttribute(
      'transform',
      `translate(${(380 + winX).toFixed(1)} ${(193 + winY).toFixed(1)}) scale(${winScale.toFixed(4)}) translate(-380 -193)`
    );
    cmWindow.setAttribute('opacity', '1');

    // Explorer files -> Preview title crossfade
    const toPreview = smooth(seg(p, 0.39, 0.48));
    cmFiles.setAttribute('opacity', String((1 - toPreview).toFixed(3)));
    cmWinTitleOld.setAttribute('opacity', String((1 - toPreview).toFixed(3)));
    cmWinTitleNew.setAttribute('opacity', String(toPreview.toFixed(3)));

    // 2. Hiker character: puzzled beside folder -> slides to center inside cage -> fades as Space bursts cage
    const toCenter = smooth(seg(p, 0.14, 0.27));
    const hikerExit = smooth(seg(p, 0.39, 0.47));
    const hx = lerp(652, 380, toCenter);
    const hy = lerp(266, 206, toCenter) + lerp(0, 32, hikerExit);
    const hs = lerp(1, 1.42, toCenter) * lerp(1, 0.7, hikerExit);
    cmHiker.setAttribute('transform', `translate(${hx.toFixed(1)} ${hy.toFixed(1)}) scale(${hs.toFixed(3)})`);
    cmHiker.setAttribute('opacity', String((1 - hikerExit).toFixed(3)));
    cmQuestion.setAttribute('opacity', String((1 - smooth(seg(p, 0.16, 0.24))).toFixed(3)));

    // 3. Red Heavy-App Cage: slides in smoothly -> shatters outward when Space presses
    const cageIn = smooth(seg(p, 0.16, 0.28));
    const cageBurst = smooth(seg(p, 0.40, 0.51));
    const cageOp = cageIn * (1 - cageBurst);

    const leftX = lerp(-120, 0, cageIn) + lerp(0, -170, cageBurst);
    const leftRot = lerp(0, -14, cageBurst);
    cmCageLeft.setAttribute('transform', `translate(${leftX.toFixed(1)} 0) rotate(${leftRot.toFixed(1)} 255 208)`);
    cmCageLeft.setAttribute('opacity', String(cageOp.toFixed(3)));

    const rightX = lerp(120, 0, cageIn) + lerp(0, 170, cageBurst);
    const rightRot = lerp(0, 14, cageBurst);
    cmCageRight.setAttribute('transform', `translate(${rightX.toFixed(1)} 0) rotate(${rightRot.toFixed(1)} 505 208)`);
    cmCageRight.setAttribute('opacity', String(cageOp.toFixed(3)));

    const lidY = lerp(-95, 0, cageIn) + lerp(0, -125, cageBurst);
    cmCageLid.setAttribute('transform', `translate(0 ${lidY.toFixed(1)})`);
    cmCageLid.setAttribute('opacity', String(cageOp.toFixed(3)));

    // 4. Spacebar Key: rises from below, presses down as cage shatters, then glides out
    const spaceIn = smooth(seg(p, 0.34, 0.42));
    const spacePress = Math.sin(seg(p, 0.41, 0.49) * Math.PI);
    const spaceOut = smooth(seg(p, 0.61, 0.69));
    const spaceY = lerp(70, 0, spaceIn) + spacePress * 7 + lerp(0, 65, spaceOut);
    const spaceScale = 1 - spacePress * 0.045;
    cmSpace.setAttribute(
      'transform',
      `translate(380 ${371 + spaceY}) scale(${spaceScale.toFixed(4)}) translate(-380 -371)`
    );
    cmSpace.setAttribute('opacity', String((spaceIn * (1 - spaceOut)).toFixed(3)));

    // 5. Live Slope Trail draws itself continuously along the ridge
    const trailReveal = smooth(seg(p, 0.42, 0.46));
    const trailDraw = smooth(seg(p, 0.43, 0.61));
    cmTrailGroup.setAttribute('opacity', String(trailReveal.toFixed(3)));
    cmTrailPath.style.strokeDashoffset = String((trailLen * (1 - trailDraw)).toFixed(1));
    cmPinStart.setAttribute('opacity', String(smooth(seg(p, 0.44, 0.49)).toFixed(3)));
    cmPinEnd.setAttribute('opacity', String(smooth(seg(p, 0.58, 0.63)).toFixed(3)));

    // 6. ClimbPro Elevation Profile rises inside window bottom
    const profIn = smooth(seg(p, 0.62, 0.72));
    cmProfile.setAttribute('transform', `translate(0 ${lerp(28, 0, profIn).toFixed(1)})`);
    cmProfile.setAttribute('opacity', String(profIn.toFixed(3)));

    // 7. 4 Alpine Callouts glide outward from behind window, then tuck away before finale
    const callsOut = smooth(seg(p, 0.80, 0.88));
    const setCall = (el, startP, endP, dx, dy) => {
      const t = smooth(seg(p, startP, endP));
      const x = lerp(dx, 0, t) + lerp(0, dx * 0.7, callsOut);
      const y = lerp(dy, 0, t) + lerp(0, dy * 0.7, callsOut);
      el.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
      el.setAttribute('opacity', String((t * (1 - callsOut)).toFixed(3)));
    };
    setCall(cmCallTL, 0.63, 0.72, 72, 24);
    setCall(cmCallTR, 0.65, 0.74, -72, 24);
    setCall(cmCallBL, 0.67, 0.76, 72, -24);
    setCall(cmCallBR, 0.69, 0.78, -72, -24);

    // 8. Stage 5 Finale: window evolves in-place with live workbench overlays + floating header + right tool rail
    const editIn = smooth(seg(p, 0.85, 0.94));
    cmEditOverlay.setAttribute('opacity', String(editIn.toFixed(3)));

    const headIn = smooth(seg(p, 0.84, 0.93));
    cmFinalHeader.setAttribute('transform', `translate(0 ${lerp(-18, 0, headIn).toFixed(1)})`);
    cmFinalHeader.setAttribute('opacity', String(headIn.toFixed(3)));

    const railIn = smooth(seg(p, 0.85, 0.95));
    cmToolRail.setAttribute('transform', `translate(${lerp(56, 0, railIn).toFixed(1)} 0)`);
    cmToolRail.setAttribute('opacity', String(railIn.toFixed(3)));

    // Update active stage caption & dot indicator
    const stageIdx = p < 0.20 ? 0 : p < 0.42 ? 1 : p < 0.63 ? 2 : p < 0.83 ? 3 : 4;
    setStageMeta(stageIdx, true);
  }

  function onScrollComic() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = pin.getBoundingClientRect();
    const scrollable = pin.offsetHeight - window.innerHeight;
    if (scrollable <= 0) return;
    const p = clamp01(-rect.top / scrollable);
    renderComicAt(p);
  }

  // ---------- Left Margin Natural Scroll Trail ----------
  const railTrailActive = document.getElementById('railTrailActive');
  const railHead = document.getElementById('railHead');
  const railSummit = document.getElementById('railSummit');
  const railLen = railTrailActive ? railTrailActive.getTotalLength() : 640;

  if (railTrailActive) {
    railTrailActive.style.strokeDasharray = String(railLen);
    railTrailActive.style.strokeDashoffset = String(railLen);
  }

  function updateScrollRail() {
    if (!railTrailActive || !railHead) return;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const p = maxScroll > 0 ? clamp01(window.scrollY / maxScroll) : 0;
    const drawLen = railLen * p;
    railTrailActive.style.strokeDashoffset = String((railLen - drawLen).toFixed(1));
    const pt = railTrailActive.getPointAtLength(drawLen);
    railHead.setAttribute('cx', pt.x.toFixed(1));
    railHead.setAttribute('cy', pt.y.toFixed(1));
    if (railSummit) {
      const done = p >= 0.985;
      railSummit.setAttribute('stroke', done ? '#e34234' : '#8b919b');
      railSummit.setAttribute('fill', done ? '#fff2f0' : '#ffffff');
    }
  }

  let ticking = false;
  window.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(() => {
          onScrollComic();
          updateScrollRail();
          ticking = false;
        });
      }
    },
    { passive: true }
  );

  window.addEventListener('resize', updateScrollRail, { passive: true });

  stepButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = Number(btn.getAttribute('data-goto'));
      const targetP = STAGE_POINTS[target] ?? 0;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        renderComicAt(targetP);
        setStageMeta(target, true);
        return;
      }
      const scrollable = pin.offsetHeight - window.innerHeight;
      const pinTop = pin.getBoundingClientRect().top + window.scrollY;
      const destY = pinTop + targetP * scrollable;
      window.scrollTo({ top: destY, behavior: 'smooth' });
    });
  });

  // ---------- JS-Driven Animated Bar Charts (guaranteed smooth growth across browsers) ----------
  const chartPanels = document.getElementById('chartPanels');
  const barRects = Array.from(document.querySelectorAll('#chartPanels .bar-rect'));
  const barVals = Array.from(document.querySelectorAll('#chartPanels .bar-val'));
  let chartsAnimated = false;

  function setBarsInstant() {
    barRects.forEach((rect) => {
      const base = Number(rect.getAttribute('data-base'));
      const h = Number(rect.getAttribute('data-h'));
      rect.setAttribute('y', String(base - h));
      rect.setAttribute('height', String(h));
    });
    barVals.forEach((v) => v.classList.add('shown'));
    chartsAnimated = true;
  }

  function animateBars() {
    if (chartsAnimated) return;
    chartsAnimated = true;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setBarsInstant();
      return;
    }

    const startTime = performance.now();
    const duration = 1050;

    function frame(now) {
      let allDone = true;
      barRects.forEach((rect, i) => {
        const delay = Number(rect.getAttribute('data-delay')) || 0;
        const base = Number(rect.getAttribute('data-base'));
        const targetH = Number(rect.getAttribute('data-h'));
        const elapsed = now - startTime - delay;

        if (elapsed <= 0) {
          allDone = false;
          return;
        }
        const rawT = clamp01(elapsed / duration);
        if (rawT < 1) allDone = false;

        // Gentle spring overshoot clamped at bottom
        const eased = Math.max(0, easeOutBack(rawT));
        const currH = Math.min(targetH * 1.04, targetH * eased);
        rect.setAttribute('y', (base - currH).toFixed(2));
        rect.setAttribute('height', currH.toFixed(2));

        if (rawT >= 0.65 && barVals[i]) {
          barVals[i].classList.add('shown');
        }
      });

      if (!allDone) {
        window.requestAnimationFrame(frame);
      } else {
        setBarsInstant();
      }
    }

    window.requestAnimationFrame(frame);
  }

  if ('IntersectionObserver' in window && chartPanels) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            animateBars();
            observer.disconnect();
          }
        });
      },
      { threshold: 0.35 }
    );
    observer.observe(chartPanels);
  } else {
    setBarsInstant();
  }

  // ---------- Screenshot Lightbox ----------
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxClose = document.getElementById('lightboxClose');

  function closeLightbox() {
    lightbox.classList.remove('open');
    lightboxImg.src = '';
  }

  document.querySelectorAll('[data-lightbox="true"]').forEach((anchor) => {
    anchor.addEventListener('click', (e) => {
      e.preventDefault();
      const img = anchor.querySelector('img');
      lightboxImg.src = anchor.getAttribute('href');
      lightboxImg.alt = img ? img.alt : '';
      lightbox.classList.add('open');
    });
  });

  lightboxClose.addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });

  // ---------- Copy Install Command ----------
  const copyBtn = document.getElementById('copyBtn');
  const installCmd = document.getElementById('installCmd');
  let copyTimer = null;

  copyBtn.addEventListener('click', async () => {
    const text = installCmd.textContent.trim();
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    copyBtn.textContent = STRINGS[currentLang].copiedBtn;
    copyBtn.classList.add('copied');
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      copyBtn.textContent = STRINGS[currentLang].copyBtn;
      copyBtn.classList.remove('copied');
    }, 1800);
  });

  // ---------- Real-World 3D Topographic Vignettes (baked from AWS Terrarium DEM, mountain + stamp paired) ----------
  function renderRealTopoSvg(pk, subtle = false) {
    if (!pk || !Array.isArray(pk.paths)) return '';
    const lines = pk.paths
      .map((layer, idx) => {
        const isAccent = idx === pk.accentIdx;
        const stroke = isAccent ? '#e34234' : '#1e3250';
        const op = isAccent
          ? (subtle ? '0.32' : '0.48')
          : ((subtle ? 0.09 : 0.14) + layer.t * (subtle ? 0.12 : 0.22)).toFixed(3);
        const sw = isAccent ? '1.9' : (1.1 + layer.t * 0.55).toFixed(2);
        const mask = layer.maskD
          ? `<path d="${layer.maskD}" fill="#ffffff" fill-opacity="0.92" stroke="none"/>`
          : '';
        return `${mask}<path d="${layer.d}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-opacity="${op}" stroke-linecap="round" stroke-linejoin="round"/>`;
      })
      .join('');
    return `<svg viewBox="0 0 ${pk.width} ${pk.height}" aria-hidden="true">${lines}</svg>`;
  }

  function updateTopoLabels() {
    const db = window.TRAILVIEWER_TOPO;
    if (!db) return;
    document.querySelectorAll('[data-topo-caption]').forEach((el) => {
      const id = el.getAttribute('data-topo-caption');
      const pk = db[id];
      if (!pk) return;
      const name = currentLang === 'en' ? pk.en : pk.zh;
      el.textContent = `▲ ${name} · ${pk.elev} · ${pk.coord}`;
    });
  }

  function mountTopoBackgrounds() {
    const db = window.TRAILVIEWER_TOPO;
    if (!db) return;
    document.querySelectorAll('[data-topo]').forEach((host) => {
      const id = host.getAttribute('data-topo');
      const pk = db[id];
      if (!pk) return;
      const isHero = host.classList.contains('hero-topo');
      const svg = renderRealTopoSvg(pk, isHero);
      const cap = `<span class="topo-caption" data-topo-caption="${id}"></span>`;
      host.innerHTML = isHero ? `${svg}${cap}` : `<div class="topo-figure">${svg}${cap}</div>`;
    });
    updateTopoLabels();
  }

  // ---------- Initial Boot ----------
  mountTopoBackgrounds();
  const params = new URLSearchParams(window.location.search);
  let initialLang = params.get('lang');
  if (!initialLang) {
    try {
      initialLang = localStorage.getItem('tv_site_lang');
    } catch (_) {
      initialLang = null;
    }
  }
  applyLang(initialLang === 'en' ? 'en' : 'zh');
  renderComicAt(0);
  setStageMeta(0, false);
  updateScrollRail();
})();
