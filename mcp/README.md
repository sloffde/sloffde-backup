# SLOFFDE MCP 接口

这是把「SLOFFDE 学习资料库」开放给 AI 客户端调用的接口，遵循 **Model Context Protocol（MCP）**。

一句话理解：配置好之后，用户在 Claude Desktop、Cursor、WorkBuddy 等支持 MCP 的 AI 里，直接用自然语言就能查本站资料（"帮我找系统解剖学的历年题"），AI 会自动调用下面的工具。服务是**只读**的，不会改动网站数据。

## 一、能调用什么（7 个工具）

| 工具 | 作用 | 主要参数 |
| --- | --- | --- |
| `site_info` | 站点信息、地址、备案号、工具清单 | 无 |
| `site_stats` | 资料数 / 科目数 / 文件夹数 / 题库数统计 | 无 |
| `list_subjects` | 列出年级与科目 | `grade`（可选） |
| `list_folders` | 列出归档文件夹 | `subject`、`doc_type`（可选） |
| `search_resources` | **按关键词检索资料**（最常用） | `query`、`doc_type`、`grade`、`subject`、`limit` |
| `get_resource` | 资料详情 + 限时下载直链 | `id` |
| `list_quiz_banks` | 可刷题的题库列表 | `subject`、`include_questions`、`limit` |

数据来源：腾讯云 CloudBase 的 PostgreSQL 与云存储，通过公开的 anonymous publishableKey 只读访问（不是管理密钥）。

## 二、用户怎么接（两种方式，选一种）

### 方式 A：远程 HTTP（推荐，不用装东西）

在 AI 客户端的 MCP 配置里添加：

```json
{
  "mcpServers": {
    "sloffde-http": {
      "type": "streamableHttp",
      "url": "https://bright-mongoose-d4frw1veb46b44c5-1546088574.ap-shanghai.app.tcloudbase.com/mcp"
    }
  }
}
```

端点由 CloudBase HTTP 云函数 `sloffde-mcp` 提供，网关路由 `/mcp`。支持 `initialize` / `tools/list` / `tools/call` / `ping`，以及 `notifications/initialized`（返回 202）。

### 方式 B：本地 stdio（需要 Node.js 18+）

```json
{
  "mcpServers": {
    "sloffde": {
      "command": "node",
      "args": ["C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/mcp/stdio-server.js"]
    }
  }
}
```

也可以直接跑 `node mcp/http-server.js` 在 `http://127.0.0.1:9000/mcp` 起本地 HTTP 服务。

## 三、直接验证（不需要 MCP 客户端）

```bash
# 1) 握手
curl -s -X POST '<MCP_URL>/mcp' -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}'

# 2) 列出工具
curl -s -X POST '<MCP_URL>/mcp' -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

# 3) 调用检索
curl -s -X POST '<MCP_URL>/mcp' -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"search_resources","arguments":{"query":"解剖","limit":3}}}'
```

`<MCP_URL>` 用上面的远程网关域名，或本地 `http://127.0.0.1:9000`。

## 四、文件说明

| 文件 | 用途 |
| --- | --- |
| `mcp-core.js` | MCP JSON-RPC 核心、工具定义、CloudBase 数据读取（零第三方依赖） |
| `stdio-server.js` | stdio 传输，供客户端以 command 方式拉起 |
| `http-server.js` | Streamable HTTP 传输，本地运行 / 云函数入口 |
| `mcp-config.example.json` | 可直接复制的客户端配置与 curl 示例 |
| `../cloudfunctions/sloffde-mcp/` | 部署到 CloudBase 的 HTTP 云函数（核心代码副本） |

改了 `mcp-core.js` 后，把副本同步到云函数目录并重新部署：

```bash
cp mcp/mcp-core.js mcp/http-server.js cloudfunctions/sloffde-mcp/
```

环境变量（可选）：`SLOFFDE_CB_ENV`、`SLOFFDE_CB_KEY`、`PORT`。
