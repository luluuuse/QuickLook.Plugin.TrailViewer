// Pure-offline geographic region, mountain peak, smart naming, and compact map outlines
// for Annual Trail Recap (zero network requests, lazy-loaded with recap studio).

import { formatElevation, isImperial } from './format.js';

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

  // 湖北 & 湖南 & 江西 & 河南 & 安徽 补充热门山峰与经典徒步线
  { zh: '太平山 · 武汉', en: 'Taipingshan Wuhan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.895, lon: 114.218, radiusKm: 10 },
  { zh: '将军山 · 武汉', en: 'Jiangjunshan Wuhan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.028, lon: 114.542, radiusKm: 10 },
  { zh: '锦里沟', en: 'Jinligou', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.295, lon: 114.175, radiusKm: 10 },
  { zh: '天台山 · 红安', en: 'Tiantaishan Hongan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.595, lon: 114.615, radiusKm: 14 },
  { zh: '吴家山 · 英山', en: 'Wujiashan Yingshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.088, lon: 115.792, radiusKm: 14 },
  { zh: '大别山主峰', en: 'Dabie Main Peak', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.115, lon: 115.815, radiusKm: 14 },
  { zh: '黄柏山', en: 'Huangbaishan', provinceZh: '河南', provinceEn: 'Henan', lat: 31.425, lon: 115.325, radiusKm: 14 },
  { zh: '金刚台', en: 'Jingangtai', provinceZh: '河南', provinceEn: 'Henan', lat: 31.715, lon: 115.555, radiusKm: 14 },
  { zh: '星星竹海', en: 'Xingxing Bamboo Sea', provinceZh: '湖北', provinceEn: 'Hubei', lat: 29.755, lon: 114.378, radiusKm: 12 },
  { zh: '铜鼓包 · 九宫山', en: 'Tonggubao', provinceZh: '湖北', provinceEn: 'Hubei', lat: 29.388, lon: 114.652, radiusKm: 10 },
  { zh: '闯王陵 · 九宫山', en: 'Chuangwang Tomb', provinceZh: '湖北', provinceEn: 'Hubei', lat: 29.435, lon: 114.640, radiusKm: 10 },
  { zh: '太阳山 · 通城', en: 'Taiyangshan Tongcheng', provinceZh: '湖北', provinceEn: 'Hubei', lat: 29.268, lon: 113.868, radiusKm: 12 },
  { zh: '药姑山', en: 'Yaogushan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 29.320, lon: 113.715, radiusKm: 14 },
  { zh: '百里荒', en: 'Bailihuang', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.920, lon: 111.585, radiusKm: 14 },
  { zh: '清江画廊', en: 'Qingjiang Gallery', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.445, lon: 111.080, radiusKm: 16 },
  { zh: '清江方山', en: 'Qingjiang Fangshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.405, lon: 111.275, radiusKm: 12 },
  { zh: '长阳天柱山', en: 'Changyang Tianzhushan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.485, lon: 110.975, radiusKm: 12 },
  { zh: '后河 · 五峰', en: 'Houhe Wufeng', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.088, lon: 110.568, radiusKm: 14 },
  { zh: '赛武当', en: 'Saiwudang', provinceZh: '湖北', provinceEn: 'Hubei', lat: 32.515, lon: 110.715, radiusKm: 14 },
  { zh: '五龙河', en: 'Wulonghe', provinceZh: '湖北', provinceEn: 'Hubei', lat: 33.155, lon: 110.425, radiusKm: 14 },
  { zh: '神农顶', en: 'Shennongding', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.445, lon: 110.308, radiusKm: 14 },
  { zh: '大九湖', en: 'Dajiuhu', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.482, lon: 110.005, radiusKm: 14 },
  { zh: '老君山 · 神农架', en: 'Laojunshan Shennongjia', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.495, lon: 110.435, radiusKm: 14 },
  { zh: '狮子关', en: 'Shiziguan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 29.962, lon: 109.520, radiusKm: 12 },
  { zh: '腾龙洞', en: 'Tenglong Cave', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.330, lon: 108.985, radiusKm: 12 },
  { zh: '鹿门山', en: 'Lumenshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.945, lon: 112.238, radiusKm: 12 },
  { zh: '圣境山', en: 'Shengjingshan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.115, lon: 112.165, radiusKm: 12 },
  { zh: '中华山', en: 'Zhonghuashan', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.695, lon: 113.865, radiusKm: 12 },
  { zh: '黑麋峰', en: 'Heimifeng', provinceZh: '湖南', provinceEn: 'Hunan', lat: 28.458, lon: 113.015, radiusKm: 12 },
  { zh: '影珠山', en: 'Yingzhushan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 28.498, lon: 113.205, radiusKm: 10 },
  { zh: '周洛大峡谷', en: 'Zhouluo Canyon', provinceZh: '湖南', provinceEn: 'Hunan', lat: 28.492, lon: 113.688, radiusKm: 12 },
  { zh: '石牛寨', en: 'Shiniuzhai', provinceZh: '湖南', provinceEn: 'Hunan', lat: 28.765, lon: 113.865, radiusKm: 12 },
  { zh: '神农谷', en: 'Shennonggu', provinceZh: '湖南', provinceEn: 'Hunan', lat: 26.505, lon: 114.008, radiusKm: 14 },
  { zh: '酃峰', en: 'Lingfeng', provinceZh: '湖南', provinceEn: 'Hunan', lat: 26.312, lon: 114.018, radiusKm: 14 },
  { zh: '仰天湖', en: 'Yangtianhu', provinceZh: '湖南', provinceEn: 'Hunan', lat: 25.625, lon: 112.715, radiusKm: 14 },
  { zh: '回龙山 · 资兴', en: 'Huilongshan Zixing', provinceZh: '湖南', provinceEn: 'Hunan', lat: 25.885, lon: 113.485, radiusKm: 12 },
  { zh: '阳明山 · 永州', en: 'Yangmingshan Yongzhou', provinceZh: '湖南', provinceEn: 'Hunan', lat: 26.075, lon: 111.955, radiusKm: 14 },
  { zh: '韭菜岭', en: 'Jiucailing', provinceZh: '湖南', provinceEn: 'Hunan', lat: 25.545, lon: 111.375, radiusKm: 14 },
  { zh: '崀山', en: 'Langshan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 26.355, lon: 110.775, radiusKm: 14 },
  { zh: '南山牧场', en: 'Nanshan Pasture', provinceZh: '湖南', provinceEn: 'Hunan', lat: 26.155, lon: 110.175, radiusKm: 16 },
  { zh: '雪峰山', en: 'Xuefengshan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 27.315, lon: 110.425, radiusKm: 18 },
  { zh: '壶瓶山', en: 'Hupingshan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 30.045, lon: 110.555, radiusKm: 16 },
  { zh: '七星山 · 张家界', en: 'Qixingshan Zhangjiajie', provinceZh: '湖南', provinceEn: 'Hunan', lat: 29.022, lon: 110.415, radiusKm: 12 },
  { zh: '八大公山', en: 'Badagongshan', provinceZh: '湖南', provinceEn: 'Hunan', lat: 29.745, lon: 110.075, radiusKm: 14 },
  { zh: '发云界 · 武功山', en: 'Fayunjie', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 27.492, lon: 114.228, radiusKm: 10 },
  { zh: '武功山金顶', en: 'Wugongshan Golden Summit', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 27.456, lon: 114.172, radiusKm: 8 },
  { zh: '灵山 · 上饶', en: 'Lingshan Shangrao', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 28.565, lon: 117.855, radiusKm: 14 },
  { zh: '龟峰 · 弋阳', en: 'Guifeng Yiyang', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 28.325, lon: 117.425, radiusKm: 12 },
  { zh: '龙虎山', en: 'Longhushan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 28.085, lon: 116.985, radiusKm: 14 },
  { zh: '大觉山', en: 'Dajueshan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 27.705, lon: 117.205, radiusKm: 14 },
  { zh: '军峰山', en: 'Junfengshan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 27.205, lon: 116.365, radiusKm: 14 },
  { zh: '三百山', en: 'Sanbaishan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 25.005, lon: 115.425, radiusKm: 14 },
  { zh: '齐云山 · 赣州', en: 'Qiyunshan Ganzhou', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 25.875, lon: 114.015, radiusKm: 14 },
  { zh: '梅岭 · 南昌', en: 'Meiling Nanchang', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 28.785, lon: 115.725, radiusKm: 12 },
  { zh: '黄岗山', en: 'Huanggangshan', provinceZh: '江西', provinceEn: 'Jiangxi', lat: 27.855, lon: 117.785, radiusKm: 14 },
  { zh: '尧山', en: 'Yaoshan', provinceZh: '河南', provinceEn: 'Henan', lat: 33.725, lon: 112.265, radiusKm: 16 },
  { zh: '鸡公山', en: 'Jigongshan', provinceZh: '河南', provinceEn: 'Henan', lat: 31.815, lon: 114.065, radiusKm: 14 },
  { zh: '嵖岈山', en: 'Chayashan', provinceZh: '河南', provinceEn: 'Henan', lat: 33.145, lon: 113.715, radiusKm: 12 },
  { zh: '黛眉山', en: 'Daimeishan', provinceZh: '河南', provinceEn: 'Henan', lat: 35.025, lon: 112.015, radiusKm: 14 },
  { zh: '龙潭大峡谷', en: 'Longtan Grand Canyon', provinceZh: '河南', provinceEn: 'Henan', lat: 35.005, lon: 112.065, radiusKm: 12 },
  { zh: '太行大峡谷 · 林州', en: 'Taihang Grand Canyon', provinceZh: '河南', provinceEn: 'Henan', lat: 36.135, lon: 113.665, radiusKm: 16 },
  { zh: '万仙山 · 郭亮', en: 'Wanxianshan Guoliang', provinceZh: '河南', provinceEn: 'Henan', lat: 35.725, lon: 113.615, radiusKm: 12 },
  { zh: '八里沟', en: 'Baligou', provinceZh: '河南', provinceEn: 'Henan', lat: 35.585, lon: 113.595, radiusKm: 12 },
  { zh: '天界山 · 回龙', en: 'Tianjieshan', provinceZh: '河南', provinceEn: 'Henan', lat: 35.615, lon: 113.555, radiusKm: 12 },
  { zh: '宝泉', en: 'Baoquan', provinceZh: '河南', provinceEn: 'Henan', lat: 35.485, lon: 113.475, radiusKm: 12 },
  { zh: '青天河', en: 'Qingtianhe', provinceZh: '河南', provinceEn: 'Henan', lat: 35.295, lon: 113.025, radiusKm: 12 },
  { zh: '神农山', en: 'Shennongshan', provinceZh: '河南', provinceEn: 'Henan', lat: 35.215, lon: 112.925, radiusKm: 12 },
  { zh: '王屋山', en: 'Wangwushan', provinceZh: '河南', provinceEn: 'Henan', lat: 35.195, lon: 112.285, radiusKm: 14 },
  { zh: '伏羲山', en: 'Fuxishan', provinceZh: '河南', provinceEn: 'Henan', lat: 34.625, lon: 113.315, radiusKm: 12 },
  { zh: '徽杭古道', en: 'Huihang Ancient Trail', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.105, lon: 118.815, radiusKm: 12 },
  { zh: '牯牛降', en: 'Guniujiang', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.045, lon: 117.525, radiusKm: 14 },
  { zh: '琅琊山', en: 'Langyashan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 32.285, lon: 118.285, radiusKm: 12 },
  { zh: '大蜀山', en: 'Dashushan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 31.842, lon: 117.168, radiusKm: 10 },
  { zh: '紫蓬山', en: 'Zipengshan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 31.715, lon: 117.015, radiusKm: 10 },
  { zh: '巨石山', en: 'Jushishan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.685, lon: 117.035, radiusKm: 12 },
  { zh: '龙须山', en: 'Longxushan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.165, lon: 118.675, radiusKm: 12 },
  { zh: '敬亭山', en: 'Jingtingshan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.975, lon: 118.725, radiusKm: 12 },
  { zh: '皖南川藏线', en: 'Wannan Sichuan-Tibet', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.585, lon: 118.785, radiusKm: 16 },
  { zh: '白际', en: 'Baiji', provinceZh: '安徽', provinceEn: 'Anhui', lat: 29.485, lon: 118.215, radiusKm: 12 },

  // 江浙沪闽鲁 补充热门山峰与古道
  { zh: '吴越古道', en: 'Wuyue Ancient Trail', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.295, lon: 118.925, radiusKm: 12 },
  { zh: '太子尖', en: 'Taizijian', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.175, lon: 119.015, radiusKm: 10 },
  { zh: '百丈岭', en: 'Baizhangling', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.155, lon: 119.165, radiusKm: 12 },
  { zh: '杏梅尖', en: 'Xingmeijian', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.085, lon: 119.865, radiusKm: 10 },
  { zh: '浙西天池', en: 'Zhexi Tianchi', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.285, lon: 118.935, radiusKm: 10 },
  { zh: '牵牛岗', en: 'Qianniugang', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.055, lon: 118.975, radiusKm: 10 },
  { zh: '指南村', en: 'Zhinan Village', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.365, lon: 119.565, radiusKm: 10 },
  { zh: '小杭坑', en: 'Xiaohangkeng', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.675, lon: 119.375, radiusKm: 12 },
  { zh: '药王山 · 安吉', en: 'Yaowangshan Anji', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.425, lon: 119.535, radiusKm: 10 },
  { zh: '章里古道', en: 'Zhangli Ancient Trail', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.525, lon: 119.455, radiusKm: 10 },
  { zh: '马岭古道', en: 'Maling Ancient Trail', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 29.685, lon: 119.865, radiusKm: 12 },
  { zh: '标毅线 · 杭州', en: 'Biaoyi Trail Hangzhou', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.225, lon: 120.088, radiusKm: 10 },
  { zh: '十里琅珰', en: 'Shili Langdang', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.212, lon: 120.105, radiusKm: 8 },
  { zh: '午潮山', en: 'Wuchaoshan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 30.185, lon: 119.995, radiusKm: 10 },
  { zh: '覆卮山', en: 'Fuzhishan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 29.785, lon: 120.895, radiusKm: 12 },
  { zh: '东白山', en: 'Dongbaishan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 29.515, lon: 120.435, radiusKm: 12 },
  { zh: '香榧古道', en: 'Xiangfei Ancient Trail', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 29.735, lon: 120.515, radiusKm: 12 },
  { zh: '雪窦山', en: 'Xuedoushan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 29.695, lon: 121.225, radiusKm: 12 },
  { zh: '宁海国家步道', en: 'Ninghai National Trail', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 29.315, lon: 121.385, radiusKm: 16 },
  { zh: '天台山 · 华顶', en: 'Tiantaishan Huading', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 29.245, lon: 121.095, radiusKm: 14 },
  { zh: '公盂', en: 'Gongyu', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 28.695, lon: 120.525, radiusKm: 12 },
  { zh: '大罗山', en: 'Daluoshan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 27.915, lon: 120.725, radiusKm: 12 },
  { zh: '楠溪江', en: 'Nanxi River', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 28.365, lon: 120.695, radiusKm: 16 },
  { zh: '缙云仙都', en: 'Jinyun Xiandu', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 28.675, lon: 120.145, radiusKm: 12 },
  { zh: '南尖岩', en: 'Nanjianyan', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 28.435, lon: 119.045, radiusKm: 12 },
  { zh: '黄茅尖', en: 'Huangmaojian', provinceZh: '浙江', provinceEn: 'Zhejiang', lat: 27.888, lon: 119.185, radiusKm: 12 },
  { zh: '灵白线 · 苏州', en: 'Lingbai Trail Suzhou', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.285, lon: 120.495, radiusKm: 10 },
  { zh: '穹窿山', en: 'Qionglongshan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.262, lon: 120.425, radiusKm: 10 },
  { zh: '缥缈峰', en: 'Piaomiaofeng', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.115, lon: 120.285, radiusKm: 10 },
  { zh: '旺山', en: 'Wangshan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.198, lon: 120.555, radiusKm: 10 },
  { zh: '虞山', en: 'Yushan Changshu', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.658, lon: 120.715, radiusKm: 12 },
  { zh: '军嶂古道', en: 'Junzhang Ancient Trail', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.438, lon: 120.245, radiusKm: 10 },
  { zh: '宜兴竹海', en: 'Yixing Bamboo Sea', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.175, lon: 119.725, radiusKm: 12 },
  { zh: '龙池山', en: 'Longchishan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.235, lon: 119.655, radiusKm: 10 },
  { zh: '茅山', en: 'Maoshan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.785, lon: 119.315, radiusKm: 14 },
  { zh: '宝华山', en: 'Baohuashan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 32.135, lon: 119.095, radiusKm: 12 },
  { zh: '牛首山', en: 'Niushoushan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.918, lon: 118.738, radiusKm: 10 },
  { zh: '栖霞山', en: 'Qixiashan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 32.155, lon: 118.965, radiusKm: 10 },
  { zh: '无想山', en: 'Wuxiangshan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 31.595, lon: 119.025, radiusKm: 12 },
  { zh: '花果山', en: 'Huaguoshan', provinceZh: '江苏', provinceEn: 'Jiangsu', lat: 34.655, lon: 119.285, radiusKm: 12 },
  { zh: '佘山', en: 'Sheshan', provinceZh: '上海', provinceEn: 'Shanghai', lat: 31.095, lon: 121.195, radiusKm: 10 },
  { zh: '浮山 · 青岛', en: 'Fushan Qingdao', provinceZh: '山东', provinceEn: 'Shandong', lat: 36.085, lon: 120.425, radiusKm: 10 },
  { zh: '大珠山', en: 'Dazhushan', provinceZh: '山东', provinceEn: 'Shandong', lat: 35.785, lon: 119.955, radiusKm: 12 },
  { zh: '昆嵛山', en: 'Kunyushan', provinceZh: '山东', provinceEn: 'Shandong', lat: 37.285, lon: 121.745, radiusKm: 16 },
  { zh: '千佛山', en: 'Qianfoshan', provinceZh: '山东', provinceEn: 'Shandong', lat: 36.638, lon: 117.035, radiusKm: 10 },
  { zh: '九如山', en: 'Jiurushan', provinceZh: '山东', provinceEn: 'Shandong', lat: 36.415, lon: 117.345, radiusKm: 12 },
  { zh: '鲁山', en: 'Lushan Zibo', provinceZh: '山东', provinceEn: 'Shandong', lat: 36.315, lon: 118.065, radiusKm: 14 },
  { zh: '沂山', en: 'Yishan', provinceZh: '山东', provinceEn: 'Shandong', lat: 36.205, lon: 118.615, radiusKm: 14 },
  { zh: '五莲山', en: 'Wulianshan', provinceZh: '山东', provinceEn: 'Shandong', lat: 35.675, lon: 119.345, radiusKm: 12 },
  { zh: '徂徕山', en: 'Culaishan', provinceZh: '山东', provinceEn: 'Shandong', lat: 36.045, lon: 117.315, radiusKm: 14 },
  { zh: '旗山 · 福州', en: 'Qishan Fuzhou', provinceZh: '福建', provinceEn: 'Fujian', lat: 25.985, lon: 119.165, radiusKm: 12 },
  { zh: '青云山 · 永泰', en: 'Qingyunshan Yongtai', provinceZh: '福建', provinceEn: 'Fujian', lat: 25.795, lon: 118.965, radiusKm: 14 },
  { zh: '白云山 · 福安', en: 'Baiyunshan Fuan', provinceZh: '福建', provinceEn: 'Fujian', lat: 27.165, lon: 119.485, radiusKm: 14 },
  { zh: '白水洋 · 鸳鸯溪', en: 'Baishuiyang', provinceZh: '福建', provinceEn: 'Fujian', lat: 27.095, lon: 119.045, radiusKm: 14 },
  { zh: '清源山', en: 'Qingyuanshan', provinceZh: '福建', provinceEn: 'Fujian', lat: 24.955, lon: 118.605, radiusKm: 10 },
  { zh: '戴云山', en: 'Daiyunshan', provinceZh: '福建', provinceEn: 'Fujian', lat: 25.635, lon: 118.185, radiusKm: 14 },
  { zh: '九仙山 · 德化', en: 'Jiuxianshan Dehua', provinceZh: '福建', provinceEn: 'Fujian', lat: 25.705, lon: 118.125, radiusKm: 12 },
  { zh: '灵通山', en: 'Lingtongshan', provinceZh: '福建', provinceEn: 'Fujian', lat: 24.165, lon: 117.165, radiusKm: 12 },
  { zh: '云顶山 · 厦门', en: 'Yundingshan Xiamen', provinceZh: '福建', provinceEn: 'Fujian', lat: 24.845, lon: 118.125, radiusKm: 12 },
  { zh: '天竺山 · 厦门', en: 'Tianzhushan Xiamen', provinceZh: '福建', provinceEn: 'Fujian', lat: 24.595, lon: 117.915, radiusKm: 10 },
  { zh: '冠豸山', en: 'Guanzhaishan', provinceZh: '福建', provinceEn: 'Fujian', lat: 25.695, lon: 116.765, radiusKm: 12 },

  // 京津冀晋蒙 补充热门山峰与长城徒步线
  { zh: '阳台山 · 北京', en: 'Yangtaishan Beijing', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.068, lon: 116.075, radiusKm: 10 },
  { zh: '妙峰山', en: 'Miaofengshan', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.068, lon: 116.008, radiusKm: 12 },
  { zh: '鹫峰', en: 'Jiufeng', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.062, lon: 116.095, radiusKm: 8 },
  { zh: '八大处 · 香巴拉', en: 'Badachu Xiangbala', provinceZh: '北京', provinceEn: 'Beijing', lat: 39.955, lon: 116.185, radiusKm: 10 },
  { zh: '北灵山', en: 'Beilingshan', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.055, lon: 115.465, radiusKm: 12 },
  { zh: '坡峰岭', en: 'Pofengling', provinceZh: '北京', provinceEn: 'Beijing', lat: 39.718, lon: 115.865, radiusKm: 10 },
  { zh: '上方山', en: 'Shangfangshan', provinceZh: '北京', provinceEn: 'Beijing', lat: 39.675, lon: 115.815, radiusKm: 12 },
  { zh: '猫耳山 · 房山', en: 'Maoershan Fangshan', provinceZh: '北京', provinceEn: 'Beijing', lat: 39.795, lon: 115.725, radiusKm: 12 },
  { zh: '京西古道', en: 'Jingxi Ancient Trail', provinceZh: '北京', provinceEn: 'Beijing', lat: 39.965, lon: 116.015, radiusKm: 12 },
  { zh: '慕田峪长城', en: 'Mutianyu Great Wall', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.431, lon: 116.560, radiusKm: 10 },
  { zh: '司马台长城', en: 'Simatai Great Wall', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.648, lon: 117.278, radiusKm: 12 },
  { zh: '金山岭长城', en: 'Jinshanling Great Wall', provinceZh: '河北', provinceEn: 'Hebei', lat: 40.675, lon: 117.242, radiusKm: 12 },
  { zh: '古北口长城', en: 'Gubeikou Great Wall', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.692, lon: 117.165, radiusKm: 12 },
  { zh: '黄花城水长城', en: 'Huanghuacheng Wall', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.415, lon: 116.332, radiusKm: 10 },
  { zh: '红螺山', en: 'Hongluoshan', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.375, lon: 116.625, radiusKm: 10 },
  { zh: '白河峡谷', en: 'Baihe Canyon', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.615, lon: 116.645, radiusKm: 14 },
  { zh: '玉渡山', en: 'Yudushan', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.555, lon: 115.895, radiusKm: 12 },
  { zh: '银山塔林', en: 'Yinshan Pagoda Forest', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.305, lon: 116.325, radiusKm: 10 },
  { zh: '蟒山', en: 'Mangshan Beijing', provinceZh: '北京', provinceEn: 'Beijing', lat: 40.258, lon: 116.288, radiusKm: 10 },
  { zh: '九山顶', en: 'Jiushanding', provinceZh: '天津', provinceEn: 'Tianjin', lat: 40.215, lon: 117.565, radiusKm: 12 },
  { zh: '八仙山', en: 'Baxianshan', provinceZh: '天津', provinceEn: 'Tianjin', lat: 40.185, lon: 117.545, radiusKm: 12 },
  { zh: '黄崖关长城', en: 'Huangyaguan Wall', provinceZh: '天津', provinceEn: 'Tianjin', lat: 40.245, lon: 117.435, radiusKm: 12 },
  { zh: '驼梁', en: 'Tuoliang', provinceZh: '河北', provinceEn: 'Hebei', lat: 38.725, lon: 113.815, radiusKm: 14 },
  { zh: '五岳寨', en: 'Wuyuezhai', provinceZh: '河北', provinceEn: 'Hebei', lat: 38.685, lon: 113.865, radiusKm: 12 },
  { zh: '嶂石岩', en: 'Zhangshiyan', provinceZh: '河北', provinceEn: 'Hebei', lat: 37.515, lon: 114.115, radiusKm: 14 },
  { zh: '苍岩山', en: 'Cangyanshan', provinceZh: '河北', provinceEn: 'Hebei', lat: 37.825, lon: 114.135, radiusKm: 12 },
  { zh: '狼牙山', en: 'Langyashan', provinceZh: '河北', provinceEn: 'Hebei', lat: 39.115, lon: 115.205, radiusKm: 12 },
  { zh: '野三坡 · 百里峡', en: 'Yesanpo Bailixia', provinceZh: '河北', provinceEn: 'Hebei', lat: 39.635, lon: 115.385, radiusKm: 16 },
  { zh: '麻田岭', en: 'Matianling', provinceZh: '河北', provinceEn: 'Hebei', lat: 40.065, lon: 115.055, radiusKm: 12 },
  { zh: '茶山 · 蔚县', en: 'Chashan Yuxian', provinceZh: '河北', provinceEn: 'Hebei', lat: 39.885, lon: 115.275, radiusKm: 12 },
  { zh: '祖山', en: 'Zushan', provinceZh: '河北', provinceEn: 'Hebei', lat: 40.175, lon: 119.565, radiusKm: 14 },
  { zh: '东太行', en: 'East Taihang', provinceZh: '河北', provinceEn: 'Hebei', lat: 36.855, lon: 113.845, radiusKm: 14 },
  { zh: '京娘湖', en: 'Jingniang Lake', provinceZh: '河北', provinceEn: 'Hebei', lat: 36.885, lon: 113.915, radiusKm: 12 },
  { zh: '桦皮岭', en: 'Huapiling', provinceZh: '河北', provinceEn: 'Hebei', lat: 41.055, lon: 115.525, radiusKm: 14 },
  { zh: '绵山', en: 'Mianshan', provinceZh: '山西', provinceEn: 'Shanxi', lat: 36.875, lon: 112.005, radiusKm: 14 },
  { zh: '芦芽山', en: 'Luyashan', provinceZh: '山西', provinceEn: 'Shanxi', lat: 38.735, lon: 111.855, radiusKm: 16 },
  { zh: '云丘山', en: 'Yunqiushan', provinceZh: '山西', provinceEn: 'Shanxi', lat: 35.805, lon: 111.025, radiusKm: 14 },
  { zh: '八泉峡', en: 'Baquan Gorge', provinceZh: '山西', provinceEn: 'Shanxi', lat: 35.935, lon: 113.555, radiusKm: 12 },
  { zh: '锡崖沟', en: 'Xiyagou', provinceZh: '山西', provinceEn: 'Shanxi', lat: 35.675, lon: 113.565, radiusKm: 12 },
  { zh: '历山', en: 'Lishan', provinceZh: '山西', provinceEn: 'Shanxi', lat: 35.425, lon: 111.985, radiusKm: 14 },
  { zh: '关帝山', en: 'Guandishan', provinceZh: '山西', provinceEn: 'Shanxi', lat: 37.855, lon: 111.505, radiusKm: 16 },
  { zh: '北武当山', en: 'Beiwudangshan', provinceZh: '山西', provinceEn: 'Shanxi', lat: 37.755, lon: 111.355, radiusKm: 14 },
  { zh: '大青山', en: 'Daqingshan', provinceZh: '内蒙古', provinceEn: 'Inner Mongolia', lat: 40.965, lon: 111.755, radiusKm: 18 },
  { zh: '乌兰哈达火山', en: 'Wulanhada Volcanoes', provinceZh: '内蒙古', provinceEn: 'Inner Mongolia', lat: 41.545, lon: 113.115, radiusKm: 16 },
  { zh: '阿尔山', en: 'Arxan', provinceZh: '内蒙古', provinceEn: 'Inner Mongolia', lat: 47.275, lon: 120.435, radiusKm: 24 },

  // 粤桂琼港澳 补充热门山峰与海岸线
  { zh: '东西冲', en: 'Dongxichong Coast', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.482, lon: 114.558, radiusKm: 10 },
  { zh: '排牙山', en: 'Paiyashan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.615, lon: 114.515, radiusKm: 10 },
  { zh: '大雁顶', en: 'Dayanding', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.548, lon: 114.572, radiusKm: 8 },
  { zh: '马峦山', en: 'Maluanshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.635, lon: 114.325, radiusKm: 10 },
  { zh: '塘朗山', en: 'Tanglangshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.575, lon: 113.995, radiusKm: 8 },
  { zh: '阳台山 · 深圳', en: 'Yangtaishan Shenzhen', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.655, lon: 113.965, radiusKm: 10 },
  { zh: '凤凰山 · 深圳', en: 'Fenghuangshan Shenzhen', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.685, lon: 113.845, radiusKm: 10 },
  { zh: '三水线', en: 'Sanshui Ridge', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.665, lon: 114.375, radiusKm: 10 },
  { zh: '田心山', en: 'Tianxinshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.685, lon: 114.435, radiusKm: 10 },
  { zh: '白云山 · 广州', en: 'Baiyunshan Guangzhou', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.185, lon: 113.298, radiusKm: 10 },
  { zh: '帽峰山', en: 'Maofengshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.295, lon: 113.455, radiusKm: 10 },
  { zh: '天堂顶', en: 'Tiantangding', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.685, lon: 113.845, radiusKm: 12 },
  { zh: '鸡枕山', en: 'Jizhenshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.755, lon: 113.785, radiusKm: 10 },
  { zh: '影古线 · 从化', en: 'Yinggu Trail Conghua', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.745, lon: 113.855, radiusKm: 12 },
  { zh: '王子山', en: 'Wangzishan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.565, lon: 113.185, radiusKm: 10 },
  { zh: '西樵山', en: 'Xiqiaoshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.925, lon: 112.975, radiusKm: 10 },
  { zh: '皂幕山', en: 'Zaomushan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.745, lon: 112.665, radiusKm: 12 },
  { zh: '银瓶山', en: 'Yinpingshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.905, lon: 114.225, radiusKm: 12 },
  { zh: '大屏嶂', en: 'Dapingzhang', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.805, lon: 113.955, radiusKm: 10 },
  { zh: '南昆山', en: 'Nankunshan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.625, lon: 113.885, radiusKm: 14 },
  { zh: '黑排角', en: 'Heipaijiao Coast', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.735, lon: 115.055, radiusKm: 12 },
  { zh: '金子山', en: 'Jinzishan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 24.755, lon: 112.015, radiusKm: 12 },
  { zh: '英西峰林', en: 'Yingxi Karst Peaks', provinceZh: '广东', provinceEn: 'Guangdong', lat: 24.225, lon: 112.925, radiusKm: 14 },
  { zh: '石坑崆 · 广东第一峰', en: 'Shikengkong', provinceZh: '广东', provinceEn: 'Guangdong', lat: 24.928, lon: 112.988, radiusKm: 14 },
  { zh: '阴那山', en: 'Yinnashan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 24.405, lon: 116.405, radiusKm: 14 },
  { zh: '铜鼓嶂', en: 'Tongguzhang', provinceZh: '广东', provinceEn: 'Guangdong', lat: 24.165, lon: 116.345, radiusKm: 12 },
  { zh: '鼎湖山', en: 'Dinghushan', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.175, lon: 112.535, radiusKm: 12 },
  { zh: '鸡笼顶', en: 'Jilongding', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.255, lon: 111.585, radiusKm: 14 },
  { zh: '大田顶', en: 'Datianding', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.285, lon: 111.215, radiusKm: 14 },
  { zh: '鹅凰嶂', en: 'Ehuangzhang', provinceZh: '广东', provinceEn: 'Guangdong', lat: 21.855, lon: 111.425, radiusKm: 14 },
  { zh: '凤凰山 · 潮州', en: 'Fenghuangshan Chaozhou', provinceZh: '广东', provinceEn: 'Guangdong', lat: 23.905, lon: 116.695, radiusKm: 14 },
  { zh: '凤凰山 · 珠海', en: 'Fenghuangshan Zhuhai', provinceZh: '广东', provinceEn: 'Guangdong', lat: 22.315, lon: 113.535, radiusKm: 10 },
  { zh: '狮子山 · 香港', en: 'Lion Rock', provinceZh: '香港', provinceEn: 'Hong Kong', lat: 22.352, lon: 114.187, radiusKm: 8 },
  { zh: '龙脊 · 香港', en: 'Dragon’s Back', provinceZh: '香港', provinceEn: 'Hong Kong', lat: 22.238, lon: 114.243, radiusKm: 8 },
  { zh: '蚺蛇尖', en: 'Sharp Peak', provinceZh: '香港', provinceEn: 'Hong Kong', lat: 22.433, lon: 114.374, radiusKm: 8 },
  { zh: '大东山', en: 'Sunset Peak', provinceZh: '香港', provinceEn: 'Hong Kong', lat: 22.261, lon: 113.952, radiusKm: 8 },
  { zh: '相公山 · 阳朔', en: 'Xianggongshan', provinceZh: '广西', provinceEn: 'Guangxi', lat: 24.925, lon: 110.485, radiusKm: 12 },
  { zh: '龙脊梯田', en: 'Longji Terraces', provinceZh: '广西', provinceEn: 'Guangxi', lat: 25.795, lon: 110.125, radiusKm: 16 },
  { zh: '青秀山', en: 'Qingxiushan', provinceZh: '广西', provinceEn: 'Guangxi', lat: 22.785, lon: 108.385, radiusKm: 10 },
  { zh: '大明山 · 广西', en: 'Damingshan Guangxi', provinceZh: '广西', provinceEn: 'Guangxi', lat: 23.485, lon: 108.435, radiusKm: 16 },
  { zh: '元宝山 · 融水', en: 'Yuanbaoshan', provinceZh: '广西', provinceEn: 'Guangxi', lat: 25.385, lon: 109.165, radiusKm: 16 },
  { zh: '姑婆山', en: 'Guposhan', provinceZh: '广西', provinceEn: 'Guangxi', lat: 24.625, lon: 111.545, radiusKm: 14 },
  { zh: '十万大山', en: 'Shiwandashan', provinceZh: '广西', provinceEn: 'Guangxi', lat: 21.895, lon: 107.905, radiusKm: 18 },
  { zh: '尖峰岭', en: 'Jianfengling', provinceZh: '海南', provinceEn: 'Hainan', lat: 18.705, lon: 108.855, radiusKm: 16 },
  { zh: '霸王岭', en: 'Bawangling', provinceZh: '海南', provinceEn: 'Hainan', lat: 19.085, lon: 109.115, radiusKm: 16 },
  { zh: '吊罗山', en: 'Diaoluoshan', provinceZh: '海南', provinceEn: 'Hainan', lat: 18.725, lon: 109.865, radiusKm: 14 },
  { zh: '七仙岭', en: 'Qixianling', provinceZh: '海南', provinceEn: 'Hainan', lat: 18.705, lon: 109.695, radiusKm: 12 },

  // 川渝滇黔藏 补充热门高海拔雪山/徒步/重装线
  { zh: '四姑娘山大峰', en: 'Siguniang Dafeng', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.055, lon: 102.885, radiusKm: 10 },
  { zh: '四姑娘山二峰', en: 'Siguniang Erfeng', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.068, lon: 102.898, radiusKm: 10 },
  { zh: '四姑娘山三峰', en: 'Siguniang Sanfeng', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.088, lon: 102.905, radiusKm: 10 },
  { zh: '长坪沟 · 长穿毕', en: 'Changpinggou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.135, lon: 102.865, radiusKm: 12 },
  { zh: '双桥沟', en: 'Shuangqiaogou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.145, lon: 102.795, radiusKm: 12 },
  { zh: '海子沟', en: 'Haizigou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.025, lon: 102.905, radiusKm: 10 },
  { zh: '巴朗山', en: 'Balangshan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.895, lon: 102.905, radiusKm: 12 },
  { zh: '结斯沟', en: 'Jiesigou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.045, lon: 102.635, radiusKm: 14 },
  { zh: '玛嘉沟', en: 'Majiagou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.385, lon: 102.415, radiusKm: 14 },
  { zh: '孟屯河谷', en: 'Mengtun Valley', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.655, lon: 103.225, radiusKm: 14 },
  { zh: '凉台沟', en: 'Liangtaigou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.355, lon: 102.875, radiusKm: 12 },
  { zh: '大二普', en: 'Daerpu', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.495, lon: 102.855, radiusKm: 12 },
  { zh: '甘海子 · 卧龙', en: 'Ganhaizi Wolong', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.015, lon: 103.165, radiusKm: 12 },
  { zh: '赵公山', en: 'Zhaogongshan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.975, lon: 103.545, radiusKm: 10 },
  { zh: '光光山', en: 'Guangguangshan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.145, lon: 103.565, radiusKm: 12 },
  { zh: '九峰山 · 彭州', en: 'Jiufengshan Pengzhou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.345, lon: 103.725, radiusKm: 12 },
  { zh: '西岭雪山', en: 'Xiling Snow Mtn', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.695, lon: 103.175, radiusKm: 14 },
  { zh: '轿顶山', en: 'Jiaodingshan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.365, lon: 102.585, radiusKm: 14 },
  { zh: '达瓦更扎', en: 'Dawagengzha', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.725, lon: 102.635, radiusKm: 14 },
  { zh: '四人同', en: 'Sirentong', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.785, lon: 102.315, radiusKm: 12 },
  { zh: '王岗坪', en: 'Wanggangping', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.405, lon: 102.185, radiusKm: 14 },
  { zh: '二郎山 · 喇叭河', en: 'Erlangshan Labahe', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.145, lon: 102.435, radiusKm: 14 },
  { zh: '瓦屋山', en: 'Wawushan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.665, lon: 102.955, radiusKm: 14 },
  { zh: '黑竹沟', en: 'Heizhugou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.025, lon: 103.005, radiusKm: 16 },
  { zh: '那玛峰', en: 'Nama Peak', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.515, lon: 101.855, radiusKm: 12 },
  { zh: '海螺沟', en: 'Hailuogou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.595, lon: 102.015, radiusKm: 14 },
  { zh: '燕子沟', en: 'Yanzigou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.695, lon: 102.075, radiusKm: 12 },
  { zh: '木格措', en: 'Mugecuo', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.148, lon: 101.855, radiusKm: 12 },
  { zh: '红海子', en: 'Honghaizi', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.135, lon: 101.765, radiusKm: 10 },
  { zh: '斯丁措', en: 'Sidingcuo', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.125, lon: 101.665, radiusKm: 10 },
  { zh: '塔公草原', en: 'Tagong Grassland', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.315, lon: 101.525, radiusKm: 16 },
  { zh: '八郎生都', en: 'Balangshengdu', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.295, lon: 101.415, radiusKm: 12 },
  { zh: '墨石公园', en: 'Moshi Park', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.525, lon: 101.475, radiusKm: 12 },
  { zh: '莫斯卡', en: 'Mosika', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.345, lon: 101.555, radiusKm: 14 },
  { zh: '伍须海', en: 'Wuxuhai', provinceZh: '四川', provinceEn: 'Sichuan', lat: 29.155, lon: 101.405, radiusKm: 14 },
  { zh: '措卡湖', en: 'Cuoka Lake', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.715, lon: 100.385, radiusKm: 14 },
  { zh: '措普沟', en: 'Cuopugou', provinceZh: '四川', provinceEn: 'Sichuan', lat: 30.485, lon: 99.545, radiusKm: 16 },
  { zh: '雀儿山', en: 'Mt. Chola', provinceZh: '四川', provinceEn: 'Sichuan', lat: 31.785, lon: 99.015, radiusKm: 18 },
  { zh: '螺髻山', en: 'Luojishan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 27.585, lon: 102.375, radiusKm: 16 },
  { zh: '格姆女神山', en: 'Gemu Goddess Mtn', provinceZh: '四川', provinceEn: 'Sichuan', lat: 27.755, lon: 100.785, radiusKm: 14 },
  { zh: '洛克线 · 亚丁', en: 'Rock Trail Yading', provinceZh: '四川', provinceEn: 'Sichuan', lat: 28.255, lon: 100.515, radiusKm: 18 },
  { zh: '米仓山', en: 'Micangshan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 32.625, lon: 106.995, radiusKm: 16 },
  { zh: '剑门关', en: 'Jianmenguan', provinceZh: '四川', provinceEn: 'Sichuan', lat: 32.205, lon: 105.565, radiusKm: 12 },
  { zh: '缙云山', en: 'Jinyunshan', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 29.835, lon: 106.395, radiusKm: 12 },
  { zh: '歌乐山', en: 'Geleshan', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 29.585, lon: 106.435, radiusKm: 10 },
  { zh: '南山 · 重庆', en: 'Nanshan Chongqing', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 29.555, lon: 106.625, radiusKm: 10 },
  { zh: '四面山', en: 'Simianshan', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 28.615, lon: 106.385, radiusKm: 14 },
  { zh: '红池坝', en: 'Hongchiba', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 31.635, lon: 108.965, radiusKm: 16 },
  { zh: '兰英大峡谷', en: 'Lanying Grand Canyon', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 31.425, lon: 109.855, radiusKm: 14 },
  { zh: '白马山 · 武隆', en: 'Baimashan Wulong', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 29.215, lon: 107.565, radiusKm: 14 },
  { zh: '南天湖', en: 'Nantianhu', provinceZh: '重庆', provinceEn: 'Chongqing', lat: 29.735, lon: 107.725, radiusKm: 12 },
  { zh: '西山 · 昆明', en: 'Xishan Kunming', provinceZh: '云南', provinceEn: 'Yunnan', lat: 24.955, lon: 102.635, radiusKm: 10 },
  { zh: '梁王山', en: 'Liangwangshan', provinceZh: '云南', provinceEn: 'Yunnan', lat: 24.785, lon: 102.915, radiusKm: 12 },
  { zh: '哀牢山', en: 'Ailaoshan', provinceZh: '云南', provinceEn: 'Yunnan', lat: 24.065, lon: 101.415, radiusKm: 20 },
  { zh: '鸡足山', en: 'Jizushan', provinceZh: '云南', provinceEn: 'Yunnan', lat: 25.965, lon: 100.385, radiusKm: 14 },
  { zh: '老君山 · 丽江', en: 'Laojunshan Lijiang', provinceZh: '云南', provinceEn: 'Yunnan', lat: 26.635, lon: 99.725, radiusKm: 16 },
  { zh: '普达措', en: 'Pudacuo', provinceZh: '云南', provinceEn: 'Yunnan', lat: 27.825, lon: 99.965, radiusKm: 16 },
  { zh: '巴拉格宗', en: 'Balagezong', provinceZh: '云南', provinceEn: 'Yunnan', lat: 28.255, lon: 99.425, radiusKm: 14 },
  { zh: '石卡雪山', en: 'Shika Snow Mtn', provinceZh: '云南', provinceEn: 'Yunnan', lat: 27.795, lon: 99.605, radiusKm: 14 },
  { zh: '白马雪山', en: 'Baima Snow Mtn', provinceZh: '云南', provinceEn: 'Yunnan', lat: 28.345, lon: 99.015, radiusKm: 16 },
  { zh: '阿布吉措', en: 'Abujicuo', provinceZh: '云南', provinceEn: 'Yunnan', lat: 27.645, lon: 99.835, radiusKm: 12 },
  { zh: '南极洛', en: 'Nanjiluo', provinceZh: '云南', provinceEn: 'Yunnan', lat: 27.665, lon: 98.985, radiusKm: 14 },
  { zh: '碧沽天池', en: 'Bigu Tianchi', provinceZh: '云南', provinceEn: 'Yunnan', lat: 27.625, lon: 99.655, radiusKm: 12 },
  { zh: '丙中洛', en: 'Bingzhongluo', provinceZh: '云南', provinceEn: 'Yunnan', lat: 28.015, lon: 98.625, radiusKm: 16 },
  { zh: '大海草山', en: 'Dahai Grass Mtn', provinceZh: '云南', provinceEn: 'Yunnan', lat: 26.155, lon: 103.745, radiusKm: 14 },
  { zh: '大山包', en: 'Dashanbao', provinceZh: '云南', provinceEn: 'Yunnan', lat: 27.425, lon: 103.325, radiusKm: 14 },
  { zh: '无量山', en: 'Wuliangshan', provinceZh: '云南', provinceEn: 'Yunnan', lat: 24.755, lon: 100.515, radiusKm: 16 },
  { zh: '黔灵山', en: 'Qianlingshan', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 26.605, lon: 106.688, radiusKm: 10 },
  { zh: '雷公山', en: 'Leigongshan', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 26.375, lon: 108.205, radiusKm: 14 },
  { zh: '乌蒙大草原', en: 'Wumeng Grassland', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 26.065, lon: 104.585, radiusKm: 14 },
  { zh: '万峰林', en: 'Wanfenglin', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 25.005, lon: 104.905, radiusKm: 14 },
  { zh: '格凸河', en: 'Getu River', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 25.685, lon: 106.275, radiusKm: 14 },
  { zh: '茂兰喀斯特', en: 'Maolan Karst', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 25.295, lon: 107.985, radiusKm: 14 },
  { zh: '斗篷山', en: 'Doupengshan', provinceZh: '贵州', provinceEn: 'Guizhou', lat: 26.375, lon: 107.365, radiusKm: 12 },
  { zh: '色季拉山', en: 'Sejila Pass', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.615, lon: 94.645, radiusKm: 16 },
  { zh: '巴松措 · 新措', en: 'Basum Tso · Xincuo', provinceZh: '西藏', provinceEn: 'Tibet', lat: 30.005, lon: 93.985, radiusKm: 18 },
  { zh: '索松村 · 雅鲁藏布', en: 'Suosong · Yarlung', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.525, lon: 94.925, radiusKm: 16 },
  { zh: '米堆冰川', en: 'Midui Glacier', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.465, lon: 96.505, radiusKm: 16 },
  { zh: '来古冰川', en: 'Laigu Glacier', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.315, lon: 96.815, radiusKm: 16 },
  { zh: '萨普神山', en: 'Sapu Snow Mtn', provinceZh: '西藏', provinceEn: 'Tibet', lat: 31.325, lon: 93.835, radiusKm: 18 },
  { zh: '卡若拉冰川', en: 'Karola Glacier', provinceZh: '西藏', provinceEn: 'Tibet', lat: 28.905, lon: 90.185, radiusKm: 16 },
  { zh: '羊卓雍错', en: 'Yamdrok Lake', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.065, lon: 90.715, radiusKm: 20 },
  { zh: '纳木错', en: 'Namtso Lake', provinceZh: '西藏', provinceEn: 'Tibet', lat: 30.735, lon: 90.965, radiusKm: 22 },
  { zh: '拉萨南山', en: 'Lhasa Nanshan', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.632, lon: 91.115, radiusKm: 10 },
  { zh: '墨脱', en: 'Medog Trail', provinceZh: '西藏', provinceEn: 'Tibet', lat: 29.325, lon: 95.335, radiusKm: 20 },
  { zh: '希夏邦马', en: 'Shishapangma', provinceZh: '西藏', provinceEn: 'Tibet', lat: 28.352, lon: 85.779, radiusKm: 20 },

  // 陕甘青宁新 & 东北 补充热门山峰与重装线
  { zh: '翠华山', en: 'Cuihuashan', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.975, lon: 109.005, radiusKm: 10 },
  { zh: '南五台', en: 'Nanwutai', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.978, lon: 108.958, radiusKm: 10 },
  { zh: '牛背梁', en: 'Niubeiliang', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.855, lon: 108.995, radiusKm: 14 },
  { zh: '光头山 · 秦岭', en: 'Guangtoushan Qinling', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.835, lon: 108.765, radiusKm: 12 },
  { zh: '鹿角梁', en: 'Lujiaoliang', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.805, lon: 108.795, radiusKm: 12 },
  { zh: '草链岭', en: 'Caolianling', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 34.165, lon: 109.965, radiusKm: 14 },
  { zh: '箭峪岭', en: 'Jianyuling', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 34.335, lon: 109.685, radiusKm: 12 },
  { zh: '嘉午台', en: 'Jiawutai', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.985, lon: 109.065, radiusKm: 10 },
  { zh: '圭峰山 · 秦岭', en: 'Guifengshan Qinling', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 34.015, lon: 108.665, radiusKm: 10 },
  { zh: '朱雀 · 太平峪', en: 'Zhuque · Taipingyu', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.855, lon: 108.565, radiusKm: 12 },
  { zh: '少华山', en: 'Shaohuashan', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 34.475, lon: 109.855, radiusKm: 12 },
  { zh: '骊山', en: 'Lishan Xi’an', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 34.355, lon: 109.215, radiusKm: 10 },
  { zh: '塔云山', en: 'Tayunshan', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.245, lon: 109.295, radiusKm: 12 },
  { zh: '金丝峡', en: 'Jinsixia', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 33.365, lon: 110.975, radiusKm: 14 },
  { zh: '龙头山 · 汉中', en: 'Longtoushan Hanzhong', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 32.785, lon: 106.925, radiusKm: 12 },
  { zh: '关山草原', en: 'Guanshan Grassland', provinceZh: '陕西', provinceEn: 'Shaanxi', lat: 34.725, lon: 106.645, radiusKm: 16 },
  { zh: '兴隆山 · 兰州', en: 'Xinglongshan Lanzhou', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 35.785, lon: 104.065, radiusKm: 12 },
  { zh: '吐鲁沟', en: 'Tulugou', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 36.685, lon: 102.685, radiusKm: 14 },
  { zh: '崆峒山', en: 'Kongtongshan', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 35.545, lon: 106.515, radiusKm: 14 },
  { zh: '麦积山', en: 'Maijishan', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 34.352, lon: 106.005, radiusKm: 12 },
  { zh: '官鹅沟', en: 'Guanegou', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 33.955, lon: 104.315, radiusKm: 14 },
  { zh: '洛克之路', en: 'Rock Road Gannan', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 34.425, lon: 103.325, radiusKm: 16 },
  { zh: '郎木寺', en: 'Langmusi', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 34.085, lon: 102.625, radiusKm: 14 },
  { zh: '马蹄寺 · 祁连山', en: 'Matisi Qilian', provinceZh: '甘肃', provinceEn: 'Gansu', lat: 38.455, lon: 100.285, radiusKm: 16 },
  { zh: '卓尔山', en: 'Zhuoershan', provinceZh: '青海', provinceEn: 'Qinghai', lat: 38.205, lon: 100.245, radiusKm: 14 },
  { zh: '阿咪东索', en: 'Amidongsuo', provinceZh: '青海', provinceEn: 'Qinghai', lat: 38.125, lon: 100.225, radiusKm: 14 },
  { zh: '互助北山', en: 'Huzhu Beishan', provinceZh: '青海', provinceEn: 'Qinghai', lat: 36.935, lon: 102.415, radiusKm: 16 },
  { zh: '坎布拉', en: 'Kanbula', provinceZh: '青海', provinceEn: 'Qinghai', lat: 36.125, lon: 101.665, radiusKm: 16 },
  { zh: '年保玉则', en: 'Nianbaoyuze', provinceZh: '青海', provinceEn: 'Qinghai', lat: 33.365, lon: 101.075, radiusKm: 18 },
  { zh: '阿尼玛卿', en: 'Amne Machin', provinceZh: '青海', provinceEn: 'Qinghai', lat: 34.795, lon: 99.465, radiusKm: 22 },
  { zh: '六盘山', en: 'Liupanshan', provinceZh: '宁夏', provinceEn: 'Ningxia', lat: 35.665, lon: 106.215, radiusKm: 16 },
  { zh: '天山天池', en: 'Tianshan Tianchi', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.885, lon: 88.135, radiusKm: 14 },
  { zh: '夏塔古道', en: 'Xiata Trail', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 42.525, lon: 80.585, radiusKm: 18 },
  { zh: '喀拉峻 · 琼库什台', en: 'Kalajun · Qiongkushitai', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.025, lon: 82.185, radiusKm: 20 },
  { zh: '那拉提', en: 'Nalati', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.315, lon: 84.015, radiusKm: 20 },
  { zh: '库尔德宁', en: 'Kurdening', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.165, lon: 82.855, radiusKm: 16 },
  { zh: '狼塔C线', en: 'Langta C Trail', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.525, lon: 86.225, radiusKm: 22 },
  { zh: '孟克特古道', en: 'Mengket Trail', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.755, lon: 84.355, radiusKm: 18 },
  { zh: '车师古道', en: 'Cheshi Ancient Trail', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 43.625, lon: 89.055, radiusKm: 18 },
  { zh: '赛里木湖', en: 'Sayram Lake', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 44.605, lon: 81.165, radiusKm: 20 },
  { zh: '禾木', en: 'Hemu', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 48.565, lon: 87.435, radiusKm: 18 },
  { zh: '可可托海', en: 'Koktokay', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 47.255, lon: 89.915, radiusKm: 18 },
  { zh: '温宿大峡谷', en: 'Wensu Grand Canyon', provinceZh: '新疆', provinceEn: 'Xinjiang', lat: 41.615, lon: 80.585, radiusKm: 16 },
  { zh: '大黑山 · 大连', en: 'Daheishan Dalian', provinceZh: '辽宁', provinceEn: 'Liaoning', lat: 39.105, lon: 121.785, radiusKm: 10 },
  { zh: '关门山 · 本溪', en: 'Guanmenshan Benxi', provinceZh: '辽宁', provinceEn: 'Liaoning', lat: 41.125, lon: 124.165, radiusKm: 12 },
  { zh: '老边沟', en: 'Laobiangou', provinceZh: '辽宁', provinceEn: 'Liaoning', lat: 41.055, lon: 124.525, radiusKm: 12 },
  { zh: '五女山', en: 'Wunvshan', provinceZh: '辽宁', provinceEn: 'Liaoning', lat: 41.325, lon: 125.415, radiusKm: 12 },
  { zh: '凤凰山 · 丹东', en: 'Fenghuangshan Dandong', provinceZh: '辽宁', provinceEn: 'Liaoning', lat: 40.405, lon: 124.085, radiusKm: 12 },
  { zh: '天桥沟', en: 'Tianqiaogou', provinceZh: '辽宁', provinceEn: 'Liaoning', lat: 41.045, lon: 124.645, radiusKm: 12 },
  { zh: '医巫闾山', en: 'Yiwulvshan', provinceZh: '辽宁', provinceEn: 'Liaoning', lat: 41.585, lon: 121.665, radiusKm: 14 },
  { zh: '老里克湖', en: 'Laolike Lake', provinceZh: '吉林', provinceEn: 'Jilin', lat: 42.655, lon: 128.765, radiusKm: 14 },
  { zh: '拉法山', en: 'Lafashan', provinceZh: '吉林', provinceEn: 'Jilin', lat: 43.885, lon: 127.325, radiusKm: 12 },
  { zh: '望天鹅', en: 'Wangtiane', provinceZh: '吉林', provinceEn: 'Jilin', lat: 41.555, lon: 127.955, radiusKm: 14 },
  { zh: '羊草山 · 雪乡', en: 'Yangcaoshan Xuexiang', provinceZh: '黑龙江', provinceEn: 'Heilongjiang', lat: 44.525, lon: 128.225, radiusKm: 14 },
  { zh: '大秃顶子山', en: 'Datudingzishan', provinceZh: '黑龙江', provinceEn: 'Heilongjiang', lat: 44.455, lon: 128.255, radiusKm: 14 },
  { zh: '凤凰山 · 哈尔滨', en: 'Fenghuangshan Harbin', provinceZh: '黑龙江', provinceEn: 'Heilongjiang', lat: 44.125, lon: 127.965, radiusKm: 14 },
  { zh: '帽儿山 · 哈尔滨', en: 'Maoershan Harbin', provinceZh: '黑龙江', provinceEn: 'Heilongjiang', lat: 45.285, lon: 127.545, radiusKm: 12 },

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
  { zh: '黄冈 · 大别山', en: 'Huanggang · Dabie', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.120, lon: 115.650, radiusKm: 80 },
  { zh: '咸宁', en: 'Xianning', provinceZh: '湖北', provinceEn: 'Hubei', lat: 29.750, lon: 114.450, radiusKm: 65 },
  { zh: '宜昌', en: 'Yichang', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.692, lon: 111.287, radiusKm: 85 },
  { zh: '恩施', en: 'Enshi', provinceZh: '湖北', provinceEn: 'Hubei', lat: 30.272, lon: 109.488, radiusKm: 95 },
  { zh: '神农架', en: 'Shennongjia', provinceZh: '湖北', provinceEn: 'Hubei', lat: 31.744, lon: 110.676, radiusKm: 70 },
  { zh: '十堰 · 武当山', en: 'Shiyan · Wudang', provinceZh: '湖北', provinceEn: 'Hubei', lat: 32.400, lon: 111.005, radiusKm: 80 },
  { zh: '黄山', en: 'Huangshan', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.132, lon: 118.170, radiusKm: 80 },
  { zh: '安庆 · 大别山', en: 'Anqing · Dabie', provinceZh: '安徽', provinceEn: 'Anhui', lat: 30.820, lon: 116.250, radiusKm: 80 },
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
  const a = Math.min(1, Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Compute tiered effective matching radius for an offline peak entry:
 * large mountain ranges / massifs (>=35km) cap at 24km, major mountains (>=24km) cap at 18km,
 * while compact/suburban hills remain capped at 12km to prevent neighboring-peak bleed.
 * @param {PeakEntry} entry
 */
function effectivePeakRadiusKm(entry) {
  const raw = Number(entry?.radiusKm) || 10;
  if (raw >= 35) return Math.min(raw, 24);
  if (raw >= 24) return Math.min(raw, 18);
  return Math.min(raw, 12);
}

/**
 * Resolve a track coordinate to the nearest known mountain peak / iconic trail hub.
 * Uses tiered radius caps and normalized-distance ranking so tighter local peaks win
 * over overlapping parent massifs while large ranges still catch long traverses.
 * @param {number} lat
 * @param {number} lon
 */
export function lookupOfflinePeak(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best = null;
  let bestDist = Infinity;
  let bestRank = Infinity;
  const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  for (const entry of PEAKS) {
    const maxR = effectivePeakRadiusKm(entry);
    let dLon = Math.abs(lon - entry.lon);
    if (dLon > 180) dLon = 360 - dLon;
    if (Math.abs(lat - entry.lat) > maxR / 100 || dLon * cosLat > maxR / 100) continue;
    const d = haversineKm(lat, lon, entry.lat, entry.lon);
    if (d <= maxR) {
      // Favor tighter local peaks when overlapping (normalized ratio + raw distance tie-break)
      const rank = (d / maxR) + d * 0.015;
      if (rank < bestRank) {
        bestRank = rank;
        bestDist = d;
        best = entry;
      }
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
    exactDistKm: bestDist,
  };
}

/**
 * Multi-point offline peak lookup across peakPoint, centroid, start/end, and mid-route samples.
 * Gives a slight priority bonus to peakPoint so summits win over trailhead foothills.
 * @param {Array<{ lat: number, lon: number, priority?: boolean } | null | undefined>} points
 */
export function lookupOfflinePeakMultiPoint(points) {
  if (!Array.isArray(points) || points.length === 0) return null;
  let best = null;
  let bestScore = Infinity;
  for (const pt of points) {
    if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
    const hit = lookupOfflinePeak(pt.lat, pt.lon);
    if (!hit) continue;
    const rawDist = Number.isFinite(hit.exactDistKm) ? hit.exactDistKm : hit.distKm;
    const score = pt.priority ? Math.max(0, rawDist - 1.5) : rawDist;
    if (score < bestScore) {
      bestScore = score;
      best = hit;
    }
  }
  return best;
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
const SCENIC_OUTDOOR_ADMIN_EXEMPT_RE = /[\u4e00-\u9fa5A-Za-z]{2,}(?:风景区|景区|自然保护区|保护区|度假区|森林公园|林场)(?:\s*[（(].*[)）])?$/u;
const LEADING_ADMIN_PREFIX_RE = /^[\u4e00-\u9fa5]{2,12}(?:省|市|自治州|地区|盟)[\s_-]*(?=[\u4e00-\u9fa5]{2,})/;
const ADMIN_WITH_SPORT_PREFIX_RE = /^[\u4e00-\u9fa5]{2,12}(?:省|市|区|县|州|自治州|盟|地区|镇|乡|街道)[\s_-]*/;
const GENERIC_DEVICE_RE = /^(?:(?:morning|afternoon|evening|lunch|night|midday|weekend|outdoor|indoor|trail|mountain)[\s_-]+)?(?:track|activity|workout|hiking|running|cycling|walking|trekking|climbing|mountaineering|trail[\s_-]*run(?:ning)?|walk|hike|run|ride|trek|climb|route|gpx|fit|kml|tcx|untitled|unnamed)[\s_-]*\d*$|^(?:(?:上午|中午|下午|傍晚|晚上|夜间|周末|户外|山地|室内)[\s_-]*)?(?:(?:两步路|六只脚|行者|咕咚|佳明|高驰|华为|小米|运动健康|户外助手)[\s_-]*)?(?:户外|徒步|登山|爬山|健行|步行|越野跑|跑步|骑行|穿越|运动|轨迹|记录|路线|未命名|无标题|两步路|六只脚|行者|咕咚|佳明|高驰|华为|小米)[\s_-]*\d*$/i;
const GENERIC_SEGMENT_RE = /^(?:(?:轨迹|路线|行程|路径|活动)[\s_-]*(?:片段|分段|分片|段落|段|点|记录)|(?:片段|分段|段落|子轨迹|主轨迹|默认轨迹)|第[\s_-]*(?:[一二三四五六七八九十百\d]+)[\s_-]*(?:段|片段|条轨迹|条路线)|(?:track|route|gps)[\s_-]*(?:segment|log|part|fragment|line)|active[\s_-]*log|line[\s_-]*string|segment|path|fragment|part)[\s_-]*(?:#?\d+|[一二三四五六七八九十]+)?$/iu;
const LEADING_PLATFORM_BRACKET_RE = /^[[【（(]\s*(?:两步路|六只脚|行者|咕咚|佳明|高驰|华为|小米|Keep|Strava|Garmin|Coros|AllTrails|户外助手|运动健康|轨迹|步行|徒步|登山|爬山|穿越|越野|越野跑|健行|户外|登山徒步)\s*[\]】）)][\s_-]*/iu;
const LEADING_PLATFORM_PREFIX_RE = /^(?:两步路|六只脚|行者|咕咚|佳明|高驰|华为|小米|户外助手|运动健康|Garmin|Coros|Strava|Suunto|Polar|HUAWEI|COROS|Watch|Apple[\s_-]*Watch)[\s_-]+/iu;
const TRAILING_PLATFORM_NOISE_RE = /[\s_-]*(?:(?:两步路|六只脚|行者|咕咚|佳明|高驰|华为|小米|户外助手|运动健康)(?:轨迹|记录|户外)?|(?:的)?(?:户外|徒步|登山|爬山)?(?:轨迹|记录))$/u;

const METRIC_TOKEN_STRIP_RE = /[\s_+-]*\d+(?:\.\d+)?\s*(?:(?:km|mi|ft|m)(?![A-Za-z])|公里|千米|米)/gi;
const DURATION_TOKEN_STRIP_RE = /[\s_-]*\d+\s*(?:(?:h|hr|hrs)(?=\s*\d|\b|[^A-Za-z])|小时)\s*(?:\d+\s*(?:(?:min|mins|m)(?![A-Za-z])|分钟|分)?)?/gi;
const TRAILING_COPY_BRACKET_RE = /(?:\s*[（([【]\s*(?:\d+|副本|复制|备份|已修改|修改版|最终版|草稿|copy|v\d+(?:\.\d+)?)\s*[）)\]】])+$/iu;
const EDGE_NOISE_PUNCT_RE = /^[\s~～_+\-—–·•#*!！?？=、,，.。:：;；/\\|｜]+|[\s~～_+\-—–·•#*!！?？=、,，.。:：;；/\\|｜]+$/gu;
const EMOJI_STRIP_RE = /(?:\p{Extended_Pictographic}|[\uFE0E\uFE0F]|\u200D|\u20E3|[\u{1F1E6}-\u{1F1FF}])/gu;
const EMPTY_BRACKETS_RE = /\s*(?:\(\s*\)|（\s*）|\[\s*\]|【\s*】)/g;
const LEADING_SEQ_PREFIX_RE = /^\d{1,4}[\s~～._\-·、]+(?=\p{L})/u;
const HOLIDAY_PREFIX_RE = /^(?:20\d{2}年?[\s_-]*)?(?:清明|五一|端午|中秋|国庆|元旦|春节|周末)[\s_-]*/u;

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const HEX_TOKEN_RE = /(?:^|[\s_\-~—./])([0-9a-f]{6,})(?=$|[\s_\-~—./])/gi;
const LONG_ALNUM_ID_RE = /(?:^|[\s_\-~—./])([A-Za-z0-9]{10,})(?=$|[\s_\-~—./])/g;
const BANNED_COMMERCIAL_POI_RE = /(?:土菜馆|餐馆|餐厅|饭店|饭庄|酒楼|酒家|烧烤|火锅|面馆|小吃|奶茶|咖啡馆?|茶楼|茶馆|大排档|酒店|宾馆|旅馆|旅社|招待所|客栈|民宿|农家乐|度假村|超市|便利店|商场|百货|市场|菜场|批发市场|停车场|加油站|充电站|服务区|收费站|医院|诊所|卫生院|药店|药房|学校|中学|小学|幼儿园|大学|学院|小区|花园|公寓|大厦|写字楼|广场|购物中心|银行|邮局|派出所|公安局|政府|政务中心|地铁站|高铁站|火车站|客运站|汽车站|公交站|机场|航站楼|码头)(?:\s*[（(].*[)）])?$/u;
const CLOUD_TEMP_NOISE_RE = /^(?:测试|试走|拉练|打卡|随便走走|热身|溜达|散步|记录|未命名|无标题|徒步|登山|爬山|骑行|跑步|运动|轨迹|路线|官方|未知|下载|导入|新建|备份|副本|路书|规划|路网|合订|合集|test|demo|temp|track|hike|hiking|walk|run|ride|activity|official|unknown|untitled|draft|network|collection)[\s_-]*\d*$/iu;
const CLOUD_ROAD_NETWORK_NAME_RE = /(?:路网|合订|合集|路线集|轨迹集|全集|汇总|总图|大全|导航图|road\s*network|trail\s*network|route\s*collection|combined\s*trails)/iu;
const CLOUD_BAD_CONTENT_RE = /(?:https?:\/\/|www\.|微信|vx|v信|加群|广告|代购|色情|赌博|政治|fuck|shit|spam)/i;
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
  s = s.replace(HOLIDAY_PREFIX_RE, '').replace(/^20\d{2}[\s_-]+/u, '').replace(EMPTY_BRACKETS_RE, '').trim();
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

function isGenericTrackTitle(cleaned) {
  if (!cleaned || /^[\d\s.:_+-]+$/.test(cleaned)) return true;
  if (isHashOrRandomId(cleaned)) return true;
  if (isCommercialPoiName(cleaned)) return true;
  if (GENERIC_DEVICE_RE.test(cleaned) || GENERIC_SEGMENT_RE.test(cleaned)) return true;
  const normalized = cleaned
    .replace(DURATION_TOKEN_STRIP_RE, ' ')
    .replace(METRIC_TOKEN_STRIP_RE, ' ')
    .replace(/[\s_+-]*\d+(?:\.\d+)?(?![A-Za-z\u4e00-\u9fa5])/g, ' ')
    .replace(/[()（）【】[\]·_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return true;
  if (GENERIC_DEVICE_RE.test(normalized) || GENERIC_SEGMENT_RE.test(normalized)) return true;
  const withoutAdmin = normalized.replace(ADMIN_WITH_SPORT_PREFIX_RE, '').trim();
  if (withoutAdmin && withoutAdmin !== normalized && GENERIC_DEVICE_RE.test(withoutAdmin)) return true;
  return false;
}

/**
 * Returns true when a place name is an administrative street/township/village name
 * that should never appear as a trail or mountain title on a recap poster.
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

  if (typeof maxEle === 'number' && Number.isFinite(maxEle) && maxEle >= 3500) {
    return `${base} · ${formatElevation(maxEle).replace(/[\s,]+/g, '')}`;
  }
  if (ascent >= 1000) {
    if (zh) return `${base} · 千爬`;
    return isImperial() ? `${base} · ${formatElevation(ascent).replace(/\s+/g, '')} Climb` : `${base} · 1k+ Climb`;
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
  s = s.replace(LEADING_PLATFORM_BRACKET_RE, '');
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

const CORE_SUFFIX_STRIP_RE = /(?:[\s·_-]*(?:D\d+(?:[-–]\d+)?|Day\s*\d+|第[一二三四五六七八九十\d]+天|\d+天\d*晚?|\d+日游?)|(?:八字环线|八字环|小环线|大环线|环线|AB线|[OABC]线|[东南西北][线坡]|大穿越|小穿越|反穿|正穿|全穿|速穿|穿越|往返|登顶|刷山|拉练|打卡|重装|轻装|夜爬|一日游|两日游|二日游|三日游|徒步|登山|爬山|路线|轨迹))$/iu;
const CORE_LEADING_MODIFIER_RE = /^(?:夜爬|重装|轻装|徒步|登顶)(?=[\u4e00-\u9fa5]{2,})/u;

/**
 * Extract a concise core mountain/scenic name from a longer route title (for cluster peer-learning & highlights).
 * E.g. "双峰山小环线" -> "双峰山", "武功山重装反穿D1" -> "武功山", "天堂寨八字环线" -> "天堂寨".
 * @param {string} title
 */
export function extractCoreMountainName(title) {
  let s = String(title || '').trim()
    .replace(/\s*[（([【][^）)\]】]{1,20}[）)\]】]\s*$/u, '')
    .replace(/(?:[\s·_-]*D\d+(?:[-–]\d+)?|[\s·_-]*Day\s*\d+|第[一二三四五六七八九十\d]+天)$/iu, '')
    .trim();
  const leadStripped = s.replace(CORE_LEADING_MODIFIER_RE, '').trim();
  if (leadStripped.length >= 2 && MOUNTAIN_KEYWORD_RE.test(leadStripped)) {
    s = leadStripped;
  }
  const m = s.match(/^([\u4e00-\u9fa5]{1,6}(?:大峡谷|森林公园|峡谷|古道|山|峰|岭|顶|尖|巅|脊|寨|峡|沟))(?:八字环线|八字环|小环线|大环线|环线|AB线|[OABC]线|[东南西北][线坡]|大穿越|小穿越|连穿|反穿|正穿|全穿|速穿|穿越|往返|登顶|刷山|拉练|打卡|重装|轻装|夜爬|一日游|两日游|二日游|三日游|徒步|登山|爬山|路线|轨迹|[\u4e00-\u9fa5]{1,4}线)/u);
  if (m && m[1].length >= 2) return m[1];
  let cur = s;
  for (let i = 0; i < 4; i += 1) {
    const next = cur.replace(CORE_SUFFIX_STRIP_RE, '').trim();
    if (!next || next === cur || next.length < 2) break;
    cur = next;
  }
  return cur;
}

/**
 * Multi-tier smart track naming returning both display name and confidence source:
 * 'title' | 'peak' | 'fallback'
 * @param {string} rawName
 * @param {{ zh: string, en: string } | null} peak
 * @param {{ zh: string, en: string } | null} region
 * @param {number | null} maxEle
 * @param {boolean} zh
 * @param {string | null} [_waypointHint]
 * @param {{ isLoop?: boolean, ascent?: number, distanceMeters?: number, descHint?: string | null, fallbackTitles?: string[] }} [extra]
 * @returns {{ name: string, source: 'title' | 'peak' | 'fallback' }}
 */
export function resolveSmartTrackMeta(rawName, peak, region, maxEle, zh = true, _waypointHint = null, extra = {}) {
  const candidateRaws = [rawName, ...(Array.isArray(extra?.fallbackTitles) ? extra.fallbackTitles : [])];
  let primaryCleaned = '';
  let primaryIsAdmin = false;

  // 1. Explicit user-named route title from filename or internal GPX/KML track name
  for (let i = 0; i < candidateRaws.length; i += 1) {
    const cleaned = cleanTrackTitle(candidateRaws[i]);
    const isAdmin = isBannedAdminPlaceName(cleaned);
    const isGeneric = isGenericTrackTitle(cleaned);
    if (i === 0) {
      primaryCleaned = cleaned;
      primaryIsAdmin = isAdmin;
    }
    if (!isAdmin && !isGeneric && cleaned.length >= 2) {
      return { name: cleaned, source: 'title' };
    }
  }

  // 2. Description hint from GPX/KML metadata (e.g. 2bulu / SixFoot route title)
  if (extra?.descHint && !isBannedAdminPlaceName(extra.descHint) && !isGenericTrackTitle(extra.descHint)) {
    return { name: extra.descHint, source: 'title' };
  }

  // 3. Tiered-radius offline mountain peak match
  if (peak) {
    return { name: zh ? peak.zh : peak.en, source: 'peak' };
  }

  // 4. Clean situational outdoor label (zero ugly township/street names!)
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

  if (primaryIsAdmin && primaryCleaned) {
    const shortAdmin = primaryCleaned.replace(/(?:土家族苗族|藏族羌族|彝族|苗族侗族|布依族苗族|哈尼族彝族|傣族|白族|回族|维吾尔|蒙古族)?(?:自治区|自治州|特别行政区|地区|市|县|区|州|镇|乡|街道)$/u, '');
    return { name: buildSituationalLabel(shortAdmin || primaryCleaned, sitStats, zh), source: 'fallback' };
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

const INVALID_FILENAME_CHARS_RE = /[<>:"/\\|?*]/g;
const TRACK_EXT_RE = /\.(gpx|kml|kmz|fit|tcx|geojson)$/i;

/**
 * Build a standardized track filename according to template:
 * - 'date_route_dist_ascent': "YYYY-MM-DD_RouteName_12.34km_1234m.ext"
 * - 'date_route_dist' (default): "YYYY-MM-DD_RouteName_12.34km.ext"
 * - 'date_route': "YYYY-MM-DD_RouteName.ext"
 * Preserves the original extension and strips invalid Windows filename characters.
 * @param {string} rawFileName
 * @param {string} routeName
 * @param {{ dayKey?: string | null, distanceMeters?: number | null, ascentMeters?: number | null, template?: 'date_route_dist_ascent' | 'date_route_dist' | 'date_route' }} [meta]
 * @returns {{ baseName: string, fileName: string, ext: string }}
 */
export function buildStandardTrackFileName(rawFileName, routeName, meta = {}) {
  const raw = String(rawFileName || '').trim();
  const extMatch = raw.match(TRACK_EXT_RE);
  const ext = extMatch ? extMatch[0].toLowerCase() : '.gpx';
  const safeRoute = [...String(routeName || '')]
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('')
    .replace(INVALID_FILENAME_CHARS_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
  const template = meta?.template || 'date_route_dist';
  const parts = [];
  const dayKey = typeof meta.dayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(meta.dayKey) ? meta.dayKey : '';
  if (dayKey) parts.push(dayKey);
  if (safeRoute) parts.push(safeRoute);
  if (template === 'date_route_dist' || template === 'date_route_dist_ascent') {
    const distM = Number(meta.distanceMeters);
    if (Number.isFinite(distM) && distM >= 50) {
      parts.push(`${(distM / 1000).toFixed(2)}km`);
    }
  }
  if (template === 'date_route_dist_ascent') {
    const ascM = Number(meta.ascentMeters);
    if (Number.isFinite(ascM) && ascM >= 10) {
      parts.push(`${Math.round(ascM)}m`);
    }
  }
  const baseName = parts.join('_').slice(0, 120).replace(/[. ]+$/, '');
  return {
    baseName,
    fileName: baseName ? `${baseName}${ext}` : raw,
    ext,
  };
}

/**
 * Returns true when a raw track filename should be renamed.
 * When targetFileName is supplied, compares against the exact target filename (case-insensitive);
 * otherwise checks whether rawFileName already carries the recognized route name.
 * @param {string} rawFileName
 * @param {string} routeName
 * @param {string | null} [targetFileName]
 */
export function needsStandardRename(rawFileName, routeName, targetFileName = null) {
  const route = String(routeName || '').trim();
  if (route.length < 2) return false;
  if (typeof targetFileName === 'string' && targetFileName.trim().length > 0) {
    return String(rawFileName || '').trim().toLowerCase() !== targetFileName.trim().toLowerCase();
  }
  const cleaned = cleanTrackTitle(rawFileName);
  if (!cleaned) return true;
  if (isBannedAdminPlaceName(cleaned) || isGenericTrackTitle(cleaned)) return true;
  const normRaw = String(rawFileName || '').toLowerCase();
  const normRoute = route.toLowerCase();
  return !normRaw.includes(normRoute);
}
