import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { XMLParser } from 'fast-xml-parser';

const runFile = promisify(execFile);
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_TIMEOUT_MS = 12_000;
const META_MARKER = '\n__YINGYU_FEED_META__';
const xmlOptions = {
  ignoreAttributes: false,
  parseTagValue: false,
  parseAttributeValue: false,
  htmlEntities: true,
  trimValues: true,
};
const xmlParser = new XMLParser(xmlOptions);
const entityParser = new XMLParser(xmlOptions);

const asArray = value => value == null || value === '' ? [] : Array.isArray(value) ? value : [value];
const scalar = value => value && typeof value === 'object' ? scalar(value['#text']) : value == null ? '' : String(value);

function entities(value) {
  const text = scalar(value);
  if (!text.includes('&')) return text;
  // Escaping markup first makes this an entity decoder, not a second XML document.
  try {
    return scalar(entityParser.parse(`<text>${text.replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</text>`).text);
  } catch {
    return text;
  }
}

function plain(value) {
  return entities(entities(value))
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\s\u200b\ufeff]+/g, ' ').trim();
}

function first(...values) {
  return values.map(scalar).find(value => value.trim() !== '') || '';
}

function link(value, base) {
  const text = entities(value).trim();
  if (!/^(?:https?:\/\/|\/)/i.test(text)) return '';
  try {
    const url = new URL(text, base);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

function timestamp(value) {
  const text = scalar(value).trim();
  if (!text) return 0;
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const number = Number(text);
    return Number.isFinite(number) && number > 0 ? Math.round(number < 1e12 ? number * 1000 : number) : 0;
  }
  // These feeds publish China-local timestamps without an offset. Do not let the
  // host's Europe/Paris timezone change the same item's update time.
  const iso = /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/.test(text)
    ? `${text.length === 10 ? `${text}T00:00:00` : text.replace(' ', 'T')}+08:00`
    : text;
  const result = Date.parse(iso);
  return Number.isFinite(result) ? result : 0;
}

function kindFor(category, genres, parentType) {
  const words = `${category} ${genres}`.toLowerCase();
  if (/纪录|记录|紀錄|記錄|documentar/.test(words)) return '纪录片';
  if (/动漫|動畫|动画|卡通|番剧|番劇|anime|animation/.test(words)) return '动漫';
  if (/综艺|綜藝|真人秀|脱口秀|脫口秀|演唱会|演唱會|晚会|相声|variety|reality|talk.?show/.test(words)) return '综艺';
  if (/电视剧|電視劇|连续|連續|剧集|劇集|(?:国产|國產|香港|台湾|台灣|欧美|歐美|韩国|韓國|日本|泰国|海外|大陆|大陸|港澳|港|台|美|日|韩|韓|泰|短|网络|網絡|内地|內地)剧|series|\btv\b/.test(words) || /[剧劇]$/.test(category)) return '剧集';
  if (/电影|電影|片|movie|film/.test(category)) return '电影';
  return ({ 1: '电影', 2: '剧集', 3: '综艺', 4: '动漫' })[scalar(parentType)] || '电影';
}

function chineseInteger(text) {
  if (/^\d+$/.test(text)) return Number(text);
  const digits = { 零: 0, '〇': 0, 一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (!/[十百千]/.test(text)) {
    const digitsText = [...text].map(char => digits[char]).join('');
    return digitsText ? Number(digitsText) : NaN;
  }
  let total = 0;
  let digit = 0;
  for (const char of text) {
    if (char in digits) digit = digits[char];
    else {
      total += (digit || 1) * ({ 十: 10, 百: 100, 千: 1000 })[char];
      digit = 0;
    }
  }
  return total + digit;
}

// Normalise full episodes before deduplication. An extra on the same
// date must never consume the main episode's key or another part's slot.
export function varietyKey(title){
 const value=title.normalize('NFKC').replace(/\s/g,'')
 const m=value.match(/^第?(20\d{6}|\d{1,3})(?:期|集)?(?:第\d+期)?(?:([上中下])|\(([一二三四五六七八九1-9])\)|-0?([1-9]))?$/)
 if(!m)return ''
 const part=Number(m[3]||m[4])||'零一二三四五六七八九'.indexOf(m[3])
 return String(Number(m[1]))+(m[2]||(part>0?'-'+part:''))
}

function episodeKey(title, index, count, kind) {
  const name = title.normalize('NFKC').trim();
  if(kind==='剧集'&&/^第0?1[-+至]0?2集$/.test(name))return '1-2'
  // Some drama feeds omit 集, so 第3 and 第03集 must share one episode.
  if (kind === '剧集' && /^第0*[1-9]\d{0,2}$/.test(name)) return String(Number(name.slice(1)));
  const numeral = '[0-9零〇一二两兩三四五六七八九十百千]+';
  const numbered = name.match(new RegExp(`^第?(${numeral})[集话話回期](?:[\\s._-]*(上|中|下))?`))
    || name.match(/^(?:S\d+\s*)?E(?:P(?:ISODE)?)?[\s._-]*0*(\d+)(?:\b|[集话話])/i)
    || name.match(/^(\d+)(?:[\s._-]*(上|中|下))?$/);
  if (numbered) {
    const number = chineseInteger(numbered[1]);
    if (Number.isSafeInteger(number) && number >= 0) return `${number}${numbered[2] || ''}`;
  }
  const dated = name.match(/^(20\d{2})[年./-]?(\d{2})[月./-]?(\d{2})(?:日)?(?:[\s._-]*(上|中|下))?/);
  if (dated) return `${dated[1]}${dated[2]}${dated[3]}${dated[4] || ''}`;
  if (/^(上|下)(?:集|篇|部)$/.test(name)) return name[0] === '上' ? '1' : '2';
  if (count === 1 || ((kind === '电影' || kind === '纪录片') && /^(?:正片|全集|完整版|高清|超清|蓝光|藍光|HD|BD|SD|DVD|4K|[1278]\d{2,3}P?)/i.test(name))) return '1';
  return name.replace(/[\s._-]+/g, '').toLowerCase() || String(index + 1);
}

function groupsFor(row) {
  if (row.vod_play_url != null) {
    const flags = scalar(row.vod_play_from).split('$$$');
    return scalar(row.vod_play_url).split('$$$').map((text, index) => ({ flag: flags[index] || '', text }));
  }
  return asArray(row.dl?.dd).map(dd => ({ flag: scalar(dd?.['@_flag']), text: scalar(dd) }));
}

function episodesFor(row, provider, kind) {
  const groups = groupsFor(row);
  const flags = [provider.upstreamFlag, provider.flag].filter(Boolean).map(String);
  const selected = groups.find(group => flags.includes(group.flag))
    || groups.find(group => !group.flag)
    || (flags.length ? undefined : groups.find(group => /m3u8/i.test(group.flag)) || groups[0]);
  if (!selected) return [];
  const entries = entities(selected.text).split('#').map((part, index) => {
    const separator = part.indexOf('$');
    let address = separator < 0 ? part : part.slice(separator + 1);
    // Older XML feeds use title$url$flag. Only remove a known line flag;
    // dollar signs may otherwise be meaningful in a media URL or its token.
    const tail = address.lastIndexOf('$');
    if (tail >= 0 && [selected.flag, ...flags].filter(Boolean).includes(address.slice(tail + 1).trim())) {
      address = address.slice(0, tail);
    }
    return {
      title: separator < 0 ? String(index + 1) : plain(part.slice(0, separator)),
      url: link(address, provider.endpoint),
    };
  }).filter(entry => entry.url);
  const seen = new Set();
  return entries.flatMap((entry, index) => {
    const key = kind==='综艺' ? varietyKey(entry.title)||entry.title.normalize('NFKC').replace(/\s/g,'') : episodeKey(entry.title, index, entries.length, kind);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ key, title: entry.title || `第${key}集`, url: entry.url }];
  });
}

function unpack(text) {
  const clean = text.replace(/^\ufeff/, '').trim();
  if (clean.startsWith('{') || clean.startsWith('[')) {
    const root = JSON.parse(clean);
    if (Array.isArray(root)) return { rows: root, categories: [] };
    const rows = root?.list ?? root?.data?.list ?? (Array.isArray(root?.data) ? root.data : undefined);
    if (!Array.isArray(rows)) throw new Error('Unrecognized JSON catalog response');
    if (root.success === false || Number(root.code) < 0) throw new Error('Catalog rejected the request');
    return { rows, categories: asArray(root.class ?? root.data?.class) };
  }
  if (!clean.startsWith('<')) throw new Error('Catalog did not return JSON or XML');
  // Catalogs do not need DTDs. Reject declarations before entity expansion.
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(clean)) throw new Error('DTD declarations are not allowed in catalog XML');
  const root = xmlParser.parse(clean, true);
  const rss = root.rss ?? root.RSS;
  if (!rss || !Object.hasOwn(rss, 'list')) throw new Error('Unrecognized XML catalog response');
  return { rows: asArray(rss.list?.video), categories: asArray(rss.type?.ty) };
}

function decodeBody(body, contentType) {
  const prefix = body.subarray(0, 256).toString('ascii');
  const encoding = contentType.match(/charset\s*=\s*["']?([^\s;"']+)/i)?.[1]
    || prefix.match(/<\?xml[^>]+encoding\s*=\s*["']([^"']+)/i)?.[1]
    || (body[0] === 0xff && body[1] === 0xfe ? 'utf-16le' : body[0] === 0xfe && body[1] === 0xff ? 'utf-16be' : 'utf-8');
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(body);
  } catch {
    if (/^utf-?8$/i.test(encoding)) return new TextDecoder('gb18030', { fatal: true }).decode(body);
    throw new Error(`Unsupported or invalid catalog encoding: ${encoding}`);
  }
}

function requestURL(provider, options) {
  const url = new URL(provider.endpoint);
  if (!/^https:$/.test(url.protocol) || url.username || url.password) throw new Error('Catalog endpoint must be public HTTP(S) without credentials');
  const { mode = 'latest', query = '', ids, page = 1 } = options;
  if (!['latest', 'search', 'detail'].includes(mode)) throw new Error('Invalid catalog mode');
  if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) throw new Error('Invalid catalog page');
  for (const name of ['ac', 'wd', 'ids', 'pg']) url.searchParams.delete(name);
  url.searchParams.set('ac', String(provider.format).toUpperCase() === 'XML' || /\/at\/xml(?:\/|$)/i.test(url.pathname) ? 'videolist' : 'detail');
  if (mode === 'detail') {
    if (!Array.isArray(ids) || !ids.length || ids.length > 100) throw new Error('Detail requests require between 1 and 100 IDs');
    const cleanIds = ids.map(id => String(id).trim());
    if (cleanIds.some(id => !id || id.length > 128 || /[,\x00-\x1f]/.test(id))) throw new Error('Invalid catalog ID');
    url.searchParams.set('ids', [...new Set(cleanIds)].join(','));
  } else {
    url.searchParams.set('pg', String(page));
    if (mode === 'search') {
      if (typeof query !== 'string' || !query.trim() || query.length > 500) throw new Error('Search requires a nonempty query of at most 500 characters');
      url.searchParams.set('wd', query.trim());
    }
  }
  url.hash = '';
  return url;
}

/** Read one public catalog response. The caller owns provider allowlisting/SSRF checks. */
export async function fetchFeed(provider, options = {}) {
  const url = requestURL(provider, options);
  const requestedTimeout = options.timeoutMs ?? 12_000;
  if (!Number.isFinite(requestedTimeout) || requestedTimeout <= 0) throw new Error('Invalid catalog timeout');
  const timeoutMs = Math.min(requestedTimeout, MAX_TIMEOUT_MS);
  const args = [
    '--disable', '--silent', '--show-error', '--globoff', '--compressed',
    '--proto', '=http,https', '--max-redirs', '0', '--noproxy', '*',
    '--connect-timeout', String(Math.min(timeoutMs, 5_000) / 1000),
    '--max-time', String(timeoutMs / 1000), '--max-filesize', String(MAX_BYTES),
    '--header', 'Accept: application/json, application/xml, text/xml;q=0.9',
    '--user-agent', 'RanaCatalog/1.0',
    '--write-out', `${META_MARKER}%{http_code}\t%{content_type}`,
    '--url', url.href,
  ];
  let stdout;
  try {
    ({ stdout } = await runFile('/usr/bin/curl', args, {
      encoding: 'buffer', maxBuffer: MAX_BYTES + 16_384,
      timeout: Math.ceil(timeoutMs) + 250, killSignal: 'SIGKILL', signal: options.signal,
    }));
  } catch (error) {
    if (options.signal?.aborted || error.name === 'AbortError') throw new DOMException('Catalog request aborted', 'AbortError');
    if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || error.code === 63) throw new Error('Catalog response exceeds the 4 MiB limit');
    if (error.killed || error.code === 28) throw new Error('Catalog request timed out');
    throw new Error(`Catalog request failed (${error.code ?? 'transport error'})`);
  }
  const marker = stdout.lastIndexOf(Buffer.from(META_MARKER));
  if (marker < 0) throw new Error('Catalog response metadata is missing');
  const [status, contentType = ''] = stdout.subarray(marker + Buffer.byteLength(META_MARKER)).toString('utf8').split('\t');
  if (!/^2\d\d$/.test(status)) {
    const error = new Error('Catalog returned an unsuccessful status');
    if (/^[1-5]\d\d$/.test(status)) error.httpStatus = Number(status);
    throw error;
  }
  const body = stdout.subarray(0, marker);
  if (body.length > MAX_BYTES) throw new Error('Catalog response exceeds the 4 MiB limit');
  const { rows, categories } = unpack(decodeBody(body, contentType));
  const types = new Map(categories.map(type => [scalar(type.type_id ?? type.id ?? type['@_id']), plain(type.type_name ?? type.name ?? type)]));
  return rows.flatMap(row => {
    if (!row || typeof row !== 'object') return [];
    const externalId = scalar(row.vod_id ?? row.id).trim();
    const title = plain(row.vod_name ?? row.name ?? row.title);
    if (!externalId || !title) return [];
    const category = plain(first(row.type_name, row.type, types.get(scalar(row.type_id ?? row.tid))));
    const genres = plain(first(row.vod_class, row.class, category));
    const kind = kindFor(category, genres, row.type_id_1);
    const year = plain(row.vod_year ?? row.year).match(/(?:18|19|20|21)\d{2}/)?.[0] || '';
    return [{
      ...(/^[0-9]{5,10}$/.test(String(row.vod_douban_id || '')) ? {subjectId:String(row.vod_douban_id)} : {}),
      externalId, title, alias: plain(first(row.vod_sub, row.subname, row.alias)), kind, year,
      audio: plain(row.vod_lang ?? row.lang), area: plain(row.vod_area ?? row.area), actors: plain(row.vod_actor ?? row.actor),
      director: plain(row.vod_director ?? row.director),
      description: plain(first(row.vod_content, row.des, row.description, row.vod_blurb)),
      poster: link(first(row.vod_pic, row.pic, row.poster), provider.endpoint), genres,
      updated: timestamp(first(row.vod_time, row.last, row.updated, row.vod_time_add)),
      episodes: episodesFor(row, provider, kind),
    }];
  });
}
