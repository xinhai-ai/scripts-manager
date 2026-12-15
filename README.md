# PowerShell Scripts Manager

一个基于 Next.js 16 的 PowerShell 脚本与文件管理系统，提供 Web 管理后台、分类与权限选项管理，以及基于临时 HMAC 签名链接的安全一键执行与分发能力。

## 功能特性

- **脚本与分类管理**：通过 Web 界面创建、编辑、删除、分类与排序 PowerShell 脚本，支持配置管理员权限提升（UAC）与执行策略绕过
- **临时签名分发**：默认通过带过期时间与作用域绑定的 HMAC 签名 URL 分发脚本、交互式菜单与上传文件（`iex (irm '<signed-url>')`），防止未授权公开枚举与跨资源重放
- **安全认证与防护**：
  - 支持 `scrypt` 密码哈希存储（`ADMIN_PASSWORD_HASH`）
  - 基于 `jose` 的 JWT（HS256）会话与数据库吊销列表（`RevokedToken`）
  - 登录与敏感接口速率限制、安全响应头（CSP、HSTS、X-Frame-Options、X-Content-Type-Options、Referrer-Policy、COOP、Permissions-Policy）
  - PowerShell 单引号字面量安全转义与 UTF-16LE Base64 编码，防范命令注入
  - 上传文件流式落盘、UUID 命名隔离、路径遍历防护与 RFC 5987 安全下载头
- **使用统计与监控**：统计脚本调用次数、历史记录，并提供 `/api/health` 健康检查端点
- **数据存储**：SQLite（启用 WAL 模式）+ Prisma 6.19.1 ORM

## 技术栈

- **框架**: Next.js 16 (App Router, Standalone 输出) + React 19
- **数据库**: SQLite (WAL 模式) + Prisma 6.19.1 ORM
- **认证与校验**: JWT (`jose`) + `crypto.scrypt` + `zod`
- **样式**: Tailwind CSS v4
- **语言与测试**: TypeScript 5 + Vitest 4

## 快速开始

### 1. 安装依赖

需要 Node.js 22 LTS 或更高版本：

```bash
npm ci
```

> **提示**：本项目锁定 **Prisma 6.19.1**（不兼容 Prisma 7.x）。

### 2. 生成密码哈希与配置环境变量

复制示例配置文件：

```bash
cp .env.example .env
```

使用内置工具生成 `ADMIN_PASSWORD_HASH`（要求密码至少 8 位且非弱密码）：

```bash
npm run hash-password
```

生成高熵 `JWT_SECRET`（生产环境要求至少 32 个字符）：

```bash
openssl rand -hex 32
```

编辑 `.env`：

```env
DATABASE_URL="file:./dev.db"
# 本地 Next.js 开发加载 .env 时会对 $ 做变量展开，请使用 \$ 转义；
# 在 Docker Compose .env 中请改用单引号：ADMIN_PASSWORD_HASH='scrypt$...'
ADMIN_PASSWORD_HASH="scrypt\$<saltHex>\$<keyHex>"
JWT_SECRET="<至少32位随机十六进制字符串>"
APP_URL="http://localhost:3000"
TRUST_PROXY="false"
MAX_UPLOAD_SIZE_BYTES="52428800"
SIGNED_URL_TTL_SECONDS="3600"
REQUIRE_SIGNED_ENTRY="false"
ALLOW_PUBLIC_SCRIPT_ACCESS="false"
```

### 3. 初始化数据库

```bash
npx prisma migrate deploy
npx prisma generate
```

### 4. 启动开发服务器与运行测试

```bash
npm run dev
```

常用开发校验命令：

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

访问 `http://localhost:3000` 并使用管理员密码登录。

## 使用方法

### 1. 管理脚本与文件

1. 登录后台管理界面（`/login` -> `/admin`）
2. 创建分类与 PowerShell 脚本，按需勾选 `Require Admin` / `Bypass Execution Policy`
3. 按需上传辅助文件（受 `MAX_UPLOAD_SIZE_BYTES` 限制）

### 2. 终端直连执行与自动临时签名

默认配置下（`REQUIRE_SIGNED_ENTRY=false` 且 `ALLOW_PUBLIC_SCRIPT_ACCESS=false`），你可以在任意 Windows PowerShell 终端**直接执行入口命令（无需打开网页）**，服务端会自动为该次终端会话签发短时 HMAC-SHA256 临时签名，用于保护下游菜单（`/s/menu/[lang]`）、脚本执行（`/api/run/[id]`）与文件下载（`/api/files/[id]`）。

**方式一：终端直接运行交互式菜单（推荐，无需访问网页）**

```powershell
iex (irm https://scripts.example.com)
# 或:
iex (irm https://scripts.example.com/s)
```

服务端会自动检测系统语言并下发带短时临时签名的菜单、脚本和文件会话凭据，终端全程无感执行，且过期后自动失效。

**方式二：分享限时单脚本 / 菜单签名命令**

若需将某个脚本或菜单限时分享给他人，可在后台选择有效期后点击「复制签名命令」：

```powershell
iex (irm 'https://scripts.example.com/api/run/<script-id>?exp=1760000000&sig=...')
```

> 签名链接默认有效期为 1 小时（`SIGNED_URL_TTL_SECONDS=3600`），可在 60 秒至 7 天之间调整。若希望禁止终端免签直连 `/` 和 `/s`（强制必须从后台签发入口链接），可设置 `REQUIRE_SIGNED_ENTRY=true`。

## 环境变量说明

| 变量名 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `DATABASE_URL` | 是 | `file:./dev.db` | Prisma SQLite 连接串（Docker 中为 `file:/app/data/dev.db`） |
| `ADMIN_PASSWORD_HASH` | 推荐 | 无 | `scrypt$<saltHex>$<keyHex>` 密码哈希，由 `npm run hash-password` 生成 |
| `ADMIN_PASSWORD` | 可选 | 无 | 仅在未设置 `ADMIN_PASSWORD_HASH` 时作为回退；生产环境禁止弱密码或少于 8 位 |
| `JWT_SECRET` | 生产必填 | 开发随机 | JWT 与 URL 签名根密钥，生产环境至少 32 位高熵随机字符 |
| `APP_URL` | 生产必填 | `http://localhost:3000` | 应用对外访问的完整 Origin（不含账号密码、查询参数和锚点） |
| `TRUST_PROXY` | 否 | `false` | 仅当部署在会覆写 `X-Real-IP` / `X-Forwarded-For` 的反向代理后设为 `true` |
| `MAX_UPLOAD_SIZE_BYTES` | 否 | `52428800` (50 MB) | 单文件上传上限（字节），硬上限 1 GB |
| `SIGNED_URL_TTL_SECONDS` | 否 | `3600` (1 小时) | 签名 URL 默认有效期（范围 60 ~ 604800 秒） |
| `REQUIRE_SIGNED_ENTRY` | 否 | `false` | 设为 `true` 时强制 `/` 和 `/s` 入口本身也必须携带预签名链接；默认 `false` 支持终端直接 `iex (irm ...)` 并自动签发下游临时签名 |
| `ALLOW_PUBLIC_SCRIPT_ACCESS` | 否 | `false` | 设为 `true` 时允许无签名访问下游脚本与文件端点，生产环境强烈建议保持 `false` |

## API 端点概览

### 健康检查与签名分发端点

- `GET /api/health` - 服务与数据库健康检查
- `GET /s` / `GET /s/en` / `GET /s/zh` - 交互式 PowerShell 菜单（默认需要签名或有效会话）
- `GET /api/run/[id]` - 返回封装后的 PowerShell 脚本并记录调用统计（默认需要签名或有效会话）
- `GET /api/files/[id]` - 下载上传文件（默认需要签名或有效会话，带安全 `Content-Disposition`）

### 管理端点（需要管理员会话认证）

- `POST /api/auth/login` - 登录并签发 `HttpOnly` JWT Cookie（受速率限制）
- `POST /api/auth/logout` - 登出并将当前 JWT `jti` 加入吊销表
- `GET /api/auth/check` - 检查当前登录状态
- `POST /api/sign` - 为菜单、指定脚本或文件签发临时 HMAC 签名 URL
- `GET/POST/PATCH/DELETE /api/scripts` - 脚本 CRUD
- `GET/POST/PATCH/DELETE /api/categories` - 分类 CRUD 与排序
- `GET/POST/DELETE /api/upload` - 上传文件管理
- `GET /api/stats` - 使用统计与执行历史

## 安全响应头

应用在 `next.config.ts` 中默认配置了以下响应头并禁用了 `X-Powered-By`：

- `Content-Security-Policy`（限制 `default-src 'self'`、`frame-ancestors 'none'`、`object-src 'none'` 等）
- `Strict-Transport-Security`（生产环境 `max-age=63072000; includeSubDomains; preload`）
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()`
- `Cross-Origin-Opener-Policy: same-origin`

## 部署与数据备份

完整的服务器部署、反向代理、HTTPS 与自动化 CI/CD 指南请参见 [DEPLOYMENT.md](./DEPLOYMENT.md)。

### SQLite WAL 模式安全备份

本项目对 SQLite 启用了 **WAL（Write-Ahead Logging）** 模式，直接 `cp data/dev.db` 在写入并发期间可能产生不一致或损坏的副本。请使用 SQLite 在线备份命令 `.backup`：

```bash
sqlite3 data/dev.db ".backup 'backup-dev.db'"
```

## 许可证

MIT
