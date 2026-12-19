'use strict';
/*
 * SLOFFDE MCP 核心（零第三方依赖）
 * 用 JSON-RPC 2.0 实现 Model Context Protocol 的 initialize / tools.list / tools.call。
 * 数据来自腾讯云 CloudBase 的 PostgreSQL REST + 云存储签名 URL（匿名只读，publishableKey 是公开 key）。
 */
const ENV = process.env.SLOFFDE_CB_ENV || 'bright-mongoose-d4frw1veb46b44c5';
// 公开的 anon publishableKey（与 study-resources/config.js 一致，不是管理密钥）
const DEFAULT_KEY = 'eyJhbGciOiJSUzI1NiIsImtpZCI6Ijc4OWFjOGJlLThmNjQtNDVjMS1iNTllLWRlMzFmMzJlMGYwOCJ9.eyJpc3MiOiJodHRwczovL2JyaWdodC1tb25nb29zZS1kNGZydzF2ZWI0NmI0NGM1LmFwLXNoYW5naGFpLnRjYi1hcGkudGVuY2VudGNsb3VkYXBpLmNvbSIsInN1YiI6ImFub24iLCJhdWQiOiJicmlnaHQtbW9uZ29vc2UtZDRmcncxdmViNDZiNDRjNSIsImV4cCI6NDEwMTM3Mjk0MiwiaWF0IjoxNzk3Njg5NzQyLCJub25jZSI6Ii1DVDMyTmw4VC1XNzJvQ1Z3SmVYN1EiLCJhdF9oYXNoIjoiLUNUMzJObDhULVc3Mm9DVndKZVg3USIsIm5hbWUiOiJBbm9ueW1vdXMiLCJzY29wZSI6ImFub255bW91cyIsInByb2plY3RfaWQiOiJicmlnaHQtbW9uZ29vc2UtZDRmcncxdmViNDZiNDRjNSIsIm1ldGEiOnsicGxhdGZvcm0iOiJQdWJsaXNoYWJsZUtleSJ9LCJyb2xlIjoiYW5vbiIsImlzX2Fub255bW91cyI6dHJ1ZSwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiYW5vbnltb3VzIiwicHJvdmlkZXJzIjpbImFub255bW91cyJdfSwidXNlcl9tZXRhZGF0YSI6eyJuYW1lIjoiQW5vbnltb3VzIn0sInVzZXJfdHlwZSI6IiIsImNsaWVudF90eXBlIjoiY2xpZW50X3VzZXIiLCJpc19zeXN0ZW1fYWRtaW4iOmZhbHNlfQ.jlERld-oor5le_XWRCk1EJEn8vAyIUSmOHBdhwSeMXaNthfEseexrxHsCJsd8QkZeQ_vcRZtHugTTn7ibBmtYgmgeQWobv8EsKNw2bnqwH2XiByf97hwO1JPmV04G_ahbf397sXYBmjvfvp4g3Tih6Xu3RfhDB9QqzBUvAVPIm2sCp6btSKbe-UdsyJPfL2EcJYZPSLeg8xKWHP_FgfJyE0nahk5RSTq-lCtHNa4cGTKU1NrU14EdFRw1n9mMOuq0HDjxXBK_OxGSZQCa9hwsklwVXeqXYkUKFJFpZPHBmC2B8C2xC27Xrm00I-Cqy0jaoRYs6Md0bGXYgbJIQC_sA';
const KEY = process.env.SLOFFDE_CB_KEY || DEFAULT_KEY;
const BUCKET = 'sloffde';
const BASE = `https://${ENV}.api.tcloudbasegateway.com`;
const SITE = 'https://sloffde-bright-mongoose-d4frw1veb46b44c5.webapps.tcloudbase.com/';
const VERSION = '20261219v34';
const ICP = '浙ICP备2026110391号';

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

function headers(extra) {
  return Object.assign({ 'Authorization': 'Bearer ' + KEY, 'Accept': 'application/json' }, extra || {});
}
async function rest(table, params) {
  const q = new URLSearchParams(params || {});
  const url = `${BASE}/v1/rdb/rest/${table}${q.toString() ? '?' + q : ''}`;
  const r = await fetch(url, { headers: headers() });
  const text = await r.text();
  if (!r.ok) throw new Error(`${table} 读取失败（HTTP ${r.status}）：${text.slice(0, 200)}`);
  try { return JSON.parse(text); } catch (e) { throw new Error(`${table} 返回非 JSON`); }
}
async function signedUrl(path, expiresIn) {
  if (!path) return '';
  const p = String(path).split('/').map(encodeURIComponent).join('/');
  const r = await fetch(`${BASE}/v1/storages/object/sign/${BUCKET}/${p}`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ expiresIn: expiresIn || 1800 })
  });
  if (!r.ok) return '';
  const d = await r.json().catch(() => ({}));
  return d.fullSignedURL || d.signedURL || d.url || '';
}
function pick(r) {
  return {
    id: r.id, title: r.title, doc_type: r.doc_type || null, grade: r.grade || null,
    subject: r.subject || null, chapter: r.chapter || null, academic_year: r.academic_year || null,
    description: r.description || '', tags: r.tags || '', file_name: r.file_name || null,
    file_size: r.file_size == null ? null : Number(r.file_size),
    folder_id: r.folder_id == null ? null : r.folder_id,
    status: r.status || null, created_at: r.created_at || null
  };
}
function match(r, kw) {
  if (!kw) return true;
  const k = String(kw).toLowerCase();
  return [r.title, r.description, r.tags, r.subject, r.grade, r.author, r.file_name, r.chapter, r.doc_type, r.academic_year]
    .some(v => String(v || '').toLowerCase().includes(k));
}
const cap = n => Math.max(1, Math.min(Number(n) || 20, 100));

const TOOLS = [
  {
    name: 'site_info',
    description: '获取 SLOFFDE 学习资料共享平台的基本信息、网站地址、备案号与可用的 MCP 工具说明。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'site_stats',
    description: '统计平台收录的资料数、科目数、文件夹数、题库数与按类型的资料分布。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'list_subjects',
    description: '列出平台所有科目与所属年级，可按年级筛选。',
    inputSchema: { type: 'object', properties: { grade: { type: 'string', description: '年级，如 大一 / 大二 / 大三 / 通用；不填返回全部' } } }
  },
  {
    name: 'list_folders',
    description: '列出资料归档文件夹，可按科目或文档类型筛选。',
    inputSchema: { type: 'object', properties: { subject: { type: 'string', description: '科目名称（可选）' }, doc_type: { type: 'string', description: '历年题 / 学习笔记（可选）' } } }
  },
  {
    name: 'search_resources',
    description: '按关键词、文档类型、年级、科目检索学习资料，返回资料元数据列表。这是最常用的工具。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词：标题 / 科目 / 章节 / 知识点 / 文件名' },
        doc_type: { type: 'string', description: '历年题 / 学习笔记 / 其他资料（可选）' },
        grade: { type: 'string', description: '年级（可选）' },
        subject: { type: 'string', description: '科目（可选）' },
        limit: { type: 'number', description: '返回条数，1-100，默认 20' }
      }
    }
  },
  {
    name: 'get_resource',
    description: '按资料 id 获取详情，并生成一个有效期内的文件下载直链（签名 URL）。',
    inputSchema: { type: 'object', properties: { id: { type: 'number', description: '资料 id，可由 search_resources 获得' } }, required: ['id'] }
  },
  {
    name: 'list_quiz_banks',
    description: '列出可用于交互式刷题的历年题题库（题目数量、科目、年级），默认不返回题目全文。',
    inputSchema: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: '科目（可选）' },
        include_questions: { type: 'boolean', description: '是否附带题目全文，默认 false' },
        limit: { type: 'number', description: '返回条数，1-100，默认 20' }
      }
    }
  }
];

async function runTool(name, args) {
  const a = args || {};
  switch (name) {
    case 'site_info':
      return {
        name: 'SLOFFDE · 本科医学生学习资料共享平台',
        organization: '医学院学生会学术实践部',
        site: SITE, icp: ICP, version: VERSION, backend: '腾讯云 CloudBase',
        mcp_transports: ['stdio', 'streamable-http'],
        tools: TOOLS.map(t => t.name),
        note: '只读接口，返回公开资料元数据；文件下载链接为限时签名 URL。'
      };
    case 'site_stats': {
      const [res, sub, fol, banks] = await Promise.all([
        rest('resources', { select: 'id,doc_type' }), rest('subjects', { select: 'id' }),
        rest('folders', { select: 'id' }), rest('quiz_banks', { select: 'id' })
      ]);
      const byType = {};
      res.forEach(r => { const k = r.doc_type || '其他'; byType[k] = (byType[k] || 0) + 1; });
      return { resources: res.length, subjects: sub.length, folders: fol.length, quiz_banks: banks.length, by_doc_type: byType };
    }
    case 'list_subjects': {
      let rows = await rest('subjects', { select: 'id,grade,name,sort_order', order: 'grade.asc,sort_order.asc' });
      if (a.grade) rows = rows.filter(r => r.grade === a.grade);
      return { total: rows.length, subjects: rows };
    }
    case 'list_folders': {
      let rows = await rest('folders', { select: '*' });
      if (a.subject) rows = rows.filter(r => r.subject === a.subject);
      if (a.doc_type) rows = rows.filter(r => r.doc_type === a.doc_type);
      return { total: rows.length, folders: rows.slice(0, 100).map(r => ({ id: r.id, name: r.name, parent_id: r.parent_id, doc_type: r.doc_type, grade: r.grade, subject: r.subject })) };
    }
    case 'search_resources': {
      let rows = await rest('resources', { select: '*' });
      rows = rows.filter(r => (r.status || 'published') === 'published' || r.status == null);
      if (a.doc_type) rows = rows.filter(r => r.doc_type === a.doc_type);
      if (a.grade) rows = rows.filter(r => r.grade === a.grade);
      if (a.subject) rows = rows.filter(r => r.subject === a.subject);
      rows = rows.filter(r => match(r, a.query));
      const total = rows.length;
      const out = rows.slice(0, cap(a.limit)).map(r => Object.assign(pick(r), { site_url: SITE + '?q=' + encodeURIComponent(r.title || '') }));
      return { total, returned: out.length, resources: out, hint: '拿到 id 后可用 get_resource 获取下载直链。' };
    }
    case 'get_resource': {
      if (a.id == null) throw new Error('缺少参数 id');
      const rows = await rest('resources', { select: '*', id: 'eq.' + Number(a.id) });
      if (!rows.length) return { error: '未找到该资料', id: a.id };
      const r = rows[0];
      return Object.assign(pick(r), {
        download_url: await signedUrl(r.file_path),
        file_path: r.file_path || null,
        site_url: SITE + '?q=' + encodeURIComponent(r.title || ''),
        note: 'download_url 为限时签名链接，约 30 分钟内有效。'
      });
    }
    case 'list_quiz_banks': {
      let rows = await rest('quiz_banks', { select: '*' });
      if (a.subject) rows = rows.filter(r => r.subject === a.subject || r.title === a.subject);
      const out = rows.slice(0, cap(a.limit)).map(r => {
        const o = { id: r.id, resource_id: r.resource_id, title: r.title, subject: r.subject || null, grade: r.grade || null, question_count: Array.isArray(r.questions) ? r.questions.length : 0, site_url: SITE + '#papers' };
        if (a.include_questions) o.questions = r.questions;
        return o;
      });
      return { total: rows.length, returned: out.length, quiz_banks: out };
    }
    default:
      throw new Error('未知工具：' + name);
  }
}

// JSON-RPC 2.0 分发；返回 null 表示“通知类消息，无需响应”
async function handleRpc(msg) {
  if (!msg || msg.jsonrpc !== '2.0' || !msg.method) return { jsonrpc: '2.0', id: msg && msg.id, error: { code: -32600, message: 'Invalid Request' } };
  const id = msg.id;
  const ok = result => id === undefined ? null : { jsonrpc: '2.0', id, result };
  const err = (code, message) => id === undefined ? null : { jsonrpc: '2.0', id, error: { code, message } };
  try {
    switch (msg.method) {
      case 'initialize': {
        const p = (msg.params && msg.params.protocolVersion) || '';
        return ok({
          protocolVersion: PROTOCOLS.includes(p) ? p : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false }, resources: { subscribe: false, listChanged: false }, prompts: { listChanged: false } },
          serverInfo: { name: 'sloffde', version: VERSION },
          instructions: 'SLOFFDE 学习资料库只读 MCP 服务。先用 search_resources 找资料，再用 get_resource 拿下载直链。'
        });
      }
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: TOOLS });
      case 'tools/call': {
        const p = msg.params || {};
        if (!p.name) return err(-32602, '缺少 tools/call 的 name');
        const data = await runTool(p.name, p.arguments);
        return ok({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }], isError: false });
      }
      case 'resources/list': return ok({ resources: [] });
      case 'resources/templates/list': return ok({ resourceTemplates: [] });
      case 'prompts/list': return ok({ prompts: [] });
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null;
      default:
        return err(-32601, 'Method not found: ' + msg.method);
    }
  } catch (e) {
    return err(-32000, String(e && e.message || e));
  }
}

module.exports = { handleRpc, runTool, TOOLS, BASE, SITE, VERSION, ENV };
