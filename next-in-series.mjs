// Public catalog metadata only; never inspects viewing history or stream URLs.
const episodic = new Set(['剧集', '动漫', '综艺', '纪录片']);
const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().trim();
const key = value => normalize(value).replace(/[\p{P}\p{Z}\s]/gu, '');
const cn = '零一二三四五六七八九';
function ordinal(s) {
  if (/^\d+$/.test(s)) return Number(s);
  s = s.replaceAll('两','二').replaceAll('〇','零');
  if (s.length === 1 && cn.includes(s)) return cn.indexOf(s);
  const parts = s.split('十');
  if (parts.length === 2 && parts.every(p => !p || p.length === 1 && cn.includes(p)))
    return (parts[0] ? cn.indexOf(parts[0]) : 1) * 10 + (parts[1] ? cn.indexOf(parts[1]) : 0);
  return NaN;
}
const season = title => {
  const match = normalize(title).match(/^(.*?)\s*(?:第\s*([0-9零〇一二两三四五六七八九十]+)\s*季|\bseason\s*(\d+)|\bs(\d{1,2}))\s*$/u);
  const number = match ? ordinal(match[2] ?? match[3] ?? match[4]) : 0;
  return number > 0 && key(match[1]).length >= 2 ? {base:key(match[1]), number} : null;
};
export const parsePart = title => {
  const clean = normalize(title);
  if (/\d{3,}(?:\s*[:：]|$)/u.test(clean)) return null;
  const m = clean.match(/^(.*?)\s*(?:第\s*([0-9零〇一二两三四五六七八九十]+)\s*部|(?:\bpart\s*|\s*)(\d{1,2}))(?:\s*[:：]\s*.+)?$/u);
  if (!m || key(m[1]).length < 2) return null;
  const number = ordinal(m[2] ?? m[3]);
  return number > 0 ? {base:key(m[1]), number} : null;
};
const cast = film => new Set(normalize(film.actors).split(/[,，/、;；|]/).map(key).filter(x=>x && !['暂无','未知','none','na'].includes(x)));
const shareCast = (a,b) => [...cast(a)].some(x=>cast(b).has(x));
const year = f => /^\d{4}$/.test(f.year) ? Number(f.year) : 0;
const valid = f => f && typeof f.title==='string' && typeof f.id==='string' && /^[a-zA-Z0-9_-]+$/.test(f.id);
const future = (f,today) => year(f)>Number(today.slice(0,4))
    || /^\d{4}-\d{2}-\d{2}$/.test(f.premiere) && f.premiere>today;
const available = (f,today) => !f.failed && Number(f.verified)>0 && !future(f,today);
const subject = f => String(f.subjectId || f.doubanId || '');
const sameEdition = (a,b) => subject(a) && subject(a)===subject(b);
const bySubject = id => f => subject(f) === id && f.kind==='电影';
const byTitle = (title, y) => f => key(f.title)===key(title) && year(f)===y && f.kind==='电影';
// These collections are explicit because release titles alone do not describe the sequence.
// The Wandering Earth uses release/watch order, not the prequel's story chronology.
export const filmSeries = [
 ['阿凡达',['1652587','4811774','5348089']],
 ['利刃出鞘',['30318116','34939037','35419153']],
 ['疾速追杀',['25798131','26333560','26909790','33455421']],
 ['加勒比海盗',['1298070','1315574','1418192','3227410','6311303']],
 ['猩球崛起',['3274505','7046723','25808075','36069854']],
 ['速度与激情',['1304899','1307442','1652618','2132930','4286017','6537500','23761370','26260853','25728006','26631790']],
 ['复仇者联盟',['1866479','10741834','24773958','26100958']],
 ['碟中谍',['1292484','1298525','1401533','3068206','10727641','26336252','30433455','30433456']],
 ['电锯惊魂',['1417598','1309045','1474189','1922273','2350904','3075983','3878157','25788426','33450426','36116844']],
 ['教父',['1291841','1299131','1294240']],
 ['指环王',['1291571','1291572','1291552']],
 ['哈利波特',['1295038','1296996','1291544','1309055','1457217',null,'2051007','3011235']],
 ['流浪地球',['26266893','35267208']],
 ['蝙蝠侠',['1309069','1851857','3395373']],
 ['爱在',['1296339','1291990','10808442']],
 ['哪吒之魔童',['26794435','34780991']],
 ['蜘蛛侠',['26374197','30391186']],
 ['黑客帝国',['1291843','1304141','1302467','34801038']],
 ['无间道',['1307914','1307106','1307694']],
 ['谍影重重',['1304102','1308767','1578507','3001077','26266072']],
 ['冰川时代',['1291578','1437342','2357162','4914468','25797778']],
 ['驯龙高手',['2353023','4824512','19899707']],
];
const films = filmSeries.map(([name,ids])=>ids.map((id,i)=>{
 if(name==='流浪地球')return f=>bySubject(id)(f)||(!subject(f)&&byTitle(i?'流浪地球2':'流浪地球',i?2023:2019)(f))
 if(!id)return f=>byTitle('哈利波特与混血王子',2009)(f)||byTitle('哈利波特6混血王子',2009)(f)
 return f=>subject(f)===id&&['电影','动漫'].includes(f.kind)&&Number(f.episodeCount)===1
}));
function unique(candidates, today, {known=false}={}) {
  if (!candidates.length) return null;
  const first=candidates[0];
  if (!known && candidates.length>1 && !candidates.every(f=>sameEdition(f,first))) return null;
  return candidates.filter(f=>available(f,today)).sort((a,b)=>Number(b.verified)-Number(a.verified) || a.id.localeCompare(b.id))[0] ?? null;
}
export function recommendNext(current, catalog, today=new Date().toISOString().slice(0,10)) {
  if (!valid(current) || !Array.isArray(catalog)) return null;
  const rest=catalog.filter(f=>valid(f)&&f.id!==current.id&&!sameEdition(f,current));
  if (current.kind==='电影'||current.kind==='动漫'&&Number(current.episodeCount)===1) {
    for (const sequence of films) {
      const i=sequence.findIndex(test=>test(current));
      if (i<0) continue;
      const item=sequence[i+1] && unique(rest.filter(sequence[i+1]),today,{known:true});
      return item ? {item,label:'下一部'} : null;
    }
  }
  if (episodic.has(current.kind)) {
    const currentSeason=season(current.title);
    const base=currentSeason?.base ?? key(current.title);
    const number=(currentSeason?.number ?? 1)+1;
    const matches=rest.filter(f=>{
      if(f.kind!==current.kind) return false;
      const s=season(f.title);
      return s?.base===base && s.number===number && year(f)>=year(current)
        && (currentSeason ? base.length>=3 || shareCast(current,f) : year(f)>year(current)&&shareCast(current,f));
    });
    const item=unique(matches,today);
    if(item) return {item,label:'下一季'};
    if(currentSeason || matches.length || current.kind!=='动漫' || Number(current.episodeCount)!==1) return null;
  }
  if (current.kind!=='电影' && current.kind!=='动漫') return null;
  const currentPart=parsePart(current.title);
  const base=currentPart?.base ?? key(current.title);
  const number=(currentPart?.number ?? 1)+1;
  const item=unique(rest.filter(f=>{
    if (f.kind!==current.kind || year(f)<=year(current) || Number(f.episodeCount)!==1) return false;
    const next=parsePart(f.title);
    return next?.base===base && next.number===number && shareCast(current,f);
  }),today);
  return item ? {item,label:'下一部'} : null;
}
