// Compact pure-offline geographic region lookup for annual trail recaps.
// Zero network requests; maps track centroids to city/mountain area names with configurable privacy.

/** @typedef {{ zh: string, en: string, provinceZh: string, provinceEn: string, lat: number, lon: number, radiusKm?: number }} RegionEntry */

/** @type {readonly RegionEntry[]} */
const REGIONS = [
  // China — Major cities & iconic outdoor mountain hubs
  { zh: '北京', en: 'Beijing', provinceZh: '北京', provinceEn: 'Beijing', lat: 39.904, lon: 116.407, radiusKm: 95 },
  { zh: '上海', en: 'Shanghai', provinceZh: '上海', provinceEn: 'Shanghai', lat: 31.230, lon: 121.474, radiusKm: 65 },
  { zh: '天津', en: 'Tianjin', provinceZh: '天津', provinceEn: 'Tianjin', lat: 39.084, lon: 117.201, radiusKm: 75 },
  { zh: '重庆', en: 'Chongqing', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 29.563, lon: 106.551, radiusKm: 115 },
  { zh: '杭州', en: 'Hangzhou', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.274, lon: 120.155, radiusKm: 75 },
  { zh: '宁波', en: 'Ningbo', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 29.868, lon: 121.544, radiusKm: 65 },
  { zh: '温州', en: 'Wenzhou', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 27.994, lon: 120.699, radiusKm: 75 },
  { zh: '台州', en: 'Taizhou', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 28.656, lon: 121.421, radiusKm: 70 },
  { zh: '金华', en: 'Jinhua', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 29.079, lon: 119.647, radiusKm: 65 },
  { zh: '丽水', en: 'Lishui', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 28.467, lon: 119.923, radiusKm: 80 },
  { zh: '湖州 · 莫干山', en: 'Huzhou · Moganshan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.630, lon: 119.860, radiusKm: 55 },
  { zh: '南京', en: 'Nanjing', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 32.060, lon: 118.797, radiusKm: 70 },
  { zh: '苏州', en: 'Suzhou', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.299, lon: 120.585, radiusKm: 60 },
  { zh: '无锡', en: 'Wuxi', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.491, lon: 120.312, radiusKm: 55 },
  { zh: '武汉', en: 'Wuhan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.593, lon: 114.305, radiusKm: 85 },
  { zh: '宜昌', en: 'Yichang', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.692, lon: 111.287, radiusKm: 85 },
  { zh: '恩施', en: 'Enshi', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.272, lon: 109.488, radiusKm: 95 },
  { zh: '神农架', en: 'Shennongjia', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.744, lon: 110.676, radiusKm: 70 },
  { zh: '十堰 · 武当山', en: 'Shiyan · Wudang', provinceZh: '湖北', provinceEn: 'Hubei', lat: 32.400, lon: 111.005, radiusKm: 80 },
  { zh: '黄山', en: 'Huangshan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.132, lon: 118.170, radiusKm: 80 },
  { zh: '合肥', en: 'Hefei', provinceZh: '安徽', provinceEn: 'Anhui', lat: 31.821, lon: 117.227, radiusKm: 80 },
  { zh: '萍乡 · 武功山', en: 'Pingxiang · Wugongshan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 27.460, lon: 114.170, radiusKm: 75 },
  { zh: '九江 · 庐山', en: 'Jiujiang · Lushan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 29.566, lon: 115.980, radiusKm: 75 },
  { zh: '上饶 · 三清山', en: 'Shangrao · Sanqingshan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 28.907, lon: 118.066, radiusKm: 80 },
  { zh: '南昌', en: 'Nanchang', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 28.683, lon: 115.858, radiusKm: 75 },
  { zh: '长沙', en: 'Changsha', provinceZh: '湖南', provinceEn: 'Hunan', lat: 28.228, lon: 112.939, radiusKm: 85 },
  { zh: '张家界', en: 'Zhangjiajie', provinceZh: '湖南', provinceEn: 'Hunan', lat: 29.117, lon: 110.479, radiusKm: 85 },
  { zh: '郴州', en: 'Chenzhou', provinceZh: '湖南', provinceEn: 'Hunan', lat: 25.771, lon: 113.015, radiusKm: 85 },
  { zh: '登封 · 嵩山', en: 'Dengfeng · Songshan', provinceZh: '河南', provinceEn: 'Henan', lat: 34.485, lon: 113.036, radiusKm: 70 },
  { zh: '郑州', en: 'Zhengzhou', provinceZh: '河南', provinceEn: 'Henan', lat: 34.747, lon: 113.625, radiusKm: 80 },
  { zh: '洛阳', en: 'Luoyang', provinceZh: '河南', provinceEn: 'Henan', lat: 34.619, lon: 112.454, radiusKm: 85 },
  { zh: '安阳 · 太行山', en: 'Anyang · Taihang', provinceZh: '河南', provinceEn: 'Henan', lat: 36.100, lon: 113.850, radiusKm: 85 },
  { zh: '泰安 · 泰山', en: 'Taian · Taishan', provinceZh: '山东', provinceEn: 'Shandong', lat: 36.256, lon: 117.101, radiusKm: 75 },
  { zh: '青岛 · 崂山', en: 'Qingdao · Laoshan', provinceZh: '山东', provinceEn: 'Shandong', lat: 36.168, lon: 120.576, radiusKm: 80 },
  { zh: '济南', en: 'Jinan', provinceZh: '山东', provinceEn: 'Shandong', lat: 36.651, lon: 117.120, radiusKm: 75 },
  { zh: '忻州 · 五台山', en: 'Xinzhou · Wutaishan', provinceZh: '山西', provinceEn: 'Shanxi', lat: 39.015, lon: 113.568, radiusKm: 85 },
  { zh: '太原', en: 'Taiyuan', provinceZh: '山西', provinceEn: 'Shanxi', lat: 37.871, lon: 112.549, radiusKm: 85 },
  { zh: '西安 · 秦岭', en: 'Xian · Qinling', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 34.050, lon: 108.940, radiusKm: 85 },
  { zh: '宝鸡 · 太白山', en: 'Baoji · Taibaishan', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.955, lon: 107.768, radiusKm: 85 },
  { zh: '渭南 · 华山', en: 'Weinan · Huashan', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 34.488, lon: 110.089, radiusKm: 75 },
  { zh: '成都', en: 'Chengdu', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.659, lon: 104.066, radiusKm: 85 },
  { zh: '阿坝 · 四姑娘山', en: 'Aba · Siguniangshan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.110, lon: 102.900, radiusKm: 130 },
  { zh: '甘孜 · 贡嘎', en: 'Ganzi · Gongga', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.596, lon: 101.879, radiusKm: 145 },
  { zh: '稻城 · 亚丁', en: 'Daocheng · Yading', provinceZh: '四川', provinceEn: 'Sichuan', lat: 28.460, lon: 100.340, radiusKm: 115 },
  { zh: '凉山 · 螺髻山', en: 'Liangshan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 27.882, lon: 102.267, radiusKm: 110 },
  { zh: '昆明', en: 'Kunming', provinceZh: '云南', provinceEn: 'Yunnan', lat: 25.040, lon: 102.712, radiusKm: 95 },
  { zh: '大理', en: 'Dali', provinceZh: '云南', provinceEn: 'Yunnan', lat: 25.606, lon: 100.268, radiusKm: 90 },
  { zh: '丽江 · 玉龙雪山', en: 'Lijiang', provinceZh: '云南', provinceEn: 'Yunnan', lat: 26.872, lon: 100.233, radiusKm: 95 },
  { zh: '香格里拉 · 梅里', en: 'Shangri-La · Meili', provinceZh: '云南', provinceEn: 'Yunnan', lat: 27.826, lon: 99.707, radiusKm: 120 },
  { zh: '拉萨', en: 'Lhasa', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.653, lon: 91.172, radiusKm: 130 },
  { zh: '林芝 · 南迦巴瓦', en: 'Nyingchi', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.649, lon: 94.362, radiusKm: 150 },
  { zh: '日喀则 · 珠峰', en: 'Shigatse · Everest', provinceZh: '西藏', provinceEn: 'Tibet', lat: 28.600, lon: 87.300, radiusKm: 170 },
  { zh: '甘南 · 扎尕那', en: 'Gannan · Zhagana', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 34.230, lon: 103.170, radiusKm: 115 },
  { zh: '兰州', en: 'Lanzhou', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 36.061, lon: 103.834, radiusKm: 95 },
  { zh: '张掖 · 祁连山', en: 'Zhangye · Qilian', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 38.926, lon: 100.450, radiusKm: 125 },
  { zh: '西宁 · 青海湖', en: 'Xining · Qinghai', provinceZh: '青海', provinceEn: 'Qinghai', lat: 36.617, lon: 101.778, radiusKm: 130 },
  { zh: '乌鲁木齐 · 天山', en: 'Urumqi · Tianshan', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.825, lon: 87.617, radiusKm: 145 },
  { zh: '伊犁 · 乌孙/夏塔', en: 'Ili · Tianshan', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.500, lon: 81.320, radiusKm: 165 },
  { zh: '阿勒泰 · 喀纳斯', en: 'Altay · Kanas', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 48.500, lon: 87.020, radiusKm: 165 },
  { zh: '喀什 · 帕米尔', en: 'Kashgar · Pamir', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 38.500, lon: 75.500, radiusKm: 185 },
  { zh: '深圳', en: 'Shenzhen', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.543, lon: 114.058, radiusKm: 55 },
  { zh: '广州', en: 'Guangzhou', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.129, lon: 113.264, radiusKm: 75 },
  { zh: '惠州 · 罗浮山', en: 'Huizhou', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.112, lon: 114.416, radiusKm: 70 },
  { zh: '清远 · 船底顶', en: 'Qingyuan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 24.300, lon: 113.100, radiusKm: 85 },
  { zh: '香港', en: 'Hong Kong', provinceZh: '香港', provinceEn: 'Hong Kong', lat: 22.319, lon: 114.169, radiusKm: 40 },
  { zh: '桂林', en: 'Guilin', provinceZh: '广西', provinceEn: 'Guangxi', lat: 25.274, lon: 110.299, radiusKm: 90 },
  { zh: '南宁', en: 'Nanning', provinceZh: '广西', provinceEn: 'Guangxi', lat: 22.817, lon: 108.367, radiusKm: 95 },
  { zh: '贵阳', en: 'Guiyang', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 26.647, lon: 106.630, radiusKm: 95 },
  { zh: '福州', en: 'Fuzhou', provinceZh: '福建', provinceEn: 'Fujian', lat: 26.075, lon: 119.296, radiusKm: 85 },
  { zh: '厦门', en: 'Xiamen', provinceZh: '福建', provinceEn: 'Fujian', lat: 24.480, lon: 118.089, radiusKm: 75 },
  { zh: '宁德 · 太姥山', en: 'Ningde', provinceZh: '福建', provinceEn: 'Fujian', lat: 26.666, lon: 119.548, radiusKm: 75 },
  { zh: '台北', en: 'Taipei', provinceZh: '台湾', provinceEn: 'Taiwan', lat: 25.033, lon: 121.565, radiusKm: 65 },
  { zh: '南投 · 玉山/合欢山', en: 'Nantou · Yushan', provinceZh: '台湾', provinceEn: 'Taiwan', lat: 23.900, lon: 121.000, radiusKm: 80 },
  { zh: '张家口 · 崇礼/小五台', en: 'Zhangjiakou', provinceZh: '河北', provinceEn: 'Hebei', lat: 40.400, lon: 115.100, radiusKm: 95 },
  { zh: '承德', en: 'Chengde', provinceZh: '河北', provinceEn: 'Hebei', lat: 40.952, lon: 117.963, radiusKm: 95 },
  { zh: '延边 · 长白山', en: 'Changbaishan', provinceZh: '吉林', provinceEn: 'Jilin', lat: 42.006, lon: 128.055, radiusKm: 110 },
  { zh: '大连', en: 'Dalian', provinceZh: '辽宁', provinceEn: 'Liaoning', lat: 38.914, lon: 121.615, radiusKm: 85 },
  { zh: '沈阳', en: 'Shenyang', provinceZh: '辽宁', provinceEn: 'Liaoning', lat: 41.806, lon: 123.431, radiusKm: 95 },
  { zh: '哈尔滨', en: 'Harbin', provinceZh: '黑龙江', provinceEn: 'Heilongjiang', lat: 45.803, lon: 126.535, radiusKm: 110 },
  { zh: '三亚', en: 'Sanya', provinceZh: '海南', provinceEn: 'Hainan', lat: 18.253, lon: 109.512, radiusKm: 90 },

  // International outdoor hubs
  { zh: '东京 · 富士山', en: 'Tokyo · Mt. Fuji', provinceZh: '日本', provinceEn: 'Japan', lat: 35.500, lon: 139.200, radiusKm: 120 },
  { zh: '长野 · 日本阿尔卑斯', en: 'Nagano · Japan Alps', provinceZh: '日本', provinceEn: 'Japan', lat: 36.250, lon: 137.750, radiusKm: 115 },
  { zh: '京都 · 关西', en: 'Kyoto · Kansai', provinceZh: '日本', provinceEn: 'Japan', lat: 35.012, lon: 135.768, radiusKm: 105 },
  { zh: '北海道', en: 'Hokkaido', provinceZh: '日本', provinceEn: 'Japan', lat: 43.220, lon: 142.863, radiusKm: 180 },
  { zh: '首尔 · 北汉山', en: 'Seoul', provinceZh: '韩国', provinceEn: 'South Korea', lat: 37.566, lon: 126.978, radiusKm: 95 },
  { zh: '济州 · 汉拿山', en: 'Jeju · Hallasan', provinceZh: '韩国', provinceEn: 'South Korea', lat: 33.362, lon: 126.533, radiusKm: 70 },
  { zh: '瑞士 · 阿尔卑斯', en: 'Swiss Alps', provinceZh: '瑞士', provinceEn: 'Switzerland', lat: 46.550, lon: 8.000, radiusKm: 150 },
  { zh: '霞慕尼 · 勃朗峰', en: 'Chamonix · Mont Blanc', provinceZh: '法国', provinceEn: 'France', lat: 45.924, lon: 6.869, radiusKm: 115 },
  { zh: '多洛米蒂', en: 'Dolomites', provinceZh: '意大利', provinceEn: 'Italy', lat: 46.540, lon: 12.135, radiusKm: 120 },
  { zh: '加德满都 · 喜马拉雅', en: 'Kathmandu · Himalaya', provinceZh: '尼泊尔', provinceEn: 'Nepal', lat: 27.900, lon: 85.800, radiusKm: 190 },
  { zh: '优胜美地 · 内华达山', en: 'Yosemite · Sierra', provinceZh: '美国', provinceEn: 'USA', lat: 37.749, lon: -119.588, radiusKm: 165 },
  { zh: '西雅图 · 喀斯喀特', en: 'Seattle · Cascades', provinceZh: '美国', provinceEn: 'USA', lat: 47.606, lon: -121.800, radiusKm: 160 },
  { zh: '丹佛 · 落基山', en: 'Denver · Rockies', provinceZh: '美国', provinceEn: 'USA', lat: 39.650, lon: -105.600, radiusKm: 175 },
  { zh: '班夫 · 落基山', en: 'Banff · Rockies', provinceZh: '加拿大', provinceEn: 'Canada', lat: 51.178, lon: -115.571, radiusKm: 175 },
  { zh: '皇后镇 · 南岛', en: 'Queenstown · NZ', provinceZh: '新西兰', provinceEn: 'New Zealand', lat: -45.031, lon: 168.663, radiusKm: 175 },
  { zh: '巴塔哥尼亚', en: 'Patagonia', provinceZh: '南美', provinceEn: 'South America', lat: -50.100, lon: -73.000, radiusKm: 240 },
];

const RAD = Math.PI / 180;

function approxDistanceKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const avgLat = ((lat1 + lat2) * 0.5) * RAD;
  const x = dLon * Math.cos(avgLat);
  return Math.hypot(x, dLat) * 6371;
}

/**
 * Resolve a coordinate to an offline city/mountain region entry.
 * Returns null if outside known hubs (caller falls back to coordinate grid label).
 * @param {number} lat
 * @param {number} lon
 * @returns {{ zh: string, en: string, provinceZh: string, provinceEn: string, key: string } | null}
 */
export function lookupOfflineRegion(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best = null;
  let bestScore = Infinity;
  for (const item of REGIONS) {
    const dist = approxDistanceKm(lat, lon, item.lat, item.lon);
    const limit = item.radiusKm || 85;
    if (dist <= limit) {
      // Normalized score favors tighter specific mountain hubs over huge metro radii
      const score = dist / limit;
      if (score < bestScore) {
        bestScore = score;
        best = item;
      }
    }
  }
  if (!best) return null;
  return {
    zh: best.zh,
    en: best.en,
    provinceZh: best.provinceZh,
    provinceEn: best.provinceEn,
    key: best.en,
  };
}
