// Single source of truth for track filename & internal title cleaning, noise filtering,
// meaningful-name classification, and summary-card heading resolution.
// Zero heavy data tables or network code — safe to import synchronously on first paint.

export const TRACK_FILE_EXT_RE = /\.(gpx|kml|kmz|fit|tcx|geojson)$/i;

const GENERIC_ADMIN_ONLY_RE = /^[\u4e00-\u9fa5]{2,16}(?:省|市|区|县|州|自治区|自治州|盟|地区|旗|特别行政区|镇|乡|街道|社区)$/;
const BANNED_ADMIN_PLACE_RE = /(?:街道|社区|居委会|村委会|办事处|乡镇|镇|乡|苏木|开发区|工业园|高新区|管理区|农场|林场)(?:\s*[（(].*[)）])?$/;
const SCENIC_OUTDOOR_ADMIN_EXEMPT_RE = /[\u4e00-\u9fa5A-Za-z]{2,}(?:风景区|景区|自然保护区|保护区|度假区|森林公园|林场)(?:\s*[（(].*[)）])?$/u;
const LEADING_ADMIN_PREFIX_RE = /^[\u4e00-\u9fa5]{2,12}(?:省|市|自治州|地区|盟)[\s_-]*(?=[\u4e00-\u9fa5]{2,})/;
const ADMIN_WITH_SPORT_PREFIX_RE = /^[\u4e00-\u9fa5]{2,12}(?:省|市|区|县|州|自治州|盟|地区|镇|乡|街道)[\s_-]*/;
const GENERIC_DEVICE_RE = /^(?:(?:morning|afternoon|evening|lunch|night|midday|weekend|outdoor|indoor|trail|mountain)[\s_-]+)?(?:track|activity|workout|hiking|running|cycling|walking|trekking|climbing|mountaineering|trail[\s_-]*run(?:ning)?|walk|hike|run|ride|trek|climb|route|gpx|fit|kml|tcx|untitled|unnamed|copy|backup|new|export|temp|test|demo)[\s_-]*\d*$|^(?:(?:上午|中午|下午|傍晚|晚上|夜间|周末|户外|山地|室内)[\s_-]*)?(?:(?:两步路|六只脚|行者|咕咚|佳明|高驰|华为|小米|运动健康|户外助手)[\s_-]*)?(?:户外|徒步|登山|爬山|健行|步行|越野跑|跑步|骑行|穿越|运动|轨迹|记录|路线|未命名|无标题|新轨迹|新建|默认|测试|副本|复制|备份|拷贝|两步路|六只脚|行者|咕咚|佳明|高驰|华为|小米)[\s_-]*\d*$/i;
const GENERIC_SEGMENT_RE = /^(?:(?:轨迹|路线|行程|路径|活动)[\s_-]*(?:片段|分段|分片|段落|段|点|记录|备份|副本)|(?:片段|分段|段落|子轨迹|主轨迹|默认轨迹)|第[\s_-]*(?:[一二三四五六七八九十百\d]+)[\s_-]*(?:段|片段|条轨迹|条路线)|(?:track|route|gps)[\s_-]*(?:segment|log|part|fragment|line)|active[\s_-]*log|line[\s_-]*string|segment|path|fragment|part)[\s_-]*(?:#?\d+|[一二三四五六七八九十]+)?$/iu;
const LEADING_PLATFORM_BRACKET_RE = /^[[【（(]\s*(?:两步路|六只脚|行者|咕咚|佳明|高驰|华为|小米|Keep|Strava|Garmin|Coros|AllTrails|户外助手|运动健康|轨迹|步行|徒步|登山|爬山|穿越|越野|越野跑|健行|户外|登山徒步|其他|其它|未分类|默认|通用|自驾|骑行|跑步|露营|休闲|运动|活动|日常|综合|记录)\s*[\]】）)][\s_-]*/iu;
const LEADING_PLATFORM_PREFIX_RE = /^(?:两步路|六只脚|行者|咕咚|佳明|高驰|华为|小米|户外助手|运动健康|Garmin|Coros|Strava|Suunto|Polar|HUAWEI|COROS|Watch|Apple[\s_-]*Watch)[\s_-]+/iu;
const TRAILING_PLATFORM_NOISE_RE = /[\s_-]*(?:(?:两步路|六只脚|行者|咕咚|佳明|高驰|华为|小米|户外助手|运动健康)(?:轨迹|记录|户外)?|(?:的)?(?:户外|徒步|登山|爬山)?(?:轨迹|记录))$/u;

const METRIC_TOKEN_STRIP_RE = /[\s_+-]*\d+(?:\.\d+)?\s*(?:(?:km|mi|ft|m)(?![A-Za-z])|公里|千米|米)/gi;
const DURATION_TOKEN_STRIP_RE = /[\s_-]*\d+\s*(?:(?:h|hr|hrs)(?=\s*\d|\b|[^A-Za-z])|小时)\s*(?:\d+\s*(?:(?:min|mins|m)(?![A-Za-z])|分钟|分)?)?/gi;
const TRAILING_COPY_BRACKET_RE = /(?:\s*[（([【]\s*(?:\d+|副本|复制|备份|拷贝|已修改|修改版|最终版|草稿|copy|v\d+(?:\.\d+)?)\s*[）)\]】])+$/iu;
const TRAILING_CLOUD_BRACKET_RE = /(?:\s*[（([【]\s*(?:(?:\d+|副本|复制|备份|拷贝|已修改|修改版|最终版|草稿|实走完整|实走|完整版?|实测版?|精选|推荐|打卡|copy|v\d+(?:\.\d+)?)|[^）)\]】]{0,20}[!！][^）)\]】]{0,10})\s*[）)\]】])+$/iu;
const TRAILING_COPY_WORD_RE = /(?:[\s_-]+(?:副本|复制|备份|拷贝|copy|backup)(?:[\s_-]*\d+)?)+$/iu;
const EDGE_NOISE_PUNCT_RE = /^[\s~～_+\-—–·•#*!！?？=、,，.。:：;；/\\|｜]+|[\s~～_+\-—–·•#*!！?？=、,，.。:：;；/\\|｜]+$/gu;
const EMOJI_STRIP_RE = /(?:\p{Extended_Pictographic}|[\uFE0E\uFE0F]|\u200D|\u20E3|[\u{1F1E6}-\u{1F1FF}])/gu;
const EMPTY_BRACKETS_RE = /\s*(?:\(\s*\)|（\s*）|\[\s*\]|【\s*】)/g;
const LEADING_SEQ_PREFIX_RE = /^\d{1,4}[\s~～._\-·、]+(?=\p{L})/u;
const HOLIDAY_PREFIX_RE = /^(?:20\d{2}年?[\s_-]*)?(?:清明|五一|端午|中秋|国庆|元旦|春节|周末)[\s_-]*/u;

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const HEX_TOKEN_RE = /(?:^|[\s_\-~—./])([0-9a-f]{6,})(?=$|[\s_\-~—./])/gi;
const LONG_ALNUM_ID_RE = /(?:^|[\s_\-~—./])([A-Za-z0-9]{10,})(?=$|[\s_\-~—./])/g;
const BANNED_COMMERCIAL_POI_RE = /(?:土菜馆|餐馆|餐厅|饭店|饭庄|酒楼|酒家|烧烤|火锅|面馆|小吃|奶茶|咖啡馆?|茶楼|茶馆|大排档|酒店|宾馆|旅馆|旅社|招待所|客栈|民宿|农家乐|度假村|超市|便利店|商场|百货|市场|菜场|批发市场|停车场|加油站|充电站|服务区|收费站|医院|诊所|卫生院|药店|药房|学校|中学|小学|幼儿园|大学|学院|小区|花园|公寓|大厦|写字楼|广场|购物中心|银行|邮局|派出所|公安局|政府|政务中心|地铁站|高铁站|火车站|客运站|汽车站|公交站|机场|航站楼|码头)(?:\s*[（(].*[)）])?$/u;
const CLOUD_TEMP_NOISE_RE = /^(?:测试|试走|拉练|打卡|随便走走|热身|溜达|散步|记录|未命名|无标题|徒步|登山|爬山|骑行|跑步|运动|轨迹|路线|官方|未知|下载|导入|新建|备份|副本|复制|拷贝|路书|规划|路网|合订|合集|test|demo|temp|track|hike|hiking|walk|run|ride|activity|official|unknown|untitled|draft|network|collection)[\s_-]*\d*$/iu;
const CLOUD_ROAD_NETWORK_NAME_RE = /(?:路网|合订|合集|路线集|轨迹集|全集|汇总|总图|大全|导航图|road\s*network|trail\s*network|route\s*collection|combined\s*trails)/iu;
/* eslint-disable-next-line no-control-regex */
const CLOUD_BAD_CONTENT_RE = /(?:[<>]|[\u0000-\u001f\u007f]|https?:\/\/|www\.|微信|vx|v信|加群|广告|代购|色情|赌博|政治|fuck|shit|spam)/i;
const CLOUD_PERSONAL_STATUS_RE = /(?:^(?:下撤版?|迷路|走错|补录|草稿|备份|副本|测试版?|试走版?|未完成)(?:[\s_\-—–:：·]+|(?=[\u4e00-\u9fa5A-Za-z]))|(?:下撤版?|迷路|走错|补录|草稿|备份|副本|测试版?|试走版?|未完成)$)/u;
const REPEATED_DECOR_NOISE_RE = /[~～—–_=*#!！?？]{2,}/u;
const TRAILING_BARE_DIGITS_AFTER_CJK_RE = /[\u4e00-\u9fa5]\d{2,}$/u;
const TRAILING_OUTDOOR_CODE_EXEMPT_RE = /(?:穿|登|爬|环|线|野|跑|山|峰|岭|顶|尖|坡|道|谷|沟|营|号)\d{3}$/u;
const VALID_ROUTE_TAG_STRIP_RE = /(?:D\d+(?:[-–]\d+)?|Day\s*\d+|[GSX]\d{2,4}|\d{2,4}(?:国道|省道|县道|拐)|[OABC][环线]|K2|TMB|EBC)/gi;

export function isHashOrRandomId(text) {
  const s = String(text || '').trim();
  if (!s) return true;
  if (/^[\d\s.:_+\-~—–]+$/.test(s)) return true;
  if (UUID_RE.test(s)) return true;
  HEX_TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = HEX_TOKEN_RE.exec(s)) !== null) {
    const tok = m[1];
    if (/[0-9]/.test(tok) && /[a-f]/i.test(tok)) return true;
  }
  LONG_ALNUM_ID_RE.lastIndex = 0;
  while ((m = LONG_ALNUM_ID_RE.exec(s)) !== null) {
    const tok = m[1];
    if (/[0-9]/.test(tok) && /[A-Za-z]/.test(tok)) return true;
  }
  return false;
}

export function isCommercialPoiName(name) {
  const s = String(name || '').trim();
  if (!s) return false;
  return BANNED_COMMERCIAL_POI_RE.test(s);
}

/**
 * Returns true when a place name is an administrative street/township/village name
 * that should never appear as a trail or mountain title.
 * @param {string} name
 */
export function isBannedAdminPlaceName(name) {
  const s = String(name || '').trim();
  if (!s) return true;
  if (SCENIC_OUTDOOR_ADMIN_EXEMPT_RE.test(s)) return false;
  if (GENERIC_ADMIN_ONLY_RE.test(s)) return true;
  if (BANNED_ADMIN_PLACE_RE.test(s)) return true;
  return false;
}

function hasExcessiveNoiseRatio(name) {
  const core = String(name || '').replace(VALID_ROUTE_TAG_STRIP_RE, '').replace(/\s+/g, '');
  if (!core) return false;
  const letters = (core.match(/\p{L}/gu) || []).length;
  if (letters < 2) {
    const rawLetters = (String(name || '').match(/\p{L}/gu) || []).length;
    if (rawLetters < 2) return true;
  }
  const noise = (core.match(/[\d~～_+\-—–·•#*!！?？=、,，.。:：;；/\\|｜()（）[\]【】]/g) || []).length;
  return core.length > 0 && (noise / core.length) > 0.5;
}

/**
 * Clean a raw track filename/title into a human-friendly route name.
 * Strips dates, distances, timestamps, file extensions, copy/backup markers, and redundant leading city prefixes.
 * @param {string} raw
 */
export function cleanTrackTitle(raw) {
  let s = String(raw || '').trim();
  s = s.replace(TRACK_FILE_EXT_RE, '');
  for (let i = 0; i < 3; i += 1) {
    const next = s.replace(LEADING_PLATFORM_BRACKET_RE, '');
    if (next === s) break;
    s = next;
  }
  s = s.replace(LEADING_PLATFORM_PREFIX_RE, '');
  s = s.replace(/^\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?(?:[\s_T-]+\d{1,2}[:时点_-]\d{2}(?:[:分_-]\d{2})?|(?:[01]\d|2[0-3])[:时点_-][0-5]\d(?:[:分_-][0-5]\d)?)?[\s_-]*/u, '');
  s = s.replace(/^\d{4}[-/.年]\d{1,2}月?[\s_-]*/u, '');
  s = s.replace(/^\d{8}(?:[-_T\s]\d{4,6})?[\s_-]*/u, '');
  s = s.replace(/^\d{1,2}月\d{1,2}日[\s_-]*/u, '');
  s = s.replace(/^\d{4}年[\s_-]*/u, '');
  s = s.replace(DURATION_TOKEN_STRIP_RE, '');
  s = s.replace(METRIC_TOKEN_STRIP_RE, '');
  s = s.replace(/[\s_-]*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?:[\s_T-]\d{1,2}[:_-]\d{2}(?:[:_-]\d{2})?)?$/u, '');
  s = s.replace(/[\s_-]*\d{8}(?:[-_T]\d{4,6})?$/u, '');
  s = s.replace(/[\s_-]*20\d{2}年?$/u, '');
  s = s.replace(/[\s_-]*\d{10,}$/u, '');
  s = s.replace(/^(?:竖向|横向|环)[_\-\s]+/u, '');
  s = s.replace(TRAILING_PLATFORM_NOISE_RE, '');
  s = s.replace(TRAILING_COPY_BRACKET_RE, '');
  s = s.replace(TRAILING_COPY_WORD_RE, '');
  s = s.replace(EDGE_NOISE_PUNCT_RE, '');
  s = s.replace(LEADING_SEQ_PREFIX_RE, '');
  s = s.replace(EDGE_NOISE_PUNCT_RE, '').replace(/\s{2,}/g, ' ').trim();
  // Strip redundant leading city/province prefix like "孝感市双峰山小环线" -> "双峰山小环线"
  if (!GENERIC_ADMIN_ONLY_RE.test(s)) {
    const stripped = s.replace(LEADING_ADMIN_PREFIX_RE, '').trim();
    if (stripped.length >= 2) s = stripped;
  }
  return s;
}

export function isGenericTrackTitle(cleaned) {
  if (!cleaned || /^[\d\s.:_+-]+$/.test(cleaned)) return true;
  if (isHashOrRandomId(cleaned)) return true;
  if (isCommercialPoiName(cleaned)) return true;
  if (GENERIC_DEVICE_RE.test(cleaned) || GENERIC_SEGMENT_RE.test(cleaned) || CLOUD_TEMP_NOISE_RE.test(cleaned)) return true;
  const normalized = cleaned
    .replace(DURATION_TOKEN_STRIP_RE, ' ')
    .replace(METRIC_TOKEN_STRIP_RE, ' ')
    .replace(/[\s_+-]*\d+(?:\.\d+)?(?![A-Za-z\u4e00-\u9fa5])/g, ' ')
    .replace(/[()（）【】[\]·_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return true;
  if (GENERIC_DEVICE_RE.test(normalized) || GENERIC_SEGMENT_RE.test(normalized) || CLOUD_TEMP_NOISE_RE.test(normalized)) return true;
  const withoutAdmin = normalized.replace(ADMIN_WITH_SPORT_PREFIX_RE, '').trim();
  if (withoutAdmin && withoutAdmin !== normalized && (GENERIC_DEVICE_RE.test(withoutAdmin) || CLOUD_TEMP_NOISE_RE.test(withoutAdmin))) return true;
  return false;
}

/**
 * Clean and validate a candidate route name for community cloud consensus upload.
 * Returns the sanitized name if valid, or '' if rejected by any quality/noise rule.
 * @param {string} raw
 */
export function sanitizeCloudRouteName(raw) {
  const original = String(raw || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!original) return '';
  if (CLOUD_BAD_CONTENT_RE.test(original) || CLOUD_ROAD_NETWORK_NAME_RE.test(original)) return '';
  if (isHashOrRandomId(original)) return '';
  if (REPEATED_DECOR_NOISE_RE.test(original)) return '';

  let s = cleanTrackTitle(original.replace(EMOJI_STRIP_RE, ''));
  s = s.replace(HOLIDAY_PREFIX_RE, '').replace(/^20\d{2}[\s_-]+/u, '');
  s = s.replace(TRAILING_CLOUD_BRACKET_RE, '').replace(EMPTY_BRACKETS_RE, '').trim();
  s = s.replace(EDGE_NOISE_PUNCT_RE, '').replace(/\s{2,}/g, ' ').trim();

  const maxLen = /[\u4e00-\u9fa5]/.test(s) ? 24 : 60;
  if (s.length < 2 || s.length > maxLen) return '';
  if (isBannedAdminPlaceName(s) || isCommercialPoiName(s)) return '';
  if (isHashOrRandomId(s) || isGenericTrackTitle(s) || GENERIC_SEGMENT_RE.test(s) || CLOUD_TEMP_NOISE_RE.test(s)) return '';
  if (CLOUD_BAD_CONTENT_RE.test(s) || CLOUD_ROAD_NETWORK_NAME_RE.test(s) || CLOUD_PERSONAL_STATUS_RE.test(s)) return '';
  if (TRAILING_BARE_DIGITS_AFTER_CJK_RE.test(s) && !TRAILING_OUTDOOR_CODE_EXEMPT_RE.test(s)) return '';
  if (hasExcessiveNoiseRatio(s)) return '';
  return s;
}

/**
 * Unified predicate: returns true iff a raw filename or internal track title contains
 * a meaningful route/mountain name (not pure digits/dates, device defaults, copy/backup markers,
 * generic sport labels, hashes, administrative regions, or commercial POIs).
 * @param {string} raw
 */
export function isMeaningfulTrackName(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  if (isHashOrRandomId(s)) return false;
  const cleaned = cleanTrackTitle(s);
  if (!cleaned || cleaned.length < 2) return false;
  if (isBannedAdminPlaceName(cleaned) || isCommercialPoiName(cleaned) || isGenericTrackTitle(cleaned)) {
    return false;
  }
  return true;
}

/**
 * Returns true when a track file on disk lacks a meaningful route name.
 * @param {string} rawFileName
 */
export function isUnnamedTrackFile(rawFileName) {
  return !isMeaningfulTrackName(rawFileName);
}

/**
 * Resolve the primary heading shown in the summary card:
 * - If internal track name is meaningful, prefer it (respects descriptive internal titles).
 * - Otherwise if disk filename is meaningful, show the extension-stripped disk filename
 *   (beats junk internal names like "111", "Active Log", or "轨迹片段1").
 * - If both are unnamed, show the extension-stripped disk filename (more recognizable than "111").
 * @param {string} gpxName
 * @param {string} rawFileName
 */
export function resolveSummaryHeading(gpxName, rawFileName) {
  const diskName = String(rawFileName || '').trim();
  const diskBase = diskName.replace(TRACK_FILE_EXT_RE, '').trim();
  const internal = String(gpxName || '').trim();
  if (internal && isMeaningfulTrackName(internal)) {
    return internal;
  }
  if (diskBase && isMeaningfulTrackName(diskName)) {
    return diskBase;
  }
  return diskBase || internal || diskName;
}
