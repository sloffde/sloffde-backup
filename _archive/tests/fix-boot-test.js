const fs = require('fs');
const p = '_archive/tests/test-v20-boot.js';
let s = fs.readFileSync(p, 'utf8');
const badStart = s.indexOf("  console.log('\\n[8] 管理后台标签按角色\\x27);");
if (badStart < 0) throw new Error('bad block not found');

const good = `  console.log('\\n[8] 管理后台标签按角色');
  {
    const sess = { user: { id: 'u1', email: 's@zju.edu.cn' } };
    const a = boot('index.html', { user_id: 'u1', role: 'manager' }, sess);
    await sleep(200);
    a.doc.querySelector('[data-view="admin"]').click();
    await sleep(80);
    const t = a.doc.getElementById('app').textContent;
    check('manager 后台有资料管理', /资料管理/.test(t));
    check('manager 后台有贡献审核', /贡献审核/.test(t));
    check('manager 后台无访问监控', !/访问监控/.test(t));
    check('manager 后台无用户与权限', !/用户与权限/.test(t));

    const b = boot('index.html', { user_id: 'u1', role: 'admin' }, sess);
    await sleep(200);
    b.doc.querySelector('[data-view="admin"]').click();
    await sleep(80);
    const t2 = b.doc.getElementById('app').textContent;
    check('admin 后台有用户与权限', /用户与权限/.test(t2));
    check('admin 后台有贡献审核', /贡献审核/.test(t2));
  }

  console.log('\\n[9] 我的文件视图');
  {
    const sess = { user: { id: 'u1', email: 's@zju.edu.cn' } };
    const { w, doc, errs } = boot('index.html', null, sess);
    await sleep(200);
    const menuBtn = doc.querySelector('#nav-more-menu [data-view="myfiles"]');
    check('更多菜单有「我的文件」', !!menuBtn);
    if (menuBtn) {
      menuBtn.click();
      await sleep(80);
      const t = doc.getElementById('app').textContent;
      check('渲染我的文件页', /我的文件/.test(t), t.slice(0, 60));
      check('有可见性说明', /只有你自己能看到/.test(t));
      check('有上传入口', !!doc.querySelector('[data-action="pf-upload"]'));
      check('脚本无错', errs.length === 0, errs.slice(0, 2).join(' | '));
    }
  }

  console.log('\\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
`;
s = s.slice(0, badStart) + good;
fs.writeFileSync(p, s);
console.log('repaired');
