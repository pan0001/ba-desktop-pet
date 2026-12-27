// Build a local, read-only catalogue. No network and no asset copies.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createGunzip} from 'node:zlib';
import {selectModelAnimations} from '../../scripts/model-viewer.js';
import {furnitureInteraction} from '../../scripts/furniture-rules.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = path.join(root, 'test-results/asset-library');
const source = process.argv[2] ? path.resolve(process.argv[2]) : null;
const file = name => path.resolve(root, name);
const exists = name => Boolean(name && fs.existsSync(file(name)));
const read = name => JSON.parse(fs.readFileSync(file(name), 'utf8'));
const optional = (name, fallback) => exists(name) ? read(name) : fallback;
const count = values => new Set(values).size;
const sum = (list, value) => list.reduce((n, x) => n + value(x), 0);
const digest = data => createHash('sha256').update(data).digest('hex');
const issues = [];
function verify(name, sha, data) {
  if (!exists(name)) { issues.push('缺文件 · ' + name); return false; }
  if (sha && sha !== digest(data || fs.readFileSync(file(name)))) {
    issues.push('校验值不符 · ' + name);
    return false;
  }
  return true;
}

// The sampler's last key gives the real time span, including zero-length clips.
function glb(record, sha) {
  const buf = fs.readFileSync(file(record.file));
  verify(record.file, sha, buf);
  if (buf.toString('ascii', 0, 4) !== 'glTF' || buf.readUInt32LE(4) !== 2 ||
      buf.readUInt32LE(8) !== buf.length || buf.toString('ascii', 16, 20) !== 'JSON') {
    throw Error('Invalid GLB ' + record.file);
  }
  const end = 20 + buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.toString('utf8', 20, end));
  const times = new Map();
  function lastTime(index) {
    if (times.has(index)) return times.get(index);
    const a = gltf.accessors[index], view = gltf.bufferViews[a.bufferView];
    if (!view || view.buffer || a.componentType !== 5126 || a.type !== 'SCALAR' || a.sparse || !a.count) {
      throw Error('Unsupported animation sampler in ' + record.file);
    }
    const offset = (a.byteOffset || 0) + (view.byteStride || 4) * (a.count - 1);
    if (offset + 4 > view.byteLength) throw Error('Invalid key offset ' + record.file);
    const t = buf.readFloatLE(end + 8 + (view.byteOffset || 0) + offset);
    if (!Number.isFinite(t) || t < 0) throw Error('Invalid time in ' + record.file);
    times.set(index, t);
    return t;
  }
  const clips = (gltf.animations || []).map(a => ({
    name: a.name, duration: Math.max(0, ...a.channels.map(c => lastTime(a.samplers[c.sampler].input)))
  }));
  const names = new Set(clips.map(c => c.name));
  const missing = record.animations.filter(n => !names.has(n));
  const extra = clips.filter(c => !record.animations.includes(c.name)).map(c => c.name);
  if (missing.length || extra.length) issues.push(record.id + ' · ' +
    [missing.length && '目录多记 ' + missing.join('、'), extra.length && '目录漏记 ' + extra.join('、')].filter(Boolean).join(' / '));
  return {clips, missing, extra, bytes: buf.length, meshes: gltf.meshes?.length || 0,
    images: gltf.images?.length || 0, materials: gltf.materials?.length || 0};
}

const categories = [
  ['镜头', /_(?:cam(?:era)?\d*|cutinCam)(?:_|$)/i],
  ['技能演出', /_cut_?in/i], ['家具配套', /_my_/i],
  ['咖啡厅', /_(?:Cafe|Coffee)_/i], ['编队与抱起', /_Formation_|_pick_?up$/i],
  ['胜利', /_Victory_/i], ['倒地与战况', /_Vital_/i],
  ['EX 技能', /_Exs?\d*(?:_|$)/i], ['普通技能', /_Public\d*(?:_|$)/i],
  ['普攻阶段', /_Attack\d*(?:_|$)/i], ['换弹', /_Reload/i],
  ['移动与跳跃', /_Move\d*_|_Walk(?:_|$)/i],
  ['姿态与呼叫', /_(?:Normal|Stand|Kneel|Tactical)\d*_/i]
];
const classify = name => categories.find(([, re]) => re.test(name))?.[0] || '其他与道具';
const labels = {idle:'待机', walk:'行走', pickup:'抱起', reaction:'互动', down:'倒地', start:'胜利开始', end:'胜利结束'};
const students = read('assets/characters.json');
const imports = read('assets/media/student-imports.json');
const validation = new Map(read('assets/media/student-validation.json').models.map(m => [m.id, m]));
const school = read('assets/student-schools.json');
const packs = read('assets/resource-catalog.json').packs;
const seats = read('assets/furniture/seats.json').items;
const furnishings = read('assets/furniture/models.json');
const voices = read('assets/voices/catalog.json');
const invites = read('assets/voices/initiatives.json').students;
const old = read('assets/media/catalog.json');
const combat = optional('docs/combat-export-status.json', null);
const hasDuel = exists('scripts/duel-rules.js') && exists('assets/duel-exclusions.json');
const {duelClips} = hasDuel ? await import('../../scripts/duel-rules.js') : {};
const blocked = optional('assets/duel-exclusions.json', {}).blockedModels || {};
const idName = id => students.find(m => m.id === id)?.displayNames.zh || id;
const actions = [], lines = [], events = [], references = [];
const furnitureNames = {my_event065_chairmandesk:'会长办公桌', my_event20_prayerchair:'祈祷长椅',
  my_event058_icecreamtableset:'冰淇淋桌', my_event082_breakingwatermelon:'打西瓜'};
const reasons = {'scene-exceeds-desktop-viewport':'超出桌宠画面', 'character-below-floor':'姿势低于地面'};
const furniture = Object.values(furnishings.items).map(item => {
  const {clips, ...details} = glb(item, item.sha256);
  verify(item.thumbnail);
  const capacity = seats[item.id]?.capacity || 0;
  const name = furnitureNames[item.id] || item.names.zh;
  const matches = Object.entries(item.candidates || {}).map(([id, names]) => {
    const selected = furnitureInteraction(item, id);
    const active = Boolean(selected && seats[item.id]?.roles[id]);
    const reason = active ? '' : item.missingAnimations?.length ? '缺家具动作' :
      reasons[item.disabledInteractions?.[id]] || '未开放';
    const paired = seats[item.id]?.pairedClips?.[id];
    const student = students.find(m => m.id === id);
    for (const clip of names) if (!student?.animations.includes(clip)) issues.push(id + ' 缺学生动作 ' + clip);
    return {id, name:idName(id), names, active, reason, selected, paired};
  });
  return {id:item.id, name, label:item.names.zh, prefab:item.prefab, file:item.file, image:item.thumbnail,
    category:item.category, capacity, matches, clips, ...details};
});
const byStudent = new Map();
for (const f of furniture) for (const role of f.matches) {
  if (!byStudent.has(role.id)) byStudent.set(role.id, []);
  byStudent.get(role.id).push({...role, furnitureId:f.id, furnitureName:f.name});
}

const models = students.map(m => {
  const checked = validation.get(m.id);
  const {clips, ...details} = glb(m, checked?.sha256);
  const choices = selectModelAnimations(clips);
  const selected = Object.fromEntries(Object.entries(choices).filter(([, v]) => v).map(([k, v]) => [k, v.name]));
  const duel = duelClips?.(clips);
  const fight = !hasDuel ? '未加载对战规则' : blocked[m.id] ? '武器待修复' :
    duel.attack && duel.idle ? '可对战' : '未匹配普攻或待机';
  const bank = voices.students[m.studentId].languages;
  const name = m.displayNames.zh;
  const links = byStudent.get(m.id) || [];
  const schoolName = school.schools.find(s => s.id === String(school.studentSchools[m.kivoId]))?.name || '未分类';
  for (const clip of clips) {
    const used = Object.entries(choices).filter(([, chosen]) => chosen === clip).map(([k]) => labels[k]);
    if (fight === '可对战' && Object.values(duel).includes(clip)) used.push(clip.duration ? '对战匹配' : '对战静帧');
    if (links.some(s => s.active && [s.selected, s.paired].includes(clip.name))) used.push('家具匹配');
    actions.push({id:m.id, student:name, ...clip, category:classify(clip.name), used});
  }
  const card = 'test-results/student-preview/cards/' + m.id + '.png';
  const record = optional('test-results/student-preview/records/' + m.id + '.json', null);
  const legacy = old.students[m.studentId];
  verify(m.portrait);
  return {id:m.id, studentId:m.studentId, kivoId:m.kivoId, name, school:schoolName,
    aliases:[m.name, ...Object.values(m.displayNames), ...Object.values(m.fullNames || {})].join(' '),
    variant:m.variant, image:m.portrait, file:m.file, card:exists(card) ? card : null,
    review:record && {version:record.version, same:record.sha256 === checked?.sha256, errors:record.errors},
    art:exists(legacy?.portrait) ? legacy.portrait : null, clips:clips.length, selected,
    ex:clips.some(c => /_Exs\d*(?:_\d+)?$/i.test(c.name)), fight,
    attack:duel?.attack?.name, weapon:blocked[m.id]?.meshes, links, halo:m.haloMode, mouth:checked?.mouth,
    jp:bank.jp.length, cn:bank.cn.length, invites:invites[m.studentId]?.length || 0, ...details};
});

const files = new Map(voices.files.map(f => [f.file, f]));
for (const [id, bank] of Object.entries(voices.students)) {
  const student = imports.students[id].displayNames.zh;
  for (const [language, items] of Object.entries(bank.languages)) for (const line of items) {
    const sourceFile = files.get(line.file);
    if (!sourceFile) throw Error('Unknown recording ' + line.file);
    verify(line.file, sourceFile.sha256);
    lines.push({id, student, key:line.key, language, events:line.events, file:line.file, zh:line.text,
      ja:line.subtitles?.ja, en:line.subtitles?.en});
  }
  for (const e of invites[id] || []) {
    const keys = {};
    for (const [lang, pair] of Object.entries(e.languages)) {
      keys[lang] = [pair.invite, pair.reply].map(key => key && bank.languages[lang].find(l => l.id === key)?.key);
    }
    events.push({id, student, label:e.label, prompt:e.prompt, ...keys});
  }
}
const ui = read('assets/ui/catalog.json');
const graphics = [];
function addGraphic(type, name, image, sha) {
  if (verify(image, sha)) graphics.push({type, name, image});
}
for (const icon of Object.values(read('assets/emotions/catalog.json').icons)) addGraphic('情绪', icon.meaning, icon.file, icon.sha256);
for (const img of Object.values(ui.images)) addGraphic('界面', img.meaning, img.file, img.sha256);
for (const sprite of Object.values(ui.sprites)) graphics.push({type:'图集区域', name:sprite.meaning, image:sprite.file,
  rect:[sprite.x, sprite.y, sprite.width, sprite.height], key:sprite.name});
for (const item of Object.values(read('assets/furniture/catalog.json').items)) addGraphic('家具参考', item.name, item.icon);
for (const [id, student] of Object.entries(old.students)) {
  const name = imports.students[id]?.name || student.name;
  if (student.portrait && student.portrait.includes('/portraits/')) addGraphic('旧立绘', name, student.portrait);
  for (const halo of student.models.filter(m => m.type === 'halo')) {
    if (verify(halo.file)) references.push({name, file:halo.file, textures:halo.textures.filter(t => verify(t))});
  }
}
addGraphic('嘴型', '嘴型图集 8 × 8', 'assets/media/expressions/Character_Mouth_High.png');
const unavailable = imports.coverage.filter(m => m.installedInGame && m.status === 'unavailable').map(m => m.name);
const bankSummary = Object.entries(Object.groupBy(Object.values(packs), p => p.kind)).map(([kind, list]) => ({
  kind, packs:list.length, bytes:sum(list, p => p.size), expanded:sum(list, p => sum(p.files, f => f.size))
}));

// The archive schema stores prefabs and timelines before the large Unity object graph.
// Stop after the index, without converting int64 object IDs or reading gigabytes of particle trees.
async function combatIndex(entry) {
  const archive = 'assets/game-staging/combat/' + entry.group + '/combat.json.gz';
  if (!exists(archive)) return null;
  const input = fs.createReadStream(file(archive));
  const stream = input.pipe(createGunzip()).setEncoding('utf8');
  let prefix = '';
  try {
    for await (const chunk of stream) {
      prefix += chunk;
      const boundary = prefix.indexOf(',"objects":{');
      if (boundary >= 0) {
        const data = JSON.parse(prefix.slice(0, boundary) + '}');
        if (data.schemaVersion !== 1 || data.summary.group !== entry.group ||
            data.prefabs.length !== entry.prefabs || data.timelines.length !== entry.timelines) {
          throw Error('Archive and report disagree: ' + entry.group);
        }
        return {archive, names:data.prefabs.map(p => path.basename(p.path, '.prefab')),
          tracks:data.timelines.map(t => ({name:t.name, category:t.category, clips:t.clips.map(c =>
            [c.DisplayName, c.Start, c.Duration, c.binding])}))};
      }
      if (prefix.length > 8000000) break;
    }
  } finally { input.destroy(); stream.destroy(); }
  throw Error('Unexpected archive format ' + archive);
}
const fx = [];
if (combat) for (const entry of combat.students) {
  const index = await combatIndex(entry);
  fx.push({...entry, ...index, names:index?.names || [], tracks:index?.tracks || [],
    students:entry.modelIds.map(idName), runtime:entry.modelIds.some(id => combat.runtimeModels.includes(id))});
}
function originalLibrary(dir) {
  if (!dir) return null;
  const local = name => path.join(dir, name);
  const bundles = read(local('work/game-model-inventory.json')).bundles;
  const types = {}, rawClips = [];
  const unique = new Map();
  for (const group of ['model_furniture_bundles', 'ui_bundles']) {
    const folder = local('work/' + group);
    for (const name of fs.readdirSync(folder).filter(f => f.endsWith('.bundle'))) {
      const filename = path.join(folder, name);
      const previous = unique.get(name);
      if (previous && digest(fs.readFileSync(previous)) !== digest(fs.readFileSync(filename))) {
        throw Error('Conflicting bundle ' + name);
      }
      unique.set(name, filename);
    }
  }
  for (const b of bundles) {
    if (fs.statSync(local('work/model_furniture_bundles/' + b.file)).size !== b.bytes) throw Error('Changed bundle ' + b.file);
    for (const [key, n] of Object.entries(b.types)) types[key] = (types[key] || 0) + n;
    for (const name of b.animations) rawClips.push({name, bundle:b.file});
  }
  const uiRoot = local('outputs/BlueArchive_UI');
  const images = read(path.join(uiRoot, 'image_index.json'));
  const breakdown = Object.entries(Object.groupBy(images, item => item.category)).map(([category, list]) =>
    [category.replace(/^\d+_/, ''), list.length]).sort((a,b) => b[1] - a[1]);
  const conversions = ['student', 'furniture'].map(kind => {
    const all = read(local('work/desktop-' + kind + '-exports/coverage.json'));
    const good = all.filter(e => e.status === 'converted');
    return {all:all.length, converted:good.length, clips:sum(good, e => e.report.animations.length)};
  });
  return {groups:unique.size, modelBundles:bundles.length, uiBundles:read(path.join(uiRoot, 'summary.json')).bundles,
    types, rawClips, conversions, breakdown, images:images.length,
    fonts:fs.readdirSync(path.join(uiRoot, 'Fonts')).filter(f => /\.(otf|ttf)$/i.test(f)),
    gallery:pathToFileURL(path.join(uiRoot, '浏览UI资源.html')).href};
}

const raw = originalLibrary(source);
const galleries = [['student-preview','学生实机预览'], ['furniture-preview','家具实机预览']]
  .filter(([dir]) => exists('test-results/' + dir + '/index.html')).map(([dir, label]) => ['../' + dir + '/index.html', label]);
if (raw) galleries.push([raw.gallery, '解包 UI']);
const summary = {
  version:read('package.json').version, students:count(models.map(m => m.studentId)), models:models.length,
  avatars:count(models.map(m => m.image)), actions:actions.length, positive:actions.filter(c => c.duration > 0).length,
  distinctNames:count(actions.map(c => c.name)), furniture:furniture.length,
  furnitureClips:sum(furniture, f => f.clips.length), furniturePaired:furniture.filter(f => f.capacity).length,
  roles:sum(furniture, f => f.matches.filter(r => r.active).length), voiceFiles:files.size,
  uniqueAudio:count(voices.files.map(f => f.sha256)), invitations:events.length, locales:Object.keys(read('assets/locales/ui.json')).length,
  oldMissing:old.files.filter(f => !exists(f.path)).length, bankSummary, issues, unavailable
};
const data = {summary, galleries, hasDuel, models, actions, furniture, excluded:furnishings.excluded, lines, events, references,
  graphics, fx, particles:combat?.uniqueParticleSystems, textures:combat?.uniqueTextures, raw};
fs.mkdirSync(output, {recursive:true});
const save = (name, text) => fs.writeFileSync(path.join(output, name), text, 'utf8');
const template = fs.readFileSync(new URL('./asset-library.html', import.meta.url), 'utf8');
save('index.html', template.replace('/*ASSET_DATA*/null', () => JSON.stringify(data).replaceAll('<', '\\u003c')));
save('summary.json', JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
