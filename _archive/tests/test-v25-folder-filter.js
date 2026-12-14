/*
 * v2.5 回归：文件夹筛选——科目为空字符串（""）的文件夹不得在任何具体科目下显示。
 * 真实数据 id=13「习近平...历年题」subject="" 导致切到「系统解剖学」仍显示。
 */
const fs = require('fs');
const path = require('path');
const APP = fs.readFileSync(path.resolve(__dirname, '../../study-resources/app.js'), 'utf8');
let pass = 0, fail = 0;
function check(name, ok, extra) {
  ok ? (pass++, console.log('✓ ' + name)) : (fail++, console.log('✗ ' + name + (extra ? ' — ' + extra : '')));
}

// 从源码里抽出 visibleFolders 函数体，在受控作用域里执行，测真实逻辑
const m = APP.match(/function visibleFolders\(docType\) \{[\s\S]*?\n  \}/);
check('能提取 visibleFolders 函数', !!m);
if (m) {
  const factory = new Function('sortedChildren', 'state', m[0] + '\nreturn visibleFolders;');
  const folders = [
    { id: 13, name: '习近平历年题', grade: '大一', subject: '', doc_type: '历年题' },
    { id: 1, name: '系统解剖学', grade: '大一', subject: '系统解剖学', doc_type: '历年题' },
    { id: 2, name: '组织学', grade: '大一', subject: '组织学与胚胎学', doc_type: '历年题' },
    { id: 3, name: '大二诊断', grade: '大二', subject: '诊断学', doc_type: '历年题' }
  ];
  const sortedChildren = () => folders;
  function vf(grade, subject, docType) {
    const state = { folderId: '', grade, subject };
    return factory(sortedChildren, state)(docType).map(f => f.id);
  }

  // 核心回归：选具体科目时，subject="" 的文件夹必须隐藏
  check('选「系统解剖学」不含空科目文件夹(id13)', !vf('大一', '系统解剖学', '历年题').includes(13), JSON.stringify(vf('大一', '系统解剖学', '历年题')));
  check('选「系统解剖学」只含匹配的 id1', JSON.stringify(vf('大一', '系统解剖学', '历年题')) === '[1]', JSON.stringify(vf('大一', '系统解剖学', '历年题')));
  check('选「组织学与胚胎学」只含 id2', JSON.stringify(vf('大一', '组织学与胚胎学', '历年题')) === '[2]');
  // 全部科目时，未指定科目的文件夹可以显示（不误伤）
  check('「全部科目」仍显示 id13', vf('大一', '全部', '历年题').includes(13), JSON.stringify(vf('大一', '全部', '历年题')));
  // 年级过滤同理：空年级应隐藏
  check('选「大二」不含大一文件夹', !vf('大二', '全部', '历年题').includes(1));
  // 类型过滤不受影响
  check('类型过滤：学习笔记栏目不含历年题', !vf('大一', '全部', '学习笔记').includes(13));
  // 进入子文件夹时不按条件过滤（继承上级作用域）
  const subFactory = new Function('sortedChildren', 'state', m[0] + '\nreturn visibleFolders;');
  const inFolder = subFactory(() => folders, { folderId: '1', grade: '大二', subject: '诊断学' })('历年题');
  check('进入子文件夹后显示全部子项(4)', inFolder.length === 4);
}

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
