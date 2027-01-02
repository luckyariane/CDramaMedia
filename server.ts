import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const WEIBO_FETCH_TIMEOUT_MS = 8000;
const VISITOR_COOKIE_TTL_MS = 30 * 60 * 1000;

const ALLOWED_WEIBO_HOSTS = new Set([
  'weibo.com',
  'www.weibo.com',
  'm.weibo.cn',
  'weibo.cn',
]);

const SINAIMG_HOST_REGEX = /^(?:wx|ww|tva|tvax|ws|wwc|n|p)[0-9]*\.sinaimg\.cn$/i;
const NUMERIC_UID_REGEX = /^[0-9]{5,20}$/;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Live-verified popular actor & official studio Weibo accounts (UIDs verified via weibo.com/ajax/side/search)
interface CuratedActor {
  name: string;
  chineseName: string;
  weiboUid: string;
  category: string;
  keywords: string[];
  description: string;
  recentNote: string;
}

const VERIFIED_ACTORS: CuratedActor[] = [
  {
    name: 'Dilraba Dilmurat',
    chineseName: 'Dear-迪丽热巴',
    weiboUid: '1669879400',
    category: 'C-Drama Leads',
    keywords: ['dilraba', 'dilmurat', 'reba', '迪丽热巴', 'c-drama', 'fashion', 'editorial'],
    description: 'Leading actress known for major costume and modern dramas and luxury fashion campaigns.',
    recentNote: 'Posts editorial portraits, magazine shoots, and red-carpet photo sets.',
  },
  {
    name: 'Xiao Zhan',
    chineseName: '肖战',
    weiboUid: '1792951112',
    category: 'C-Drama Leads',
    keywords: ['xiao zhan', 'xz', '肖战', 'sean xiao', 'c-drama', 'film', 'music'],
    description: 'Actor and singer known for hit television dramas, stage productions, and film roles.',
    recentNote: 'Shares curated daily photos, travel frames, and campaign previews.',
  },
  {
    name: 'Wang Yibo',
    chineseName: '王一博·YIBO',
    weiboUid: '5492443184',
    category: 'Film Actors',
    keywords: ['wang yibo', 'yibo', '王一博', 'film', 'music', 'stage', 'editorial'],
    description: 'Film actor, dancer, and vocalist starring in acclaimed theatrical releases.',
    recentNote: 'Updates with film promotions, fashion week photography, and motorsport shots.',
  },
  {
    name: 'Bai Lu',
    chineseName: '白鹿',
    weiboUid: '2616380702',
    category: 'C-Drama Leads',
    keywords: ['bai lu', 'bailu', '白鹿', 'c-drama', 'editorial'],
    description: 'Popular drama lead recognized for historical romances and variety appearances.',
    recentNote: 'Frequent behind-the-scenes portraits and casual photo dumps.',
  },
  {
    name: 'Zhao Lusi Studio',
    chineseName: '赵露思工作室官微',
    weiboUid: '7327934610',
    category: 'Official Studios',
    keywords: ['zhao lusi', 'rosy zhao', 'lusi', '赵露思', 'studio', 'c-drama'],
    description: 'Official studio feed for actress Zhao Lusi covering drama and event appearances.',
    recentNote: 'High-resolution event galleries and magazine lookbooks.',
  },
  {
    name: 'Yang Zi',
    chineseName: '杨紫',
    weiboUid: '1227368500',
    category: 'C-Drama Leads',
    keywords: ['yang zi', 'yangzi', 'andy yang', '杨紫', 'c-drama', 'film'],
    description: 'Versatile drama and film actress with numerous top-rated series.',
    recentNote: 'Drama set stills, festival looks, and personal updates.',
  },
  {
    name: 'Dylan Wang',
    chineseName: '王鹤棣_Dylan',
    weiboUid: '2731728324',
    category: 'C-Drama Leads',
    keywords: ['dylan wang', 'wang hedi', 'hedi', '王鹤棣', 'c-drama', 'fashion'],
    description: 'Actor known for breakout fantasy dramas and streetwear collaborations.',
    recentNote: 'Event photography, brand editorials, and travel snapshots.',
  },
  {
    name: 'Esther Yu',
    chineseName: '虞书欣',
    weiboUid: '5620452341',
    category: 'C-Drama Leads',
    keywords: ['esther yu', 'yu shuxin', '虞书欣', 'c-drama', 'fashion', 'music'],
    description: 'Actress and singer celebrated for vibrant fashion style and popular series.',
    recentNote: 'Regular high-frequency photo diaries and editorial sets.',
  },
  {
    name: 'Zhang Linghe',
    chineseName: '张凌赫z',
    weiboUid: '7051114584',
    category: 'Editorial & Fashion',
    keywords: ['zhang linghe', 'linghe', '张凌赫', 'c-drama', 'fashion', 'editorial'],
    description: 'Rising leading actor featured in major historical dramas and menswear editorials.',
    recentNote: 'Studio lookbooks, fashion week stills, and set photography.',
  },
  {
    name: 'Liu Yifei',
    chineseName: '刘亦菲',
    weiboUid: '3261134763',
    category: 'Film Actors',
    keywords: ['liu yifei', 'crystal liu', '刘亦菲', 'film', 'editorial', 'fashion'],
    description: 'Internationally recognized film and drama actress and luxury house ambassador.',
    recentNote: 'Candid portraits, travel photography, and luxury campaign imagery.',
  },
  {
    name: 'Yang Mi',
    chineseName: '杨幂',
    weiboUid: '1195242865',
    category: 'Editorial & Fashion',
    keywords: ['yang mi', 'yangmi', '杨幂', 'film', 'fashion', 'editorial'],
    description: 'Veteran screen star known for leading dramas, films, and major magazine covers.',
    recentNote: 'Cover shoots, gala appearances, and everyday snapshots.',
  },
  {
    name: 'Zhao Liying',
    chineseName: '赵丽颖',
    weiboUid: '1259110474',
    category: 'Film Actors',
    keywords: ['zhao liying', 'zanilia', '赵丽颖', 'film', 'c-drama'],
    description: 'Award-winning film and television actress celebrated for dramatic lead roles.',
    recentNote: 'Film stills, award ceremony photos, and studio portraits.',
  },
  {
    name: 'Cheng Yi',
    chineseName: '成毅',
    weiboUid: '2060419113',
    category: 'C-Drama Leads',
    keywords: ['cheng yi', '成毅', 'c-drama', 'wuxia'],
    description: 'Popular actor known for acclaimed wuxia and historical adventure dramas.',
    recentNote: 'Drama promotion photos and festive portrait posts.',
  },
  {
    name: 'Hu Ge',
    chineseName: '胡歌',
    weiboUid: '1223178222',
    category: 'Film Actors',
    keywords: ['hu ge', 'huge', '胡歌', 'film', 'editorial'],
    description: 'Acclaimed film and television actor noted for landmark prestige dramas.',
    recentNote: 'Documentary frames, magazine shoots, and festival portraits.',
  },
  {
    name: 'Bai Lu Studio',
    chineseName: '白鹿官方工作室',
    weiboUid: '7555511345',
    category: 'Official Studios',
    keywords: ['bai lu studio', '白鹿工作室', '白鹿官方工作室', 'studio', 'editorial'],
    description: 'Official studio account for Bai Lu sharing full-resolution event galleries.',
    recentNote: 'Dedicated multi-photo sets for every red carpet and shoot.',
  },
  {
    name: 'Dilraba Studio',
    chineseName: '嘉行迪丽热巴工作室',
    weiboUid: '6269329742',
    category: 'Official Studios',
    keywords: ['dilraba studio', '嘉行迪丽热巴工作室', '迪丽热巴工作室', 'studio', 'fashion'],
    description: 'Official studio feed for Dilraba Dilmurat publishing HD photoshoot sets.',
    recentNote: 'High-resolution fashion, cover, and backstage albums.',
  },
  {
    name: 'Xiao Zhan Studio',
    chineseName: '肖战工作室',
    weiboUid: '6643123988',
    category: 'Official Studios',
    keywords: ['xiao zhan studio', '肖战工作室', 'studio', 'editorial', 'music'],
    description: 'Official studio account for Xiao Zhan covering concerts, events, and film.',
    recentNote: 'Curated editorial galleries and event photo recaps.',
  },
  {
    name: 'Hou Minghao',
    chineseName: '侯明昊',
    weiboUid: '1831550987',
    category: 'C-Drama Leads',
    keywords: ['hou minghao', 'neo hou', '侯明昊', 'c-drama', 'music'],
    description: 'Actor and singer known for fantasy, mystery, and youth dramas.',
    recentNote: 'Shares drama stills, variety looks, and personal photography.',
  },
  {
    name: 'Hou Minghao Studio',
    chineseName: '侯明昊工作室',
    weiboUid: '5763552342',
    category: 'Official Studios',
    keywords: ['hou minghao studio', 'neo hou studio', '侯明昊工作室', 'studio'],
    description: 'Official studio feed for Hou Minghao featuring event and editorial shoots.',
    recentNote: 'High-resolution behind-the-scenes portraits and press event sets.',
  },
  // Live-verified popular C-Drama actors & official studios (UIDs verified via s.weibo.com/user)
  {
    name: 'Luo Yunxi',
    chineseName: '罗云熙Leo',
    weiboUid: '1860563805',
    category: 'C-Drama Leads',
    keywords: ['luo yunxi', 'leo luo', '罗云熙', 'c-drama', 'wuxia', 'music'],
    description: 'Actor and singer renowned for xianxia and costume dramas.',
    recentNote: 'Shares concert frames, drama stills, and editorial portraits.',
  },
  {
    name: 'Luo Yunxi Studio',
    chineseName: '罗云熙工作室',
    weiboUid: '6272607759',
    category: 'Official Studios',
    keywords: ['luo yunxi studio', 'leo luo studio', '罗云熙工作室', 'studio'],
    description: 'Official studio feed for Luo Yunxi with HD photoshoot galleries.',
    recentNote: 'High-resolution costume stills, magazine sets, and event portraits.',
  },
  {
    name: 'Tan Jianci',
    chineseName: 'MIC檀健次JC-T',
    weiboUid: '1798539915',
    category: 'Music & Stage',
    keywords: ['tan jianci', 'jc-t', '檀健次', 'music', 'stage', 'c-drama'],
    description: 'Actor and performer celebrated for drama roles, vocals, and stage tours.',
    recentNote: 'Posts concert photography, backstage portraits, and editorial shoots.',
  },
  {
    name: 'Tan Jianci Studio',
    chineseName: '檀健次JC-T工作室',
    weiboUid: '3606929931',
    category: 'Official Studios',
    keywords: ['tan jianci studio', '檀健次工作室', 'studio', 'music'],
    description: 'Official studio account for Tan Jianci covering shoots and concerts.',
    recentNote: 'Full-resolution event galleries and stage photo recaps.',
  },
  {
    name: 'Leo Wu',
    chineseName: '吴磊LEO',
    weiboUid: '2142058927',
    category: 'C-Drama Leads',
    keywords: ['wu lei', 'leo wu', '吴磊', 'c-drama', 'film'],
    description: 'Actor known for major historical dramas, romances, and film roles.',
    recentNote: 'Outdoor travel photos, cycling diaries, and campaign shots.',
  },
  {
    name: 'Leo Wu Studio',
    chineseName: '吴磊工作室',
    weiboUid: '6019229199',
    category: 'Official Studios',
    keywords: ['wu lei studio', 'leo wu studio', '吴磊工作室', 'studio'],
    description: 'Official studio page for Leo Wu sharing editorial and event shoots.',
    recentNote: 'Clean multi-photo portrait sets and press event albums.',
  },
  {
    name: 'Tian Xiwei',
    chineseName: '田曦薇',
    weiboUid: '2731935637',
    category: 'C-Drama Leads',
    keywords: ['tian xiwei', '田曦薇', 'c-drama', 'editorial'],
    description: 'Popular drama actress known for lively period and romance series.',
    recentNote: 'Frequent selfies, behind-the-scenes frames, and event looks.',
  },
  {
    name: 'Chen Zheyuan',
    chineseName: '陈哲远-',
    weiboUid: '1806963941',
    category: 'C-Drama Leads',
    keywords: ['chen zheyuan', '陈哲远', 'c-drama'],
    description: 'Leading actor celebrated for modern romance and fantasy dramas.',
    recentNote: 'Drama promotion stills and candid portrait updates.',
  },
  {
    name: 'Xu Kai',
    chineseName: '许凯soso',
    weiboUid: '2931958713',
    category: 'C-Drama Leads',
    keywords: ['xu kai', 'soso', '许凯', 'c-drama'],
    description: 'Actor starring in hit costume, romance, and urban dramas.',
    recentNote: 'Shares set photos, casual snaps, and brand campaign visuals.',
  },
  {
    name: 'Gong Jun',
    chineseName: '龚俊Simon',
    weiboUid: '2172061270',
    category: 'Editorial & Fashion',
    keywords: ['gong jun', 'simon gong', '龚俊', 'c-drama', 'fashion'],
    description: 'Actor and luxury brand ambassador active in dramas and fashion.',
    recentNote: 'Regular fashion week looks, travel shots, and studio portraits.',
  },
  {
    name: 'Gong Jun Studio',
    chineseName: '龚俊工作室官微',
    weiboUid: '6080331406',
    category: 'Official Studios',
    keywords: ['gong jun studio', '龚俊工作室', 'studio', 'fashion'],
    description: 'Official studio feed for Gong Jun publishing HD photoshoot galleries.',
    recentNote: 'Event lookbooks, magazine shoots, and backstage albums.',
  },
  {
    name: 'Ren Jialun',
    chineseName: '任嘉伦Allen',
    weiboUid: '3800468188',
    category: 'C-Drama Leads',
    keywords: ['ren jialun', 'allen ren', '任嘉伦', 'c-drama', 'music'],
    description: 'Actor and singer known for acclaimed historical and suspense series.',
    recentNote: 'Updates with drama stills, music releases, and event sets.',
  },
  {
    name: 'Ren Jialun Studio',
    chineseName: '任嘉伦工作室',
    weiboUid: '6135103753',
    category: 'Official Studios',
    keywords: ['ren jialun studio', 'allen ren studio', '任嘉伦工作室', 'studio'],
    description: 'Official studio feed for Ren Jialun covering dramas and events.',
    recentNote: 'Press event galleries and behind-the-scenes photography.',
  },
  {
    name: 'Li Yitong',
    chineseName: '李一桐Happy',
    weiboUid: '5372556014',
    category: 'C-Drama Leads',
    keywords: ['li yitong', '李一桐', 'c-drama'],
    description: 'Drama actress known for wuxia, mystery, and romance lead roles.',
    recentNote: 'Bright candid updates, drama stills, and red-carpet looks.',
  },
  {
    name: 'Li Yitong Studio',
    chineseName: '李一桐工作室',
    weiboUid: '5973698579',
    category: 'Official Studios',
    keywords: ['li yitong studio', '李一桐工作室', 'studio'],
    description: 'Official studio account for Li Yitong with high-res photo sets.',
    recentNote: 'Magazine shoots, festival portraits, and drama promos.',
  },
  {
    name: 'Meng Ziyi',
    chineseName: '孟子义',
    weiboUid: '2569522534',
    category: 'C-Drama Leads',
    keywords: ['meng ziyi', '孟子义', 'c-drama', 'fashion'],
    description: 'Actress recognized for costume dramas and variety appearances.',
    recentNote: 'Frequent beauty, fashion, and set photography updates.',
  },
  {
    name: 'Song Weilong',
    chineseName: '宋威龙99',
    weiboUid: '5659134235',
    category: 'Editorial & Fashion',
    keywords: ['song weilong', '宋威龙', 'c-drama', 'fashion'],
    description: 'Actor and model known for romantic dramas and menswear editorials.',
    recentNote: 'Shares minimalist portraits and luxury campaign frames.',
  },
  {
    name: 'Zhou Ye',
    chineseName: '周也yeah',
    weiboUid: '6741964788',
    category: 'Film Actors',
    keywords: ['zhou ye', '周也', 'film', 'c-drama', 'editorial'],
    description: 'Film and television actress celebrated for crisp editorial style.',
    recentNote: 'Film festival photos, casual diaries, and shoot stills.',
  },
  {
    name: 'Ding Yuxi',
    chineseName: '丁禹兮',
    weiboUid: '2712305611',
    category: 'C-Drama Leads',
    keywords: ['ding yuxi', 'ryan ding', '丁禹兮', 'c-drama'],
    description: 'Actor loved for breakout historical romance and fantasy dramas.',
    recentNote: 'Posts warm candid portraits and drama character frames.',
  },
  {
    name: 'Chen Duling',
    chineseName: '陈都灵',
    weiboUid: '5589792153',
    category: 'C-Drama Leads',
    keywords: ['chen duling', '陈都灵', 'c-drama', 'editorial'],
    description: 'Actress featured in major xianxia, period, and film projects.',
    recentNote: 'Shares ethereal costume stills and editorial portraits.',
  },
  {
    name: 'Chen Duling Studio',
    chineseName: '陈都灵工作室_',
    weiboUid: '6797200800',
    category: 'Official Studios',
    keywords: ['chen duling studio', '陈都灵工作室', 'studio'],
    description: 'Official studio feed for Chen Duling with portrait lookbooks.',
    recentNote: 'High-resolution photoshoot sets and gala appearances.',
  },
  {
    name: 'Deng Wei',
    chineseName: '邓为D',
    weiboUid: '3005331561',
    category: 'C-Drama Leads',
    keywords: ['deng wei', '邓为', 'c-drama', 'fashion'],
    description: 'Actor known for striking costume drama roles and fashion events.',
    recentNote: 'Posts moody editorial frames and brand campaign photos.',
  },
  {
    name: 'Deng Wei Studio',
    chineseName: '邓为工作室',
    weiboUid: '7623559097',
    category: 'Official Studios',
    keywords: ['deng wei studio', '邓为工作室', 'studio'],
    description: 'Official studio account for Deng Wei featuring event shoots.',
    recentNote: 'Crisp studio portraits and luxury event galleries.',
  },
  {
    name: 'Zhang Wanyi',
    chineseName: '张晚意',
    weiboUid: '2421553757',
    category: 'C-Drama Leads',
    keywords: ['zhang wanyi', '张晚意', 'c-drama', 'film'],
    description: 'Acclaimed actor across historical epics and prestige dramas.',
    recentNote: 'Set updates, festival photos, and portrait series.',
  },
  {
    name: 'Zhang Wanyi Studio',
    chineseName: '张晚意工作室',
    weiboUid: '6586677342',
    category: 'Official Studios',
    keywords: ['zhang wanyi studio', '张晚意工作室', 'studio'],
    description: 'Official studio account for Zhang Wanyi.',
    recentNote: 'Drama promotion albums and red-carpet photography.',
  },
  {
    name: 'Li Yunrui',
    chineseName: '小林是李昀锐',
    weiboUid: '5172843865',
    category: 'C-Drama Leads',
    keywords: ['li yunrui', '李昀锐', 'c-drama'],
    description: 'Actor gaining wide acclaim for period and modern drama leads.',
    recentNote: 'Casual snapshots, drama stills, and event photography.',
  },
  {
    name: 'Li Yunrui Studio',
    chineseName: '李昀锐工作室',
    weiboUid: '7686395589',
    category: 'Official Studios',
    keywords: ['li yunrui studio', '李昀锐工作室', 'studio'],
    description: 'Official studio feed for Li Yunrui.',
    recentNote: 'Studio lookbooks and high-resolution event sets.',
  },
  {
    name: 'Liu Yuning',
    chineseName: '摩登兄弟刘宇宁',
    weiboUid: '5456865382',
    category: 'Music & Stage',
    keywords: ['liu yuning', '刘宇宁', 'music', 'stage', 'c-drama'],
    description: 'Singer, OST powerhouse, and leading drama actor.',
    recentNote: 'Shares concert sets, behind-the-scenes clips, and drama stills.',
  },
  {
    name: 'Liu Yuning Studio',
    chineseName: '刘宇宁LYN工作室',
    weiboUid: '7315867397',
    category: 'Official Studios',
    keywords: ['liu yuning studio', '刘宇宁工作室', 'studio', 'music'],
    description: 'Official studio feed for Liu Yuning covering tours and dramas.',
    recentNote: 'Tour photography, event portraits, and promo stills.',
  },
  {
    name: 'Wang Xingyue',
    chineseName: '王星越',
    weiboUid: '3023889587',
    category: 'C-Drama Leads',
    keywords: ['wang xingyue', '王星越', 'c-drama'],
    description: 'Rising actor celebrated for standout historical drama leads.',
    recentNote: 'Event shoots, selfies, and behind-the-scenes frames.',
  },
  {
    name: 'Wang Xingyue Official',
    chineseName: '王星越OFFICIAL',
    weiboUid: '7707462078',
    category: 'Official Studios',
    keywords: ['wang xingyue official', 'wang xingyue studio', '王星越', 'studio'],
    description: 'Official team page for Wang Xingyue.',
    recentNote: 'Editorial portraits, magazine sets, and drama promos.',
  },
  {
    name: 'Ni Ni',
    chineseName: '倪妮V',
    weiboUid: '2554404125',
    category: 'Film Actors',
    keywords: ['ni ni', 'nini', '倪妮', 'film', 'fashion', 'editorial'],
    description: 'Award-winning film actress and iconic fashion house muse.',
    recentNote: 'Signature editorial portraits and festival photography.',
  },
  {
    name: 'Ni Ni Studio',
    chineseName: '倪妮工作室',
    weiboUid: '3014125367',
    category: 'Official Studios',
    keywords: ['ni ni studio', '倪妮工作室', 'studio', 'fashion'],
    description: 'Official studio account for Ni Ni with HD fashion shoots.',
    recentNote: 'Runway looks, magazine covers, and high-res event albums.',
  },
  {
    name: 'Vin Zhang',
    chineseName: '张彬彬Vin',
    weiboUid: '1627500245',
    category: 'C-Drama Leads',
    keywords: ['vin zhang', 'zhang binbin', '张彬彬', 'c-drama'],
    description: 'Actor known for fantasy, romance, and sci-fi series.',
    recentNote: 'Drama set snapshots and portrait updates.',
  },
  {
    name: 'Jing Boran',
    chineseName: '井柏然',
    weiboUid: '1289997621',
    category: 'Film Actors',
    keywords: ['jing boran', '井柏然', 'film', 'fashion', 'editorial'],
    description: 'Film actor celebrated for cinema performances and understated style.',
    recentNote: 'Minimalist menswear editorials and film promotion frames.',
  },
  {
    name: 'Ju Jingyi',
    chineseName: '鞠婧祎',
    weiboUid: '3669102477',
    category: 'Music & Stage',
    keywords: ['ju jingyi', 'kiku', '鞠婧祎', 'music', 'c-drama', 'fashion'],
    description: 'Actress and singer known for fantasy dramas and stage visuals.',
    recentNote: 'Frequent beauty shoots, costume frames, and photo diaries.',
  },
  {
    name: 'Guan Xiaotong',
    chineseName: '关晓彤',
    weiboUid: '1288739185',
    category: 'Editorial & Fashion',
    keywords: ['guan xiaotong', 'gabrielle guan', '关晓彤', 'fashion', 'film'],
    description: 'Actress active in television, film, and fashion campaigns.',
    recentNote: 'Red-carpet galleries and daily outfit snapshots.',
  },
  // Live-verified Official C-Drama Show Accounts (Blue-V verified via s.weibo.com/user)
  {
    name: 'Till the End of the Moon Official',
    chineseName: '长月烬明官微',
    weiboUid: '7711871913',
    category: 'Official Shows',
    keywords: ['till the end of the moon', 'tteotm', '长月烬明', 'show', 'drama', 'luo yunxi', 'bai lu'],
    description: 'Official Weibo page for the hit xianxia drama Till the End of the Moon.',
    recentNote: 'Publishes HD character posters, stills, and anniversary galleries.',
  },
  {
    name: 'Love Between Fairy and Devil Official',
    chineseName: '苍兰诀官微',
    weiboUid: '7259918671',
    category: 'Official Shows',
    keywords: ['love between fairy and devil', 'lbfad', '苍兰诀', 'show', 'drama', 'esther yu', 'dylan wang'],
    description: 'Official drama account for Love Between Fairy and Devil.',
    recentNote: 'Shares iconic stills, posters, and behind-the-scenes cast photos.',
  },
  {
    name: 'The Double Official',
    chineseName: '墨雨云间官微',
    weiboUid: '7823001376',
    category: 'Official Shows',
    keywords: ['the double', '墨雨云间', 'show', 'drama', 'wang xingyue', 'wu jinyan'],
    description: 'Official Weibo account for the hit revenge period drama The Double.',
    recentNote: 'Features costume stills, dramatic portraits, and episode posters.',
  },
  {
    name: 'Love Game in Eastern Fantasy Official',
    chineseName: '永夜星河官微',
    weiboUid: '7841382912',
    category: 'Official Shows',
    keywords: ['love game in eastern fantasy', '永夜星河', 'show', 'drama', 'esther yu', 'ding yuxi'],
    description: 'Official show page for Love Game in Eastern Fantasy.',
    recentNote: 'Posts vibrant fantasy posters, couple stills, and set photography.',
  },
  {
    name: 'Blossom Official',
    chineseName: '九重紫官方',
    weiboUid: '7886032434',
    category: 'Official Shows',
    keywords: ['blossom', '九重紫', 'show', 'drama', 'meng ziyi', 'li yunrui'],
    description: 'Official drama page for the hit historical series Blossom.',
    recentNote: 'Publishes high-resolution costume photography and promotional sets.',
  },
  {
    name: 'Hidden Love Official',
    chineseName: '偷偷藏不住官微',
    weiboUid: '7745083557',
    category: 'Official Shows',
    keywords: ['hidden love', '偷偷藏不住', 'show', 'drama', 'zhao lusi', 'chen zheyuan'],
    description: 'Official Weibo page for the beloved romance drama Hidden Love.',
    recentNote: 'Shares warm behind-the-scenes moments and character stills.',
  },
  {
    name: 'The Untamed Official',
    chineseName: '陈情令官微',
    weiboUid: '5921252454',
    category: 'Official Shows',
    keywords: ['the untamed', '陈情令', 'show', 'drama', 'xiao zhan', 'wang yibo'],
    description: 'Official drama account for The Untamed.',
    recentNote: 'Classic costume stills, concert photos, and anniversary posts.',
  },
  {
    name: 'Lost You Forever Official',
    chineseName: '电视剧长相思',
    weiboUid: '3765946064',
    category: 'Official Shows',
    keywords: ['lost you forever', '长相思', 'show', 'drama', 'yang zi', 'tan jianci', 'zhang wanyi', 'deng wei'],
    description: 'Official Weibo page for Lost You Forever.',
    recentNote: 'Publishes multi-character posters, scene stills, and cast events.',
  },
  {
    name: 'Mysterious Lotus Casebook Official',
    chineseName: '莲花楼官博',
    weiboUid: '7759306387',
    category: 'Official Shows',
    keywords: ['mysterious lotus casebook', '莲花楼', 'show', 'drama', 'cheng yi'],
    description: 'Official drama page for Mysterious Lotus Casebook.',
    recentNote: 'Shares wuxia stills, cast concert photos, and poster art.',
  },
  {
    name: 'The Princess Royal Official',
    chineseName: '度华年官微',
    weiboUid: '7830904607',
    category: 'Official Shows',
    keywords: ['the princess royal', '度华年', 'show', 'drama', 'zhang linghe'],
    description: 'Official Weibo account for The Princess Royal.',
    recentNote: 'Costume lookbooks, episode posters, and behind-the-scenes frames.',
  },
  {
    name: 'Are You the One Official',
    chineseName: '电视剧柳舟记',
    weiboUid: '7877862256',
    category: 'Official Shows',
    keywords: ['are you the one', '柳舟记', 'show', 'drama', 'zhang wanyi'],
    description: 'Official show page for Are You the One.',
    recentNote: 'High-resolution stills, posters, and cast promotional sets.',
  },
  {
    name: 'The Story of Pearl Girl Official',
    chineseName: '电视剧珠帘玉幕',
    weiboUid: '7870161823',
    category: 'Official Shows',
    keywords: ['the story of pearl girl', '珠帘玉幕', 'show', 'drama', 'zhao lusi', 'liu yuning'],
    description: 'Official Weibo page for The Story of Pearl Girl.',
    recentNote: 'Publishes period photography, stills, and premiere coverage.',
  },
  {
    name: 'Flourished Peony Official',
    chineseName: '电视剧锦绣芳华-国色芳华续',
    weiboUid: '7881845714',
    category: 'Official Shows',
    keywords: ['flourished peony', 'in the name of blossom', '国色芳华', '锦绣芳华', 'show', 'drama', 'yang zi'],
    description: 'Official Weibo page for Flourished Peony and its sequel season.',
    recentNote: 'Rich Tang-inspired posters, costume stills, and event photos.',
  },
  {
    name: 'Moonlight Mystique Official',
    chineseName: '白月梵星',
    weiboUid: '7868273385',
    category: 'Official Shows',
    keywords: ['moonlight mystique', '白月梵星', 'show', 'drama', 'bai lu'],
    description: 'Official Weibo account for Moonlight Mystique.',
    recentNote: 'Fantasy posters, stills, and behind-the-scenes portrait sets.',
  },
  {
    name: 'Love Like the Galaxy Official',
    chineseName: '电视剧星汉灿烂·月升沧海',
    weiboUid: '7613449927',
    category: 'Official Shows',
    keywords: ['love like the galaxy', '星汉灿烂', '月升沧海', 'show', 'drama', 'leo wu', 'zhao lusi'],
    description: 'Official drama page for Love Like the Galaxy.',
    recentNote: 'High-resolution historical stills and character posters.',
  },
  {
    name: 'The Prisoner of Beauty Official',
    chineseName: '折腰官微',
    weiboUid: '7555310192',
    category: 'Official Shows',
    keywords: ['the prisoner of beauty', '折腰', 'show', 'drama', 'liu yuning'],
    description: 'Official Weibo page for The Prisoner of Beauty.',
    recentNote: 'Publishes promotional posters, stills, and event galleries.',
  },
  {
    name: 'Joy of Life Official',
    chineseName: '庆余年官微',
    weiboUid: '6356014463',
    category: 'Official Shows',
    keywords: ['joy of life', '庆余年', 'show', 'drama'],
    description: 'Official Weibo page for the acclaimed drama franchise Joy of Life.',
    recentNote: 'Shares ensemble posters, character stills, and season updates.',
  },
  {
    name: 'Fangs of Fortune Official',
    chineseName: '大梦归离',
    weiboUid: '7894795116',
    category: 'Official Shows',
    keywords: ['fangs of fortune', '大梦归离', 'show', 'drama', 'hou minghao', 'chen duling'],
    description: 'Official drama account for Fangs of Fortune.',
    recentNote: 'Atmospheric stills, posters, and behind-the-scenes cast sets.',
  },
  {
    name: 'Legend of Zang Hai Official',
    chineseName: '藏海传官微',
    weiboUid: '6400913994',
    category: 'Official Shows',
    keywords: ['legend of zang hai', 'the legend of zang hai', '藏海传', 'show', 'drama', 'xiao zhan'],
    description: 'Official Weibo page for The Legend of Zang Hai.',
    recentNote: 'Shares cinematic posters, character frames, and event updates.',
  },
];

let cachedVisitorCookie: { cookie: string; expiresAt: number } | null = null;
let inFlightVisitorCookie: Promise<string | null> | null = null;
const ACTIVITY_CACHE_TTL_MS = 30 * 60 * 1000;
const latestActivityCache = new Map<
  string,
  { lastPostedAt: string; lastPostedSortKey: string; expiresAt: number }
>();

async function fetchLatestActivityForUid(
  uid: string,
  cookie: string
): Promise<{ lastPostedAt: string; lastPostedSortKey: string }> {
  if (!NUMERIC_UID_REGEX.test(uid)) {
    return { lastPostedAt: '', lastPostedSortKey: '' };
  }
  const cached = latestActivityCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      lastPostedAt: cached.lastPostedAt,
      lastPostedSortKey: cached.lastPostedSortKey,
    };
  }

  try {
    const res = await fetchWithTimeout(
      `https://weibo.com/ajax/profile/getImageWall?uid=${encodeURIComponent(uid)}&sinceid=0&has_album=true`,
      {
        headers: {
          'User-Agent': DESKTOP_UA,
          Referer: `https://weibo.com/u/${uid}`,
          Accept: 'application/json, text/plain, */*',
          Cookie: cookie,
        },
      },
      3500
    );
    if (!res.ok) {
      return { lastPostedAt: '', lastPostedSortKey: '' };
    }
    const json = (await res.json().catch(() => null)) as {
      ok?: number;
      data?: {
        list?: Array<{ mid?: string; timeline_year?: string; timeline_month?: string }>;
      };
    } | null;
    const top = Array.isArray(json?.data?.list) ? json.data.list[0] : null;
    const year = top?.timeline_year ? String(top.timeline_year) : '';
    const month = top?.timeline_month ? String(top.timeline_month) : '';
    const mid = top?.mid ? String(top.mid).replace(/\D/g, '') : '';

    const lastPostedAt =
      year && month ? formatWeiboDate(undefined, year, month) : year || '';
    const lastPostedSortKey =
      mid ||
      (year && month
        ? `${year.padStart(4, '0')}${month.padStart(2, '0')}0000000000`
        : year
        ? `${year.padStart(4, '0')}000000000000`
        : '');

    if (latestActivityCache.size >= 500) {
      const firstKey = latestActivityCache.keys().next().value;
      if (firstKey) latestActivityCache.delete(firstKey);
    }
    latestActivityCache.set(uid, {
      lastPostedAt,
      lastPostedSortKey,
      expiresAt: Date.now() + ACTIVITY_CACHE_TTL_MS,
    });
    return { lastPostedAt, lastPostedSortKey };
  } catch {
    return { lastPostedAt: '', lastPostedSortKey: '' };
  }
}

function compareSortKeysDesc(a?: string, b?: string): number {
  const ka = (a || '').replace(/\D/g, '');
  const kb = (b || '').replace(/\D/g, '');
  if (!ka && !kb) return 0;
  if (!ka) return 1;
  if (!kb) return -1;
  try {
    const ba = BigInt(ka);
    const bb = BigInt(kb);
    if (ba === bb) return 0;
    return bb > ba ? 1 : -1;
  } catch {
    return kb.localeCompare(ka);
  }
}

function isSafeExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

function isSafeWeiboUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHostname(parsed.hostname)) return false;
    return ALLOWED_WEIBO_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isSafeSinaImgUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return null;
    if (isPrivateOrLocalHostname(parsed.hostname)) return null;
    if (!SINAIMG_HOST_REGEX.test(parsed.hostname)) return null;
    parsed.protocol = 'https:';
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeFilename(input: string): string {
  const cleaned = input
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  if (!cleaned) return 'weibo_photo.jpg';
  if (!/\.(jpg|jpeg|png|webp|gif)$/i.test(cleaned)) {
    return `${cleaned}.jpg`;
  }
  return cleaned;
}

function sanitizeId(input: string, fallback: string): string {
  const cleaned = input.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
  return cleaned && SAFE_ID_REGEX.test(cleaned) ? cleaned : fallback;
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function formatWeiboDate(raw: string | undefined, fallbackYear?: string, fallbackMonth?: string): string {
  if (raw) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
    return raw.slice(0, 80);
  }
  if (fallbackYear && fallbackMonth) {
    const monthIdx = Number(fallbackMonth) - 1;
    const d = new Date(Number(fallbackYear), monthIdx, 1);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    }
    return `${fallbackYear}-${fallbackMonth}`;
  }
  return 'Recent';
}

function formatFollowers(val: unknown): string {
  if (typeof val === 'string' && val.trim()) return val.trim().slice(0, 40);
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
    if (val >= 1000) return `${(val / 1000).toFixed(1)}K`;
    return String(val);
  }
  return '';
}

function parseWeiboInput(rawInput: string): {
  uid?: string;
  screenName?: string;
  query: string;
  originalUrl?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return { query: '' };

  if (NUMERIC_UID_REGEX.test(trimmed)) {
    return {
      uid: trimmed,
      query: trimmed,
      originalUrl: `https://weibo.com/u/${trimmed}`,
    };
  }

  let candidateUrl = trimmed;
  if (/^(?:www\.)?(?:m\.)?weibo\.(?:com|cn)\//i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  if (isSafeWeiboUrl(candidateUrl)) {
    const parsed = new URL(candidateUrl);
    const segments = parsed.pathname.split('/').filter(Boolean);

    if ((segments[0] === 'u' || segments[0] === 'profile') && segments[1] && NUMERIC_UID_REGEX.test(segments[1])) {
      return {
        uid: segments[1],
        query: segments[1],
        originalUrl: `https://weibo.com/u/${segments[1]}`,
      };
    }

    if (segments[0] === 'p' && segments[1]) {
      const uidMatch = segments[1].match(/^100[0-9]{3}([0-9]{5,20})$/);
      if (uidMatch) {
        return {
          uid: uidMatch[1],
          query: uidMatch[1],
          originalUrl: `https://weibo.com/u/${uidMatch[1]}`,
        };
      }
    }

    if (segments[0] && NUMERIC_UID_REGEX.test(segments[0])) {
      return {
        uid: segments[0],
        query: segments[0],
        originalUrl: `https://weibo.com/u/${segments[0]}`,
      };
    }

    if (segments[0] === 'n' && segments[1]) {
      return {
        screenName: decodeURIComponent(segments[1]),
        query: decodeURIComponent(segments[1]),
        originalUrl: candidateUrl,
      };
    }

    if (segments[0] && !['home', 'login', 'signup', 'feed', 'hot'].includes(segments[0].toLowerCase())) {
      return {
        screenName: decodeURIComponent(segments[0]),
        query: decodeURIComponent(segments[0]),
        originalUrl: candidateUrl,
      };
    }
  }

  return { query: trimmed };
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getWeiboVisitorCookie(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedVisitorCookie && cachedVisitorCookie.expiresAt > Date.now()) {
    return cachedVisitorCookie.cookie;
  }
  if (!forceRefresh && inFlightVisitorCookie) {
    return inFlightVisitorCookie;
  }

  const requestPromise = (async () => {
    try {
      const gvRes = await fetchWithTimeout(
        'https://passport.weibo.com/visitor/genvisitor',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': DESKTOP_UA,
            Referer: 'https://passport.weibo.com/visitor/visitor',
          },
          body: 'cb=gen_callback&fp=%7B%22os%22%3A%221%22%2C%22browser%22%3A%22Chrome126%2C0%2C0%2C0%22%2C%22fonts%22%3A%22undefined%22%2C%22screenInfo%22%3A%221920*1080*24%22%2C%22plugins%22%3A%22%22%7D',
        },
        WEIBO_FETCH_TIMEOUT_MS
      );
      const gvText = await gvRes.text();
      const tidMatch = gvText.match(/"tid":"([^"]+)"/);
      if (!tidMatch?.[1]) return null;

      const incUrl = `https://passport.weibo.com/visitor/visitor?a=incarnate&t=${encodeURIComponent(tidMatch[1])}&w=2&c=095&gc=&cb=cross_domain&from=weibo&_rand=${Math.random()}`;
      const incRes = await fetchWithTimeout(
        incUrl,
        {
          headers: {
            'User-Agent': DESKTOP_UA,
            Referer: 'https://passport.weibo.com/visitor/visitor',
          },
        },
        WEIBO_FETCH_TIMEOUT_MS
      );
      const incText = await incRes.text();
      const subMatch = incText.match(/"sub":"([^"]+)"/);
      const subpMatch = incText.match(/"subp":"([^"]+)"/);
      if (!subMatch?.[1] || !subpMatch?.[1]) return null;

      const cookie = `SUB=${subMatch[1]}; SUBP=${subpMatch[1]}`;
      cachedVisitorCookie = {
        cookie,
        expiresAt: Date.now() + VISITOR_COOKIE_TTL_MS,
      };
      return cookie;
    } catch {
      return null;
    }
  })().finally(() => {
    inFlightVisitorCookie = null;
  });

  inFlightVisitorCookie = requestPromise;
  return requestPromise;
}

interface ParsedWeiboPhoto {
  id: string;
  thumbUrl: string;
  largeUrl: string;
  width?: number;
  height?: number;
}

interface ParsedWeiboPost {
  postId: string;
  actorName: string;
  weiboUid: string;
  postUrl: string;
  text: string;
  postedAt: string;
  sourceMode: 'direct' | 'web_index';
  isNew: boolean;
  photos: ParsedWeiboPhoto[];
  photoCount: number;
  citationTitle: string;
}

interface DirectCheckResult {
  profile: {
    weiboUid: string;
    name: string;
    chineseName: string;
    profileUrl: string;
    avatarUrl: string;
    verifiedReason: string;
    followersText: string;
  };
  posts: ParsedWeiboPost[];
}

const GENERIC_TAGS = new Set([
  'c-drama',
  'cdrama',
  'film',
  'music',
  'stage',
  'fashion',
  'editorial',
  'studio',
  'studios',
  'wuxia',
  'official',
  'actor',
  'actors',
  'actress',
  'weibo',
  'account',
  'accounts',
  'page',
  'pages',
  'hd',
  'photo',
  'photos',
]);

const HAS_CJK_REGEX = /[\u3400-\u9fff]/;
const chineseNameCache = new Map<string, string>();
const englishNameCache = new Map<string, string>();

const WEIBO_PREFIX_MAP: Array<[RegExp, string]> = [
  [/^电视剧/, 'Drama'],
  [/^网络剧/, 'Drama'],
  [/^网剧/, 'Drama'],
  [/^电影/, 'Movie'],
  [/^动画/, 'Donghua'],
  [/^动漫/, 'Anime'],
  [/^综艺/, 'Variety'],
  [/^演员/, 'Actor'],
];

const WEIBO_SUFFIX_MAP: Array<[RegExp, string]> = [
  [/官方工作室$/i, 'Studio'],
  [/工作室官微$/i, 'Studio'],
  [/工作室官方$/i, 'Studio'],
  [/工作室$/i, 'Studio'],
  [/粉丝后援会$/i, 'Fan Club'],
  [/官方后援会$/i, 'Fan Club'],
  [/后援会$/i, 'Fan Club'],
  [/全球粉丝团$/i, 'Fan Club'],
  [/粉丝团$/i, 'Fan Club'],
  [/资讯站$/i, 'Updates'],
  [/官方资讯$/i, 'Updates'],
  [/官方微博$/i, 'Official'],
  [/官博$/i, 'Official'],
  [/官微$/i, 'Official'],
  [/官方$/i, 'Official'],
  [/宣传$/i, 'PR'],
  [/剧组$/i, 'Drama Crew'],
  [/影业$/i, 'Pictures'],
  [/影视$/i, 'Film & TV'],
  [/传媒$/i, 'Media'],
  [/娱乐$/i, 'Entertainment'],
  [/文化$/i, 'Culture'],
  [/超话$/i, 'Topic'],
  [/杂志$/i, 'Magazine'],
];

function setCachedName(cache: Map<string, string>, key: string, value: string, maxSize = 300): void {
  if (!key || !value) return;
  if (cache.size >= maxSize) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  cache.set(key, value);
}

function stripWeiboSuffixes(raw: string): { core: string; suffixes: string[] } {
  let core = raw.trim();
  const suffixes: string[] = [];
  for (const [regex, en] of WEIBO_PREFIX_MAP) {
    if (regex.test(core)) {
      core = core.replace(regex, '').replace(/^[\s·_\-]+/g, '').trim();
      if (!suffixes.includes(en)) {
        suffixes.push(en);
      }
      break;
    }
  }
  let matched = true;
  while (matched && core.length > 0) {
    matched = false;
    for (const [regex, en] of WEIBO_SUFFIX_MAP) {
      if (regex.test(core)) {
        core = core.replace(regex, '').replace(/[\s·_\-]+$/g, '').trim();
        if (!suffixes.includes(en)) {
          suffixes.unshift(en);
        }
        matched = true;
        break;
      }
    }
  }
  return { core, suffixes };
}

function cleanEnglishWikiTitle(raw: string): string {
  return raw
    .replace(/\s*\([^)]*(?:actor|actress|singer|musician|director|film|tv|television|series|drama|artist|model|entertainer|disambiguation)[^)]*\)\s*$/i, '')
    .trim();
}

function appendEnglishSuffixes(baseName: string, suffixes: string[]): string {
  const result = baseName.trim();
  if (!result) return '';
  const parts = [result];
  const lowerBase = result.toLowerCase();
  for (const suffix of suffixes) {
    if (!lowerBase.includes(suffix.toLowerCase())) {
      parts.push(suffix);
    }
  }
  return parts.join(' ').trim();
}

interface SearchIntent {
  raw: string;
  coreName: string;
  normalizedCore: string;
  wantsStudio: boolean;
  wantsShow: boolean;
  isGeneric: boolean;
}

function normalizeIdentityText(input: string): string {
  return input
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/^(电视剧|网络剧|网剧|电影)/g, '')
    .replace(/工作室官微|官方工作室|工作室|官微|官博|官方微博|官方/g, '')
    .replace(/\b(official|studio|studios|workshop|agency|weibo|account|accounts|page|pages|photos?|hd|show|shows|drama|dramas|series|tv)\b/gi, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSearchIntent(rawQuery: string): SearchIntent {
  const raw = rawQuery.trim();
  const lower = raw.toLowerCase();
  const wantsStudio = /\b(studio|studios|workshop|agency)\b|工作室/i.test(raw);
  const wantsShow =
    /\b(show|shows|drama|dramas|series|cdrama|c-drama|tv|episode|cast)\b|电视剧|网剧|官微|官博/i.test(
      raw
    );
  const coreName = raw
    .replace(/['’]s\b/g, '')
    .replace(/^(电视剧|网络剧|网剧|电影)/g, '')
    .replace(/工作室官微|官方工作室|工作室|官微|官博|官方微博|官方/g, '')
    .replace(/\b(official|studio|studios|workshop|agency|weibo|account|accounts|page|pages|photos?|high\s+resolution|active\s+on|popular|top|chinese|drama|dramas|show|shows|tv|series|magazine|photoshoot|fashion\s+week|editorial|stars?)\b/gi, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const normalizedCore = coreName.toLowerCase();

  const isGeneric =
    !raw ||
    !normalizedCore ||
    lower.includes('popular chinese') ||
    lower.includes('active on weibo') ||
    lower.includes('top chinese') ||
    lower.includes('official actor studio') ||
    lower.includes('official chinese drama') ||
    lower.includes('fashion magazine photoshoot') ||
    lower.includes('high resolution photos');

  return {
    raw,
    coreName,
    normalizedCore,
    wantsStudio,
    wantsShow,
    isGeneric,
  };
}

function extractSimplifiedTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*[（(][^）)]*[）)]\s*$/g, '')
    .replace(/\s+/g, '')
    .trim();
}

function scoreWikipediaResult(
  item: { title?: string; snippet?: string },
  query: string,
  wantsShow: boolean
): number {
  const title = (item.title || '').toLowerCase();
  const snippet = (item.snippet || '').toLowerCase().replace(/<[^>]+>/g, ' ');
  const q = query.toLowerCase().trim();
  let score = 0;

  if (title === q) score += 30;
  else if (title.startsWith(`${q} (`)) score += 28;
  else if (title.includes(q)) score += 15;

  if (/chinese/.test(snippet) || /chinese/.test(title)) score += 22;
  if (/television series|tv series|web series|drama|xianxia|wuxia/.test(snippet) || /tv series|drama/.test(title)) {
    score += wantsShow ? 35 : 18;
  }
  if (/actor|actress|singer|entertainer|film/.test(snippet)) {
    score += wantsShow ? 5 : 22;
  }
  if (/disambiguation/.test(title) || /may refer to/.test(snippet)) {
    score -= 40;
  }
  return score;
}

async function resolveChineseNameViaWikipedia(
  englishName: string,
  wantsShow = false
): Promise<string> {
  const key = `${wantsShow ? 'show:' : ''}${englishName.toLowerCase().trim()}`;
  if (!englishName.trim() || HAS_CJK_REGEX.test(englishName) || englishName.trim().length < 2) {
    return '';
  }
  if (chineseNameCache.has(key)) {
    return chineseNameCache.get(key) || '';
  }

  try {
    const searchRes = await fetchWithTimeout(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        englishName.trim()
      )}&format=json&srlimit=6`,
      { headers: { 'User-Agent': 'CDramaMediaLens/1.0' } },
      4500
    );
    if (!searchRes.ok) return '';
    const searchJson = (await searchRes.json().catch(() => null)) as {
      query?: { search?: Array<{ title?: string; snippet?: string }> };
    } | null;
    const candidates = searchJson?.query?.search || [];
    if (candidates.length === 0) return '';

    const ranked = candidates
      .map((item) => ({
        item,
        score: scoreWikipediaResult(item, englishName, wantsShow),
      }))
      .sort((a, b) => b.score - a.score);

    const bestTitle = ranked[0]?.item?.title;
    if (!bestTitle) return '';

    const llRes = await fetchWithTimeout(
      `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
        bestTitle
      )}&prop=langlinks&lllang=zh&format=json`,
      { headers: { 'User-Agent': 'CDramaMediaLens/1.0' } },
      4500
    );
    if (!llRes.ok) return '';
    const llJson = (await llRes.json().catch(() => null)) as {
      query?: {
        pages?: Record<string, { langlinks?: Array<{ '*': string }> }>;
      };
    } | null;
    const pages = llJson?.query?.pages ? Object.values(llJson.query.pages) : [];
    const zhTitleRaw = pages[0]?.langlinks?.[0]?.['*'] || '';
    if (!zhTitleRaw) return '';

    // Convert Traditional Chinese Wikipedia titles to Simplified Chinese (used by Weibo)
    let simplified = extractSimplifiedTitle(zhTitleRaw);
    try {
      const zhConvRes = await fetchWithTimeout(
        `https://zh.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
          zhTitleRaw
        )}&variant=zh-hans&format=json`,
        { headers: { 'User-Agent': 'CDramaMediaLens/1.0' } },
        3500
      );
      if (zhConvRes.ok) {
        const zhConvJson = (await zhConvRes.json().catch(() => null)) as {
          query?: {
            converted?: Array<{ to?: string }>;
            pages?: Record<string, { title?: string }>;
          };
        } | null;
        const conv = zhConvJson?.query?.converted?.[0]?.to;
        const pageTitle = zhConvJson?.query?.pages
          ? Object.values(zhConvJson.query.pages)[0]?.title
          : '';
        if (conv && HAS_CJK_REGEX.test(conv)) {
          simplified = extractSimplifiedTitle(conv);
        } else if (pageTitle && HAS_CJK_REGEX.test(pageTitle)) {
          simplified = extractSimplifiedTitle(pageTitle);
        }
      }
    } catch {
      // Keep original zh title if conversion lookup times out
    }

    setCachedName(chineseNameCache, key, simplified, 200);
    // Warm reverse cache so live Weibo search results instantly display the English name
    const cleanEn = cleanEnglishWikiTitle(bestTitle);
    if (cleanEn && !HAS_CJK_REGEX.test(cleanEn)) {
      setCachedName(englishNameCache, simplified, cleanEn);
    }
    return simplified;
  } catch {
    return '';
  }
}

async function resolveEnglishNameViaWikipedia(chineseCore: string): Promise<string> {
  const key = chineseCore.trim();
  if (!key || !HAS_CJK_REGEX.test(key)) return '';
  if (englishNameCache.has(key)) {
    return englishNameCache.get(key) || '';
  }

  try {
    const llRes = await fetchWithTimeout(
      `https://zh.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
        key
      )}&redirects=1&prop=langlinks&lllang=en&format=json`,
      { headers: { 'User-Agent': 'CDramaMediaLens/1.0' } },
      3500
    );
    if (!llRes.ok) return '';
    const llJson = (await llRes.json().catch(() => null)) as {
      query?: {
        pages?: Record<string, { title?: string; langlinks?: Array<{ '*': string }> }>;
      };
    } | null;
    const pages = llJson?.query?.pages ? Object.values(llJson.query.pages) : [];
    const enRaw = pages[0]?.langlinks?.[0]?.['*'] || '';
    if (enRaw) {
      const cleaned = cleanEnglishWikiTitle(enRaw);
      if (cleaned && !HAS_CJK_REGEX.test(cleaned)) {
        setCachedName(englishNameCache, key, cleaned);
        return cleaned;
      }
    }
    return '';
  } catch {
    return '';
  }
}

async function resolveEnglishName(rawName: string, weiboUid?: string): Promise<string> {
  const trimmed = rawName.trim();
  if (!trimmed) return '';

  if (weiboUid) {
    const byUid = VERIFIED_ACTORS.find((a) => a.weiboUid === weiboUid);
    if (byUid) return byUid.name;
  }
  const byExactZh = VERIFIED_ACTORS.find((a) => a.chineseName === trimmed);
  if (byExactZh) return byExactZh.name;

  if (!HAS_CJK_REGEX.test(trimmed)) return trimmed;

  const cachedFull = englishNameCache.get(trimmed);
  if (cachedFull && !HAS_CJK_REGEX.test(cachedFull)) return cachedFull;

  const { core, suffixes } = stripWeiboSuffixes(trimmed);

  // Check if a known curated actor's Chinese name matches cleanly (handles agency prefixes like 嘉行迪丽热巴工作室)
  if (core) {
    const coreMatch = VERIFIED_ACTORS.find((a) => {
      const aZh = normalizeIdentityText(a.chineseName);
      return aZh.length >= 2 && (core === aZh || (core.length <= aZh.length + 3 && core.includes(aZh)));
    });
    if (coreMatch) {
      const baseEn = normalizeIdentityText(coreMatch.name)
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
      const combined = appendEnglishSuffixes(
        coreMatch.category === 'Official Studios' ? baseEn : coreMatch.name,
        suffixes
      );
      if (combined) {
        setCachedName(englishNameCache, trimmed, combined);
        return combined;
      }
    }
  }

  // Extract the main CJK name run (handles handles like 王鹤棣_Dylan or 檀健次JC-T)
  const cjkRuns = core.match(/[\u3400-\u9fff]{2,}/g) || [];
  const primaryZh = cjkRuns[0] || core;
  const cachedCore = englishNameCache.get(primaryZh);
  if (cachedCore && !HAS_CJK_REGEX.test(cachedCore)) {
    const combined = appendEnglishSuffixes(cachedCore, suffixes);
    setCachedName(englishNameCache, trimmed, combined);
    return combined;
  }

  if (primaryZh && HAS_CJK_REGEX.test(primaryZh)) {
    const wikiEn = await resolveEnglishNameViaWikipedia(primaryZh);
    if (wikiEn) {
      const combined = appendEnglishSuffixes(wikiEn, suffixes);
      setCachedName(englishNameCache, trimmed, combined);
      return combined;
    }
  }

  // Even without a Wikipedia match, translate a known suffix (e.g., "...工作室" -> "... Studio")
  if (suffixes.length > 0 && primaryZh !== trimmed) {
    return `${core} ${suffixes.join(' ')}`.trim();
  }

  return trimmed;
}

async function translateAccountNameWithFallback(rawName: string, weiboUid?: string): Promise<string> {
  const trimmed = rawName.trim();
  if (!trimmed) return '';

  const wikiOrCurated = await resolveEnglishName(trimmed, weiboUid);
  if (wikiOrCurated && !HAS_CJK_REGEX.test(wikiOrCurated)) {
    return wikiOrCurated;
  }

  if (!process.env.GEMINI_API_KEY) {
    return wikiOrCurated;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Translate or romanize this Chinese Weibo account name into a concise, natural English display label for an English-speaking C-drama fan (for example: "罗云熙工作室" -> "Luo Yunxi Studio", "田曦薇" -> "Tian Xiwei", "长月烬明官微" -> "Till the End of the Moon Official").
Account name: "${trimmed}"
Return ONLY the English label, no quotes or explanation.`,
      store: false,
    });
    const out = String(interaction.output_text || '')
      .replace(/^["'“”]+|["'“”]+$/g, '')
      .split(/\r?\n/)[0]
      .trim()
      .slice(0, 100);
    if (out && !HAS_CJK_REGEX.test(out)) {
      setCachedName(englishNameCache, trimmed, out);
      return out;
    }
  } catch {
    // Fall back gracefully if Gemini quota is hit
  }

  return wikiOrCurated;
}

interface LiveWeiboUserHit {
  uid: string;
  nick: string;
  note: string;
  verifiedType: 'blue' | 'yellow' | 'none';
  followersText: string;
}

function formatChineseFollowers(raw: string): string {
  const cleaned = raw.replace(/\s+/g, '').replace(/^粉丝[:：]?/, '');
  const wanMatch = cleaned.match(/^([\d.]+)万$/);
  if (wanMatch) {
    const count = Number(wanMatch[1]) * 10000;
    return formatFollowers(count);
  }
  const yiMatch = cleaned.match(/^([\d.]+)亿$/);
  if (yiMatch) {
    return `${(Number(yiMatch[1]) * 100).toFixed(1)}M`;
  }
  return cleaned.slice(0, 24);
}

function parseWeiboUserSearchHtml(html: string): LiveWeiboUserHit[] {
  const blocks = html.split(/class="card card-user-b/).slice(1);
  const hits: LiveWeiboUserHit[] = [];
  const seen = new Set<string>();

  for (const block of blocks) {
    const uid = block.match(/weibo\.com\/u\/(\d{5,20})/)?.[1] || '';
    const nickRaw = block.match(/class="name"[^>]*>([^<]+)</)?.[1] || '';
    const nick = stripHtml(nickRaw).slice(0, 120);
    if (!uid || !nick || seen.has(uid)) continue;
    seen.add(uid);

    const verifiedType: 'blue' | 'yellow' | 'none' = block.includes('woo-icon--vblue')
      ? 'blue'
      : block.includes('woo-icon--vyellow') || block.includes('woo-icon--vgold')
      ? 'yellow'
      : 'none';

    const infoIdx = block.indexOf('<div class="info"');
    const infoChunk = infoIdx >= 0 ? block.slice(infoIdx, infoIdx + 1200) : block;
    const pMatches = Array.from(infoChunk.matchAll(/<p>([\s\S]*?)<\/p>/gi)).map((m) =>
      stripHtml(m[1])
    );
    const bio = pMatches.find((t) => t && !t.startsWith('粉丝')) || '';
    const followersRaw = infoChunk.match(/粉丝[:：]\s*([^<\s]+)/)?.[1] || '';

    hits.push({
      uid,
      nick,
      note: bio.slice(0, 200),
      verifiedType,
      followersText: followersRaw ? formatChineseFollowers(followersRaw) : '',
    });
  }

  return hits;
}

async function searchWeiboUsersDirectory(
  query: string,
  options: { page?: number; orgOnly?: boolean } = {}
): Promise<LiveWeiboUserHit[]> {
  if (!query.trim()) return [];
  const page = Math.max(1, Math.min(10, options.page || 1));
  const orgParam = options.orgOnly ? '&auth=org_vip' : '';

  const runFetch = async (cookie: string): Promise<LiveWeiboUserHit[] | null> => {
    const res = await fetchWithTimeout(
      `https://s.weibo.com/user?q=${encodeURIComponent(query.trim())}${orgParam}&page=${page}`,
      {
        headers: {
          'User-Agent': DESKTOP_UA,
          Referer: 'https://s.weibo.com/',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          Cookie: cookie,
        },
      },
      WEIBO_FETCH_TIMEOUT_MS
    );
    if (!res.ok) return null;
    const html = await res.text();
    if (!html.includes('card-user-b') && !html.includes('微博搜索')) {
      return null;
    }
    return parseWeiboUserSearchHtml(html);
  };

  let cookie = await getWeiboVisitorCookie(false);
  if (!cookie) return [];
  let results = await runFetch(cookie);
  if (results === null) {
    cookie = await getWeiboVisitorCookie(true);
    if (cookie) results = await runFetch(cookie);
  }
  return results || [];
}

async function searchWeiboUsersLive(query: string): Promise<LiveWeiboUserHit[]> {
  if (!query.trim()) return [];
  const runSearch = async (cookie: string) => {
    const res = await fetchWithTimeout(
      `https://weibo.com/ajax/side/search?q=${encodeURIComponent(query.trim())}`,
      {
        headers: {
          'User-Agent': DESKTOP_UA,
          Referer: 'https://weibo.com/',
          Accept: 'application/json, text/plain, */*',
          Cookie: cookie,
        },
      },
      WEIBO_FETCH_TIMEOUT_MS
    );
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      ok?: number;
      data?: {
        user?: Array<{ uid?: number | string; nick?: string; note?: string }>;
      };
    } | null;
    if (!json || json.ok !== 1) return null;
    const users = Array.isArray(json.data?.user) ? json.data.user : [];
    return users
      .filter((u) => u && NUMERIC_UID_REGEX.test(String(u.uid || '')) && u.nick)
      .slice(0, 8)
      .map((u) => ({
        uid: String(u.uid),
        nick: String(u.nick).slice(0, 120),
        note: String(u.note || '').slice(0, 200),
        verifiedType: 'none' as const,
        followersText: '',
      }));
  };

  let cookie = await getWeiboVisitorCookie(false);
  if (!cookie) return [];
  let results = await runSearch(cookie);
  if (results === null) {
    cookie = await getWeiboVisitorCookie(true);
    if (cookie) results = await runSearch(cookie);
  }
  return results || [];
}

function isOfficialShowNick(nick: string): boolean {
  return /官微|官博|官方微博|官方$|电视剧|网络剧|网剧|剧组/.test(nick);
}

function isStudioNick(nick: string): boolean {
  return /工作室|official/i.test(nick);
}

const FAN_NOISE_NICK_RE =
  /后援会|后援|粉丝团|粉丝站|粉丝|应援|反黑|打投|控评|数据站|个站|分站|前线|饭拍|站姐|搬运|图库|美图|壁纸|头像|剪辑|语录|小号|同款|周边|资讯站|资讯|安利|追星|饭圈|超话|微吧|补档|补给|资源|小窝|后花园|迷妹|影迷|剧迷|CP|cpf|饭制|打卡|科普|合集|日历|未来可期|站$|bot|fanclub|fansite|fanpage|fan\s|support|archive|updates|daily|pics|backup/i;

const FAN_NOISE_NOTE_RE =
  /后援会|官方粉丝|粉丝团|粉丝站|应援站|反黑站|数据站|控评|打投|饭拍|非官方|非本人|个站|站姐|搬运|不代表本人|fan\s*page|fan\s*account|unofficial|updates\s*account/i;

function isLikelyFanOrNoiseAccount(hit: LiveWeiboUserHit, intent: SearchIntent): boolean {
  if (/fan|后援|粉丝|超话/i.test(intent.raw)) return false;
  if (hit.verifiedType === 'blue' && /工作室|官微|官博|官方微博/.test(hit.nick) && !/后援|粉丝|应援/.test(hit.nick)) {
    return false;
  }
  if (FAN_NOISE_NICK_RE.test(hit.nick)) return true;
  if (hit.verifiedType !== 'blue' && FAN_NOISE_NOTE_RE.test(hit.note || '')) return true;
  return false;
}

function parseFollowersToNumber(text?: string): number {
  if (!text) return 0;
  const cleaned = text.trim().toUpperCase();
  const num = parseFloat(cleaned.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (cleaned.endsWith('B') || cleaned.includes('亿')) return num * 1e9;
  if (cleaned.endsWith('M')) return num * 1e6;
  if (cleaned.endsWith('K')) return num * 1e3;
  if (cleaned.includes('万')) return num * 1e4;
  return num;
}

function rankLiveUserHit(hit: LiveWeiboUserHit, intent: SearchIntent, resolvedZh = ''): number {
  let score = 0;
  if (hit.verifiedType === 'blue') score += 55;
  else if (hit.verifiedType === 'yellow') score += 28;
  else score -= 45;

  if (isLikelyFanOrNoiseAccount(hit, intent)) {
    score -= 140;
  }

  const nickClean = hit.nick.replace(/[\s·\-_]+/g, '').toLowerCase();
  const targetZh = (resolvedZh || (HAS_CJK_REGEX.test(intent.coreName) ? intent.coreName : '')).replace(/\s+/g, '');
  const targetEn = intent.normalizedCore.replace(/\s+/g, '');

  if (targetZh) {
    if (hit.nick === targetZh) score += 180;
    else if (
      hit.nick === `${targetZh}工作室` ||
      hit.nick === `${targetZh}官方工作室` ||
      hit.nick === `${targetZh}官微` ||
      hit.nick === `${targetZh}官博` ||
      hit.nick === `电视剧${targetZh}` ||
      hit.nick === `电影${targetZh}`
    ) {
      score += 170;
    } else if (hit.nick.includes(targetZh)) {
      score += hit.nick.length <= targetZh.length + 6 ? 80 : 35;
    } else {
      score -= 55;
    }
  } else if (targetEn && targetEn.length >= 2) {
    if (nickClean === targetEn) score += 160;
    else if (nickClean.includes(targetEn)) score += 60;
  }

  if (intent.wantsShow) {
    if (isOfficialShowNick(hit.nick)) score += 65;
    if (hit.verifiedType === 'blue' && isOfficialShowNick(hit.nick)) score += 35;
    if (/漫画|小说|动漫|游戏|粉丝|后援会/.test(hit.nick)) score -= 45;
  } else if (intent.wantsStudio) {
    if (isStudioNick(hit.nick)) score += 65;
  } else {
    if (hit.verifiedType === 'blue' && isOfficialShowNick(hit.nick)) score += 20;
  }

  const followers = parseFollowersToNumber(hit.followersText);
  if (followers > 0) {
    score += Math.min(35, Math.log10(followers + 1) * 4.5);
  }

  return score;
}

async function smartSearchWeiboUsers(
  rawQuery: string,
  page = 1,
  category = 'All'
): Promise<LiveWeiboUserHit[]> {
  const baseIntent = parseSearchIntent(rawQuery);
  const intent: SearchIntent = {
    ...baseIntent,
    wantsShow: baseIntent.wantsShow || category.toLowerCase().includes('show'),
    wantsStudio: baseIntent.wantsStudio || category.toLowerCase().includes('studio'),
  };
  if (intent.isGeneric) return [];

  const candidateQueries: Array<{ q: string; orgOnly?: boolean }> = [];
  const pushUnique = (val: string, orgOnly = false) => {
    const cleaned = val.trim();
    if (!cleaned) return;
    if (!candidateQueries.some((c) => c.q === cleaned && Boolean(c.orgOnly) === orgOnly)) {
      candidateQueries.push({ q: cleaned, orgOnly });
    }
  };

  let resolvedZh = '';
  if (HAS_CJK_REGEX.test(intent.raw)) {
    const coreZh = intent.coreName || intent.raw;
    resolvedZh = coreZh;
    if (intent.wantsStudio) {
      pushUnique(`${coreZh}工作室`, true);
      pushUnique(`${coreZh}工作室`);
      pushUnique(coreZh);
    } else if (intent.wantsShow) {
      pushUnique(coreZh, true);
      pushUnique(coreZh);
    } else {
      pushUnique(intent.raw);
      pushUnique(coreZh);
    }
  } else {
    const zhName = await resolveChineseNameViaWikipedia(intent.coreName, intent.wantsShow);
    if (zhName) {
      resolvedZh = zhName;
      if (intent.wantsStudio) {
        pushUnique(`${zhName}工作室`, true);
        pushUnique(`${zhName}工作室`);
        pushUnique(zhName);
      } else if (intent.wantsShow) {
        pushUnique(zhName, true);
        pushUnique(zhName);
      } else {
        pushUnique(zhName);
      }
    }
    pushUnique(intent.coreName);
    if (!intent.wantsShow && !intent.wantsStudio) {
      pushUnique(intent.raw);
    }
  }

  const seen = new Set<string>();
  const collected: LiveWeiboUserHit[] = [];

  for (const candidate of candidateQueries.slice(0, 3)) {
    const hits = await searchWeiboUsersDirectory(candidate.q, {
      page,
      orgOnly: candidate.orgOnly,
    });
    for (const h of hits) {
      if (seen.has(h.uid)) continue;
      seen.add(h.uid);
      collected.push(h);
    }

    if (intent.wantsStudio && collected.some((u) => isStudioNick(u.nick) && u.verifiedType === 'blue')) {
      break;
    }
    if (intent.wantsShow && collected.some((u) => isOfficialShowNick(u.nick) && u.verifiedType === 'blue') && collected.length >= 6) {
      break;
    }
    if (!intent.wantsStudio && !intent.wantsShow && collected.length >= 10) {
      break;
    }
  }

  // Fallback to ajax/side/search if HTML directory yielded nothing
  if (collected.length === 0 && page === 1) {
    for (const candidate of candidateQueries.slice(0, 2)) {
      const hits = await searchWeiboUsersLive(candidate.q);
      for (const h of hits) {
        if (seen.has(h.uid)) continue;
        seen.add(h.uid);
        collected.push(h);
      }
      if (collected.length >= 6) break;
    }
  }

  // Filter out obvious fan/bot/noise accounts and prefer verified accounts for specific searches
  const withoutFans = collected.filter((h) => !isLikelyFanOrNoiseAccount(h, intent));
  const pool = withoutFans.length > 0 ? withoutFans : collected;
  const verifiedOnly = pool.filter((h) => h.verifiedType !== 'none');
  const filteredPool = verifiedOnly.length > 0 ? verifiedOnly : pool;

  filteredPool.sort((a, b) => rankLiveUserHit(b, intent, resolvedZh) - rankLiveUserHit(a, intent, resolvedZh));

  // If we have exact target-name matches, prioritize them instead of flooding with unrelated accounts
  if (resolvedZh) {
    const targetClean = resolvedZh.replace(/\s+/g, '');
    const exactOrRelated = filteredPool.filter(
      (h) => h.nick.includes(targetClean) || VERIFIED_ACTORS.some((a) => a.weiboUid === h.uid)
    );
    if (exactOrRelated.length > 0) {
      return exactOrRelated.slice(0, 12);
    }
  }

  return filteredPool.slice(0, 12);
}

const CATEGORY_LIVE_EXPLORE_QUERIES: Record<string, Array<{ q: string; orgOnly: boolean }>> = {
  'Official Shows': [
    { q: '电视剧官微', orgOnly: true },
    { q: '古装剧官微', orgOnly: true },
    { q: '电视剧', orgOnly: true },
    { q: '官微', orgOnly: true },
  ],
  'Official Studios': [
    { q: '演员工作室', orgOnly: true },
    { q: '工作室官微', orgOnly: true },
    { q: '工作室', orgOnly: true },
  ],
  'C-Drama Leads': [
    { q: '演员', orgOnly: false },
    { q: '青年演员', orgOnly: false },
    { q: '男演员', orgOnly: false },
    { q: '女演员', orgOnly: false },
  ],
  'Film Actors': [
    { q: '电影演员', orgOnly: false },
    { q: '演员', orgOnly: false },
  ],
  'Editorial & Fashion': [
    { q: '时尚杂志', orgOnly: true },
    { q: '时尚', orgOnly: false },
  ],
  'Music & Stage': [
    { q: '歌手', orgOnly: false },
    { q: '音乐人', orgOnly: false },
  ],
  All: [
    { q: '电视剧官微', orgOnly: true },
    { q: '演员', orgOnly: false },
    { q: '演员工作室', orgOnly: true },
  ],
};

function scoreCuratedActorMatch(actor: CuratedActor, intent: SearchIntent): number {
  const core = intent.normalizedCore;
  if (!core) return 0;

  const actorCoreName = normalizeIdentityText(actor.name);
  const actorCoreZh = normalizeIdentityText(actor.chineseName);
  const compactCore = core.replace(/\s+/g, '');
  const compactName = actorCoreName.replace(/\s+/g, '');
  const compactZh = actorCoreZh.replace(/\s+/g, '');
  const isStudioEntry =
    actor.category === 'Official Studios' ||
    actor.name.toLowerCase().includes('studio') ||
    actor.chineseName.includes('工作室');
  const isShowEntry = actor.category === 'Official Shows';

  let score = 0;

  if (
    compactName === compactCore ||
    compactZh === compactCore ||
    actor.name.toLowerCase() === intent.raw.toLowerCase() ||
    actor.chineseName.toLowerCase() === intent.raw.toLowerCase()
  ) {
    score = 100;
  } else if (
    (actorCoreName && (actorCoreName.includes(core) || (core.length >= 3 && core.includes(actorCoreName)))) ||
    (actorCoreZh && (actorCoreZh.includes(core) || (core.length >= 2 && core.includes(actorCoreZh))))
  ) {
    score = 80;
  } else {
    const specificKeywords = actor.keywords
      .map((k) => normalizeIdentityText(k))
      .filter((k) => k.length >= 2 && !GENERIC_TAGS.has(k));

    if (
      specificKeywords.some(
        (k) => k === core || k.replace(/\s+/g, '') === compactCore || k.includes(core) || (k.length >= 4 && core.includes(k))
      )
    ) {
      score = 65;
    }
  }

  if (score > 0 && intent.wantsStudio && isStudioEntry) {
    score += 20;
  }
  if (score > 0 && intent.wantsShow && isShowEntry) {
    score += 25;
  }

  return score;
}

function matchCuratedActors(query: string, category: string): CuratedActor[] {
  const intent = parseSearchIntent(query);
  const cat = category.trim().toLowerCase();

  if (intent.isGeneric) {
    let list = VERIFIED_ACTORS;
    if (cat && cat !== 'all') {
      const byCat = list.filter(
        (a) =>
          a.category.toLowerCase() === cat ||
          a.category.toLowerCase().includes(cat) ||
          a.keywords.some((k) => cat.includes(k) || k.includes(cat))
      );
      if (byCat.length > 0) list = byCat;
    }
    return list;
  }

  // Specific search: strictly match identity (never return unrelated studios/actors!)
  const scored = VERIFIED_ACTORS.map((actor) => ({
    actor,
    score: scoreCuratedActorMatch(actor, intent),
  }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.map((entry) => entry.actor);
}

async function fetchWeiboAjaxStatus(
  mid: string,
  cookie: string
): Promise<{ text: string; createdAt: string; mblogid: string } | null> {
  if (!NUMERIC_UID_REGEX.test(mid)) return null;
  try {
    const res = await fetchWithTimeout(
      `https://weibo.com/ajax/statuses/show?id=${encodeURIComponent(mid)}`,
      {
        headers: {
          'User-Agent': DESKTOP_UA,
          Referer: 'https://weibo.com/',
          Accept: 'application/json, text/plain, */*',
          Cookie: cookie,
        },
      },
      6000
    );
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      ok?: number;
      created_at?: string;
      mblogid?: string;
      text_raw?: string;
      text?: string;
    } | null;
    if (!json || json.ok !== 1) return null;
    return {
      text: stripHtml(String(json.text_raw || json.text || '')).slice(0, 950),
      createdAt: formatWeiboDate(json.created_at),
      mblogid: typeof json.mblogid === 'string' ? json.mblogid : '',
    };
  } catch {
    return null;
  }
}

async function tryDirectWeiboVisitorFetch(
  uid: string,
  knownPostIds: Set<string>,
  options: {
    retried?: boolean;
    detailSkipIds?: Set<string>;
    skipTranslate?: boolean;
  } = {}
): Promise<DirectCheckResult | null> {
  const { retried = false, detailSkipIds, skipTranslate = false } = options;
  if (!NUMERIC_UID_REGEX.test(uid)) return null;
  const cookie = await getWeiboVisitorCookie(retried);
  if (!cookie) return null;

  const baseHeaders: Record<string, string> = {
    'User-Agent': DESKTOP_UA,
    Referer: `https://weibo.com/u/${uid}`,
    Accept: 'application/json, text/plain, */*',
    Cookie: cookie,
  };

  try {
    const [profileRes, wallRes] = await Promise.all([
      fetchWithTimeout(
        `https://weibo.com/ajax/profile/info?uid=${encodeURIComponent(uid)}`,
        { headers: baseHeaders },
        WEIBO_FETCH_TIMEOUT_MS
      ),
      fetchWithTimeout(
        `https://weibo.com/ajax/profile/getImageWall?uid=${encodeURIComponent(uid)}&sinceid=0&has_album=true`,
        {
          headers: {
            ...baseHeaders,
            Referer: `https://weibo.com/u/${uid}?tabtype=album`,
          },
        },
        WEIBO_FETCH_TIMEOUT_MS
      ),
    ]);

    if ((profileRes.status === 403 || wallRes.status === 403) && !retried) {
      return tryDirectWeiboVisitorFetch(uid, knownPostIds, {
        retried: true,
        detailSkipIds,
        skipTranslate,
      });
    }

    const profileJson = (await profileRes.json().catch(() => null)) as {
      ok?: number;
      data?: {
        user?: {
          idstr?: string;
          screen_name?: string;
          avatar_hd?: string;
          profile_image_url?: string;
          verified_reason?: string;
          description?: string;
          followers_count_str?: string;
          followers_count?: number;
        };
      };
    } | null;

    if (!profileJson || profileJson.ok !== 1 || !profileJson.data?.user?.screen_name) {
      if (!retried) {
        return tryDirectWeiboVisitorFetch(uid, knownPostIds, {
          retried: true,
          detailSkipIds,
          skipTranslate,
        });
      }
      return null;
    }

    const user = profileJson.data.user;
    const screenName = String(user.screen_name).slice(0, 120);
    const rawAvatar = user.avatar_hd || user.profile_image_url || '';
    const safeAvatar = isSafeSinaImgUrl(rawAvatar)?.toString() || '';

    const wallJson = (await wallRes.json().catch(() => null)) as {
      ok?: number;
      data?: {
        list?: Array<{
          pid?: string;
          mid?: string;
          timeline_year?: string;
          timeline_month?: string;
          type?: string;
        }>;
      };
    } | null;

    const wallList = Array.isArray(wallJson?.data?.list) ? wallJson.data.list : [];
    const grouped = new Map<
      string,
      {
        mid: string;
        year?: string;
        month?: string;
        photos: ParsedWeiboPhoto[];
      }
    >();

    for (const item of wallList) {
      if (!item || !item.pid || !item.mid) continue;
      if (item.type && item.type !== 'pic' && item.type !== 'livephoto') continue;
      const pid = String(item.pid).replace(/[^a-zA-Z0-9_-]/g, '');
      const mid = sanitizeId(String(item.mid), '');
      if (!pid || !mid) continue;

      if (!grouped.has(mid)) {
        if (grouped.size >= 6) continue;
        grouped.set(mid, {
          mid,
          year: item.timeline_year,
          month: item.timeline_month,
          photos: [],
        });
      }
      const group = grouped.get(mid)!;
      if (group.photos.length >= 18) continue;

      const thumbUrl = `https://wx1.sinaimg.cn/mw690/${pid}.jpg`;
      const largeUrl = `https://wx1.sinaimg.cn/large/${pid}.jpg`;
      group.photos.push({
        id: sanitizeId(pid, `${mid}_${group.photos.length + 1}`),
        thumbUrl,
        largeUrl,
      });
    }

    const groups = Array.from(grouped.values());
    const enrichedDetails = await Promise.all(
      groups.slice(0, 5).map((g) => {
        if (detailSkipIds?.has(g.mid)) {
          return Promise.resolve(null);
        }
        return fetchWeiboAjaxStatus(g.mid, cookie);
      })
    );

    const posts: ParsedWeiboPost[] = groups.map((g, idx) => {
      const detail = enrichedDetails[idx] || null;
      const postUrl = detail?.mblogid
        ? `https://weibo.com/${encodeURIComponent(uid)}/${encodeURIComponent(detail.mblogid)}`
        : `https://weibo.com/u/${encodeURIComponent(uid)}?tabtype=album`;
      const isNew = knownPostIds.size > 0 ? !knownPostIds.has(g.mid) : true;
      return {
        postId: g.mid,
        actorName: screenName,
        weiboUid: uid,
        postUrl,
        text:
          detail?.text ||
          `Public Weibo photo set (${g.photos.length} photo${g.photos.length === 1 ? '' : 's'})`,
        postedAt: detail?.createdAt || formatWeiboDate(undefined, g.year, g.month),
        sourceMode: 'direct',
        isNew,
        photos: g.photos,
        photoCount: g.photos.length,
        citationTitle: `${screenName} on Weibo`,
      };
    });

    const curated = VERIFIED_ACTORS.find((a) => a.weiboUid === uid);
    const displayName = skipTranslate
      ? screenName
      : curated?.name || (await resolveEnglishName(screenName, uid));

    return {
      profile: {
        weiboUid: uid,
        name: displayName || screenName,
        chineseName: screenName,
        profileUrl: `https://weibo.com/u/${uid}`,
        avatarUrl: safeAvatar,
        verifiedReason:
          stripHtml(String(user.verified_reason || user.description || curated?.description || '')).slice(0, 220),
        followersText: formatFollowers(user.followers_count_str || user.followers_count),
      },
      posts,
    };
  } catch {
    return null;
  }
}

function extractCitationsFromInteraction(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): Array<{ url: string; title?: string }> {
  const seen = new Set<string>();
  const citations: Array<{ url: string; title?: string }> = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && isSafeExternalUrl(ann.url) && !seen.has(ann.url)) {
              seen.add(ann.url);
              citations.push({
                url: ann.url,
                title: typeof ann.title === 'string' ? ann.title.slice(0, 140) : undefined,
              });
            }
          }
        }
      }
    }
  }
  return citations.slice(0, 10);
}

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  const tryParse = (s: string): T | null => {
    try {
      return JSON.parse(s) as T;
    } catch {
      return null;
    }
  };
  const direct = tryParse(trimmed);
  if (direct !== null) return direct;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    const parsed = tryParse(fenced[1].trim());
    if (parsed !== null) return parsed;
  }
  const objStart = trimmed.indexOf('{');
  const objEnd = trimmed.lastIndexOf('}');
  if (objStart >= 0 && objEnd > objStart) {
    const parsed = tryParse(trimmed.slice(objStart, objEnd + 1));
    if (parsed !== null) return parsed;
  }
  return fallback;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 502,
      message: 'Please check your Gemini API key configuration in Settings > Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message:
        'Live web search quota was reached, so try pasting a direct Weibo URL or picking a verified actor in Discover.',
    };
  }
  return {
    status: 502,
    message: 'Could not reach the public web index right now. Try pasting a direct Weibo URL instead.',
  };
}

function stableHashId(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `web_${(h >>> 0).toString(36)}`;
}

async function fetchImageWithValidatedRedirects(initialUrl: URL, maxRedirects = 2): Promise<globalThis.Response> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetchWithTimeout(
      currentUrl.toString(),
      {
        headers: {
          'User-Agent': DESKTOP_UA,
          Referer: 'https://weibo.com/',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
        redirect: 'manual',
      },
      12000
    );

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('Image redirect missing location header');
      }
      const nextParsed = isSafeSinaImgUrl(new URL(location, currentUrl).toString());
      if (!nextParsed) {
        throw new Error('Redirect target blocked');
      }
      currentUrl = nextParsed;
      continue;
    }

    return response;
  }
  throw new Error('Too many image redirects');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Safe Weibo image proxy & direct download endpoint
  app.get('/api/weibo/image', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const isDownload = req.query.download === '1';
    const rawFilename = typeof req.query.filename === 'string' ? req.query.filename : 'weibo_photo.jpg';

    const validatedUrl = isSafeSinaImgUrl(rawUrl);
    if (!validatedUrl) {
      res.status(400).json({ error: 'Only verified Weibo sinaimg.cn image URLs are allowed.' });
      return;
    }

    try {
      const imgRes = await fetchImageWithValidatedRedirects(validatedUrl);
      if (!imgRes.ok) {
        res.status(imgRes.status === 404 ? 404 : 502).json({ error: 'Image could not be retrieved from Weibo CDN.' });
        return;
      }

      const contentType = imgRes.headers.get('content-type') ?? '';
      if (!contentType.startsWith('image/')) {
        res.status(415).json({ error: 'Remote resource is not an image.' });
        return;
      }

      const contentLength = Number(imgRes.headers.get('content-length') || 0);
      if (contentLength > MAX_IMAGE_BYTES) {
        res.status(413).json({ error: 'Image exceeds maximum download size.' });
        return;
      }

      const arrayBuffer = await imgRes.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
        res.status(413).json({ error: 'Image exceeds maximum download size.' });
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      if (isDownload) {
        const safeName = sanitizeFilename(rawFilename);
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      }

      res.send(Buffer.from(arrayBuffer));
    } catch {
      res.status(502).json({ error: 'Failed to proxy Weibo image.' });
    }
  });

  // Check a public Weibo actor page via anonymous visitor cookie (no account & no Gemini quota needed!)
  app.post('/api/weibo/check', async (req: Request, res: Response) => {
    const rawInput = typeof req.body?.input === 'string' ? req.body.input.trim().slice(0, 300) : '';
    const hintName = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    const hintChineseName = typeof req.body?.chineseName === 'string' ? req.body.chineseName.trim().slice(0, 120) : '';
    const rawKnownIds = Array.isArray(req.body?.knownPostIds) ? req.body.knownPostIds : [];
    const knownPostIds = new Set<string>(
      rawKnownIds.filter((x: unknown): x is string => typeof x === 'string').slice(0, 60)
    );
    const rawDetailSkipIds = Array.isArray(req.body?.detailSkipIds) ? req.body.detailSkipIds : [];
    const detailSkipIds = new Set<string>(
      rawDetailSkipIds.filter((x: unknown): x is string => typeof x === 'string').slice(0, 60)
    );

    if (!rawInput && !hintName) {
      res.status(400).json({ error: 'Provide a Weibo profile URL, numeric UID, or actor name.' });
      return;
    }

    const parsed = parseWeiboInput(rawInput || hintName);
    const checkedAt = new Date().toISOString();

    // Step 1: Resolve numeric UID directly, from verified catalog (strict identity match), or via live Weibo + Chinese-name search
    let resolvedUid = parsed.uid || '';
    if (!resolvedUid) {
      const lookupTerm = hintChineseName || parsed.screenName || hintName || parsed.query;
      const curatedMatches = matchCuratedActors(lookupTerm, 'All');
      if (curatedMatches[0] && !parseSearchIntent(lookupTerm).isGeneric) {
        resolvedUid = curatedMatches[0].weiboUid;
      } else {
        const liveUsers = await smartSearchWeiboUsers(lookupTerm);
        if (liveUsers[0]?.uid) {
          resolvedUid = liveUsers[0].uid;
        }
      }
    }

    // Step 2: Fetch real profile + image wall + post captions directly from Weibo using anonymous visitor cookie
    if (resolvedUid) {
      const keepUserEnglishLabel = Boolean(hintName && !HAS_CJK_REGEX.test(hintName));
      const directResult = await tryDirectWeiboVisitorFetch(resolvedUid, knownPostIds, {
        detailSkipIds,
        skipTranslate: keepUserEnglishLabel,
      });
      if (directResult) {
        const resolvedDisplayName = keepUserEnglishLabel ? hintName : directResult.profile.name;
        res.json({
          profile: {
            ...directResult.profile,
            name: resolvedDisplayName,
            chineseName: directResult.profile.chineseName || hintChineseName,
          },
          posts: directResult.posts.map((p) => ({
            ...p,
            actorName: resolvedDisplayName,
          })),
          sourceMode: 'direct',
          note: `Fetched directly from Weibo public gallery (${directResult.posts.reduce((n, p) => n + p.photos.length, 0)} photos across ${directResult.posts.length} posts).`,
          citations: [{ url: directResult.profile.profileUrl, title: `${resolvedDisplayName} — Weibo` }],
          checkedAt,
        });
        return;
      }
    }

    // Step 3: Optional fallback to Gemini Search Grounding only if direct Weibo fetch could not resolve/load
    if (!process.env.GEMINI_API_KEY) {
      res.status(404).json({
        error: 'Could not find a public Weibo photo feed for that input. Try pasting the numeric UID (weibo.com/u/...).',
      });
      return;
    }

    const targetLabel = [hintName, hintChineseName, parsed.screenName, parsed.uid, parsed.query]
      .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
      .join(' ');

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Search Google for the official public Weibo page and most recent public photo updates for: "${targetLabel}".
Return strictly valid JSON:
{
  "profile": { "weiboUid": "", "name": "", "chineseName": "", "profileUrl": "", "verifiedReason": "", "followersText": "" },
  "posts": [{ "title": "", "text": "", "postedAt": "", "postUrl": "", "photoCountEstimate": 0, "citationTitle": "" }]
}
Do NOT invent fake URLs or image URLs.`,
        tools: [{ type: 'google_search' }],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
        },
      });

      const citations = extractCitationsFromInteraction(
        interaction as {
          steps?: Array<{
            type?: string;
            content?: Array<{
              type?: string;
              annotations?: Array<{ type?: string; url?: string; title?: string }>;
            }>;
          }>;
        }
      );

      const fallbackParsed = {
        profile: {
          weiboUid: parsed.uid || sanitizeId(parsed.screenName || parsed.query, 'actor'),
          name: hintName || parsed.screenName || parsed.query,
          chineseName: hintChineseName || '',
          profileUrl: parsed.originalUrl || `https://s.weibo.com/user?q=${encodeURIComponent(targetLabel)}`,
          verifiedReason: '',
          followersText: '',
        },
        posts: [] as Array<{
          title?: string;
          text?: string;
          postedAt?: string;
          postUrl?: string;
          photoCountEstimate?: number;
          citationTitle?: string;
        }>,
      };

      const data = safeParseJson(interaction.output_text, fallbackParsed);
      const rawUid = parsed.uid || (NUMERIC_UID_REGEX.test(data.profile?.weiboUid || '') ? data.profile.weiboUid : '');
      const finalUid = rawUid || sanitizeId(data.profile?.weiboUid || parsed.screenName || parsed.query, 'actor');
      const safeProfileUrl = isSafeWeiboUrl(data.profile?.profileUrl || '')
        ? data.profile.profileUrl
        : parsed.originalUrl && isSafeWeiboUrl(parsed.originalUrl)
        ? parsed.originalUrl
        : rawUid
        ? `https://weibo.com/u/${rawUid}`
        : 'https://weibo.com';

      const actorDisplayName = (hintName || data.profile?.name || parsed.screenName || parsed.query).slice(0, 120);
      const mappedPosts: ParsedWeiboPost[] = (Array.isArray(data.posts) ? data.posts : [])
        .slice(0, 6)
        .map((p, idx) => {
          const title = String(p?.title || '').trim();
          const summary = String(p?.text || '').trim();
          const finalPostUrl =
            typeof p?.postUrl === 'string' && isSafeExternalUrl(p.postUrl)
              ? p.postUrl
              : citations[idx]?.url || citations[0]?.url || safeProfileUrl;
          const postId = stableHashId(`${finalUid}|${title}|${p?.postedAt || ''}`);
          return {
            postId,
            actorName: actorDisplayName,
            weiboUid: finalUid,
            postUrl: finalPostUrl,
            text: [title, summary].filter(Boolean).join(' — ').slice(0, 950) || `Recent update for ${actorDisplayName}.`,
            postedAt: String(p?.postedAt || 'Recent web result').slice(0, 80),
            sourceMode: 'web_index' as const,
            isNew: knownPostIds.size > 0 ? !knownPostIds.has(postId) : true,
            photos: [],
            photoCount: Math.max(0, Math.min(18, Number(p?.photoCountEstimate) || 0)),
            citationTitle: String(p?.citationTitle || citations[idx]?.title || 'Public web source').slice(0, 180),
          };
        });

      res.json({
        profile: {
          weiboUid: finalUid,
          name: actorDisplayName,
          chineseName: String(data.profile?.chineseName || hintChineseName || '').slice(0, 120),
          profileUrl: safeProfileUrl,
          avatarUrl: '',
          verifiedReason: String(data.profile?.verifiedReason || '').slice(0, 220),
          followersText: String(data.profile?.followersText || '').slice(0, 50),
        },
        posts: mappedPosts,
        sourceMode: 'web_index',
        note: 'Checked via public web index. Open links to view original photos on Weibo.',
        citations,
        checkedAt,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Discover actors, studios & official drama pages: Expanded Live-Verified Catalog + s.weibo.com/user Directory with Load More!
  app.post('/api/weibo/discover', async (req: Request, res: Response) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 160) : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim().slice(0, 60) : 'All';
    const sortMode: 'recent' | 'default' = req.body?.sort === 'default' ? 'default' : 'recent';
    const offset = Math.max(0, Math.min(200, Number(req.body?.offset) || 0));
    const page = Math.max(1, Math.min(8, Number(req.body?.page) || 1));
    const rawExclude = Array.isArray(req.body?.excludeUids) ? req.body.excludeUids : [];
    const excludeUids = new Set<string>(
      rawExclude.filter((x: unknown): x is string => typeof x === 'string').slice(0, 200)
    );
    const batchSize = 12;

    const intent = parseSearchIntent(query);
    const allCuratedMatches = matchCuratedActors(query, category).filter(
      (a) => !excludeUids.has(a.weiboUid)
    );

    const seenUids = new Set<string>(excludeUids);
    const combined: Array<{
      name: string;
      chineseName: string;
      weiboUid: string;
      profileUrl: string;
      category: string;
      description: string;
      recentNote: string;
      verifiedType: 'blue' | 'yellow' | 'none';
      followersText?: string;
      lastPostedAt?: string;
      lastPostedSortKey?: string;
      sourceUrl?: string;
      sourceTitle?: string;
    }> = [];

    const mapLiveHits = async (hits: LiveWeiboUserHit[]) => {
      const freshHits = hits.filter((u) => !seenUids.has(u.uid));
      let wikiLookupsRemaining = 4;
      const translatedNames = await Promise.all(
        freshHits.map(async (u) => {
          const curatedInfo = VERIFIED_ACTORS.find((a) => a.weiboUid === u.uid);
          if (curatedInfo?.name) return curatedInfo.name;
          if (!HAS_CJK_REGEX.test(u.nick)) return u.nick;
          // Only spend live Wikipedia lookups on verified accounts (blue/yellow) to avoid rate limits
          if (u.verifiedType !== 'none' && wikiLookupsRemaining > 0) {
            wikiLookupsRemaining -= 1;
            return resolveEnglishName(u.nick, u.uid);
          }
          const { core, suffixes } = stripWeiboSuffixes(u.nick);
          return suffixes.length > 0 ? `${core} ${suffixes.join(' ')}`.trim() : u.nick;
        })
      );

      freshHits.forEach((u, idx) => {
        if (seenUids.has(u.uid)) return;
        seenUids.add(u.uid);
        const curatedInfo = VERIFIED_ACTORS.find((a) => a.weiboUid === u.uid);
        const showMatch = isOfficialShowNick(u.nick);
        const studioMatch = isStudioNick(u.nick);
        const displayName = translatedNames[idx] || u.nick;
        combined.push({
          name: displayName,
          chineseName: u.nick,
          weiboUid: u.uid,
          profileUrl: `https://weibo.com/u/${u.uid}`,
          category:
            curatedInfo?.category ||
            (showMatch
              ? 'Official Shows'
              : studioMatch
              ? 'Official Studios'
              : category !== 'All'
              ? category
              : 'C-Drama Leads'),
          description:
            curatedInfo?.description ||
            u.note ||
            (intent.isGeneric
              ? `Public Weibo account in ${category}.`
              : `Public Weibo account matching "${query}".`),
          recentNote:
            curatedInfo?.recentNote || 'Direct public photo gallery available without an account.',
          verifiedType: u.verifiedType,
          followersText: u.followersText || undefined,
          sourceUrl: `https://weibo.com/u/${u.uid}`,
          sourceTitle: `${displayName} — Weibo`,
        });
      });
    };

    let nextOffset = offset;
    let nextPage = page;
    let hasMore = false;

    if (!intent.isGeneric) {
      // Put curated exact matches FIRST on page 1 so e.g. "The Double" always shows The Double Official at #1!
      if (page === 1) {
        for (const a of allCuratedMatches) {
          if (seenUids.has(a.weiboUid)) continue;
          seenUids.add(a.weiboUid);
          combined.push({
            name: a.name,
            chineseName: a.chineseName,
            weiboUid: a.weiboUid,
            profileUrl: `https://weibo.com/u/${a.weiboUid}`,
            category: a.category,
            description: a.description,
            recentNote: a.recentNote,
            verifiedType:
              a.category === 'Official Shows' || a.category === 'Official Studios'
                ? 'blue'
                : 'yellow',
            sourceUrl: `https://weibo.com/u/${a.weiboUid}`,
            sourceTitle: `${a.name} — Weibo`,
          });
        }
      }

      // Specific search (actor, studio, or show title): query s.weibo.com/user live!
      const liveUsers = await smartSearchWeiboUsers(query, page, category);
      // Avoid dumping fan accounts or low-follower noise below already-matched curated official pages
      const curatedCount = combined.length;
      const curatedHasShow = combined.some((c) => c.category === 'Official Shows');
      const qualityLiveUsers =
        curatedCount > 0
          ? liveUsers.filter((u) => {
              if (u.verifiedType === 'none' || isLikelyFanOrNoiseAccount(u, intent)) return false;
              const followers = parseFollowersToNumber(u.followersText);
              // When the curated list already matched the exact show, only keep other verified official show/org accounts matching it
              if (intent.wantsShow || (curatedHasShow && combined.length === 1)) {
                return u.verifiedType === 'blue' && isOfficialShowNick(u.nick);
              }
              return u.verifiedType === 'blue' || followers >= 100_000;
            })
          : liveUsers;
      await mapLiveHits(qualityLiveUsers);

      nextPage = page + 1;
      hasMore = qualityLiveUsers.length >= 8 && page < 3;
    } else {
      // For recent sort on curated categories with <= 25 items (like Official Shows), rank the full curated pool by live last-post date!
      let orderedCurated = allCuratedMatches;
      if (sortMode === 'recent' && allCuratedMatches.length > 0 && allCuratedMatches.length <= 28) {
        const cookie = await getWeiboVisitorCookie(false);
        if (cookie) {
          const activityList = await Promise.all(
            allCuratedMatches.map((a) => fetchLatestActivityForUid(a.weiboUid, cookie))
          );
          const paired = allCuratedMatches.map((a, idx) => ({
            actor: a,
            activity: activityList[idx],
          }));
          paired.sort((a, b) =>
            compareSortKeysDesc(a.activity.lastPostedSortKey, b.activity.lastPostedSortKey)
          );
          orderedCurated = paired.map((p) => p.actor);
        }
      }

      // Generic category browse: serve paginated curated catalog first, then expand live via s.weibo.com/user!
      const curatedSlice = orderedCurated.slice(0, batchSize);
      for (const a of curatedSlice) {
        if (seenUids.has(a.weiboUid)) continue;
        seenUids.add(a.weiboUid);
        combined.push({
          name: a.name,
          chineseName: a.chineseName,
          weiboUid: a.weiboUid,
          profileUrl: `https://weibo.com/u/${a.weiboUid}`,
          category: a.category,
          description: a.description,
          recentNote: a.recentNote,
          verifiedType:
            a.category === 'Official Shows' || a.category === 'Official Studios'
              ? 'blue'
              : 'yellow',
          sourceUrl: `https://weibo.com/u/${a.weiboUid}`,
          sourceTitle: `${a.name} — Weibo`,
        });
      }
      nextOffset = offset + curatedSlice.length;

      // Once curated items are exhausted (or user requested more), pull fresh live Weibo directory results
      const remainingCurated = orderedCurated.length - curatedSlice.length;
      if (combined.length < batchSize) {
        const explorePool =
          CATEGORY_LIVE_EXPLORE_QUERIES[category] || CATEGORY_LIVE_EXPLORE_QUERIES.All;
        const queryIdx = (page - 1) % explorePool.length;
        const weiboPage = Math.floor((page - 1) / explorePool.length) + 1;
        const chosen = explorePool[queryIdx];
        const liveHits = await searchWeiboUsersDirectory(chosen.q, {
          page: weiboPage,
          orgOnly: chosen.orgOnly,
        });
        await mapLiveHits(liveHits.slice(0, 12));
        nextPage = page + 1;
        hasMore = nextPage <= 6 && (liveHits.length > 0 || remainingCurated > 0);
      } else {
        hasMore = remainingCurated > 0 || page <= 6;
      }
    }

    if (combined.length > 0 || page > 1) {
      const finalBatch = combined.slice(0, batchSize);
      const cookie = await getWeiboVisitorCookie(false);
      if (cookie && finalBatch.length > 0) {
        const activities = await Promise.all(
          finalBatch.map((item) => fetchLatestActivityForUid(item.weiboUid, cookie))
        );
        finalBatch.forEach((item, idx) => {
          if (activities[idx].lastPostedAt) {
            item.lastPostedAt = activities[idx].lastPostedAt;
          }
          if (activities[idx].lastPostedSortKey) {
            item.lastPostedSortKey = activities[idx].lastPostedSortKey;
          }
        });
      }

      if (sortMode === 'recent') {
        finalBatch.sort((a, b) =>
          compareSortKeysDesc(a.lastPostedSortKey, b.lastPostedSortKey)
        );
      }

      res.json({
        results: finalBatch,
        hasMore,
        nextOffset,
        nextPage,
        citations: [
          {
            url: 'https://s.weibo.com/user',
            title: 'Live public Weibo directory & verified catalog (no account needed)',
          },
        ],
      });
      return;
    }

    // Only attempt Gemini search fallback if neither live Weibo search nor verified catalog matched
    if (!process.env.GEMINI_API_KEY) {
      res.json({ results: [], citations: [] });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Find 5 popular actors or studios on Weibo matching "${query}" (${category}). Return JSON: { "results": [{ "name": "", "chineseName": "", "weiboUid": "", "profileUrl": "", "category": "", "description": "", "recentNote": "" }] }.`,
        tools: [{ type: 'google_search' }],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
        },
      });
      const citations = extractCitationsFromInteraction(
        interaction as {
          steps?: Array<{
            type?: string;
            content?: Array<{
              type?: string;
              annotations?: Array<{ type?: string; url?: string; title?: string }>;
            }>;
          }>;
        }
      );
      const parsed = safeParseJson<{ results?: Array<Record<string, string>> }>(interaction.output_text, {
        results: [],
      });
      const results = (Array.isArray(parsed.results) ? parsed.results : [])
        .slice(0, 8)
        .filter((item) => item && typeof item.name === 'string' && item.name.trim())
        .map((item, idx) => {
          const verifiedUid = NUMERIC_UID_REGEX.test(item.weiboUid || '') ? String(item.weiboUid) : '';
          const safeUrl = isSafeWeiboUrl(item.profileUrl || '')
            ? item.profileUrl
            : verifiedUid
            ? `https://weibo.com/u/${verifiedUid}`
            : `https://s.weibo.com/user?q=${encodeURIComponent(item.chineseName || item.name)}`;
          return {
            name: String(item.name).slice(0, 120),
            chineseName: String(item.chineseName || '').slice(0, 120),
            weiboUid: verifiedUid || sanitizeId(item.name.toLowerCase(), `actor_${idx}`),
            profileUrl: safeUrl,
            category: String(item.category || category || 'C-Drama Leads').slice(0, 60),
            description: String(item.description || '').slice(0, 220),
            recentNote: String(item.recentNote || '').slice(0, 200),
            sourceUrl: citations[idx]?.url || citations[0]?.url,
            sourceTitle: citations[idx]?.title || citations[0]?.title,
          };
        });
      res.json({ results, citations });
    } catch {
      res.json({
        results: [],
        citations: [],
        note: 'Try searching by Chinese name or pasting a direct weibo.com/u/... URL.',
      });
    }
  });

  // Translate a Chinese Weibo account handle into a short English display label
  app.post('/api/weibo/translate', async (req: Request, res: Response) => {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 120) : '';
    const weiboUid = typeof req.body?.weiboUid === 'string' ? req.body.weiboUid.trim().slice(0, 32) : '';
    if (!rawText) {
      res.status(400).json({ error: 'Provide an account name to translate.' });
      return;
    }
    try {
      const englishName = await translateAccountNameWithFallback(rawText, weiboUid || undefined);
      res.json({
        original: rawText,
        englishName,
        translated: Boolean(englishName && englishName !== rawText),
      });
    } catch {
      res.status(502).json({ error: 'Could not translate this account name right now.' });
    }
  });

  // Mount Vite middleware in dev or static build in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`Arium server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
