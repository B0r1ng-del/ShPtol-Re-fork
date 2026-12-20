// Local-only inventory. Reference existing project files without duplicating textures.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = path.join(root, 'docs', 'hud-corners');
const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const native = read('public/assets/ui/native-autochess/layouts.json');
const ui = read('data/assets.json').ui;
const groups = [
  ['右侧 · 速度与暂停', 'ui/battleUi', { btn_speed_1x:'一倍速', btn_speed_2x:'二倍速', btn_pause:'暂停' }],
  ['左侧 · 退出候选', 'local/ui/battle', {btn_exit:'退出'}],
  ['战场 · 情报和暂停状态', 'ui/hudPanel', {
    bg_check_btn:'情报按钮底板', btn_check_player_normal:'我方情报', btn_check_player_unfold:'我方展开',
    btn_check_player_back:'我方返回', btn_check_enemy:'敌方情报', btn_check_enemy_unfold:'敌方展开', matte_pause:'暂停遮罩',
  }],
  ['战场 · 顶栏框架与阶段', 'ui/hudPanel', {
    bg_circle_left:'左端底板', bg_right:'右端底板', frame_left:'边框', frame_deco_box:'边框装饰',
    frame_mid_normal:'普通回合', frame_mid_boss:'领袖回合', bg_rest:'休整', bg_battle:'作战', bg_coop:'联防', bg_boss:'领袖',
  }],
  ['相关 · 观战与统计候选', 'local/ui/battle', {
    btn_ob_other:'观战他人',btn_return_self:'返回自己',icon_ob_other:'他人图标',icon_ob_self:'自己图标',
    icon_ob_player_quit:'观战退出',icon_btn_damage:'伤害统计',
  }],
  ['易混淆 · 非局内角落按钮', 'ui/native-autochess', {icon_setting_729014285560579326:'首页设置'}],
  ['易混淆 · 淘汰弹窗', 'local/ui/battle', {btn_continue:'淘汰后继续',btn_end:'淘汰后结束'}],
];
const nodes = [];
function visit(n) {
  if (n.image?.key) nodes.push(n);
  n.children?.forEach(visit);
}
Object.values(native.layouts).forEach(visit);
const result = [];
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
let html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>卫戍协议盟约 · 战场控件索引</title>
<style>
body{background:#10151a;color:#edf4f6;font:15px/1.55 system-ui;margin:4vw auto;padding:0 4vw;max-width:1250px}
h1{font-size:28px}h2{color:#6fdfc6;font-size:18px;margin:32px 0 12px}
section{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
a{color:inherit;background:#1d252d;padding:14px;text-decoration:none;border:1px solid #344450}
a:hover{border-color:#6fdfc6}img{width:100%;height:130px;object-fit:scale-down;display:block;background:#526068;margin-bottom:10px}
code,small{display:block;color:#b6c5ce;overflow-wrap:anywhere;margin-top:6px;font-size:12px}
</style><h1>战场控件索引</h1><p>点击查看项目内已有 PNG。下方记录原始尺寸与同名布局节点。候选只表示文件名相关，未确认显示位置。</p>
<p>尚未找到独立位图的状态包括局内设置、暂停后恢复、全屏切换和协议数据库。首页设置与淘汰弹窗素材仅供辨认。</p>`;
for (const [group, folder, keys] of groups) {
  html += '<h2>'+group+'</h2><section>';
  for (const [key,label] of Object.entries(keys)) {
    const url = '/assets/'+folder+'/'+key+'.png';
    const file = path.join(root, 'public', url);
    const buf = fs.readFileSync(file);
    if (buf.readUInt32BE(0) !== 0x89504e47) throw Error(url);
    const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20);
    const refs = nodes.filter(n => n.image.key === key || n.image.key.replace(/_-?\d{10,}$/, '') === key).map(n => n.path);
    const href = path.relative(dir,file).split(path.sep).join('/');
    result.push({group,label,key,url,width,height,manifestKey:Object.keys(ui).find(k=>ui[k]===url) || null,refs});
    html += `<a href="${href}"><img src="${href}" alt="${label}"><strong>${label}</strong> · ${width} × ${height}<code>${key}</code><small>${escape(refs.join(' · '))}</small></a>`;
  }
  html += '</section>';
}
fs.mkdirSync(dir,{recursive:true});
fs.writeFileSync(path.join(dir,'index.html'),html+'</html>');
fs.writeFileSync(path.join(dir,'inventory.json'),JSON.stringify(result,null,2)+'\n');
console.log(result.length,'PNG references verified');
