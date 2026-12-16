// Pure-offline geographic region, mountain peak, smart naming, and compact map outlines
// for Annual Trail Recap (zero network requests, lazy-loaded with recap studio).

/** @typedef {{ zh: string, en: string, provinceZh: string, provinceEn: string, lat: number, lon: number, radiusKm?: number }} RegionEntry */
/** @typedef {{ zh: string, en: string, provinceZh: string, provinceEn: string, lat: number, lon: number, radiusKm?: number }} PeakEntry */

/** @type {readonly PeakEntry[]} */
const PEAKS = [
  // 五岳 & 华中/中原/三峡/湖北名山
  { zh: '武功山', en: 'Wugongshan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 27.460, lon: 114.170, radiusKm: 32 },
  { zh: '羊狮慕', en: 'Yangshimu', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 27.520, lon: 114.245, radiusKm: 16 },
  { zh: '嵩山', en: 'Songshan', provinceZh: '河南', provinceEn: 'Henan', lat: 34.485, lon: 113.036, radiusKm: 28 },
  { zh: '泰山', en: 'Taishan', provinceZh: '山东', provinceEn: 'Shandong', lat: 36.256, lon: 117.101, radiusKm: 25 },
  { zh: '华山', en: 'Huashan', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 34.489, lon: 110.088, radiusKm: 24 },
  { zh: '衡山', en: 'Hengshan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 27.295, lon: 112.705, radiusKm: 26 },
  { zh: '恒山', en: 'Beiyue Hengshan', provinceZh: '山西', provinceEn: 'Shanxi', lat: 39.673, lon: 113.732, radiusKm: 26 },
  { zh: '庐山', en: 'Lushan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 29.566, lon: 115.980, radiusKm: 26 },
  { zh: '三清山', en: 'Sanqingshan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 28.907, lon: 118.066, radiusKm: 24 },
  { zh: '井冈山', en: 'Jinggangshan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 26.575, lon: 114.165, radiusKm: 28 },
  { zh: '明月山', en: 'Mingyueshan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 27.595, lon: 114.275, radiusKm: 18 },
  { zh: '三峡之巅', en: 'Peak of Three Gorges', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 31.045, lon: 109.618, radiusKm: 22 },
  { zh: '三峡龙脊', en: 'Three Gorges Dragon Ridge', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.822, lon: 111.008, radiusKm: 18 },
  { zh: '巫山神女峰', en: 'Wushan Goddess Peak', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 31.055, lon: 109.972, radiusKm: 22 },
  { zh: '双峰山', en: 'Shuangfengshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.345, lon: 114.230, radiusKm: 18 },
  { zh: '清凉寨', en: 'Qingliangzhai', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.262, lon: 114.258, radiusKm: 12 },
  { zh: '云雾山', en: 'Yunwushan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.145, lon: 114.225, radiusKm: 14 },
  { zh: '木兰山', en: 'Mulanshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.106, lon: 114.455, radiusKm: 16 },
  { zh: '木兰天池', en: 'Mulan Tianchi', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.185, lon: 114.435, radiusKm: 12 },
  { zh: '九真山', en: 'Jiuzhenshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.495, lon: 113.945, radiusKm: 12 },
  { zh: '八分山', en: 'Bafenshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.365, lon: 114.325, radiusKm: 10 },
  { zh: '龙泉山', en: 'Longquanshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.405, lon: 114.525, radiusKm: 10 },
  { zh: '龟峰山', en: 'Guifengshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.115, lon: 115.275, radiusKm: 22 },
  { zh: '薄刀峰', en: 'Bodaofeng', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.245, lon: 115.650, radiusKm: 18 },
  { zh: '九宫山', en: 'Jiugongshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 29.403, lon: 114.661, radiusKm: 24 },
  { zh: '大幕山', en: 'Damushan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 29.665, lon: 114.525, radiusKm: 18 },
  { zh: '潜山 · 咸宁', en: 'Qianshan Xianning', provinceZh: '湖北', provinceEn: 'Hubei', lat: 29.820, lon: 114.350, radiusKm: 18 },
  { zh: '幕阜山', en: 'Mufushan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 29.015, lon: 113.840, radiusKm: 24 },
  { zh: '大洪山', en: 'Dahongshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.460, lon: 112.975, radiusKm: 26 },
  { zh: '神农架', en: 'Shennongjia', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.448, lon: 110.308, radiusKm: 42 },
  { zh: '武当山', en: 'Wudangshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 32.400, lon: 111.005, radiusKm: 28 },
  { zh: '恩施大峡谷', en: 'Enshi Grand Canyon', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.440, lon: 109.160, radiusKm: 24 },
  { zh: '鹿院坪', en: 'Luyuanping', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.488, lon: 109.242, radiusKm: 16 },
  { zh: '屏山峡谷', en: 'Pingshan Canyon', provinceZh: '湖北', provinceEn: 'Hubei', lat: 29.885, lon: 110.062, radiusKm: 22 },
  { zh: '地心谷', en: 'Dixin Valley', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.460, lon: 109.840, radiusKm: 20 },
  { zh: '齐岳山', en: 'Qiyueshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.265, lon: 108.738, radiusKm: 24 },
  { zh: '柴埠溪', en: 'Chaibuxi', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.200, lon: 110.675, radiusKm: 24 },
  { zh: '天堂寨', en: 'Tiantangzhai', provinceZh: '安徽', provinceEn: 'Anhui', lat: 31.125, lon: 115.775, radiusKm: 26 },
  { zh: '大别山 · 白马尖', en: 'Dabie Baimajian', provinceZh: '安徽', provinceEn: 'Anhui', lat: 31.135, lon: 116.185, radiusKm: 24 },
  { zh: '老君山', en: 'Laojunshan', provinceZh: '河南', provinceEn: 'Henan', lat: 33.722, lon: 111.641, radiusKm: 26 },
  { zh: '白云山', en: 'Baiyunshan', provinceZh: '河南', provinceEn: 'Henan', lat: 33.671, lon: 111.838, radiusKm: 22 },
  { zh: '云台山', en: 'Yuntaishan', provinceZh: '河南', provinceEn: 'Henan', lat: 35.429, lon: 113.368, radiusKm: 24 },
  { zh: '王莽岭', en: 'Wangmangling', provinceZh: '山西', provinceEn: 'Shanxi', lat: 35.695, lon: 113.595, radiusKm: 24 },
  { zh: '南太行', en: 'South Taihang', provinceZh: '河南', provinceEn: 'Henan', lat: 35.630, lon: 113.660, radiusKm: 35 },
  { zh: '岳麓山', en: 'Yuelushan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 28.185, lon: 112.936, radiusKm: 14 },
  { zh: '大围山', en: 'Daweishan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 28.425, lon: 114.125, radiusKm: 24 },
  { zh: '天门山', en: 'Tianmenshan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 29.048, lon: 110.478, radiusKm: 22 },
  { zh: '张家界', en: 'Zhangjiajie', provinceZh: '湖南', provinceEn: 'Hunan', lat: 29.349, lon: 110.440, radiusKm: 28 },
  { zh: '莽山', en: 'Mangshan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 24.950, lon: 112.930, radiusKm: 26 },
  { zh: '高椅岭', en: 'Gaoyiling', provinceZh: '湖南', provinceEn: 'Hunan', lat: 25.925, lon: 113.215, radiusKm: 18 },
  { zh: '八面山', en: 'Bamianshan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 26.010, lon: 113.720, radiusKm: 24 },

  // 华东名山 & 经典徒步线
  { zh: '黄山', en: 'Huangshan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.132, lon: 118.170, radiusKm: 26 },
  { zh: '九华山', en: 'Jiuhuashan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.483, lon: 117.805, radiusKm: 24 },
  { zh: '天柱山', en: 'Tianzhushan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.733, lon: 116.458, radiusKm: 24 },
  { zh: '齐云山', en: 'Qiyunshan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 29.814, lon: 118.037, radiusKm: 18 },
  { zh: '清凉峰', en: 'Qingliangfeng', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.115, lon: 118.855, radiusKm: 24 },
  { zh: '大明山', en: 'Damingshan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.032, lon: 118.995, radiusKm: 20 },
  { zh: '天目山', en: 'Tianmushan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.345, lon: 119.438, radiusKm: 24 },
  { zh: '莫干山', en: 'Moganshan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.612, lon: 119.860, radiusKm: 22 },
  { zh: '龙王山', en: 'Longwangshan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.405, lon: 119.442, radiusKm: 18 },
  { zh: '西湖群山', en: 'West Lake Hills', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.228, lon: 120.112, radiusKm: 16 },
  { zh: '括苍山', en: 'Kuocangshan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 28.812, lon: 120.922, radiusKm: 24 },
  { zh: '神仙居', en: 'Shenxianju', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 28.698, lon: 120.605, radiusKm: 22 },
  { zh: '雁荡山', en: 'Yandangshan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 28.374, lon: 121.062, radiusKm: 24 },
  { zh: '百山祖', en: 'Baishanzu', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 27.752, lon: 119.195, radiusKm: 24 },
  { zh: '千八线', en: 'Qianba Ridge', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 27.895, lon: 119.185, radiusKm: 24 },
  { zh: '四明山', en: 'Simingshan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 29.740, lon: 121.115, radiusKm: 26 },
  { zh: '紫金山', en: 'Zijinshan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 32.071, lon: 118.850, radiusKm: 14 },
  { zh: '老山', en: 'Laoshan Nanjing', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 32.105, lon: 118.610, radiusKm: 16 },
  { zh: '灵岩山', en: 'Lingyanshan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.265, lon: 120.502, radiusKm: 14 },
  { zh: '惠山', en: 'Huishan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.572, lon: 120.258, radiusKm: 14 },
  { zh: '崂山', en: 'Laoshan', provinceZh: '山东', provinceEn: 'Shandong', lat: 36.178, lon: 120.618, radiusKm: 24 },
  { zh: '蒙山', en: 'Mengshan', provinceZh: '山东', provinceEn: 'Shandong', lat: 35.565, lon: 117.855, radiusKm: 24 },
  { zh: '武夷山', en: 'Wuyishan', provinceZh: '福建', provinceEn: 'Fujian', lat: 27.730, lon: 117.955, radiusKm: 28 },
  { zh: '太姥山', en: 'Taimushan', provinceZh: '福建', provinceEn: 'Fujian', lat: 27.105, lon: 120.205, radiusKm: 22 },
  { zh: '鼓山', en: 'Gushan', provinceZh: '福建', provinceEn: 'Fujian', lat: 26.058, lon: 119.388, radiusKm: 14 },

  // 华北名山
  { zh: '五台山', en: 'Wutaishan', provinceZh: '山西', provinceEn: 'Shanxi', lat: 39.015, lon: 113.568, radiusKm: 32 },
  { zh: '小五台山', en: 'Xiaowutaishan', provinceZh: '河北', provinceEn: 'Hebei', lat: 39.968, lon: 115.048, radiusKm: 26 },
  { zh: '东灵山', en: 'Donglingshan', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.025, lon: 115.448, radiusKm: 22 },
  { zh: '海坨山', en: 'Haituoshan', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.562, lon: 115.815, radiusKm: 22 },
  { zh: '百花山', en: 'Baihuashan', provinceZh: '北京', provinceEn: 'Beijing', lat: 39.832, lon: 115.575, radiusKm: 20 },
  { zh: '香山', en: 'Xiangshan', provinceZh: '北京', provinceEn: 'Beijing', lat: 39.991, lon: 116.188, radiusKm: 12 },
  { zh: '凤凰岭', en: 'Fenghuangling', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.108, lon: 116.082, radiusKm: 14 },
  { zh: '云蒙山', en: 'Yunmengshan', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.562, lon: 116.688, radiusKm: 20 },
  { zh: '箭扣长城', en: 'Jiankou Great Wall', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.456, lon: 116.526, radiusKm: 16 },
  { zh: '盘山', en: 'Panshan', provinceZh: '天津', provinceEn: 'Tianjin', lat: 40.088, lon: 117.272, radiusKm: 18 },
  { zh: '雾灵山', en: 'Wulingshan', provinceZh: '河北', provinceEn: 'Hebei', lat: 40.605, lon: 117.465, radiusKm: 22 },
  { zh: '白石山', en: 'Baishishan', provinceZh: '河北', provinceEn: 'Hebei', lat: 39.210, lon: 114.695, radiusKm: 22 },

  // 华南 & 港澳台
  { zh: '船底顶', en: 'Chuandiding', provinceZh: '广东', provinceEn: 'Guangdong', lat: 24.535, lon: 113.562, radiusKm: 24 },
  { zh: '丹霞山', en: 'Danxiashan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 25.025, lon: 113.738, radiusKm: 22 },
  { zh: '罗浮山', en: 'Luofushan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.268, lon: 114.055, radiusKm: 22 },
  { zh: '梧桐山', en: 'Wutongshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.576, lon: 114.214, radiusKm: 12 },
  { zh: '七娘山', en: 'Qiniangshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.536, lon: 114.532, radiusKm: 14 },
  { zh: '梅沙尖', en: 'Meishajian', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.617, lon: 114.287, radiusKm: 10 },
  { zh: '大南山', en: 'Dananshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.495, lon: 113.902, radiusKm: 10 },
  { zh: '莫六公山', en: 'Moliugongshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 24.300, lon: 112.905, radiusKm: 20 },
  { zh: '火炉山', en: 'Huolushan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.186, lon: 113.382, radiusKm: 10 },
  { zh: '大帽山', en: 'Tai Mo Shan', provinceZh: '香港', provinceEn: 'Hong Kong', lat: 22.411, lon: 114.123, radiusKm: 14 },
  { zh: '麦理浩径', en: 'MacLehose Trail', provinceZh: '香港', provinceEn: 'Hong Kong', lat: 22.392, lon: 114.310, radiusKm: 16 },
  { zh: '凤凰山', en: 'Lantau Peak', provinceZh: '香港', provinceEn: 'Hong Kong', lat: 22.251, lon: 113.922, radiusKm: 12 },
  { zh: '猫儿山', en: 'Maoershan', provinceZh: '广西', provinceEn: 'Guangxi', lat: 25.862, lon: 110.415, radiusKm: 26 },
  { zh: '圣堂山', en: 'Shengtangshan', provinceZh: '广西', provinceEn: 'Guangxi', lat: 23.972, lon: 110.125, radiusKm: 22 },
  { zh: '五指山', en: 'Wuzhishan', provinceZh: '海南', provinceEn: 'Hainan', lat: 18.898, lon: 109.698, radiusKm: 26 },
  { zh: '玉山', en: 'Yushan', provinceZh: '台湾', provinceEn: 'Taiwan', lat: 23.470, lon: 120.957, radiusKm: 26 },
  { zh: '雪山', en: 'Xueshan', provinceZh: '台湾', provinceEn: 'Taiwan', lat: 24.383, lon: 121.231, radiusKm: 24 },
  { zh: '合欢山', en: 'Hehuanshan', provinceZh: '台湾', provinceEn: 'Taiwan', lat: 24.142, lon: 121.272, radiusKm: 20 },

  // 西南 & 川藏滇黔雪山名峰
  { zh: '四姑娘山', en: 'Mt. Siguniang', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.110, lon: 102.902, radiusKm: 28 },
  { zh: '毕棚沟', en: 'Bipenggou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.275, lon: 102.885, radiusKm: 22 },
  { zh: '半脊峰', en: 'Banjifeng', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.260, lon: 102.855, radiusKm: 14 },
  { zh: '达古冰川', en: 'Dagu Glacier', provinceZh: '四川', provinceEn: 'Sichuan', lat: 32.225, lon: 102.775, radiusKm: 26 },
  { zh: '三奥雪山', en: 'San’ao Snow Mtn', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.985, lon: 103.110, radiusKm: 22 },
  { zh: '九寨沟', en: 'Jiuzhaigou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 33.200, lon: 103.918, radiusKm: 28 },
  { zh: '黄龙', en: 'Huanglong', provinceZh: '四川', provinceEn: 'Sichuan', lat: 32.755, lon: 103.825, radiusKm: 24 },
  { zh: '七藏沟', en: 'Qizanggou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 32.985, lon: 103.525, radiusKm: 24 },
  { zh: '莲宝叶则', en: 'Lianbaoyeze', provinceZh: '四川', provinceEn: 'Sichuan', lat: 33.175, lon: 101.075, radiusKm: 32 },
  { zh: '贡嘎山', en: 'Minya Konka', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.596, lon: 101.879, radiusKm: 38 },
  { zh: '子梅垭口 · 贡嘎', en: 'Zimei Pass', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.535, lon: 101.795, radiusKm: 18 },
  { zh: '鱼子西', en: 'Yuzixi', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.085, lon: 101.515, radiusKm: 18 },
  { zh: '折多山', en: 'Zheduoshan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.068, lon: 101.805, radiusKm: 18 },
  { zh: '雅拉雪山', en: 'Yala Snow Mtn', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.415, lon: 101.775, radiusKm: 24 },
  { zh: '牛背山', en: 'Niubeishan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.756, lon: 102.362, radiusKm: 24 },
  { zh: '冷嘎措', en: 'Lengga Co', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.555, lon: 101.662, radiusKm: 22 },
  { zh: '党岭', en: 'Dangling', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.028, lon: 101.402, radiusKm: 28 },
  { zh: '格聂神山', en: 'Genyen', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.808, lon: 99.780, radiusKm: 36 },
  { zh: '稻城亚丁', en: 'Yading', provinceZh: '四川', provinceEn: 'Sichuan', lat: 28.415, lon: 100.340, radiusKm: 34 },
  { zh: '峨眉山', en: 'Emeishan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.520, lon: 103.332, radiusKm: 26 },
  { zh: '青城山', en: 'Qingchengshan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.902, lon: 103.562, radiusKm: 20 },
  { zh: '光雾山', en: 'Guangwushan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 32.658, lon: 106.798, radiusKm: 28 },
  { zh: '九顶山', en: 'Jiudingshan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.545, lon: 103.855, radiusKm: 26 },
  { zh: '奥太娜', en: 'Aotaina', provinceZh: '四川', provinceEn: 'Sichuan', lat: 32.025, lon: 103.165, radiusKm: 26 },
  { zh: '金佛山', en: 'Jinfoshan', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 29.020, lon: 107.185, radiusKm: 26 },
  { zh: '仙女山', en: 'Xiannvshan', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 29.478, lon: 107.732, radiusKm: 24 },
  { zh: '梵净山', en: 'Fanjingshan', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 27.910, lon: 108.698, radiusKm: 28 },
  { zh: '韭菜坪', en: 'Jiucaiping', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 26.995, lon: 104.695, radiusKm: 26 },
  { zh: '雨崩 · 梅里雪山', en: 'Yubeng · Meili', provinceZh: '云南', provinceEn: 'Yunnan', lat: 28.400, lon: 98.810, radiusKm: 36 },
  { zh: '哈巴雪山', en: 'Haba Snow Mtn', provinceZh: '云南', provinceEn: 'Yunnan', lat: 27.320, lon: 100.095, radiusKm: 28 },
  { zh: '虎跳峡', en: 'Tiger Leaping Gorge', provinceZh: '云南', provinceEn: 'Yunnan', lat: 27.202, lon: 100.120, radiusKm: 22 },
  { zh: '玉龙雪山', en: 'Jade Dragon Mtn', provinceZh: '云南', provinceEn: 'Yunnan', lat: 27.105, lon: 100.178, radiusKm: 26 },
  { zh: '苍山', en: 'Cangshan', provinceZh: '云南', provinceEn: 'Yunnan', lat: 25.678, lon: 100.105, radiusKm: 24 },
  { zh: '高黎贡山', en: 'Gaoligongshan', provinceZh: '云南', provinceEn: 'Yunnan', lat: 25.300, lon: 98.765, radiusKm: 40 },
  { zh: '轿子雪山', en: 'Jiaozi Snow Mtn', provinceZh: '云南', provinceEn: 'Yunnan', lat: 26.085, lon: 102.845, radiusKm: 26 },
  { zh: '南迦巴瓦', en: 'Namcha Barwa', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.628, lon: 95.056, radiusKm: 42 },
  { zh: '冈仁波齐', en: 'Mt. Kailash', provinceZh: '西藏', provinceEn: 'Tibet', lat: 31.067, lon: 81.312, radiusKm: 42 },
  { zh: '库拉岗日', en: 'Kula Kangri', provinceZh: '西藏', provinceEn: 'Tibet', lat: 28.227, lon: 90.616, radiusKm: 40 },
  { zh: '珠峰东坡', en: 'Everest East Face', provinceZh: '西藏', provinceEn: 'Tibet', lat: 27.988, lon: 87.120, radiusKm: 45 },

  // 西北 & 东北名山
  { zh: '太白山', en: 'Taibaishan', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.955, lon: 107.765, radiusKm: 34 },
  { zh: '鳌山', en: 'Aoshan', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.945, lon: 107.425, radiusKm: 26 },
  { zh: '终南山', en: 'Zhongnanshan', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.960, lon: 108.950, radiusKm: 30 },
  { zh: '冰晶顶', en: 'Bingjingding', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.830, lon: 108.485, radiusKm: 22 },
  { zh: '扎尕那', en: 'Zhagana', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 34.236, lon: 103.178, radiusKm: 30 },
  { zh: '岗什卡雪峰', en: 'Gangshika', provinceZh: '青海', provinceEn: 'Qinghai', lat: 37.698, lon: 101.460, radiusKm: 34 },
  { zh: '玉珠峰', en: 'Yuzhu Peak', provinceZh: '青海', provinceEn: 'Qinghai', lat: 35.648, lon: 94.235, radiusKm: 38 },
  { zh: '贺兰山', en: 'Helanshan', provinceZh: '宁夏', provinceEn: 'Ningxia', lat: 38.820, lon: 105.945, radiusKm: 36 },
  { zh: '乌孙古道', en: 'Wusun Trail', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 42.385, lon: 82.060, radiusKm: 55 },
  { zh: '博格达峰', en: 'Bogda Peak', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.800, lon: 88.332, radiusKm: 36 },
  { zh: '喀纳斯', en: 'Kanas', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 48.720, lon: 87.020, radiusKm: 48 },
  { zh: '慕士塔格峰', en: 'Muztagh Ata', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 38.275, lon: 75.116, radiusKm: 42 },
  { zh: '长白山', en: 'Changbaishan', provinceZh: '吉林', provinceEn: 'Jilin', lat: 42.005, lon: 128.055, radiusKm: 38 },
  { zh: '千山', en: 'Qianshan', provinceZh: '辽宁', provinceEn: 'Liaoning', lat: 41.028, lon: 123.128, radiusKm: 22 },

  // 国际经典户外山峰
  { zh: '富士山', en: 'Mt. Fuji', provinceZh: '日本', provinceEn: 'Japan', lat: 35.361, lon: 138.727, radiusKm: 35 },
  { zh: '枪岳 · 北阿尔卑斯', en: 'Mt. Yari · Japan Alps', provinceZh: '日本', provinceEn: 'Japan', lat: 36.342, lon: 137.648, radiusKm: 38 },
  { zh: '高尾山', en: 'Mt. Takao', provinceZh: '日本', provinceEn: 'Japan', lat: 35.625, lon: 139.243, radiusKm: 18 },
  { zh: '勃朗峰 · 霞慕尼', en: 'Mont Blanc · Chamonix', provinceZh: '法国', provinceEn: 'France', lat: 45.833, lon: 6.865, radiusKm: 45 },
  { zh: '马特洪峰 · 采尔马特', en: 'Matterhorn · Zermatt', provinceZh: '瑞士', provinceEn: 'Switzerland', lat: 45.976, lon: 7.659, radiusKm: 38 },
  { zh: '少女峰', en: 'Jungfrau', provinceZh: '瑞士', provinceEn: 'Switzerland', lat: 46.547, lon: 7.963, radiusKm: 35 },
  { zh: '多洛米蒂', en: 'Dolomites', provinceZh: '意大利', provinceEn: 'Italy', lat: 46.540, lon: 12.135, radiusKm: 55 },
  { zh: '安纳普尔纳', en: 'Annapurna', provinceZh: '尼泊尔', provinceEn: 'Nepal', lat: 28.596, lon: 83.820, radiusKm: 60 },
  { zh: '珠峰大本营 EBC', en: 'Everest Base Camp', provinceZh: '尼泊尔', provinceEn: 'Nepal', lat: 27.988, lon: 86.925, radiusKm: 45 },
  { zh: '优胜美地', en: 'Yosemite', provinceZh: '美国', provinceEn: 'USA', lat: 37.745, lon: -119.533, radiusKm: 55 },
  { zh: '雷尼尔山', en: 'Mt. Rainier', provinceZh: '美国', provinceEn: 'USA', lat: 46.852, lon: -121.760, radiusKm: 45 },
  { zh: '班夫 · 落基山', en: 'Banff Rockies', provinceZh: '加拿大', provinceEn: 'Canada', lat: 51.178, lon: -115.571, radiusKm: 75 },
  { zh: '乞力马扎罗', en: 'Kilimanjaro', provinceZh: '坦桑尼亚', provinceEn: 'Tanzania', lat: -3.067, lon: 37.355, radiusKm: 45 },
  { zh: '百内国家公园', en: 'Torres del Paine', provinceZh: '智利', provinceEn: 'Chile', lat: -50.942, lon: -73.406, radiusKm: 65 },
];

/** @type {readonly RegionEntry[]} */
const REGIONS = [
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
  { zh: '张家口 · 崇礼', en: 'Zhangjiakou · Chongli', provinceZh: '河北', provinceEn: 'Hebei', lat: 40.974, lon: 115.278, radiusKm: 95 },
  { zh: '保定 · 小五台', en: 'Baoding · Xiaowutai', provinceZh: '河北', provinceEn: 'Hebei', lat: 39.960, lon: 115.050, radiusKm: 80 },
  { zh: '石家庄', en: 'Shijiazhuang', provinceZh: '河北', provinceEn: 'Hebei', lat: 38.042, lon: 114.515, radiusKm: 85 },
  { zh: '西安 · 秦岭', en: 'Xi’an · Qinling', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 34.265, lon: 108.954, radiusKm: 95 },
  { zh: '宝鸡 · 太白山', en: 'Baoji · Taibai', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.960, lon: 107.760, radiusKm: 90 },
  { zh: '渭南 · 华山', en: 'Weinan · Huashan', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 34.489, lon: 110.088, radiusKm: 75 },
  { zh: '成都', en: 'Chengdu', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.572, lon: 104.066, radiusKm: 95 },
  { zh: '阿坝 · 四姑娘山', en: 'Aba · Siguniang', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.110, lon: 102.900, radiusKm: 110 },
  { zh: '甘孜 · 康定贡嘎', en: 'Ganzi · Gongga', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.050, lon: 101.960, radiusKm: 130 },
  { zh: '稻城 · 亚丁', en: 'Daocheng · Yading', provinceZh: '四川', provinceEn: 'Sichuan', lat: 28.460, lon: 100.340, radiusKm: 120 },
  { zh: '乐山 · 峨眉山', en: 'Leshan · Emei', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.520, lon: 103.330, radiusKm: 80 },
  { zh: '丽江 · 玉龙雪山', en: 'Lijiang', provinceZh: '云南', provinceEn: 'Yunnan', lat: 26.872, lon: 100.230, radiusKm: 95 },
  { zh: '香格里拉 · 虎跳峡', en: 'Shangri-La', provinceZh: '云南', provinceEn: 'Yunnan', lat: 27.826, lon: 99.707, radiusKm: 110 },
  { zh: '德钦 · 雨崩梅里', en: 'Deqin · Meili', provinceZh: '云南', provinceEn: 'Yunnan', lat: 28.460, lon: 98.910, radiusKm: 95 },
  { zh: '大理 · 苍山', en: 'Dali · Cangshan', provinceZh: '云南', provinceEn: 'Yunnan', lat: 25.606, lon: 100.267, radiusKm: 90 },
  { zh: '昆明', en: 'Kunming', provinceZh: '云南', provinceEn: 'Yunnan', lat: 25.038, lon: 102.718, radiusKm: 95 },
  { zh: '贵阳', en: 'Guiyang', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 26.647, lon: 106.630, radiusKm: 95 },
  { zh: '铜仁 · 梵净山', en: 'Tongren · Fanjing', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 27.910, lon: 108.698, radiusKm: 85 },
  { zh: '广州', en: 'Guangzhou', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.129, lon: 113.264, radiusKm: 75 },
  { zh: '深圳', en: 'Shenzhen', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.543, lon: 114.058, radiusKm: 55 },
  { zh: '惠州 · 罗浮山', en: 'Huizhou · Luofu', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.265, lon: 114.055, radiusKm: 70 },
  { zh: '韶关 · 船底顶', en: 'Shaoguan · Chuandiding', provinceZh: '广东', provinceEn: 'Guangdong', lat: 24.535, lon: 113.562, radiusKm: 85 },
  { zh: '桂林', en: 'Guilin', provinceZh: '广西', provinceEn: 'Guangxi', lat: 25.274, lon: 110.299, radiusKm: 95 },
  { zh: '南宁', en: 'Nanning', provinceZh: '广西', provinceEn: 'Guangxi', lat: 22.817, lon: 108.366, radiusKm: 90 },
  { zh: '福州', en: 'Fuzhou', provinceZh: '福建', provinceEn: 'Fujian', lat: 26.074, lon: 119.296, radiusKm: 85 },
  { zh: '厦门', en: 'Xiamen', provinceZh: '福建', provinceEn: 'Fujian', lat: 24.479, lon: 118.089, radiusKm: 70 },
  { zh: '武夷山', en: 'Wuyishan', provinceZh: '福建', provinceEn: 'Fujian', lat: 27.756, lon: 118.035, radiusKm: 85 },
  { zh: '三亚 · 五指山', en: 'Hainan', provinceZh: '海南', provinceEn: 'Hainan', lat: 18.890, lon: 109.690, radiusKm: 120 },
  { zh: '拉萨', en: 'Lhasa', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.652, lon: 91.172, radiusKm: 130 },
  { zh: '林芝 · 南迦巴瓦', en: 'Nyingchi', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.649, lon: 94.361, radiusKm: 140 },
  { zh: '日喀则 · 珠峰', en: 'Shigatse · Everest', provinceZh: '西藏', provinceEn: 'Tibet', lat: 28.600, lon: 87.500, radiusKm: 180 },
  { zh: '西宁 · 青海湖', en: 'Xining · Qinghai', provinceZh: '青海', provinceEn: 'Qinghai', lat: 36.617, lon: 101.778, radiusKm: 130 },
  { zh: '兰州 · 甘南', en: 'Lanzhou · Gannan', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 35.400, lon: 103.500, radiusKm: 140 },
  { zh: '乌鲁木齐 · 天山', en: 'Urumqi · Tianshan', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.825, lon: 87.617, radiusKm: 160 },
  { zh: '伊犁 · 喀纳斯', en: 'Ili · Altai', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.920, lon: 81.320, radiusKm: 200 },
  { zh: '呼和浩特', en: 'Hohhot', provinceZh: '内蒙古', provinceEn: 'Inner Mongolia', lat: 40.842, lon: 111.749, radiusKm: 120 },
  { zh: '长白山', en: 'Changbaishan', provinceZh: '吉林', provinceEn: 'Jilin', lat: 42.005, lon: 128.055, radiusKm: 110 },
  { zh: '沈阳 · 辽宁', en: 'Shenyang', provinceZh: '辽宁', provinceEn: 'Liaoning', lat: 41.805, lon: 123.431, radiusKm: 110 },
  { zh: '哈尔滨', en: 'Harbin', provinceZh: '黑龙江', provinceEn: 'Heilongjiang', lat: 45.803, lon: 126.535, radiusKm: 120 },
  { zh: '香港 · 麦理浩径', en: 'Hong Kong', provinceZh: '香港', provinceEn: 'Hong Kong', lat: 22.319, lon: 114.169, radiusKm: 45 },
  { zh: '台北 · 阳明山', en: 'Taipei', provinceZh: '台湾', provinceEn: 'Taiwan', lat: 25.033, lon: 121.565, radiusKm: 70 },
  { zh: '玉山 · 台湾', en: 'Yushan · Taiwan', provinceZh: '台湾', provinceEn: 'Taiwan', lat: 23.470, lon: 120.957, radiusKm: 90 },
  // International outdoor hubs
  { zh: '东京 · 高尾山', en: 'Tokyo', provinceZh: '日本', provinceEn: 'Japan', lat: 35.676, lon: 139.650, radiusKm: 90 },
  { zh: '富士山 · 静冈', en: 'Mt. Fuji', provinceZh: '日本', provinceEn: 'Japan', lat: 35.361, lon: 138.727, radiusKm: 80 },
  { zh: '北阿尔卑斯 · 长野', en: 'Japan Alps', provinceZh: '日本', provinceEn: 'Japan', lat: 36.342, lon: 137.648, radiusKm: 95 },
  { zh: '京都 · 关西', en: 'Kyoto · Kansai', provinceZh: '日本', provinceEn: 'Japan', lat: 35.011, lon: 135.768, radiusKm: 90 },
  { zh: '首尔 · 北汉山', en: 'Seoul', provinceZh: '韩国', provinceEn: 'South Korea', lat: 37.566, lon: 126.978, radiusKm: 90 },
  { zh: '霞慕尼 · 勃朗峰', en: 'Chamonix · Mont Blanc', provinceZh: '法国', provinceEn: 'France', lat: 45.923, lon: 6.869, radiusKm: 110 },
  { zh: '少女峰 · 瑞士', en: 'Swiss Alps', provinceZh: '瑞士', provinceEn: 'Switzerland', lat: 46.547, lon: 7.963, radiusKm: 110 },
  { zh: '多洛米蒂 · 意大利', en: 'Dolomites', provinceZh: '意大利', provinceEn: 'Italy', lat: 46.540, lon: 12.135, radiusKm: 110 },
  { zh: '加德满都 · 喜马拉雅', en: 'Nepal Himalayas', provinceZh: '尼泊尔', provinceEn: 'Nepal', lat: 28.000, lon: 85.500, radiusKm: 200 },
  { zh: '加州 · 优胜美地', en: 'Sierra Nevada', provinceZh: '美国', provinceEn: 'USA', lat: 37.745, lon: -119.533, radiusKm: 160 },
  { zh: '西雅图 · 雷尼尔山', en: 'Pacific Northwest', provinceZh: '美国', provinceEn: 'USA', lat: 46.852, lon: -121.760, radiusKm: 160 },
  { zh: '落基山 · 班夫', en: 'Canadian Rockies', provinceZh: '加拿大', provinceEn: 'Canada', lat: 51.178, lon: -115.571, radiusKm: 180 },
  { zh: '皇后镇 · 新西兰', en: 'Queenstown', provinceZh: '新西兰', provinceEn: 'New Zealand', lat: -45.031, lon: 168.662, radiusKm: 160 },
];

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Resolve a track coordinate to the nearest known mountain peak / iconic trail hub.
 * Uses a strict radius cap (<= 12 km) to prevent misattributing distant neighboring mountains.
 * @param {number} lat
 * @param {number} lon
 */
export function lookupOfflinePeak(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best = null;
  let bestDist = Infinity;
  for (const entry of PEAKS) {
    const maxR = Math.min(entry.radiusKm || 10, 12);
    if (Math.abs(lat - entry.lat) > maxR / 100 || Math.abs(lon - entry.lon) > maxR / 65) continue;
    const d = haversineKm(lat, lon, entry.lat, entry.lon);
    if (d <= maxR && d < bestDist) {
      bestDist = d;
      best = entry;
    }
  }
  if (!best) return null;
  return {
    key: `${best.provinceEn}:${best.en}`,
    zh: best.zh,
    en: best.en,
    provinceZh: best.provinceZh,
    provinceEn: best.provinceEn,
    distKm: Math.round(bestDist),
  };
}

/**
 * Resolve a track centroid to the nearest offline region label, or null if far from all hubs.
 * @param {number} lat
 * @param {number} lon
 */
export function lookupOfflineRegion(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best = null;
  let bestDist = Infinity;
  for (const entry of REGIONS) {
    const maxR = entry.radiusKm || 90;
    if (Math.abs(lat - entry.lat) > 3.2 || Math.abs(lon - entry.lon) > 4.2) continue;
    const d = haversineKm(lat, lon, entry.lat, entry.lon);
    if (d <= maxR && d < bestDist) {
      bestDist = d;
      best = entry;
    }
  }
  if (!best) return null;
  return {
    key: `${best.provinceEn}:${best.en}`,
    zh: best.zh,
    en: best.en,
    provinceZh: best.provinceZh,
    provinceEn: best.provinceEn,
    distKm: Math.round(bestDist),
  };
}

const MOUNTAIN_KEYWORD_RE = /[山峰岭顶尖巅脊谷峡垭坪寨洞湾岩崖梁关口道径线穿环沟措]|[Mm]ount|[Mm]t\.|[Pp]eak|[Tt]rail|[Rr]idge|[Ll]oop/;
const GENERIC_ADMIN_ONLY_RE = /^[\u4e00-\u9fa5]{2,16}(?:省|市|区|县|州|自治区|自治州|盟|地区|旗|特别行政区|镇|乡|街道|社区)$/;
const BANNED_ADMIN_PLACE_RE = /(?:街道|社区|居委会|村委会|办事处|乡镇|镇|乡|苏木|开发区|工业园|高新区|管理区|农场|林场)(?:\s*[（(].*[)）])?$/;
const LEADING_ADMIN_PREFIX_RE = /^[\u4e00-\u9fa5]{2,12}(?:省|市|自治州|地区|盟)(?=[\u4e00-\u9fa5]{2,})/;
const GENERIC_DEVICE_RE = /^(?:track|activity|workout|hiking|running|cycling|walk|hike|run|ride|route|gpx|fit|kml|户外|徒步|登山|运动|轨迹|记录|未命名|两步路|六只脚|行者|咕咚|佳明|高驰|华为|小米)[\s_-]*\d*$/i;
const GENERIC_WAYPOINT_RE = /^(?:起点|终点|开始|结束|出发|停车|停车场|补水|水源|厕所|洗手间|卫生间|岔路|路口|打卡|休息|营地|下撤|上山|进山|出口|入口|start|end|finish|parking|water|wc|camp|p\d+|wpt\d+|\d+)$/i;

/**
 * Returns true when a place name is an administrative street/township/village name
 * that should never appear as a trail or mountain title on a recap poster.
 * @param {string} name
 */
export function isBannedAdminPlaceName(name) {
  const s = String(name || '').trim();
  if (!s) return true;
  if (GENERIC_ADMIN_ONLY_RE.test(s)) return true;
  if (BANNED_ADMIN_PLACE_RE.test(s)) return true;
  return false;
}

/**
 * Extract a concise mountain/route hint from a GPX/KML track description or comment field.
 * @param {string} desc
 */
export function extractDescPeakHint(desc) {
  const raw = String(desc || '').trim();
  if (!raw || raw.length < 2) return null;
  const firstLine = raw.split(/[\r\n|｜,，。;；]/)[0].trim();
  if (!firstLine || firstLine.length > 24) return null;
  const cleaned = cleanTrackTitle(firstLine);
  if (!cleaned || cleaned.length < 2 || cleaned.length > 16) return null;
  if (isBannedAdminPlaceName(cleaned) || GENERIC_DEVICE_RE.test(cleaned)) return null;
  if (MOUNTAIN_KEYWORD_RE.test(cleaned)) return cleaned;
  return null;
}

/**
 * Build an evocative, uniform-length situational outdoor label when no specific peak is known.
 * E.g. "咸宁 · 环线", "安庆 · 千爬", "阿坝 · 4280m", "武汉 · 轻徒".
 * @param {string} baseRegion
 * @param {{ isLoop?: boolean, ascent?: number, distanceMeters?: number, maxEle?: number | null }} stats
 * @param {boolean} zh
 */
export function buildSituationalLabel(baseRegion, stats, zh = true) {
  const base = String(baseRegion || '').trim() || (zh ? '山野' : 'Wild');
  const maxEle = stats?.maxEle;
  const ascent = stats?.ascent || 0;
  const distKm = (stats?.distanceMeters || 0) / 1000;
  const isLoop = Boolean(stats?.isLoop);

  if (Number.isFinite(maxEle) && maxEle >= 3500) {
    return `${base} · ${Math.round(maxEle)}m`;
  }
  if (ascent >= 1000) {
    return zh ? `${base} · 千爬` : `${base} · 1k+ Climb`;
  }
  if (isLoop) {
    return zh ? `${base} · 环线` : `${base} · Loop`;
  }
  if (distKm > 0 && distKm < 10 && ascent < 400) {
    return zh ? `${base} · 轻徒` : `${base} · Easy Walk`;
  }
  return zh ? `${base} · 穿越` : `${base} · Trail`;
}

/**
 * Clean a raw track filename/title into a human-friendly route name.
 * Strips dates, distances, timestamps, file extensions, and redundant leading city prefixes.
 * @param {string} raw
 */
export function cleanTrackTitle(raw) {
  let s = String(raw || '').trim();
  s = s.replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
  s = s.replace(/^\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?[\s_-]*/u, '');
  s = s.replace(/^\d{8}(?:[-_T]\d{4,6})?[\s_-]*/u, '');
  s = s.replace(/[\s_-]*\d+(?:\.\d+)?\s*(?:km|公里|千米|mi|m)\b/gi, '');
  s = s.replace(/[\s_-]*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/u, '');
  s = s.replace(/[\s_-]*\d{10,}$/u, '');
  s = s.replace(/^[_-\s]+|[_-\s]+$/g, '');
  // Strip redundant leading city/province prefix like "孝感市双峰山小环线" -> "双峰山小环线"
  if (!GENERIC_ADMIN_ONLY_RE.test(s)) {
    const stripped = s.replace(LEADING_ADMIN_PREFIX_RE, '').trim();
    if (stripped.length >= 2) s = stripped;
  }
  return s;
}

/**
 * Extract a concise core mountain/scenic name from a longer route title (for cluster peer-learning).
 * E.g. "双峰山小环线" -> "双峰山", "天堂寨八字环线" -> "天堂寨".
 * @param {string} title
 */
export function extractCoreMountainName(title) {
  const s = String(title || '').trim();
  const m = s.match(/^([\u4e00-\u9fa5]{2,6}(?:山|峰|岭|顶|尖|巅|脊|寨|峡谷|大峡谷|峡|沟|古道|森林公园))/);
  if (m) return m[1];
  return s.replace(/(?:小环线|大环线|八字环线|环线|连穿|反穿|正穿|穿越|一日游|徒步|登山|路线|轨迹)$/u, '').trim() || s;
}

/**
 * Inspect parsed waypoints inside a track to extract a high-confidence summit or scenic spot name.
 * @param {readonly any[]} waypoints
 * @param {{ lat: number, lon: number } | null} peakPoint
 */
export function extractWaypointPeakHint(waypoints, peakPoint) {
  if (!Array.isArray(waypoints) || waypoints.length === 0) return null;
  let bestName = null;
  let bestScore = -1;
  for (const wpt of waypoints) {
    const raw = String(wpt?.name || '').trim();
    if (!raw || raw.length < 2 || raw.length > 24) continue;
    const cleaned = cleanTrackTitle(raw)
      .replace(/(?:观景台|打卡点|标志碑|纪念碑|主峰|峰顶|山顶|顶峰|景区入口|大门|游客中心)$/u, '')
      .trim();
    const candidate = cleaned.length >= 2 ? cleaned : raw;
    if (GENERIC_WAYPOINT_RE.test(candidate) || GENERIC_ADMIN_ONLY_RE.test(candidate) || /^[\d\s._-]+$/.test(candidate)) {
      continue;
    }
    let score = 0;
    if (MOUNTAIN_KEYWORD_RE.test(candidate)) score += 4;
    if (/(?:顶|峰|巅|脊|垭|观景台|主峰)/.test(raw)) score += 3;
    if (peakPoint && Number.isFinite(wpt.lat) && Number.isFinite(wpt.lon)) {
      const distKm = haversineKm(peakPoint.lat, peakPoint.lon, wpt.lat, wpt.lon);
      if (distKm < 0.8) score += 5;
      else if (distKm < 2.5) score += 3;
    }
    if (score > bestScore && score >= 4) {
      bestScore = score;
      bestName = candidate;
    }
  }
  return bestName;
}

/**
 * Multi-tier smart track naming returning both display name and confidence source:
 * 'title' | 'waypoint' | 'peak' | 'fallback'
 * @param {string} rawName
 * @param {{ zh: string, en: string } | null} peak
 * @param {{ zh: string, en: string } | null} region
 * @param {number | null} maxEle
 * @param {boolean} zh
 * @param {string | null} [waypointHint]
 * @param {{ isLoop?: boolean, ascent?: number, distanceMeters?: number, descHint?: string | null }} [extra]
 * @returns {{ name: string, source: 'title' | 'waypoint' | 'peak' | 'fallback' }}
 */
export function resolveSmartTrackMeta(rawName, peak, region, maxEle, zh = true, waypointHint = null, extra = {}) {
  const cleaned = cleanTrackTitle(rawName);
  const isGenericAdmin = isBannedAdminPlaceName(cleaned);
  const isGenericDevice = !cleaned || GENERIC_DEVICE_RE.test(cleaned) || /^[\d\s._-]+$/.test(cleaned);
  const hasMountainCue = MOUNTAIN_KEYWORD_RE.test(cleaned);

  // 1. Explicit mountain/route title already in filename (e.g. "嵩山少太连穿", "双峰山小环线")
  if (!isGenericAdmin && !isGenericDevice && hasMountainCue && cleaned.length >= 2) {
    return { name: cleaned, source: 'title' };
  }

  // 2. Description hint from GPX/KML metadata (e.g. 2bulu / SixFoot route title)
  if (extra?.descHint && !isBannedAdminPlaceName(extra.descHint)) {
    return { name: extra.descHint, source: 'title' };
  }

  // 3. High-confidence summit/scenic waypoint inside the track
  if (waypointHint && !isBannedAdminPlaceName(waypointHint)) {
    return { name: waypointHint, source: 'waypoint' };
  }

  // 4. Strict-radius offline mountain peak match
  if (peak) {
    return { name: zh ? peak.zh : peak.en, source: 'peak' };
  }

  // 5. Non-generic custom title without mountain keyword
  if (!isGenericAdmin && !isGenericDevice && cleaned.length >= 2) {
    return { name: cleaned, source: 'title' };
  }

  // 6. Clean situational outdoor label (zero ugly township/street names!)
  const sitStats = {
    isLoop: extra?.isLoop,
    ascent: extra?.ascent,
    distanceMeters: extra?.distanceMeters,
    maxEle,
  };
  if (region) {
    const base = (zh ? region.zh : region.en).split(' · ')[0];
    return { name: buildSituationalLabel(base, sitStats, zh), source: 'fallback' };
  }

  if (isGenericAdmin && cleaned) {
    const shortAdmin = cleaned.replace(/(?:土家族苗族|藏族羌族|彝族|苗族侗族|布依族苗族|哈尼族彝族|傣族|白族|回族|维吾尔|蒙古族)?(?:自治区|自治州|特别行政区|地区|市|县|区|州|镇|乡|街道)$/u, '');
    return { name: buildSituationalLabel(shortAdmin || cleaned, sitStats, zh), source: 'fallback' };
  }

  return { name: buildSituationalLabel('', sitStats, zh), source: 'fallback' };
}

/**
 * Backward-compatible helper returning only the resolved smart track name string.
 * @param {string} rawName
 * @param {{ zh: string, en: string } | null} peak
 * @param {{ zh: string, en: string } | null} region
 * @param {number | null} maxEle
 * @param {boolean} zh
 */
export function resolveSmartTrackName(rawName, peak, region, maxEle, zh = true) {
  return resolveSmartTrackMeta(rawName, peak, region, maxEle, zh).name;
}

// Compact offline China map vector outlines [lon, lat] for the National Footprint poster.
export const CHINA_MAP_OUTLINE = {
  bounds: { minLon: 73.2, maxLon: 135.5, minLat: 17.8, maxLat: 54.0 },
  mainland: [
    [121.5, 53.3], [123.5, 53.5], [125.8, 52.8], [127.0, 50.8], [129.5, 49.4],
    [131.0, 47.8], [134.8, 48.4], [134.2, 46.5], [133.1, 45.1], [131.2, 44.0],
    [130.6, 42.4], [129.0, 42.9], [128.1, 41.9], [126.9, 41.3], [125.6, 40.8],
    [124.2, 39.8], [122.4, 39.2], [121.2, 38.8], [121.9, 39.8], [122.0, 40.8],
    [120.7, 40.5], [119.5, 39.9], [118.4, 39.0], [117.7, 39.0], [117.8, 38.2],
    [118.9, 37.8], [119.6, 37.2], [120.8, 37.8], [122.6, 37.4], [122.2, 36.8],
    [120.4, 36.0], [119.3, 35.1], [119.6, 34.4], [120.5, 33.4], [121.8, 31.8],
    [121.9, 30.8], [120.9, 30.2], [122.1, 29.8], [121.8, 28.7], [121.0, 27.9],
    [120.3, 27.1], [119.8, 26.2], [119.6, 25.4], [118.6, 24.6], [117.5, 23.6],
    [116.6, 23.2], [115.2, 22.7], [114.2, 22.3], [113.5, 22.1], [112.1, 21.6],
    [110.9, 21.3], [110.4, 20.3], [109.9, 20.3], [109.7, 21.5], [108.3, 21.5],
    [106.7, 21.9], [106.5, 22.9], [105.3, 23.2], [104.0, 22.8], [102.6, 22.5],
    [101.8, 21.2], [100.3, 21.4], [99.1, 22.6], [98.7, 23.8], [97.6, 24.2],
    [98.7, 25.8], [98.6, 27.5], [97.5, 28.2], [96.2, 28.0], [94.8, 27.6],
    [92.8, 27.0], [91.6, 27.8], [89.0, 27.4], [88.1, 27.9], [86.9, 27.9],
    [85.2, 28.4], [83.2, 29.3], [81.0, 30.2], [79.0, 31.5], [78.3, 33.4],
    [77.8, 35.4], [75.8, 36.2], [74.5, 37.2], [73.6, 38.8], [73.9, 39.7],
    [75.5, 40.3], [77.0, 41.0], [79.5, 42.1], [80.3, 44.1], [82.5, 45.2],
    [83.0, 47.0], [85.6, 47.4], [87.3, 49.1], [88.9, 48.2], [90.8, 46.8],
    [92.4, 45.1], [95.0, 44.0], [96.5, 42.7], [99.8, 42.6], [103.5, 41.8],
    [106.2, 42.2], [109.8, 42.6], [111.8, 43.8], [114.2, 45.1], [117.5, 46.6],
    [119.5, 47.0], [115.6, 48.0], [116.7, 49.8], [119.2, 50.1], [120.7, 52.0],
    [121.5, 53.3],
  ],
  hainan: [
    [109.4, 19.9], [110.4, 20.0], [111.0, 19.5], [110.5, 18.7],
    [109.5, 18.2], [108.7, 18.6], [108.7, 19.4], [109.4, 19.9],
  ],
  taiwan: [
    [121.5, 25.3], [122.0, 25.0], [121.7, 24.0], [121.1, 22.8],
    [120.8, 21.9], [120.3, 22.6], [120.1, 23.6], [120.7, 24.6], [121.5, 25.3],
  ],
  interiorLines: [
    [[98.5, 33.5], [104.5, 33.8], [109.0, 33.9], [113.5, 33.2], [118.5, 32.1], [121.5, 31.4]],
    [[126.5, 49.8], [120.5, 44.0], [114.5, 39.2], [112.8, 34.5], [110.5, 30.2], [106.2, 26.8], [99.0, 24.5]],
    [[78.5, 36.2], [86.0, 36.5], [93.5, 36.8], [101.5, 36.0], [103.5, 32.0], [101.8, 28.0]],
    [[119.5, 40.3], [123.5, 42.2], [126.8, 45.2], [130.5, 47.2]],
  ],
  nineDash: [
    [[120.5, 21.3], [119.5, 20.2]],
    [[118.8, 19.2], [118.2, 18.0]],
    [[117.5, 17.0], [116.8, 15.8]],
  ],
};

// Minimal offline world continents silhouette [lon, lat] for international recaps
export const WORLD_MAP_POLYGONS = [
  [[-9, 37], [-5, 43], [3, 49], [12, 55], [22, 60], [32, 68], [55, 70], [85, 73], [115, 72], [145, 68], [170, 65], [160, 56], [140, 52], [135, 43], [128, 35], [121, 31], [114, 22], [105, 10], [100, 15], [90, 22], [78, 8], [68, 24], [55, 25], [44, 13], [35, 31], [27, 37], [15, 41], [5, 43], [-9, 37]],
  [[-17, 15], [-6, 36], [10, 37], [32, 31], [43, 12], [51, 11], [40, -10], [33, -26], [20, -35], [12, -18], [9, 4], [-5, 5], [-17, 15]],
  [[-166, 65], [-140, 70], [-100, 70], [-65, 60], [-55, 47], [-70, 42], [-80, 25], [-97, 26], [-84, 10], [-105, 20], [-118, 33], [-125, 48], [-150, 60], [-166, 65]],
  [[-80, 9], [-62, 10], [-35, -6], [-40, -22], [-58, -38], [-68, -54], [-75, -45], [-71, -18], [-81, -5], [-80, 9]],
  [[114, -22], [130, -12], [142, -11], [153, -26], [148, -38], [136, -35], [115, -34], [114, -22]],
  [[130, 31], [136, 34], [141, 36], [145, 44], [140, 41], [135, 36], [130, 31]],
];
