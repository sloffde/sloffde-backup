/*
 * 迁移用户：把 WorkBuddy Cloud 的 17 个邮箱账号创建为 CloudBase 账号。
 * 个人版内部用户配额有限，因此除初始管理员外一律使用 externalUser；已验证 externalUser 可用用户名+密码登录。
 * 旧 UID -> email 的映射来自 profiles.first_seen_at 与终端用户 CreatedAt / site_visits.email 对齐。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const users = [
  ['2126922248282443776', 'zhn080725@163.com'],
  ['2127226416830349312', 'fqr20080329@qq.com'],
  ['2127241123654008832', '3098173720@qq.com'],
  ['2127242429554753536', '13042653338@163.com'],
  ['2127242626821263360', '2500375372@qq.com'],
  ['2127081149833416704', '2641701034@qq.com'],
  ['2127314593138085888', '3250105364@zju.edu.cn'],
  ['2127410510793015296', '283846589@qq.com'],
  ['2128379417209077760', 'madonglin666@qq.com'],
  ['2128389091262205952', '1136607715@qq.com'],
  ['2130651206895276032', '3412816990@qq.com'],
  ['2131710104079171584', '2971839192@qq.com'],
  ['2131929091517972480', '517185805@qq.com'],
  ['2131958034887344128', '18888911533@139.com'],
  ['2131969287542280192', 'xzt4131025@qq.com'],
  ['2132109602429341696', 'hannafang08@163.com'],
  ['2133155905074630656', '18667500725@163.com']
];
const knownPasswords = {
  '3250105364@zju.edu.cn': 'Sloffde@Test123',
  'fqr20080329@qq.com': 'Sloffde@U7nuM24chk'
};

function randomPassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let body = '';
  for (const b of crypto.randomBytes(12)) body += alphabet[b % alphabet.length];
  return 'Sloffde@' + body.slice(0, 10);
}

function cli(args) {
  const out = execFileSync('tcb.cmd', args, { cwd: ROOT, encoding: 'utf8', shell: true, windowsHide: true });
  const m = out.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('CLI 未返回 JSON: ' + out.slice(0, 300));
  return JSON.parse(m[0]);
}

const listed = cli(['user', 'list', '--json', '--limit', '50']);
const existing = new Map((listed.data || []).map(u => [u.Name, u.Uid]));
const mapping = [];

for (const [oldUid, email] of users) {
  const username = email.split('@')[0];
  let newUid = existing.get(username);
  let password = knownPasswords[email] || randomPassword();
  if (newUid) {
    if (!knownPasswords[email]) {
      cli(['user', 'update', newUid, '--password', password, '--json']);
    }
    console.log('existing', email, newUid);
  } else {
    const out = cli(['user', 'create', username, '--email', email, '--password', password, '--type', 'externalUser', '--json']);
    if (out.error) throw new Error(email + ': ' + out.error.message);
    newUid = String((out.Data && out.Data.Uid) || (out.data && out.data.Data && out.data.Data.Uid) || '');
    if (!newUid) throw new Error(email + ': 未拿到 UID: ' + JSON.stringify(out).slice(0, 300));
    console.log('created', email, newUid);
  }
  mapping.push({ oldUid, email, username, password, newUid, role: oldUid === '2127314593138085888' ? 'admin' : 'manager' });
}

fs.writeFileSync(path.join(ROOT, 'cloudbase', 'migration-mapping.json'), JSON.stringify(mapping, null, 2) + '\n');
const csv = ['email,username,temp_password,new_uid,old_uid,role']
  .concat(mapping.map(x => [x.email, x.username, x.password, x.newUid, x.oldUid, x.role].join(',')))
  .join('\n') + '\n';
fs.writeFileSync(path.join(ROOT, 'cloudbase', 'temp-passwords.csv'), csv);
console.log('done', mapping.length, 'users');
