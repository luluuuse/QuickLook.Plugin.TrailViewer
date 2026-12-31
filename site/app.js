(() => {
  'use strict';

  const STRINGS = {
    zh: {
      pageTitle: '一瞥山 · TrailViewer — 按一下空格，山野即现',
      brandName: '一瞥山',
      navFormats: 'v1.76.0 · 6 种格式',
      navScenes: '实景',
      navFormatsLink: '格式',
      navInstall: '安装',
      navWebApp: '在线使用',
      navDownload: '下载',
      heroEyebrow: 'Windows QuickLook 插件 · 本地离线 · <span class="nowrap">GPL-3.0</span>',
      heroTitle: '按一下<wbr>空格，<wbr>山野<wbr>即现',
      heroSub:
        '不用打开复杂软件，在资源管理器按 Space，就能浏览、回放和无损编辑 6 种常见户外轨迹。',
      ctaDownload: '下载最新版本',
      ctaWebApp: '在线使用（免安装）',
      ctaInstall: '一分钟安装',
      metaOpenSource: 'GPL-3.0 开源',
      spaceOpen: '展开预览',
      spaceClose: '收起预览',
      openNewTab: '新窗口打开 ↗',
      openWebApp: '全屏工作台 ↗',
      viewerLoading: '正在载入实机预览…',
      file0Meta: '88.5 km · GPX · 67 航点',
      file1Meta: '31.3 km · KML · 118 航点',
      file2Meta: '16.4 km · FIT · 运动手表',
      stageHintClosed: '点选任意轨迹按 <kbd>Space</kbd> 预览，或直接拖入本地 GPX / KML / KMZ / FIT / TCX / GeoJSON 文件',
      stageHintOpen: '内嵌实时预览，支持缩放、坡度剖面与图源切换；按 <kbd>Space</kbd> 或点右上角收起',
      scenesHeading: '七个场景，一屏切换',
      tab0: '01 坡度剖面',
      tab1: '02 3D 回放',
      tab2: '03 航点相册',
      tab3: '04 分段心率',
      tab4: '05 多轨对比',
      tab5: '06 无损编辑',
      tab6: '07 年度回顾',
      zoomLabel: '点击查看原图 ↗',
      highlightsHeading: '界面克制，常用功能齐全',
      p1Title: '不离开资源管理器',
      p1Desc:
        '不用离开 Windows 资源管理器，按 Space 即刻预览，方向键连看相邻轨迹；常用操作以及中英文、公英制切换都能用键盘完成。',
      p2Title: '全本地运行，大文件也能直览',
      p2Desc:
        '最高支持 1088 MB 的离线图文 KMZ 直接预览；3D 地形按需加载、退出后释放显存，平时看图不额外占资源。',
      p3Title: '预览窗口也能做整理',
      p3Desc:
        '除了看图，还内置 ClimbPro 爬坡分析、剪辑拼接、DEM 补高程、吸附测距和 8 张 9:16 年度回顾海报，日常整理在一个窗口就能完成。',
      m1Label: '原生支持轨迹格式',
      m2Label: '内置与预设图源叠层',
      m3Label: 'KMZ 离线图文包上限',
      m4Label: '明暗与液态界面主题',
      formatsHeading: '6 种格式，开箱即读',
      formatsLead: '常见户外路线和运动手表格式选中就能看，也支持跨格式无损导出。',
      thFmt: '格式',
      thLimit: '单文件上限',
      thTrack: '轨迹与海拔',
      thHr: '逐点心率',
      thPhoto: '航点与照片',
      thSave: '编辑导出 / 原地覆写',
      tdGpxPhoto: '航点 + 外链照片',
      tdKmlPhoto: '航点 + 外链照片',
      tdKmzPhoto: '内嵌 (1000 张) + 外链',
      tdFitPhoto: '路线点 / 暂停拆段 / 室内摘要',
      tdTcxPhoto: '航点 (CoursePoint)',
      tdGeoHr: '✓ (扩展属性)',
      tdGeoPhoto: '点位与多边形区域',
      tdOverwrite: '导出 + 原地覆写 (.bak)',
      tdKmzSave: '离线打包覆写 (.bak)',
      tdExportOther: '另存为 GPX / KML / CSV 等',
      tdExportSelf: '另存为 TCX（需含时间戳）',
      tdExportGeo: '另存为 GeoJSON / CSV 等',
      installHeading: '一分钟完成安装',
      step1Title: '安装宿主 QuickLook',
      step1Desc: '已安装可跳过。运行下方 winget 命令，或直接从 Microsoft Store 获取。',
      step2Title: '下载最新 .qlplugin',
      step2Desc: '前往 GitHub Releases 或 GitCode 国内镜像，下载最新插件安装包。',
      step3Title: '选中按 Space 安装',
      step3Desc: '选中安装包按空格并重启 QuickLook，之后选中任意轨迹按空格即看。',
      copyBtn: '复制命令',
      copyPromptBtn: '复制提示词',
      copiedBtn: '已复制 ✓',
      installTabAgent: 'AI Agent 自动装',
      installTabWinget: '手动 winget',
      installAgentHint: '发给 Claude Code、Cursor、Codex、Antigravity 等具备终端能力的 AI 助手，自动完成安装与校验：',
      installAgentPrompt: [
        '请帮我在当前 Windows 电脑上安装「一瞥山（QuickLook.Plugin.TrailViewer）」轨迹预览插件：',
        '1. 检查是否已安装 QuickLook；若未安装，先征得我同意后运行 `winget install QL-Win.QuickLook` 安装。',
        '2. 从 GitHub Releases（https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/latest）获取最新版本的 `.qlplugin` 安装包；若网络不可达，改用 GitCode 国内镜像（https://gitcode.com/luluse/QuickLook.Plugin.TrailViewer/releases）。',
        '3. 核对官方发布的 SHA256 校验值无误后，用 QuickLook 打开 `.qlplugin` 完成安装（或按 QuickLook 插件目录规范解压安装）并重启 QuickLook。',
        '4. 完成后告诉我已安装的版本号，并提醒我在资源管理器中选中任意 GPX/KML/FIT 文件按空格键预览。',
      ].join('\n'),
      linkGhRelease: 'GitHub Releases ↗',
      linkGitcode: 'GitCode 国内镜像 ↗',
      linkUsage: '完整使用手册 ↗',
      manifesto: '「最好的轨迹工具，是让你不用打开的那个。」',
      footLeft: '一瞥山 · QuickLook.Plugin.TrailViewer · GPL-3.0 开源协议',
      footReleases: '发布页',
      footGitcode: 'GitCode 镜像',
      footDocs: '使用文档',
      themeTitleToDark: '切换暗色主题',
      themeTitleToLight: '切换浅色主题',
    },
    en: {
      pageTitle: 'TrailViewer — Press Space, See the Mountains',
      brandName: 'TrailViewer',
      navFormats: 'v1.76.0 · 6 formats',
      navScenes: 'Showcase',
      navFormatsLink: 'Formats',
      navInstall: 'Install',
      navWebApp: 'Web App',
      navDownload: 'Download',
      heroEyebrow: 'Windows QuickLook Plugin · Local · <span class="nowrap">GPL-3.0</span>',
      heroTitle: 'Press Space, see the mountains',
      heroSub:
        'Skip complex desktop mapping software. Press Space in Windows File Explorer to inspect, replay, and losslessly edit 6 outdoor trail formats.',
      ctaDownload: 'Download Latest',
      ctaWebApp: 'Try Online',
      ctaInstall: 'Install in 1 min',
      metaOpenSource: 'GPL-3.0 Open Source',
      spaceOpen: 'Preview',
      spaceClose: 'Close',
      openNewTab: 'Open in new tab ↗',
      openWebApp: 'Full-screen App ↗',
      viewerLoading: 'Loading live preview…',
      file0Meta: '88.5 km · GPX · 67 waypoints',
      file1Meta: '31.3 km · KML · 118 waypoints',
      file2Meta: '16.4 km · FIT · Sports watch',
      stageHintClosed: 'Select a sample & press <kbd>Space</kbd>, or drop local GPX / KML / KMZ / FIT / TCX / GeoJSON files here',
      stageHintOpen: 'Live embedded TrailViewer — zoom, inspect climbs, or press <kbd>Space</kbd> to close',
      scenesHeading: 'Seven scenes, one calm stage',
      tab0: '01 Climbs',
      tab1: '02 3D Replay',
      tab2: '03 Waypoints',
      tab3: '04 Splits & HR',
      tab4: '05 Compare',
      tab5: '06 Editor',
      tab6: '07 Recap',
      zoomLabel: 'View full resolution ↗',
      highlightsHeading: 'Quiet design, complete workflow',
      p1Title: 'Stay in File Explorer',
      p1Desc:
        'Press Space without leaving File Explorer, step through adjacent tracks with arrow keys, and switch language or metric/imperial units in place.',
      p2Title: 'Fast Local Engine',
      p2Desc:
        'Offline browsing for KMZ photo archives up to 1088 MB, and on-demand 3D relief that releases GPU memory on exit.',
      p3Title: 'Preview Becomes Workbench',
      p3Desc:
        'Beyond viewing: ClimbPro climbs, lossless trim & DEM elevation fill, snap measurement, and 8 portrait Annual Recap posters in one window.',
      m1Label: 'Native Trail Formats',
      m2Label: 'Built-in & Preset Maps',
      m3Label: 'Max KMZ Photo Archive',
      m4Label: 'Light, Dark & Glass Themes',
      formatsHeading: 'Six formats, ready out of the box',
      formatsLead: 'Inspect mainstream outdoor and watch formats directly, and export cleanly across formats.',
      thFmt: 'Format',
      thLimit: 'Max Size',
      thTrack: 'Track & Elev',
      thHr: 'Heart Rate',
      thPhoto: 'Waypoints & Photos',
      thSave: 'Edit Export / Overwrite',
      tdGpxPhoto: 'Waypoints + Linked photos',
      tdKmlPhoto: 'Waypoints + Linked photos',
      tdKmzPhoto: 'Embedded (1000) + Linked',
      tdFitPhoto: 'Course pts / Pause split / Indoor',
      tdTcxPhoto: 'Waypoints (CoursePoint)',
      tdGeoHr: '✓ (heartRates)',
      tdGeoPhoto: 'Points & Polygons',
      tdOverwrite: 'Export + In-place (.bak)',
      tdKmzSave: 'Offline archive (.bak)',
      tdExportOther: 'Save as GPX / KML / CSV…',
      tdExportSelf: 'Save as TCX (timestamps req.)',
      tdExportGeo: 'Save as GeoJSON / CSV…',
      installHeading: 'Install in one minute',
      step1Title: 'Install QuickLook',
      step1Desc: 'Skip if already installed. Run the winget command below or install from Microsoft Store.',
      step2Title: 'Download .qlplugin',
      step2Desc: 'Grab the latest release package from GitHub Releases or the GitCode mirror.',
      step3Title: 'Press Space to Install',
      step3Desc: 'Select the package, press Space, restart QuickLook, then press Space on any trail file.',
      copyBtn: 'Copy',
      copyPromptBtn: 'Copy Prompt',
      copiedBtn: 'Copied ✓',
      installTabAgent: 'AI Agent Install',
      installTabWinget: 'Manual winget',
      installAgentHint: 'Paste into Claude Code, Cursor, Codex, Antigravity, or any terminal-capable AI assistant:',
      installAgentPrompt: [
        'Please install the TrailViewer (QuickLook.Plugin.TrailViewer) plugin on this Windows PC:',
        '1. Check whether QuickLook is installed; if not, ask my confirmation before running `winget install QL-Win.QuickLook`.',
        '2. Download the latest `.qlplugin` package from GitHub Releases (https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/latest).',
        '3. Verify the official SHA256 checksum, install the `.qlplugin` via QuickLook (or extract to the QuickLook user plugin directory), and restart QuickLook.',
        '4. Report the installed version and remind me to select any GPX/KML/FIT file in Explorer and press Space to preview.',
      ].join('\n'),
      linkGhRelease: 'GitHub Releases ↗',
      linkGitcode: 'GitCode Mirror ↗',
      linkUsage: 'User Guide ↗',
      manifesto: '“The best trail viewer is the one you never have to open.”',
      footLeft: 'TrailViewer · QuickLook.Plugin.TrailViewer · GPL-3.0 Open Source',
      footReleases: 'Releases',
      footGitcode: 'GitCode Mirror',
      footDocs: 'Docs',
      themeTitleToDark: 'Switch to dark theme',
      themeTitleToLight: 'Switch to light theme',
    },
  };

  const VIEWER_VER = '41099f1e';

  const DEMO_TRACKS = [
    {
      file: 'meili-kora.gpx',
      ext: 'GPX',
      zhHeader: 'meili-kora.gpx · 88.5 km · 梅里雪山',
      enHeader: 'meili-kora.gpx · 88.5 km · Meili Snow Mountain Kora',
    },
    {
      file: 'jiuhuashan-traverse.kml',
      ext: 'KML',
      zhHeader: 'jiuhuashan-traverse.kml · 31.3 km · 九华山南北穿',
      enHeader: 'jiuhuashan-traverse.kml · 31.3 km · Jiuhuashan Traverse',
    },
    {
      file: 'shizikou-loop.fit',
      ext: 'FIT',
      zhHeader: 'shizikou-loop.fit · 16.4 km · 狮子口环线',
      enHeader: 'shizikou-loop.fit · 16.4 km · Shizikou Loop',
    },
  ];

  const SCENES = [
    {
      light: { img: 'assets/case-climbpro-light.webp', fullImg: 'assets/case-climbpro-light-full.webp' },
      dark: { img: 'assets/case-climbpro-dark.webp', fullImg: 'assets/case-climbpro-dark-full.webp' },
      zh: {
        title: '自动标出主爬坡段，看清整条海拔剖面',
        badge: { light: 'ClimbPro · 瑞士纸境 · 多日分段 D1/D2', dark: 'ClimbPro · 冷岩墨 · 多日分段 D1/D2' },
        desc: '自动识别主爬坡段并按坡度上色，支持区间刷选、离线日照带和多日行程自动拆段，出发前就能看清难点位置。',
        alt: 'ClimbPro 主爬坡段与多日海拔剖面实机截图',
      },
      en: {
        title: 'Read every climb on a crisp elevation profile',
        badge: { light: 'ClimbPro · Swiss Paper · Multi-day D1/D2', dark: 'ClimbPro · Cool Slate · Multi-day D1/D2' },
        desc: 'Automatic slope-colored ClimbPro segments, range brushing, offline solar bands, and multi-day camp splits before you hit the trail.',
        alt: 'ClimbPro major climbs and elevation profile screenshot',
      },
    },
    {
      light: { img: 'assets/case-3d-light.webp', fullImg: 'assets/case-3d-light-full.webp' },
      dark: { img: 'assets/case-3d-dark.webp', fullImg: 'assets/case-3d-dark-full.webp' },
      zh: {
        title: '3D 地形贴合，沿线动态回放',
        badge: { light: '3D 地形 · 液态玻璃亮色 · 6 款动态图标', dark: '3D 卫星 · 液态玻璃暗色 · 6 款动态图标' },
        desc: '一键切换到全球 3D 地形并贴合当前图层，支持 H/J/K 调速回放、镜头跟随和 6 款 3D 图标，退出后自动释放显存。',
        alt: '3D 地形与动态回放跟拍实机截图',
      },
      en: {
        title: 'True 3D terrain with smooth dynamic playback',
        badge: { light: '3D Relief · Liquid Glass Light · 6 Markers', dark: '3D Satellite · Liquid Glass Dark · 6 Markers' },
        desc: 'Drape any map layer onto real global elevation with H/J/K shuttle playback, elastic camera follow, and 6 animated 3D markers.',
        alt: '3D terrain and dynamic hiker playback screenshot',
      },
    },
    {
      light: { img: 'assets/case-waypoints-light.webp', fullImg: 'assets/case-waypoints-light-full.webp' },
      dark: { img: 'assets/case-waypoints-dark.webp', fullImg: 'assets/case-waypoints-dark-full.webp' },
      zh: {
        title: '航点相册与语义筛选，补给下撤不漏看',
        badge: { light: '极昼冰白 · 4:3 照片卡 · 800% 灯箱', dark: '液态玻璃 · 4:3 照片卡 · 800% 灯箱' },
        desc: '按路线顺序查看航点图钉和 4:3 竖幅照片卡片，点开可放大至 800%；本地自动归类水源、营地、补给、危险和下撤点。',
        alt: '航点照片卡片与补给语义筛选实机截图',
      },
      en: {
        title: 'Waypoint photo cards & supply semantics',
        badge: { light: 'Nordic Ice · 4:3 Cards · 800% Lightbox', dark: 'Liquid Glass · 4:3 Cards · 800% Lightbox' },
        desc: 'Browse route-ordered pins and portrait 4:3 photo cards with an 800% lightbox, and filter water, camp, supply, hazard, and bailout tags locally.',
        alt: 'Waypoint photo cards and supply filter screenshot',
      },
    },
    {
      light: { img: 'assets/case-splits-light.webp', fullImg: 'assets/case-splits-light-full.webp' },
      dark: { img: 'assets/case-splits-dark.webp', fullImg: 'assets/case-splits-dark-full.webp' },
      zh: {
        title: '每公里分段与心率，配速变化一眼看清',
        badge: { light: '瑞士纸境 · 排序比例条 · 逐点心率', dark: '林海松绿 · 排序比例条 · 逐点心率' },
        desc: '展开查看每公里耗时、爬升、心率、运动速度和垂直速度，点击表头即可排序，选中行会在地图和海拔剖面上同步高亮。',
        alt: '每公里分段表、爬升排序与地图剖面联动实机截图',
      },
      en: {
        title: 'Per-kilometer splits & heart rate in sync',
        badge: { light: 'Swiss Paper · Sortable Bars · Heart Rate', dark: 'Forest Pine · Sortable Bars · Heart Rate' },
        desc: 'Inspect per-km duration, gain, heart rate, moving speed, and vertical rate with sortable inline bars linked to the map and profile.',
        alt: 'Per-kilometer splits table sorted by climb with map highlight',
      },
    },
    {
      light: { img: 'assets/case-compare-light.webp', fullImg: 'assets/case-compare-light-full.webp' },
      dark: { img: 'assets/case-compare-dark.webp', fullImg: 'assets/case-compare-dark-full.webp' },
      zh: {
        title: '多条轨迹同屏叠加，2D / 3D 同步对比',
        badge: { light: '极昼冰白 · 3D 地形混叠 · 里程爬升差', dark: '液态玻璃 · 3D 卫星混叠 · 里程爬升差' },
        desc: '可叠入多条参考轨迹做只读对比，2D 和 3D 视图同步以不同颜色显示，顶部对比条直接给出里程与爬升差值。',
        alt: '3D 视图多轨迹叠加对比与里程爬升差实机截图',
      },
      en: {
        title: 'Overlay reference tracks in 2D and 3D',
        badge: { light: 'Nordic Ice · 3D Overlay · Delta Bar', dark: 'Liquid Glass · 3D Overlay · Delta Bar' },
        desc: 'Compare multiple reference routes side by side across 2D and 3D views with a floating distance and elevation delta bar.',
        alt: 'Multi-track 3D overlay comparison screenshot',
      },
    },
    {
      light: { img: 'assets/case-editor-light.webp', fullImg: 'assets/case-editor-light-full.webp' },
      dark: { img: 'assets/case-editor-dark.webp', fullImg: 'assets/case-editor-dark-full.webp' },
      zh: {
        title: '原地无损编辑，裁剪与补海拔直接完成',
        badge: { light: '瑞士纸境 · 裁剪拆分 · 自动 .bak 备份', dark: '荒漠琥珀 · 裁剪拆分 · 自动 .bak 备份' },
        desc: '支持在剖面上拖柄裁剪、点击拆分、拼接外部轨迹、清理漂移点以及用 DEM 补全高程，兼容 40 套图源，覆写前自动保留 .bak 备份。',
        alt: '无损轨迹编辑器剖面裁剪与导出实机截图',
      },
      en: {
        title: 'Non-destructive editing without leaving preview',
        badge: { light: 'Swiss Paper · Trim & Split · .bak Safety', dark: 'Desert Amber · Trim & Split · .bak Safety' },
        desc: 'Trim on the profile, split or splice tracks, clean GPS drift, fill elevation via DEM, and export to 6 formats with automatic .bak backups.',
        alt: 'Non-destructive trail editor screenshot',
      },
    },
    {
      light: { img: 'assets/case-recap-light.webp', fullImg: 'assets/case-recap-light-full.webp' },
      dark: { img: 'assets/case-recap-dark.webp', fullImg: 'assets/case-recap-dark-full.webp' },
      zh: {
        title: '年度轨迹回顾，一年山野一屏成图',
        badge: { light: '极昼冰白 · 8 张 9:16 海报 · 瑞士纸白', dark: '冷岩墨 · 8 张 9:16 海报 · 夜幕深蓝' },
        desc: '叠入多条轨迹即可全屏生成 8 张 1080×1920 登山路牌海报，包含足迹地图、52 周热力图、巅峰一役和徒步画像，支持隐藏隐私位置并导出 PNG。',
        alt: '全屏年度轨迹回顾 8 张路牌海报实机截图',
      },
      en: {
        title: 'Full-screen Annual Recap in 8 portrait posters',
        badge: { light: 'Nordic Ice · 8 Posters · Swiss Light', dark: 'Cool Slate · 8 Posters · Midnight' },
        desc: 'Overlay multiple tracks to auto-clean vehicle tails and generate 8 1080×1920 trail posters with 4 themes, Privacy Mode, and PNG export.',
        alt: 'Full-screen Annual Recap 8 posters screenshot',
      },
    },
  ];

  let currentLang = document.documentElement.lang === 'en' ? 'en' : 'zh';
  let selectedFile = 0;
  let stageOpen = false;
  let currentScene = 0;

  // ---------- Theme Management ----------
  const themeToggle = document.getElementById('themeToggle');
  const darkMql = window.matchMedia('(prefers-color-scheme: dark)');

  function getSavedTheme() {
    try {
      const t = localStorage.getItem('tv_site_theme');
      return t === 'dark' || t === 'light' ? t : null;
    } catch (_) {
      return null;
    }
  }

  function applyTheme(theme, persist) {
    const prev = document.documentElement.dataset.theme;
    const resolved = theme === 'dark' ? 'dark' : 'light';
    const changed = Boolean(prev && prev !== resolved);
    document.documentElement.dataset.theme = resolved;
    const dict = STRINGS[currentLang];
    const label = resolved === 'dark' ? dict.themeTitleToLight : dict.themeTitleToDark;
    themeToggle.setAttribute('aria-label', label);
    themeToggle.setAttribute('title', label);
    if (persist) {
      try {
        localStorage.setItem('tv_site_theme', resolved);
      } catch (_) {}
    }
    syncViewerIframe();
    if (typeof syncSceneForTheme === 'function') {
      syncSceneForTheme(changed);
    }
  }

  themeToggle.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next, true);
  });

  darkMql.addEventListener('change', (e) => {
    if (!getSavedTheme()) {
      applyTheme(e.matches ? 'dark' : 'light', false);
    }
  });

  // ---------- Motion Preferences & Segmented Thumb Helper ----------
  const reducedMotionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointerMql = window.matchMedia('(hover: hover) and (pointer: fine)');
  const prefersReducedMotion = () => reducedMotionMql.matches;

  function updateSegThumb(container, activeBtn, instant) {
    if (!container || !activeBtn) return;
    const thumb = container.querySelector('.seg-thumb');
    if (!thumb || activeBtn.offsetWidth === 0) return;

    const snap = Boolean(instant || prefersReducedMotion());
    if (snap) thumb.classList.add('is-instant');

    thumb.style.width = `${activeBtn.offsetWidth}px`;
    thumb.style.height = `${activeBtn.offsetHeight}px`;
    thumb.style.transform = `translate3d(${activeBtn.offsetLeft}px, ${activeBtn.offsetTop}px, 0)`;
    container.classList.add('has-thumb');

    if (snap) {
      void thumb.offsetWidth;
      window.requestAnimationFrame(() => thumb.classList.remove('is-instant'));
    }
  }

  // ---------- Single Panoramic Mountain Watermark ----------
  const heroTopo = document.getElementById('heroTopo');
  let topoRendered = false;

  function renderHeroTopo() {
    const peak = window.TRAILVIEWER_TOPO && window.TRAILVIEWER_TOPO.hero;
    if (!heroTopo || !peak) return;
    const peakName = currentLang === 'en' ? peak.en : peak.zh;
    const metaText = `${peakName} · ${peak.elev} · ${peak.coord}`;

    if (topoRendered) {
      const metaEl = heroTopo.querySelector('.hero-topo-meta');
      if (metaEl) metaEl.textContent = metaText;
      return;
    }

    const paths = peak.paths
      .map((item, idx) => {
        const isAccent = idx === peak.accentIdx;
        const delay = idx * 52;
        const mask = item.maskD
          ? `<path class="topo-mask" style="--topo-delay: ${delay}ms" d="${item.maskD}" fill="var(--bg)" fill-opacity="0.82"/>`
          : '';
        const stroke = isAccent ? 'var(--topo-accent)' : 'var(--topo-stroke)';
        const width = isAccent ? '1.35' : '1.0';
        return `${mask}<path class="topo-line" style="--topo-delay: ${delay}ms" d="${item.d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
      })
      .join('');

    heroTopo.innerHTML = `
      <svg viewBox="0 0 ${peak.width} ${peak.height}" preserveAspectRatio="xMidYMid meet">
        ${paths}
      </svg>
      <div class="hero-topo-meta">${metaText}</div>
    `;
    topoRendered = true;

    if (prefersReducedMotion()) {
      heroTopo.classList.add('is-drawn');
      return;
    }

    heroTopo.querySelectorAll('.topo-line').forEach((pathEl) => {
      try {
        const len = Math.ceil(pathEl.getTotalLength());
        pathEl.style.strokeDasharray = String(len);
        pathEl.style.strokeDashoffset = String(len);
      } catch (_) {}
    });

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        heroTopo.classList.add('is-drawn');
      });
    });
  }

  // ---------- Interactive Spacebar Stage (Lazy Embedded Real TrailViewer) ----------
  const spaceStage = document.getElementById('spaceStage');
  const stagePath = document.getElementById('stagePath');
  const stageExpandedTools = document.getElementById('stageExpandedTools');
  const stagePillsWrap = document.getElementById('stagePills');
  const stageExtLink = document.getElementById('stageExtLink');
  const spaceTrigger = document.getElementById('spaceTrigger');
  const spaceTriggerLabel = document.getElementById('spaceTriggerLabel');
  const explorerView = document.getElementById('explorerView');
  const previewView = document.getElementById('previewView');
  const viewerFrameWrap = document.getElementById('viewerFrameWrap');
  const viewerLoading = document.getElementById('viewerLoading');
  const explorerRows = Array.from(document.querySelectorAll('.explorer-row'));
  const stagePills = Array.from(document.querySelectorAll('.stage-pill'));

  let viewerIframe = null;
  let loadedViewerUrl = '';
  let triggerPulseTimer = null;
  let stageHaloTimer = null;
  let stageScrollSyncTimer = null;
  let wasStageOpen = false;

  function pulseSpaceTrigger(withStageHalo) {
    if (prefersReducedMotion()) return;
    spaceTrigger.classList.remove('is-pressing');
    void spaceTrigger.offsetWidth;
    spaceTrigger.classList.add('is-pressing');
    window.clearTimeout(triggerPulseTimer);
    triggerPulseTimer = window.setTimeout(() => {
      spaceTrigger.classList.remove('is-pressing');
    }, 180);

    if (withStageHalo) {
      spaceStage.classList.remove('is-pulsing');
      void spaceStage.offsetWidth;
      spaceStage.classList.add('is-pulsing');
      window.clearTimeout(stageHaloTimer);
      stageHaloTimer = window.setTimeout(() => {
        spaceStage.classList.remove('is-pulsing');
      }, 540);
    }
  }

  const BRIDGE_CHANNEL = 'trailviewer-bridge';
  const BRIDGE_VERSION = 1;
  const LOCAL_ALLOWED_EXTS = new Set(['gpx', 'kml', 'kmz', 'fit', 'tcx', 'geojson']);
  let localStagePayload = null;
  let localStageSeq = 0;

  function buildViewerUrl(trackIndex) {
    const viewerTheme = document.documentElement.dataset.theme === 'dark' ? 'slate' : 'swiss';
    if (localStagePayload) {
      return (
        `demo/viewer/index.html?mode=local` +
        `&lang=${currentLang}` +
        `&theme=${viewerTheme}` +
        `&suggestRegion=0&ver=${VIEWER_VER}&r=${localStagePayload.seq}`
      );
    }
    const track = DEMO_TRACKS[trackIndex] || DEMO_TRACKS[0];
    return (
      `demo/viewer/index.html?src=../tracks/${encodeURIComponent(track.file)}` +
      `&name=${encodeURIComponent(track.file)}` +
      `&lang=${currentLang}` +
      `&theme=${viewerTheme}` +
      `&suggestRegion=0&ver=${VIEWER_VER}`
    );
  }

  function ensureViewerIframe() {
    if (viewerIframe) return viewerIframe;
    const iframe = document.createElement('iframe');
    iframe.className = 'viewer-iframe';
    iframe.id = 'viewerIframe';
    iframe.setAttribute('title', 'TrailViewer Live Preview');
    iframe.setAttribute('allow', 'fullscreen; clipboard-write; geolocation');
    iframe.addEventListener('load', () => {
      viewerLoading.classList.add('is-hidden');
      iframe.classList.add('is-ready');
    });
    viewerFrameWrap.appendChild(iframe);
    viewerIframe = iframe;
    return iframe;
  }

  function syncViewerIframe() {
    if (!stageExtLink) return;
    const nextUrl = buildViewerUrl(selectedFile);
    const dict = STRINGS[currentLang];
    stageExtLink.setAttribute('href', localStagePayload ? 'app/' : nextUrl);
    stageExtLink.textContent = localStagePayload ? dict.openWebApp : dict.openNewTab;
    if (!stageOpen) return;
    const iframe = ensureViewerIframe();
    if (loadedViewerUrl === nextUrl) return;
    loadedViewerUrl = nextUrl;
    iframe.classList.remove('is-ready');
    viewerLoading.classList.remove('is-hidden');
    iframe.src = nextUrl;
  }

  function openDroppedItemsInStage(items) {
    const valid = items.filter((item) => item && item.bytes && item.bytes.byteLength > 0);
    if (valid.length === 0) return;
    const primary = valid[0];
    const dot = String(primary.name || '').lastIndexOf('.');
    const ext = dot > 0 ? String(primary.name).slice(dot + 1).toLowerCase() : '';
    const format = LOCAL_ALLOWED_EXTS.has(ext) ? ext : 'gpx';
    localStageSeq += 1;
    localStagePayload = {
      seq: localStageSeq,
      requestId: `hero-local-${localStageSeq}`,
      fileName: primary.name || `track.${format}`,
      format,
      bytes: primary.bytes,
      extraFiles: valid.slice(1).map((item) => ({ name: item.name, bytes: item.bytes })),
    };
    stageOpen = true;
    pulseSpaceTrigger(true);
    renderStage();
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return;
    if (!viewerIframe || event.source !== viewerIframe.contentWindow) return;
    const data = event.data;
    if (!data || data.channel !== BRIDGE_CHANNEL || data.version !== BRIDGE_VERSION) return;
    if (data.type === 'trailviewer:ready' && localStagePayload) {
      viewerIframe.contentWindow.postMessage({
        channel: BRIDGE_CHANNEL,
        version: BRIDGE_VERSION,
        type: 'trailviewer:load',
        requestId: localStagePayload.requestId,
        fileName: localStagePayload.fileName,
        format: localStagePayload.format,
        bytes: localStagePayload.bytes,
        extraFiles: localStagePayload.extraFiles,
      }, window.location.origin);
      return;
    }
    if (data.type === 'trailviewer:open-local' && Array.isArray(data.files) && data.files.length > 0) {
      const items = [];
      for (const item of data.files) {
        if (!item) continue;
        const bytes = item.bytes instanceof Uint8Array
          ? item.bytes
          : (item.bytes instanceof ArrayBuffer ? new Uint8Array(item.bytes) : null);
        if (!bytes || bytes.byteLength === 0) continue;
        items.push({ name: String(item.name || 'track.gpx'), bytes });
      }
      if (items.length > 0) openDroppedItemsInStage(items);
    }
  });

  function renderStage(options) {
    const opts = options || {};
    const track = DEMO_TRACKS[selectedFile] || DEMO_TRACKS[0];
    const dict = STRINGS[currentLang];
    const toggled = stageOpen !== wasStageOpen;
    const justOpened = stageOpen && !wasStageOpen;
    wasStageOpen = stageOpen;
    if (justOpened) {
      try { window.umami?.track?.('open-webapp', { via: 'spacebar' }); } catch (_) {}
    }

    spaceStage.dataset.open = String(stageOpen);
    spaceTrigger.setAttribute('aria-pressed', String(stageOpen));
    spaceTriggerLabel.textContent = stageOpen ? dict.spaceClose : dict.spaceOpen;
    if (stageOpen && localStagePayload) {
      const extraCount = localStagePayload.extraFiles.length;
      stagePath.textContent = extraCount > 0
        ? `${localStagePayload.fileName} (+${extraCount})`
        : localStagePayload.fileName;
    } else {
      stagePath.textContent = stageOpen
        ? (currentLang === 'en' ? track.enHeader : track.zhHeader)
        : 'D:\\Trails\\2026-Archive\\';
    }

    stageExpandedTools.hidden = !stageOpen;
    explorerView.hidden = stageOpen;
    previewView.hidden = !stageOpen;

    explorerRows.forEach((row, idx) => {
      const active = idx === selectedFile;
      row.classList.toggle('is-selected', active);
      row.setAttribute('aria-selected', String(active));
    });

    stagePills.forEach((pill, idx) => {
      const active = !localStagePayload && idx === selectedFile;
      pill.classList.toggle('is-active', active);
      pill.setAttribute('aria-pressed', String(active));
    });

    if (stageOpen && !localStagePayload) {
      updateSegThumb(stagePillsWrap, stagePills[selectedFile], justOpened || Boolean(opts.instantThumb));
    }

    syncViewerIframe();

    if (toggled) {
      scheduleScrollUpdate();
      window.clearTimeout(stageScrollSyncTimer);
      stageScrollSyncTimer = window.setTimeout(scheduleScrollUpdate, 380);
    }
  }

  let stageDragDepth = 0;
  const isFileDrag = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
  spaceStage.addEventListener('dragenter', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    stageDragDepth += 1;
    spaceStage.classList.add('is-dragover');
  });
  spaceStage.addEventListener('dragover', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  spaceStage.addEventListener('dragleave', (e) => {
    if (!isFileDrag(e)) return;
    stageDragDepth = Math.max(0, stageDragDepth - 1);
    if (stageDragDepth === 0) spaceStage.classList.remove('is-dragover');
  });
  spaceStage.addEventListener('drop', async (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    stageDragDepth = 0;
    spaceStage.classList.remove('is-dragover');
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length === 0) return;
    const items = [];
    for (const f of files) {
      items.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    }
    openDroppedItemsInStage(items);
  });

  spaceTrigger.addEventListener('click', () => {
    stageOpen = !stageOpen;
    pulseSpaceTrigger(stageOpen);
    renderStage();
  });

  explorerRows.forEach((row) => {
    row.addEventListener('click', () => {
      localStagePayload = null;
      const idx = Number(row.dataset.file);
      if (idx === selectedFile) {
        stageOpen = true;
        pulseSpaceTrigger(true);
      } else {
        selectedFile = idx;
      }
      renderStage();
    });

    row.addEventListener('dblclick', () => {
      selectedFile = Number(row.dataset.file);
      stageOpen = true;
      pulseSpaceTrigger(true);
      renderStage();
    });

    row.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        selectedFile = (selectedFile + delta + explorerRows.length) % explorerRows.length;
        renderStage();
        explorerRows[selectedFile].focus({ preventScroll: true });
      }
    });
  });

  stagePills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const idx = Number(pill.dataset.file);
      if (!localStagePayload && idx === selectedFile && stageOpen) return;
      localStagePayload = null;
      selectedFile = idx;
      renderStage();
    });
  });

  // ---------- 7-Scene Interactive Showcase Switcher ----------
  const sceneTabsWrap = document.getElementById('sceneTabs');
  const sceneTabs = Array.from(document.querySelectorAll('.scene-tab'));
  const sceneFrame = document.getElementById('sceneLightboxLink');
  const showcaseCopy = document.getElementById('showcaseCopy');
  const sceneImg = document.getElementById('sceneImg');
  const sceneTitle = document.getElementById('sceneTitle');
  const sceneBadge = document.getElementById('sceneBadge');
  const sceneDesc = document.getElementById('sceneDesc');
  const sceneCounter = document.getElementById('sceneCounter');
  const scenePrev = document.getElementById('scenePrev');
  const sceneNext = document.getElementById('sceneNext');
  const prefetchedImages = new Set();
  let swapTimer = null;
  let swapRaf = 0;
  let swapImgFallbackTimer = null;
  let themeSwapTimer = null;
  let sceneSwapSeq = 0;
  let sceneInitialized = false;

  function getSiteTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function sceneMedia(item) {
    if (!item) return { img: '', fullImg: '' };
    return item[getSiteTheme()] || item.light || item;
  }

  function sceneBadgeText(copy) {
    if (!copy) return '';
    if (typeof copy.badge === 'string') return copy.badge;
    const mode = getSiteTheme();
    return (copy.badge && (copy.badge[mode] || copy.badge.light)) || '';
  }

  function prefetchImage(url) {
    if (!url || prefetchedImages.has(url)) return;
    prefetchedImages.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }

  function clearSceneAnimClasses() {
    sceneFrame.classList.remove(
      'is-swapping-next',
      'is-swapping-prev',
      'is-entering-next',
      'is-entering-prev',
      'is-theme-swapping',
    );
    if (showcaseCopy) {
      showcaseCopy.classList.remove('is-swapping-next', 'is-swapping-prev', 'is-entering-next', 'is-entering-prev');
    }
  }

  function applySceneContent(item, copy) {
    const media = sceneMedia(item);
    sceneTitle.textContent = copy.title;
    sceneBadge.textContent = sceneBadgeText(copy);
    sceneDesc.textContent = copy.desc;
    sceneCounter.textContent = `${String(currentScene + 1).padStart(2, '0')} / ${String(SCENES.length).padStart(2, '0')}`;
    sceneFrame.setAttribute('href', media.fullImg || media.img);
    if (sceneImg.getAttribute('src') !== media.img) {
      sceneImg.src = media.img;
    }
    sceneImg.alt = copy.alt;
  }

  function syncSceneForTheme(animate) {
    if (!sceneInitialized) return;
    const item = SCENES[currentScene];
    if (!item) return;
    const copy = item[currentLang];
    const media = sceneMedia(item);
    const fullSrc = media.fullImg || media.img;

    window.clearTimeout(themeSwapTimer);
    if (!animate || prefersReducedMotion()) {
      sceneFrame.classList.remove('is-theme-swapping');
      applySceneContent(item, copy);
    } else {
      const seq = ++sceneSwapSeq;
      sceneFrame.classList.add('is-theme-swapping');
      themeSwapTimer = window.setTimeout(() => {
        if (seq !== sceneSwapSeq) return;
        applySceneContent(item, copy);
        const done = () => {
          if (seq !== sceneSwapSeq) return;
          sceneFrame.classList.remove('is-theme-swapping');
        };
        if (sceneImg.complete && sceneImg.naturalWidth > 0) {
          window.requestAnimationFrame(done);
        } else {
          sceneImg.addEventListener('load', done, { once: true });
          sceneImg.addEventListener('error', done, { once: true });
          themeSwapTimer = window.setTimeout(done, 800);
        }
      }, 95);
    }

    if (lightbox && !lightbox.hidden && lightbox.classList.contains('is-open')) {
      lightboxImg.src = fullSrc;
      lightboxImg.alt = copy.alt;
    }
  }

  function renderScene(animate, direction) {
    sceneInitialized = true;
    const item = SCENES[currentScene];
    const copy = item[currentLang];
    const dir = direction === -1 ? -1 : 1;
    const seq = ++sceneSwapSeq;

    sceneTabs.forEach((tab, idx) => {
      const on = idx === currentScene;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', String(on));
    });

    const activeTab = sceneTabs[currentScene];
    updateSegThumb(sceneTabsWrap, activeTab, !animate);
    if (
      animate &&
      activeTab &&
      sceneTabsWrap &&
      sceneTabsWrap.scrollWidth > sceneTabsWrap.clientWidth + 2 &&
      typeof activeTab.scrollIntoView === 'function'
    ) {
      activeTab.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'nearest',
        inline: 'nearest',
      });
    }

    window.clearTimeout(swapTimer);
    window.clearTimeout(swapImgFallbackTimer);
    if (swapRaf) {
      window.cancelAnimationFrame(swapRaf);
      swapRaf = 0;
    }

    if (!animate || prefersReducedMotion()) {
      clearSceneAnimClasses();
      applySceneContent(item, copy);
      return;
    }

    const outClass = dir > 0 ? 'is-swapping-next' : 'is-swapping-prev';
    const inClass = dir > 0 ? 'is-entering-next' : 'is-entering-prev';

    clearSceneAnimClasses();
    sceneFrame.classList.add(outClass);
    if (showcaseCopy) showcaseCopy.classList.add(outClass);

    swapTimer = window.setTimeout(() => {
      if (seq !== sceneSwapSeq) return;
      applySceneContent(item, copy);
      sceneFrame.classList.remove(outClass);
      sceneFrame.classList.add(inClass);
      if (showcaseCopy) {
        showcaseCopy.classList.remove(outClass);
        showcaseCopy.classList.add(inClass);
      }
      void sceneFrame.offsetWidth;

      const revealImage = () => {
        if (seq !== sceneSwapSeq) return;
        window.clearTimeout(swapImgFallbackTimer);
        const finishReveal = () => {
          if (seq !== sceneSwapSeq) return;
          window.requestAnimationFrame(() => {
            if (seq !== sceneSwapSeq) return;
            sceneFrame.classList.remove(inClass);
          });
        };
        if (typeof sceneImg.decode === 'function') {
          sceneImg.decode().then(finishReveal, finishReveal);
        } else {
          finishReveal();
        }
      };

      // Quietly prefetch adjacent scene screenshots so next/prev switches stay instant
      const nextScene = SCENES[(currentScene + 1) % SCENES.length];
      const prevScene = SCENES[(currentScene - 1 + SCENES.length) % SCENES.length];
      if (nextScene) prefetchImage(sceneMedia(nextScene).img);
      if (prevScene) prefetchImage(sceneMedia(prevScene).img);

      swapRaf = window.requestAnimationFrame(() => {
        if (seq !== sceneSwapSeq) return;
        if (showcaseCopy) showcaseCopy.classList.remove(inClass);
        swapRaf = 0;
        if (sceneImg.complete && sceneImg.naturalWidth > 0) {
          revealImage();
        }
      });

      if (!(sceneImg.complete && sceneImg.naturalWidth > 0)) {
        sceneImg.addEventListener('load', revealImage, { once: true });
        sceneImg.addEventListener('error', revealImage, { once: true });
        swapImgFallbackTimer = window.setTimeout(revealImage, 1200);
      }
    }, 135);
  }

  sceneTabs.forEach((tab) => {
    const warmTabImage = () => {
      const idx = Number(tab.dataset.scene);
      if (SCENES[idx]) prefetchImage(sceneMedia(SCENES[idx]).img);
    };
    tab.addEventListener('pointerenter', warmTabImage, { passive: true });
    tab.addEventListener('focus', warmTabImage);

    tab.addEventListener('click', () => {
      const idx = Number(tab.dataset.scene);
      if (idx === currentScene) return;
      const dir = idx > currentScene ? 1 : -1;
      currentScene = idx;
      renderScene(true, dir);
    });

    tab.addEventListener('keydown', (e) => {
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (currentScene + 1) % SCENES.length;
      else if (e.key === 'ArrowLeft') nextIdx = (currentScene - 1 + SCENES.length) % SCENES.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = SCENES.length - 1;
      if (nextIdx < 0) return;
      e.preventDefault();
      if (nextIdx !== currentScene) {
        const dir = e.key === 'ArrowLeft' || nextIdx < currentScene ? -1 : 1;
        currentScene = nextIdx;
        renderScene(true, dir);
      }
      sceneTabs[currentScene].focus({ preventScroll: true });
    });
  });

  const warmPrevScene = () => {
    const prev = SCENES[(currentScene - 1 + SCENES.length) % SCENES.length];
    if (prev) prefetchImage(sceneMedia(prev).img);
  };
  const warmNextScene = () => {
    const next = SCENES[(currentScene + 1) % SCENES.length];
    if (next) prefetchImage(sceneMedia(next).img);
  };
  const warmCurrentFull = () => {
    const item = SCENES[currentScene];
    const media = sceneMedia(item);
    if (media.fullImg) prefetchImage(media.fullImg);
  };

  scenePrev.addEventListener('pointerenter', warmPrevScene, { passive: true });
  scenePrev.addEventListener('focus', warmPrevScene);
  sceneNext.addEventListener('pointerenter', warmNextScene, { passive: true });
  sceneNext.addEventListener('focus', warmNextScene);
  sceneFrame.addEventListener('pointerenter', warmCurrentFull, { passive: true });
  sceneFrame.addEventListener('focus', warmCurrentFull);

  scenePrev.addEventListener('click', () => {
    currentScene = (currentScene - 1 + SCENES.length) % SCENES.length;
    renderScene(true, -1);
  });

  sceneNext.addEventListener('click', () => {
    currentScene = (currentScene + 1) % SCENES.length;
    renderScene(true, 1);
  });

  // ---------- Lightbox (Smooth Enter, Exit & Scene Stepping) ----------
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxClose = document.getElementById('lightboxClose');
  let lightboxCloseTimer = null;
  let lightboxSwapTimer = null;
  let lightboxSwapSeq = 0;

  function openLightbox(src, alt) {
    window.clearTimeout(lightboxCloseTimer);
    window.clearTimeout(lightboxSwapTimer);
    lightboxImg.classList.remove('is-swapping');
    const alreadyLocked = document.body.style.overflow === 'hidden';
    const scrollbarW = alreadyLocked ? 0 : (window.innerWidth - document.documentElement.clientWidth);
    lightboxImg.src = src;
    lightboxImg.alt = alt;
    lightbox.hidden = false;
    document.body.style.overflow = 'hidden';
    if (!alreadyLocked && scrollbarW > 0) {
      document.body.style.paddingRight = `${scrollbarW}px`;
    }
    void lightbox.offsetWidth;
    lightbox.classList.add('is-open');
    lightboxClose.focus({ preventScroll: true });
  }

  function stepLightboxScene(delta) {
    if (lightbox.hidden || !lightbox.classList.contains('is-open')) return;
    currentScene = (currentScene + delta + SCENES.length) % SCENES.length;
    renderScene(false);
    const item = SCENES[currentScene];
    const copy = item[currentLang];
    const seq = ++lightboxSwapSeq;
    window.clearTimeout(lightboxSwapTimer);

    const media = sceneMedia(item);
    const fullSrc = media.fullImg || media.img;
    if (prefersReducedMotion()) {
      lightboxImg.classList.remove('is-swapping');
      lightboxImg.src = fullSrc;
      lightboxImg.alt = copy.alt;
      return;
    }

    lightboxImg.classList.add('is-swapping');
    lightboxSwapTimer = window.setTimeout(() => {
      if (seq !== lightboxSwapSeq || lightbox.hidden) return;
      lightboxImg.src = fullSrc;
      lightboxImg.alt = copy.alt;
      const done = () => {
        if (seq !== lightboxSwapSeq) return;
        lightboxImg.classList.remove('is-swapping');
      };
      if (lightboxImg.complete && lightboxImg.naturalWidth > 0) {
        window.requestAnimationFrame(done);
      } else {
        lightboxImg.addEventListener('load', done, { once: true });
        lightboxImg.addEventListener('error', done, { once: true });
      }
    }, 110);
  }

  function closeLightbox() {
    if (lightbox.hidden || !lightbox.classList.contains('is-open')) return;
    lightbox.classList.remove('is-open');
    window.clearTimeout(lightboxCloseTimer);
    window.clearTimeout(lightboxSwapTimer);
    lightboxImg.classList.remove('is-swapping');

    const finalize = () => {
      lightbox.hidden = true;
      lightboxImg.src = '';
      document.body.style.overflow = '';
      document.body.style.paddingRight = '';
    };

    if (prefersReducedMotion()) {
      finalize();
    } else {
      lightboxCloseTimer = window.setTimeout(finalize, 240);
    }

    if (sceneFrame && typeof sceneFrame.focus === 'function') {
      sceneFrame.focus({ preventScroll: true });
    }
  }

  sceneFrame.addEventListener('click', (e) => {
    e.preventDefault();
    openLightbox(sceneFrame.getAttribute('href'), sceneImg.alt);
  });

  lightboxClose.addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });

  // ---------- Keyboard Shortcuts (Space near hero + Esc/Arrows lightbox) ----------
  document.addEventListener('keydown', (e) => {
    if (!lightbox.hidden && lightbox.classList.contains('is-open')) {
      if (e.key === 'Escape') {
        closeLightbox();
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepLightboxScene(1);
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepLightboxScene(-1);
        return;
      }
    }
    if (e.code === 'Space' && lightbox.hidden) {
      const target = e.target;
      const isStagePill = Boolean(target && target.classList && target.classList.contains('stage-pill'));
      if (isStagePill && stageOpen) {
        e.preventDefault();
        stageOpen = false;
        pulseSpaceTrigger(false);
        renderStage();
        spaceTrigger.focus({ preventScroll: true });
        return;
      }
      const tag = target && target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A') return;
      const rect = spaceStage.getBoundingClientRect();
      const inView = rect.top < window.innerHeight * 0.85 && rect.bottom > 80;
      if (inView) {
        e.preventDefault();
        stageOpen = !stageOpen;
        pulseSpaceTrigger(stageOpen);
        renderStage();
      }
    }
  });

  // ---------- Install Mode Switcher & Copy ----------
  const cmdBar = document.getElementById('cmdBar');
  const copyBtn = document.getElementById('copyBtn');
  const installCmd = document.getElementById('installCmd');
  const installAgentPrompt = document.getElementById('installAgentPrompt');
  const installTabs = Array.from(document.querySelectorAll('[data-install-tab]'));
  const installPanels = {
    agent: document.getElementById('installPanelAgent'),
    winget: document.getElementById('installPanelWinget'),
  };
  let activeInstallTab = 'agent';
  let copyTimer = null;

  function getInstallCopyLabel(lang) {
    const dict = STRINGS[lang] || STRINGS.zh;
    return activeInstallTab === 'agent' ? dict.copyPromptBtn : dict.copyBtn;
  }

  function setInstallTab(mode) {
    activeInstallTab = mode === 'winget' ? 'winget' : 'agent';
    installTabs.forEach((btn) => {
      const active = btn.dataset.installTab === activeInstallTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (installPanels.agent) installPanels.agent.hidden = activeInstallTab !== 'agent';
    if (installPanels.winget) installPanels.winget.hidden = activeInstallTab !== 'winget';
    if (copyBtn) {
      window.clearTimeout(copyTimer);
      copyBtn.classList.remove('is-copied');
      copyBtn.textContent = getInstallCopyLabel(currentLang);
      if (cmdBar) cmdBar.classList.remove('is-copied-flash');
    }
  }

  installTabs.forEach((btn) => {
    btn.addEventListener('click', () => setInstallTab(btn.dataset.installTab));
  });

  copyBtn.addEventListener('click', async () => {
    const sourceEl = activeInstallTab === 'agent' ? installAgentPrompt : installCmd;
    const text = sourceEl ? sourceEl.textContent.trim() : '';
    if (!text) return;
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
    try { window.umami?.track?.('copy-install', { mode: activeInstallTab }); } catch (_) {}
    copyBtn.classList.remove('is-copied');
    void copyBtn.offsetWidth;
    copyBtn.classList.add('is-copied');
    if (cmdBar) cmdBar.classList.add('is-copied-flash');
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      copyBtn.textContent = getInstallCopyLabel(currentLang);
      copyBtn.classList.remove('is-copied');
      if (cmdBar) cmdBar.classList.remove('is-copied-flash');
    }, 1800);
  });

  // ---------- Scroll Reveals & Tabular Metric Count-Up ----------
  const metricsStrip = document.getElementById('metricsStrip');
  const revealNodes = Array.from(document.querySelectorAll('[data-reveal]'));
  let metricsAnimated = false;
  let revealObserver = null;

  function animateMetrics() {
    if (metricsAnimated || !metricsStrip) return;
    metricsAnimated = true;
    const counters = Array.from(metricsStrip.querySelectorAll('.metric-num[data-count]'));
    if (prefersReducedMotion()) {
      counters.forEach((el) => {
        el.textContent = el.getAttribute('data-count');
      });
      return;
    }

    counters.forEach((el, idx) => {
      const target = Number(el.getAttribute('data-count'));
      if (!Number.isFinite(target) || target <= 0) return;
      const delay = idx * 70;
      const duration = target <= 2 ? 360 : target < 10 ? 540 : 760;
      const startTime = performance.now() + delay;
      el.textContent = '0';

      const tick = (now) => {
        if (now < startTime) {
          window.requestAnimationFrame(tick);
          return;
        }
        const progress = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        const val = progress >= 1 ? target : Math.round(eased * target);
        el.textContent = String(val);
        if (progress < 1) {
          window.requestAnimationFrame(tick);
        }
      };
      window.requestAnimationFrame(tick);
    });
  }

  function revealElement(el, instant) {
    if (!el || el.classList.contains('is-visible')) return;
    el.classList.add('is-visible');
    if (el === metricsStrip) animateMetrics();

    if (instant || prefersReducedMotion()) {
      el.classList.add('is-settled');
      return;
    }

    const rawDelay = el.style.getPropertyValue('--reveal-delay') || '0';
    const delayMs = parseFloat(rawDelay) || 0;
    window.setTimeout(() => {
      el.classList.add('is-settled');
    }, delayMs + 680);
  }

  function revealAllImmediately() {
    revealNodes.forEach((el) => revealElement(el, true));
    if (revealObserver) {
      revealObserver.disconnect();
      revealObserver = null;
    }
    document.documentElement.classList.remove('reveal-ready');
  }

  function sweepVisibleReveals() {
    const viewH = window.innerHeight || 800;
    const atBottom = window.scrollY + viewH >= document.documentElement.scrollHeight - 48;
    revealNodes.forEach((el) => {
      if (el.classList.contains('is-visible')) return;
      const rect = el.getBoundingClientRect();
      if (atBottom || rect.top < viewH * 0.96) {
        revealElement(el, false);
        if (revealObserver) revealObserver.unobserve(el);
      }
    });
  }

  function initScrollReveals() {
    if (prefersReducedMotion() || !('IntersectionObserver' in window)) {
      revealAllImmediately();
      return;
    }

    document.documentElement.classList.add('reveal-ready');
    revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            revealElement(entry.target, false);
            if (revealObserver) revealObserver.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.04 }
    );

    const viewH = window.innerHeight || 800;
    revealNodes.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < viewH * 0.96) {
        revealElement(el, true);
      } else {
        revealObserver.observe(el);
      }
    });
  }

  // ---------- Scroll Progress, Header Depth, Active Nav Indicator & Hero Parallax ----------
  const siteHeader = document.getElementById('siteHeader');
  const scrollProgress = document.getElementById('scrollProgress');
  const navLinksWrap = document.getElementById('navLinks');
  const navLinks = Array.from(document.querySelectorAll('.nav-links a[data-nav]'));
  const navIndicator = document.getElementById('navIndicator');
  const heroSection = document.getElementById('heroSection');
  const navSections = navLinks
    .map((link) => ({ link, section: document.getElementById(link.dataset.nav) }))
    .filter((entry) => Boolean(entry.section));

  let activeNavLink = null;
  let hoveredNavLink = null;
  let scrollRafPending = false;

  const brandLink = document.querySelector('.brand[href="#top"]');
  if (brandLink) {
    brandLink.addEventListener('click', (e) => {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      if (window.location.hash) {
        try {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch (_) {}
      }
    });
  }

  function positionNavIndicator(targetLink, instant) {
    if (!navIndicator || !navLinksWrap) return;
    if (!targetLink || targetLink.offsetWidth === 0) {
      navIndicator.classList.remove('is-visible');
      return;
    }
    const wasVisible = navIndicator.classList.contains('is-visible');
    const snap = Boolean(instant || !wasVisible || prefersReducedMotion());
    if (snap) navIndicator.classList.add('is-instant');
    navIndicator.style.width = `${targetLink.offsetWidth}px`;
    navIndicator.style.transform = `translate3d(${targetLink.offsetLeft}px, 0, 0)`;
    if (snap) void navIndicator.offsetWidth;
    navIndicator.classList.add('is-visible');
    if (snap) {
      window.requestAnimationFrame(() => navIndicator.classList.remove('is-instant'));
    }
  }

  navLinks.forEach((link) => {
    link.addEventListener('mouseenter', () => {
      hoveredNavLink = link;
      positionNavIndicator(link, false);
    });
  });

  if (navLinksWrap) {
    navLinksWrap.addEventListener('mouseleave', () => {
      hoveredNavLink = null;
      positionNavIndicator(activeNavLink, false);
    });
  }

  function updateOnScroll() {
    scrollRafPending = false;
    const scrollY = window.scrollY || window.pageYOffset || 0;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.min(1, Math.max(0, scrollY / maxScroll));

    if (scrollProgress) {
      scrollProgress.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }

    if (siteHeader) {
      siteHeader.classList.toggle('is-scrolled', scrollY > 10);
    }

    if (heroTopo && heroSection && !prefersReducedMotion()) {
      const heroRect = heroSection.getBoundingClientRect();
      if (heroRect.bottom > 0 && heroRect.top < window.innerHeight) {
        const offset = Math.min(44, Math.max(0, scrollY * 0.12));
        heroTopo.style.setProperty('--topo-sy', `${offset.toFixed(1)}px`);
      }
    }

    let nextActive = null;
    const probeY = scrollY + Math.min(260, window.innerHeight * 0.34);
    for (let i = 0; i < navSections.length; i += 1) {
      const entry = navSections[i];
      if (entry.section.offsetTop <= probeY) {
        nextActive = entry.link;
      }
    }
    if (scrollY + window.innerHeight >= document.documentElement.scrollHeight - 24 && navSections.length > 0) {
      nextActive = navSections[navSections.length - 1].link;
    }

    if (nextActive !== activeNavLink) {
      activeNavLink = nextActive;
      navLinks.forEach((link) => link.classList.toggle('is-active', link === activeNavLink));
      if (!hoveredNavLink) {
        positionNavIndicator(activeNavLink, false);
      }
    }

    sweepVisibleReveals();
  }

  function scheduleScrollUpdate() {
    if (scrollRafPending) return;
    scrollRafPending = true;
    window.requestAnimationFrame(updateOnScroll);
  }

  window.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
  window.addEventListener('hashchange', () => {
    window.setTimeout(scheduleScrollUpdate, 60);
  });

  // Subtle pointer micro-parallax on Hero Mt. Everest ridgeline (desktop fine pointers only)
  if (heroSection && heroTopo && finePointerMql.matches) {
    let px = 0;
    let py = 0;
    let tx = 0;
    let ty = 0;
    let parallaxRaf = 0;

    const stepParallax = () => {
      if (prefersReducedMotion()) {
        parallaxRaf = 0;
        heroTopo.style.setProperty('--topo-px', '0px');
        heroTopo.style.setProperty('--topo-py', '0px');
        return;
      }
      px += (tx - px) * 0.1;
      py += (ty - py) * 0.1;
      heroTopo.style.setProperty('--topo-px', `${px.toFixed(2)}px`);
      heroTopo.style.setProperty('--topo-py', `${py.toFixed(2)}px`);

      if (Math.abs(tx - px) > 0.04 || Math.abs(ty - py) > 0.04) {
        parallaxRaf = window.requestAnimationFrame(stepParallax);
      } else {
        parallaxRaf = 0;
      }
    };

    const kickParallax = () => {
      if (!parallaxRaf && !prefersReducedMotion()) {
        parallaxRaf = window.requestAnimationFrame(stepParallax);
      }
    };

    heroSection.addEventListener(
      'pointermove',
      (e) => {
        if (prefersReducedMotion()) return;
        const rect = heroSection.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        tx = nx * -10;
        ty = ny * -6;
        kickParallax();
      },
      { passive: true }
    );

    heroSection.addEventListener('pointerleave', () => {
      tx = 0;
      ty = 0;
      kickParallax();
    });
  }

  // Subtle ambient cursor spotlight on install step cards
  if (finePointerMql.matches) {
    document.querySelectorAll('[data-spotlight]').forEach((card) => {
      card.addEventListener(
        'pointermove',
        (e) => {
          const rect = card.getBoundingClientRect();
          card.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(1)}px`);
          card.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(1)}px`);
        },
        { passive: true }
      );
    });
  }

  // Keep sliding thumbs and active nav indicator synced across resizes & font loading
  function syncAllIndicators() {
    updateSegThumb(sceneTabsWrap, sceneTabs[currentScene], true);
    if (stageOpen) {
      updateSegThumb(stagePillsWrap, stagePills[selectedFile], true);
    }
    positionNavIndicator(hoveredNavLink || activeNavLink, true);
  }

  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(syncAllIndicators);
    if (sceneTabsWrap) ro.observe(sceneTabsWrap);
    if (stagePillsWrap) ro.observe(stagePillsWrap);
    if (navLinksWrap) ro.observe(navLinksWrap);
  }
  window.addEventListener('resize', () => {
    if (!lightbox.hidden && window.innerWidth <= 860) {
      document.body.style.paddingRight = '';
    }
    syncAllIndicators();
    scheduleScrollUpdate();
  }, { passive: true });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(syncAllIndicators).catch(() => {});
  }

  reducedMotionMql.addEventListener('change', (e) => {
    if (e.matches) {
      revealAllImmediately();
      if (heroTopo) {
        heroTopo.classList.add('is-drawn');
        heroTopo.style.setProperty('--topo-px', '0px');
        heroTopo.style.setProperty('--topo-py', '0px');
        heroTopo.style.setProperty('--topo-sy', '0px');
      }
    }
  });

  // ---------- Language Switcher ----------
  const langToggle = document.getElementById('langToggle');

  function applyLang(lang, persist) {
    currentLang = lang === 'en' ? 'en' : 'zh';
    document.documentElement.lang = currentLang;
    const dict = STRINGS[currentLang];
    document.title = dict.pageTitle;
    langToggle.textContent = currentLang === 'zh' ? 'EN' : '中文';

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (dict[key] !== undefined) el.textContent = dict[key];
    });

    if (copyBtn) {
      copyBtn.textContent = copyBtn.classList.contains('is-copied')
        ? dict.copiedBtn
        : getInstallCopyLabel(lang);
    }

    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const key = el.getAttribute('data-i18n-html');
      if (dict[key] !== undefined) el.innerHTML = dict[key];
    });

    applyTheme(document.documentElement.dataset.theme || (darkMql.matches ? 'dark' : 'light'), false);
    renderHeroTopo();
    renderStage({ instantThumb: true });
    renderScene(false);
    positionNavIndicator(hoveredNavLink || activeNavLink, true);
    scheduleScrollUpdate();

    if (persist) {
      try {
        localStorage.setItem('tv_site_lang', currentLang);
      } catch (_) {}
    }
  }

  langToggle.addEventListener('click', () => {
    applyLang(currentLang === 'zh' ? 'en' : 'zh', true);
  });

  // ---------- Init ----------
  const initialTheme = getSavedTheme() || (darkMql.matches ? 'dark' : 'light');
  applyTheme(initialTheme, false);
  applyLang(currentLang, false);
  initScrollReveals();
  updateOnScroll();
})();
