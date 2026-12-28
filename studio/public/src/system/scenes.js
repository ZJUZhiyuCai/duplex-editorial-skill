/**
 * Duplex · Stress-test scenes
 * Five deliberately distinct event worlds (academic / night hackathon / club recruitment / literary salon / spatial exhibition)
 * so the system proves itself across light, dark, vibrant, pastel and stark-gallery palettes.
 */

const svg = (s) => `data:image/svg+xml;utf8,${encodeURIComponent(s)}`;

const LOGO_LOOP = svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 80"><g fill="#2E3BFF"><polygon points="8,72 34,8 52,8 26,72"/><polygon points="40,72 66,8 84,8 58,72"/></g><text x="100" y="58" font-family="Helvetica Neue, Arial" font-weight="800" font-size="46" letter-spacing="2" fill="#2E3BFF">LOOP</text></svg>`);

const LOGO_ROBO = svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 376 80"><g fill="#1F3FD6"><rect x="6" y="6" width="32" height="32" rx="4"/><rect x="42" y="6" width="32" height="32" rx="16"/><rect x="6" y="42" width="32" height="32" rx="16"/><rect x="42" y="42" width="32" height="32" rx="4"/></g><text x="90" y="56" font-family="Futura, Helvetica Neue, Arial" font-weight="800" font-size="38" fill="#1F3FD6">ROBO·FIELD</text></svg>`);

const LOGO_LIGHT = svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 310 80"><g fill="#3B1E5E"><path d="M8 74 V44 A26 26 0 0 1 60 44 V74 Z"/><path d="M20 74 V48 A14 14 0 0 1 48 48 V74 Z" fill="#fff"/><rect x="31" y="6" width="6" height="16"/></g><text x="76" y="56" font-family="Songti SC, serif" font-weight="900" font-size="38" fill="#3B1E5E">灯塔读书会</text></svg>`);

const LOGO_SOUND = svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 356 80"><g fill="#141519"><polygon points="8,72 42,8 76,72 56,72 42,42 28,72"/><polygon points="42,52 50,72 34,72" fill="#FF3B1F"/></g><text x="92" y="57" font-family="Helvetica Neue, Arial" font-weight="800" font-size="38" letter-spacing="3" fill="#141519">SONIC·07</text></svg>`);

export const SCENES = [
  {
    id: 'zjuai',
    label: '学术公开课',
    org: '浙江大学学生人工智能协会',
    orgEn: 'ZJUAI',
    logo: '/brand/logo_blue_horizontal.png',
    kit: { c60: '#DCEAF8', c30: '#0B2A5B', c10: '#FF7489', grammar: 'arc', voice: 'swiss', seed: 11 },
    kicker: 'FDE 实操公开课',
    series: 'OPEN CLASS · NO.042',
    headline: '把 Agent\n送上生产线',
    keyword: '生产线',
    title: '当 Demo 不再值钱：前线部署工程师如何把 Agent 送上生产环境？',
    hook: '两天写完的 Demo 为何撑不过 48 小时？两位一线工程师拆解评测体系、权限护栏与回滚架构。',
    date: { y: '2026', md: '12.28', weekday: '周一', time: '19:30 — 21:30' },
    place: '腾讯会议 842-910-335',
    people: [
      { name: '林致远', role: '前线部署架构师' },
      { name: '沈清禾', role: 'AI 产品设计负责人' },
    ],
    cta: '扫码锁定席位与回放',
    qr: '/brand/qr_zjuai.png',
    article: [
      { t: 'p', x: '过去十二个月，AI 圈最不缺的就是“两小时复刻某独角兽产品”的短视频。但只要你真的把一个 Agent 放进真实业务里跑上两周，就会发现：**演示成功与生产可用之间，隔着一整条峡谷。**' },
      { t: 'facts' },
      { t: 'h2', x: '为什么“能跑通”反而最危险' },
      { t: 'p', x: '在校园项目和黑客松里，我们习惯用最干净的输入去验证最理想的路径。一旦模型在三次测试里吐出漂亮结果，团队便急着加功能、接更多工具。' },
      { t: 'p', x: '没有自动化回归基线，任何一次 System Prompt 微调都是盲飞。尤其在中英文混排、长表格解析和多轮工具调用场景下，模型常常在你没注意的角落悄悄丢掉关键字段。' },
      { t: 'quote', x: '凡是无法被稳定复现和量化的“变聪明”，在生产环境里都等同于不可控的随机漂移。', by: '林致远' },
      { t: 'h2', x: '四道生产级交付闸门' },
      { t: 'list', items: ['只读探索层：允许高频并行检索与草稿生成，失败可随时重试。', '结构校验层：用确定性代码校验必填字段与字数红线。', '定向精修环：只返回精确诊断，避免整篇重写导致旧用例退化。', '人工签发层：所有对外群发与权限变更，必须经人工二次确认。'] },
      { t: 'h2', x: '你会带走什么' },
      { t: 'p', x: '一份可直接复用的**最小评测脚本模板**、一份故障复盘清单，以及从课程作业升级为 FDE 工程作品集的完整文档结构。' },
      { t: 'people' },
      { t: 'cta' },
    ],
  },
  {
    id: 'loop',
    label: '黑客松夜场',
    org: 'LOOP 造物社',
    orgEn: 'LOOP',
    logo: LOGO_LOOP,
    kit: { c60: '#111318', c30: '#2E3BFF', c10: '#D9FF3D', grammar: 'slant', voice: 'night', seed: 4 },
    kicker: '48H 通宵黑客松',
    series: 'NIGHT SHIFT · S03',
    headline: '48 小时\n把想法焊成产品',
    keyword: '48',
    title: '通宵造物 S03：48 小时，把一个想法焊成能用的产品',
    hook: '不比 PPT，只比能跑的东西。三人一队，凌晨三点有夜宵，周日中午现场路演。',
    date: { y: '2027', md: '01.16', weekday: '周五', time: '20:00 开焊 · 48H' },
    place: '西溪园区 3 号楼 · 地下创客层',
    people: [
      { name: '周野', role: '评委 · 独立开发者' },
      { name: 'Mira Chen', role: '评委 · 硬件创业者' },
    ],
    cta: '扫码组队报名',
    qr: '/brand/qr_zjuai.png',
    article: [
      { t: 'p', x: '规则只有一条：**周日中午 12 点，桌上必须有一个能跑的东西。**不收 PPT，不收概念视频。' },
      { t: 'facts' },
      { t: 'metrics', items: [{ v: '48H', l: '连续开放创客层' }, { v: '3人', l: '每队上限，现场可组队' }, { v: '0份', l: 'PPT，只看真机路演' }] },
      { t: 'h2', x: '我们准备了什么' },
      { t: 'list', items: ['24 小时开放的焊台、3D 打印机与示波器。', '每队 200 元云算力额度与两块开发板。', '凌晨三点的夜宵，以及能睡两小时的懒人沙发。'] },
      { t: 'quote', x: '最好的作品，往往诞生在第二个凌晨三点之后。', by: '周野' },
      { t: 'h2', x: '怎么组队' },
      { t: 'p', x: '三人一队，至少一位会写代码。没有队伍也可以单独报名，我们会在开幕夜帮你撮合。' },
      { t: 'people' },
      { t: 'cta' },
    ],
  },
  {
    id: 'robo',
    label: '社团招新',
    org: 'ROBO·FIELD 机器人社',
    orgEn: 'ROBO',
    logo: LOGO_ROBO,
    kit: { c60: '#FFD43B', c30: '#1F3FD6', c10: '#FF4F7B', grammar: 'bands', voice: 'pop', seed: 9 },
    kicker: '春季招新 · 百团大战',
    series: 'SPRING RECRUIT 2027',
    headline: '来造一台\n会跑的东西',
    keyword: '会跑',
    title: '机器人社春季招新：不用会编程，只要你想造一台会跑的东西',
    hook: '零基础也欢迎。第一个月，你会亲手焊出一台能循迹的小车。',
    date: { y: '2027', md: '02.25', weekday: '周四', time: '14:00 — 18:00' },
    place: '紫金港 · 东区大草坪 B12 摊位',
    people: [
      { name: '许一帆', role: '社长 · 机械 21 级' },
      { name: '温柠', role: '技术部 · 控制 22 级' },
    ],
    cta: '扫码加入招新群',
    qr: '/brand/qr_zjuai.png',
    article: [
      { t: 'p', x: '你不需要会编程，也不需要懂电路。**你只需要想造一台会跑的东西。**' },
      { t: 'facts' },
      { t: 'h2', x: '第一个月你会做什么' },
      { t: 'list', items: ['第一周：拆一台旧扫地机器人，看懂它的骨架。', '第二周：学会焊接，点亮第一颗 LED。', '第四周：带着自己的循迹小车参加社内赛。'] },
      { t: 'quote', x: '我大一进社时连螺丝刀都拿不稳，现在在带队打全国赛。', by: '许一帆' },
      { t: 'people' },
      { t: 'cta' },
    ],
  },
  {
    id: 'salon',
    label: '读书会',
    org: '灯塔读书会',
    orgEn: 'LIGHTHOUSE',
    logo: LOGO_LIGHT,
    kit: { c60: '#ECE5F7', c30: '#3B1E5E', c10: '#FF8A3D', grammar: 'truchet', voice: 'serif', seed: 21 },
    kicker: '慢读夜 · 第 12 夜',
    series: 'SLOW READING · NO.12',
    headline: '城市是\n被讲述的记忆',
    keyword: '记忆',
    title: '慢读夜第 12 夜｜《看不见的城市》：我们如何讲述一座城市',
    hook: '卡尔维诺写了 55 座城市，其实都在写威尼斯。这一夜，我们各自带来一座“看不见的城市”。',
    date: { y: '2027', md: '01.09', weekday: '周六', time: '14:00 — 16:30' },
    place: '晓风书屋 · 二楼长桌',
    people: [
      { name: '陈默', role: '领读人 · 比较文学博士生' },
    ],
    cta: '扫码预约座位（限 24 席）',
    qr: '/brand/qr_zjuai.png',
    article: [
      { t: 'p', x: '马可·波罗向忽必烈描述了 55 座城市。读到最后才发现，**每一座都是威尼斯。**' },
      { t: 'facts' },
      { t: 'h2', x: '这一夜怎么读' },
      { t: 'p', x: '请提前读完“城市与记忆”“城市与符号”两组。到场后，每人用三分钟讲一座你记忆里的城市——不必真实存在。' },
      { t: 'quote', x: '记忆中的形象一旦被词语固定住，就被抹掉了。', by: '卡尔维诺' },
      { t: 'people' },
      { t: 'cta' },
    ],
  },
  {
    id: 'sonic',
    label: '空间声景展',
    org: 'SONIC·07 声景实验室',
    orgEn: 'SONIC',
    logo: LOGO_SOUND,
    kit: { c60: '#F5F6F8', c30: '#141519', c10: '#FF3B1F', grammar: 'prism', voice: 'swiss', seed: 17 },
    kicker: '声音建筑双年展 · 特场',
    series: 'EXHIBITION · NO.07',
    headline: '听见混凝土\n里的回声',
    keyword: '回声',
    title: 'SONIC·07 空间声景展：16 声道重构一座旧厂房的呼吸',
    hook: '没有屏幕与解说牌。走进 900 平米工业筒仓，在 16 声道声场中感受建筑材质本身发出的低频共振。',
    date: { y: '2027', md: '03.14', weekday: '周日', time: '15:00 — 20:00' },
    place: '运河工业遗存 · 4 号筒仓',
    people: [
      { name: '陆闻声', role: '策展人 · 声音艺术家' },
      { name: 'Kengo Sato', role: '空间声学设计' },
    ],
    cta: '扫码预约免费入场时段',
    qr: '/brand/qr_zjuai.png',
    article: [
      { t: 'p', x: '绝大多数展览要求你用眼睛快速消费。这一次，我们把筒仓里的灯光压到最低，**只留下声音在混凝土墙面之间反射的真实轨迹。**' },
      { t: 'facts' },
      { t: 'metrics', items: [{ v: '16ch', l: '环形空间扬声阵列' }, { v: '42min', l: '完整声景循环时长' }, { v: '60人', l: '单场最大入场人数' }] },
      { t: 'h2', x: '三个不可错过的听觉坐标' },
      { t: 'list', items: ['北侧钢梯：金属扶手被低频声波直接驱动，伸手可触碰振动。', '中央穹顶：站在几何圆心，回声延迟精确拉长至 3.8 秒。', '南墙暗室：收录了近三十年运河货轮与雨夜风声的磁带拼贴。'] },
      { t: 'callout', title: '观展提醒', x: '场内无座位且光线较暗，建议穿舒适平底鞋；为保护沉浸声场，请勿使用闪光灯与外放设备。' },
      { t: 'people' },
      { t: 'cta' },
    ],
  },
];

export function createBlankScene(id) {
  return {
    id,
    label: '自定义活动',
    org: '你的品牌或组织',
    orgEn: 'STUDIO',
    logo: LOGO_SOUND,
    kit: { c60: '#EAF2FF', c30: '#142952', c10: '#FF5C35', grammar: 'grid', voice: 'swiss', seed: 19 },
    kicker: '专题活动 · 预告',
    series: 'SPECIAL · 01',
    headline: '在这里写下\n主标题',
    keyword: '主标题',
    title: '在这里输入公众号文章完整标题',
    hook: '用两句话概括为什么值得点开——它会自动出现在推文开篇色块与海报导语里。',
    date: { y: '2027', md: '04.12', weekday: '周六', time: '14:00 — 17:00' },
    place: '填写活动地点或线上链接',
    people: [
      { name: '主讲人姓名', role: '身份或简介' },
    ],
    cta: '扫码报名或查看详情',
    qr: '', // Custom blank projects start without any sample club QR to prevent accidental leakage
    article: [
      { t: 'p', x: '在这里开始撰写你的正文。支持 **重点强调**，也可以点击左侧或输入 `/` 插入新模块。' },
      { t: 'facts' },
      { t: 'h2', x: '活动亮点' },
      { t: 'list', items: ['第一条核心看点或议程安排。', '第二条关键收获或参与方式。'] },
      { t: 'people' },
      { t: 'cta' },
    ],
  };
}

export const getScene = (id, customScenes = []) =>
  SCENES.find((s) => s.id === id) || customScenes.find((s) => s.id === id) || SCENES[0];
