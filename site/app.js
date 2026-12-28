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
      navDownload: '下载',
      heroEyebrow: 'Windows QuickLook 插件 · 本地离线 · <span class="nowrap">GPL-3.0</span>',
      heroTitle: '按一下<wbr>空格，<wbr>山野<wbr>即现',
      heroSub:
        '无需打开笨重的桌面地图软件，也不必上传私人轨迹。在资源管理器中轻按 Space，即可浏览、回放与无损编辑 6 种主流户外轨迹。',
      ctaDownload: '下载最新版本',
      ctaInstall: '一分钟安装',
      metaZeroUpload: '零轨迹上传',
      metaOpenSource: 'GPL-3.0 开源',
      spaceOpen: '展开预览',
      spaceClose: '收起预览',
      openNewTab: '新窗口打开 ↗',
      viewerLoading: '正在载入实机预览…',
      file0Meta: '7.7 km · GPX',
      file1Meta: '65.6 km · KML · 171 航点',
      file2Meta: '19.7 km · FIT · 运动手表',
      stageHintClosed: '点选任意轨迹，再点击右上角或轻按键盘 <kbd>Space</kbd> 体验实机预览',
      stageHintOpen: '实机嵌入式 TrailViewer，支持缩放、坡度剖面与图源切换；按 <kbd>Space</kbd> 或右上角收起',
      scenesHeading: '四个场景，一屏切换',
      tab0: '01 坡度与回放',
      tab1: '02 航点与相册',
      tab2: '03 无损编辑',
      tab3: '04 年度回顾',
      zoomLabel: '点击查看原图 ↗',
      highlightsHeading: '安静克制，但能力完整',
      p1Title: '不打断文件流',
      p1Desc:
        '不离开 Windows 资源管理器，按 Space 秒开预览，方向键连看相邻轨迹，高频操作与中英/公英制切换全键盘可达。',
      p2Title: '纯本地高性能引擎',
      p2Desc:
        '原始轨迹零上传，支持最高 1088 MB 离线图文 KMZ 直览；3D 地形按需加载、退出释放显存，日常预览轻盈无感。',
      p3Title: '预览即轻量工作台',
      p3Desc:
        '不止于看图：内置 ClimbPro、剪辑拼接、DEM 补高程、吸附测距与 8 张 9:16 年度回顾海报，常用整理一屏闭环。',
      m1Label: '原生支持轨迹格式',
      m2Label: '内置与预设图源叠层',
      m3Label: 'KMZ 离线图文包上限',
      m4Label: '明暗与液态界面主题',
      formatsHeading: '6 种格式，开箱即读',
      formatsLead: '主流户外路线与运动手表格式即选即看，并支持跨格式无损导出。',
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
      copiedBtn: '已复制 ✓',
      linkGhRelease: 'GitHub Releases ↗',
      linkGitcode: 'GitCode 国内镜像 ↗',
      linkUsage: '完整使用手册 ↗',
      manifesto: '「最好的轨迹工具，是让你不用打开的那个。」',
      footLeft: '一瞥山 · QuickLook.Plugin.TrailViewer · GPL-3.0 开源协议 · 零轨迹上传',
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
      navDownload: 'Download',
      heroEyebrow: 'Windows QuickLook Plugin · Local · <span class="nowrap">GPL-3.0</span>',
      heroTitle: 'Press Space, see the mountains',
      heroSub:
        'Skip heavyweight GIS suites and cloud uploads. Press Space in Windows File Explorer to inspect, replay, and losslessly edit 6 outdoor trail formats.',
      ctaDownload: 'Download Latest',
      ctaInstall: 'Install in 1 min',
      metaZeroUpload: 'Zero track uploads',
      metaOpenSource: 'GPL-3.0 Open Source',
      spaceOpen: 'Preview',
      spaceClose: 'Close',
      openNewTab: 'Open in new tab ↗',
      viewerLoading: 'Loading live preview…',
      file0Meta: '7.7 km · GPX',
      file1Meta: '65.6 km · KML · 171 waypoints',
      file2Meta: '19.7 km · FIT · Sports watch',
      stageHintClosed: 'Select a file, then click above or press <kbd>Space</kbd> for a live preview',
      stageHintOpen: 'Live embedded TrailViewer — zoom, inspect climbs, or press <kbd>Space</kbd> to close',
      scenesHeading: 'Four scenes, one calm stage',
      tab0: '01 Climbs & Replay',
      tab1: '02 Waypoints & Photos',
      tab2: '03 Lossless Edit',
      tab3: '04 Annual Recap',
      zoomLabel: 'View full resolution ↗',
      highlightsHeading: 'Quiet design, complete workflow',
      p1Title: 'Stay in File Explorer',
      p1Desc:
        'Press Space without leaving File Explorer, step through adjacent tracks with arrow keys, and switch language or metric/imperial units in place.',
      p2Title: 'Fast Local Engine',
      p2Desc:
        'Zero track uploads, offline browsing for KMZ photo archives up to 1088 MB, and on-demand 3D relief that releases GPU memory on exit.',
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
      copiedBtn: 'Copied ✓',
      linkGhRelease: 'GitHub Releases ↗',
      linkGitcode: 'GitCode Mirror ↗',
      linkUsage: 'User Guide ↗',
      manifesto: '“The best trail viewer is the one you never have to open.”',
      footLeft: 'TrailViewer · QuickLook.Plugin.TrailViewer · GPL-3.0 · Zero raw track uploads',
      footReleases: 'Releases',
      footGitcode: 'GitCode Mirror',
      footDocs: 'Docs',
      themeTitleToDark: 'Switch to dark theme',
      themeTitleToLight: 'Switch to light theme',
    },
  };

  const VIEWER_VER = '1.76.0';

  const DEMO_TRACKS = [
    {
      file: 'wugongshan-d1.gpx',
      ext: 'GPX',
      zhHeader: 'wugongshan-d1.gpx · 7.7 km · 武功山沈明线 D1',
      enHeader: 'wugongshan-d1.gpx · 7.7 km · Wugongshan Traverse D1',
    },
    {
      file: 'wutai-loop.kml',
      ext: 'KML',
      zhHeader: 'wutai-loop.kml · 65.6 km · 171 航点',
      enHeader: 'wutai-loop.kml · 65.6 km · 171 waypoints',
    },
    {
      file: 'shuangfeng-loop.fit',
      ext: 'FIT',
      zhHeader: 'shuangfeng-loop.fit · 19.7 km · 运动手表',
      enHeader: 'shuangfeng-loop.fit · 19.7 km · Sports watch',
    },
  ];

  const SCENES = [
    {
      img: 'assets/case-climbpro.webp',
      zh: {
        title: '主坡段一眼看穿，2D/3D 流畅回放',
        badge: 'ClimbPro · 瑞士纸境 · 多日分段 D1/D2',
        desc: '自动识别主爬坡段并按坡度着彩，支持区间刷选、离线日照带、2D/3D 动态跟拍（H/J/K 穿梭与 6 款图标）及每公里心率分段，出发前摸透每一处难点。',
        alt: 'ClimbPro 主爬坡段与瑞士纸境多日海拔剖面实机截图',
      },
      en: {
        title: 'Read every climb with smooth 2D/3D playback',
        badge: 'ClimbPro · Swiss Paper · Multi-day D1/D2',
        desc: 'Automatic slope-colored ClimbPro segments, range brushing, offline solar bands, 2D/3D playback (H/J/K shuttle & 6 markers), and per-km heart-rate splits.',
        alt: 'ClimbPro major climbs and Swiss Paper theme screenshot',
      },
    },
    {
      img: 'assets/case-waypoints.webp',
      zh: {
        title: '航点相册与语义筛选，补给下撤不漏看',
        badge: '液态玻璃 · 4:3 照片卡 · 800% 灯箱',
        desc: '按路线顺序浏览航点图钉与竖幅 4:3 照片卡片，点击进入最高 800% 缩放全览灯箱；自动识别水源、营地、补给、危险与下撤语义。',
        alt: '航点照片卡片、补给语义筛选与液态玻璃主题实机截图',
      },
      en: {
        title: 'Waypoint photo cards & supply semantics',
        badge: 'Liquid Glass · 4:3 Cards · 800% Lightbox',
        desc: 'Browse route-ordered pins and portrait 4:3 photo cards with an 800% lightbox, and filter water, camp, supply, hazard, and bailout tags locally.',
        alt: 'Waypoint photo cards and Liquid Glass theme screenshot',
      },
    },
    {
      img: 'assets/case-editor.webp',
      zh: {
        title: '原地无损编辑，剪辑补海拔一步到位',
        badge: '裁剪拆分 · DEM 补海拔 · 自动 .bak 备份',
        desc: '支持剖面裁剪、点击拆分、外部轨迹拼接、漂移清洗与 AWS Terrarium DEM 一键补高程，兼容 40 套图源（含 GCJ-02 纠偏）并自动留存 .bak 备份。',
        alt: '无损轨迹编辑器裁剪与拆分实机截图',
      },
      en: {
        title: 'Non-destructive editing without leaving preview',
        badge: 'Trim & Split · DEM Fill · .bak Safety',
        desc: 'Trim on the profile, split or splice tracks, clean GPS drift, fill elevation via AWS Terrarium DEM, and export to 6 formats with automatic .bak backups.',
        alt: 'Non-destructive trail editor screenshot',
      },
    },
    {
      img: 'assets/case-recap.webp',
      zh: {
        title: '年度轨迹回顾，一年山野一屏成图',
        badge: '8 张 9:16 路牌海报 · 4 套主题 · 隐私模式',
        desc: '叠入多条轨迹即可全屏生成 8 张 1080×1920 登山路牌海报，涵盖足迹地图、52 周热力图、巅峰一役与徒步画像，提供一键隐私脱敏与 PNG 导出。',
        alt: '全屏年度轨迹回顾 8 张路牌海报实机截图',
      },
      en: {
        title: 'Full-screen Annual Recap in 8 portrait posters',
        badge: '8 Portrait Posters · 4 Themes · Privacy Mode',
        desc: 'Overlay multiple tracks to auto-clean vehicle tails and generate 8 1080×1920 trail posters with Glass/Night/Glacier/Navy themes, Privacy Mode, and PNG export.',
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
    const resolved = theme === 'dark' ? 'dark' : 'light';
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

  // ---------- Single Panoramic Mountain Watermark ----------
  const heroTopo = document.getElementById('heroTopo');

  function renderHeroTopo() {
    const peak = window.TRAILVIEWER_TOPO && window.TRAILVIEWER_TOPO.hero;
    if (!heroTopo || !peak) return;
    const paths = peak.paths
      .map((item, idx) => {
        const isAccent = idx === peak.accentIdx;
        const mask = item.maskD
          ? `<path d="${item.maskD}" fill="var(--bg)" fill-opacity="0.82"/>`
          : '';
        const stroke = isAccent ? 'var(--topo-accent)' : 'var(--topo-stroke)';
        const width = isAccent ? '1.35' : '1.0';
        return `${mask}<path d="${item.d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
      })
      .join('');

    const peakName = currentLang === 'en' ? peak.en : peak.zh;
    heroTopo.innerHTML = `
      <svg viewBox="0 0 ${peak.width} ${peak.height}" preserveAspectRatio="xMidYMid meet">
        ${paths}
      </svg>
      <div class="hero-topo-meta">${peakName} · ${peak.elev} · ${peak.coord}</div>
    `;
  }

  // ---------- Interactive Spacebar Stage (Lazy Embedded Real TrailViewer) ----------
  const spaceStage = document.getElementById('spaceStage');
  const stagePath = document.getElementById('stagePath');
  const stageExpandedTools = document.getElementById('stageExpandedTools');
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

  function buildViewerUrl(trackIndex) {
    const track = DEMO_TRACKS[trackIndex] || DEMO_TRACKS[0];
    const viewerTheme = document.documentElement.dataset.theme === 'dark' ? 'slate' : 'swiss';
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
    iframe.setAttribute('allow', 'fullscreen');
    iframe.addEventListener('load', () => {
      viewerLoading.classList.add('is-hidden');
    });
    viewerFrameWrap.appendChild(iframe);
    viewerIframe = iframe;
    return iframe;
  }

  function syncViewerIframe() {
    if (!stageExtLink) return;
    const nextUrl = buildViewerUrl(selectedFile);
    stageExtLink.setAttribute('href', nextUrl);
    if (!stageOpen) return;
    const iframe = ensureViewerIframe();
    if (loadedViewerUrl === nextUrl) return;
    loadedViewerUrl = nextUrl;
    viewerLoading.classList.remove('is-hidden');
    iframe.src = nextUrl;
  }

  function renderStage() {
    const track = DEMO_TRACKS[selectedFile] || DEMO_TRACKS[0];
    const dict = STRINGS[currentLang];
    spaceStage.dataset.open = String(stageOpen);
    spaceTrigger.setAttribute('aria-pressed', String(stageOpen));
    spaceTriggerLabel.textContent = stageOpen ? dict.spaceClose : dict.spaceOpen;
    stagePath.textContent = stageOpen
      ? (currentLang === 'en' ? track.enHeader : track.zhHeader)
      : 'D:\\Trails\\2026-Archive\\';

    stageExpandedTools.hidden = !stageOpen;
    explorerView.hidden = stageOpen;
    previewView.hidden = !stageOpen;

    explorerRows.forEach((row, idx) => {
      const active = idx === selectedFile;
      row.classList.toggle('is-selected', active);
      row.setAttribute('aria-selected', String(active));
    });

    stagePills.forEach((pill, idx) => {
      const active = idx === selectedFile;
      pill.classList.toggle('is-active', active);
      pill.setAttribute('aria-pressed', String(active));
    });

    syncViewerIframe();
  }

  spaceTrigger.addEventListener('click', () => {
    stageOpen = !stageOpen;
    renderStage();
  });

  explorerRows.forEach((row) => {
    row.addEventListener('click', () => {
      const idx = Number(row.dataset.file);
      if (idx === selectedFile) {
        stageOpen = true;
      } else {
        selectedFile = idx;
      }
      renderStage();
    });

    row.addEventListener('dblclick', () => {
      selectedFile = Number(row.dataset.file);
      stageOpen = true;
      renderStage();
    });
  });

  stagePills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const idx = Number(pill.dataset.file);
      if (idx === selectedFile && stageOpen) return;
      selectedFile = idx;
      renderStage();
    });
  });

  // ---------- 4-Scene Interactive Showcase Switcher ----------
  const sceneTabs = Array.from(document.querySelectorAll('.scene-tab'));
  const sceneFrame = document.getElementById('sceneLightboxLink');
  const sceneImg = document.getElementById('sceneImg');
  const sceneTitle = document.getElementById('sceneTitle');
  const sceneBadge = document.getElementById('sceneBadge');
  const sceneDesc = document.getElementById('sceneDesc');
  const sceneCounter = document.getElementById('sceneCounter');
  const scenePrev = document.getElementById('scenePrev');
  const sceneNext = document.getElementById('sceneNext');
  let swapTimer = null;

  function renderScene(animate) {
    const item = SCENES[currentScene];
    const copy = item[currentLang];

    sceneTabs.forEach((tab, idx) => {
      const on = idx === currentScene;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', String(on));
    });

    sceneTitle.textContent = copy.title;
    sceneBadge.textContent = copy.badge;
    sceneDesc.textContent = copy.desc;
    sceneCounter.textContent = `0${currentScene + 1} / 0${SCENES.length}`;
    sceneFrame.setAttribute('href', item.img);

    if (!animate) {
      sceneImg.src = item.img;
      sceneImg.alt = copy.alt;
      return;
    }

    window.clearTimeout(swapTimer);
    sceneFrame.classList.add('is-swapping');
    swapTimer = window.setTimeout(() => {
      sceneImg.src = item.img;
      sceneImg.alt = copy.alt;
      sceneFrame.classList.remove('is-swapping');
    }, 110);
  }

  sceneTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const idx = Number(tab.dataset.scene);
      if (idx === currentScene) return;
      currentScene = idx;
      renderScene(true);
    });
  });

  scenePrev.addEventListener('click', () => {
    currentScene = (currentScene - 1 + SCENES.length) % SCENES.length;
    renderScene(true);
  });

  sceneNext.addEventListener('click', () => {
    currentScene = (currentScene + 1) % SCENES.length;
    renderScene(true);
  });

  // ---------- Lightbox ----------
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxClose = document.getElementById('lightboxClose');

  function openLightbox(src, alt) {
    lightboxImg.src = src;
    lightboxImg.alt = alt;
    lightbox.hidden = false;
  }

  function closeLightbox() {
    lightbox.hidden = true;
    lightboxImg.src = '';
  }

  sceneFrame.addEventListener('click', (e) => {
    e.preventDefault();
    openLightbox(sceneFrame.getAttribute('href'), sceneImg.alt);
  });

  lightboxClose.addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });

  // ---------- Keyboard Shortcuts (Space near hero + Esc lightbox) ----------
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !lightbox.hidden) {
      closeLightbox();
      return;
    }
    if (e.code === 'Space' && lightbox.hidden) {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A') return;
      const rect = spaceStage.getBoundingClientRect();
      const inView = rect.top < window.innerHeight * 0.85 && rect.bottom > 80;
      if (inView) {
        e.preventDefault();
        stageOpen = !stageOpen;
        renderStage();
      }
    }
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
    copyBtn.classList.add('is-copied');
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      copyBtn.textContent = STRINGS[currentLang].copyBtn;
      copyBtn.classList.remove('is-copied');
    }, 1800);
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

    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const key = el.getAttribute('data-i18n-html');
      if (dict[key] !== undefined) el.innerHTML = dict[key];
    });

    applyTheme(document.documentElement.dataset.theme || (darkMql.matches ? 'dark' : 'light'), false);
    renderHeroTopo();
    renderStage();
    renderScene(false);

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
})();
