# Scripts Manager 部署指南

本指南介绍如何将基于 Next.js 16 与 SQLite (WAL) 的 Scripts Manager 安全部署到生产服务器。

## 安全架构概览

- **镜像与运行时**：多阶段离线构建基于 `node:22-alpine`，运行阶段使用非 root 用户 `nextjs`（UID/GID `1001`），通过 `exec node server.js` 作为 PID 1 响应 `SIGTERM`，保护 SQLite WAL 数据一致性。
- **容器加固**：`docker-compose.yml` 默认仅监听回环地址 `127.0.0.1:3000`，启用 `no-new-privileges:true`、`cap_drop: [ALL]`、`init: true` 与内置 `HEALTHCHECK`（`/api/health`）。
- **权限最小化**：`.env` 权限为 `600`，持久化目录 `data/` 与 `uploads/` 权限为 `700` 且属主为 `1001:1001`。
- **临时签名分发**：默认 `ALLOW_PUBLIC_SCRIPT_ACCESS=false`，所有 `iex (irm '<signed-url>')` 执行与文件下载均需通过后台生成临时 HMAC 签名链接。

---

## 方式一：自动部署脚本（推荐）

### 1. 服务器首次部署

```bash
curl -fsSLO https://raw.githubusercontent.com/xinhai-ai/scripts-manager/main/deploy.sh
chmod +x deploy.sh
sudo ./deploy.sh
```

脚本会自动完成：
- 安装或检测 Docker 与 Docker Compose（优先使用 `docker compose` 插件）
- 克隆或同步仓库到 `/opt/scripts-manager`
- 交互式无回显输入管理员强密码（>= 8 位、禁止弱密码），调用 `scripts/hash-password.mjs` 生成 `ADMIN_PASSWORD_HASH`，并随机生成 64 位十六进制 `JWT_SECRET`
- 以 `600` 权限写入 `.env`，以 `700` 权限与 `1001:1001` 属主初始化 `data/` 与 `uploads/`
- 构建镜像并启动容器（不会在终端回显密码）

### 2. 配置 GitHub Actions 自动验证与部署

工作流 `.github/workflows/deploy.yml` 包含两个阶段：
1. `verify`：在每次 push / PR 到 `main` 时执行 `npm ci`、`npx prisma generate`、`npm run lint`、`npm run typecheck`、`npm test` 和 `npm run build`。
2. `deploy`：仅在 `main` 分支推送且 `verify` 全部通过后执行 SSH 部署（不使用破坏性的 `git clean -fd`，保留 `.env`、`data/` 与 `uploads/`）。

在 GitHub 仓库的 **Settings -> Secrets and variables -> Actions** 中配置：

- `SERVER_HOST`：服务器 IP 或域名
- `SERVER_USER`：SSH 用户名（例如 `root` 或具备 Docker 权限的部署用户）
- `SERVER_SSH_KEY`：SSH 私钥
- `SERVER_PORT`：SSH 端口（可选，默认 `22`）

---

## 方式二：手动 Docker 部署

### 1. 准备代码与目录

```bash
cd /opt
git clone https://github.com/xinhai-ai/scripts-manager.git
cd scripts-manager

mkdir -p data uploads
chmod 700 data uploads
sudo chown -R 1001:1001 data uploads
```

### 2. 生成密钥与密码哈希

```bash
# 1) 生成管理员密码哈希（支持 Node 本地执行或临时容器执行）
npm run hash-password
# 若服务器未安装 Node，可使用容器生成：
# docker run --rm -it -v "$PWD/scripts/hash-password.mjs:/hash-password.mjs:ro" node:22-alpine node /hash-password.mjs

# 2) 生成至少 32 位高熵 JWT_SECRET
openssl rand -hex 32
```

### 3. 编写 `.env`

```bash
umask 077
cat > .env <<'EOF'
APP_URL=https://scripts.yourdomain.com
# Docker Compose 读取 .env 时请务必使用单引号包裹哈希值，避免 '$' 被变量展开
ADMIN_PASSWORD_HASH='scrypt$<saltHex>$<keyHex>'
JWT_SECRET=<替换为 openssl rand -hex 32 的输出>
TRUST_PROXY=true
MAX_UPLOAD_SIZE_BYTES=52428800
SIGNED_URL_TTL_SECONDS=3600
ALLOW_PUBLIC_SCRIPT_ACCESS=false
EOF
chmod 600 .env
```

> **重要说明**：
> - `APP_URL` 与 `JWT_SECRET` 在生产环境为必填项，缺失或使用弱 `JWT_SECRET`（少于 32 字符或常见默认值）时应用会拒绝启动。
> - 仅当反向代理（Nginx/Caddy）会覆写 `X-Real-IP` 与 `X-Forwarded-For` 时才将 `TRUST_PROXY` 设为 `true`，否则应保持 `false` 以防伪造 IP 绕过限流。

### 4. 构建并启动容器

```bash
docker compose up -d --build
docker compose logs -f
```

验证健康状态：

```bash
curl -fsS http://127.0.0.1:3000/api/health
```

### 5. 配置反向代理与 HTTPS（Nginx 示例）

由于容器端口绑定在 `127.0.0.1:3000`，外部流量应全部通过支持 TLS 的反向代理转发：

```nginx
server {
    listen 80;
    server_name scripts.yourdomain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name scripts.yourdomain.com;

    # 由 Certbot 或自管证书提供
    ssl_certificate /etc/letsencrypt/live/scripts.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/scripts.yourdomain.com/privkey.pem;

    # 需与 MAX_UPLOAD_SIZE_BYTES 保持一致（默认 50 MB）
    client_max_body_size 50m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
```

应用已在 `next.config.ts` 中输出全套安全响应头（`Content-Security-Policy`、`Strict-Transport-Security`、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Permissions-Policy`、`Cross-Origin-Opener-Policy: same-origin`）。

---

## 数据持久化与 WAL 安全备份

容器挂载以下宿主机目录：
- `./data` -> `/app/data`（SQLite 数据库 `dev.db` 及 WAL 文件 `dev.db-wal` / `dev.db-shm`）
- `./uploads` -> `/app/uploads`（用户上传文件）

### 为什么不能直接 `cp data/dev.db`？

应用启用了 SQLite **WAL（Write-Ahead Logging）** 模式（`PRAGMA journal_mode = WAL`）。在容器运行期间，最新提交的数据可能尚未 checkpoint 回主 `.db` 文件，直接复制 `dev.db` 会导致数据丢失或数据库损坏。

请务必使用 `sqlite3` 的在线热备命令 `.backup` 创建一致性快照：

```bash
# 安装 sqlite3（如未安装，Debian/Ubuntu）
sudo apt-get update && sudo apt-get install -y sqlite3

# 在线一致性备份 SQLite 数据库
sqlite3 /opt/scripts-manager/data/dev.db ".backup '/opt/backups/scripts-manager/dev.db.$(date +%Y%m%d_%H%M%S)'"
```

### 定时备份脚本示例

创建 `/opt/scripts-manager/backup.sh`：

```bash
#!/usr/bin/env bash
set -euo pipefail

DATE="$(date +%Y%m%d_%H%M%S)"
BACKUP_DIR="/opt/backups/scripts-manager"
mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

# 使用 SQLite .backup 执行 WAL 一致性在线备份（切勿使用 cp）
sqlite3 /opt/scripts-manager/data/dev.db ".backup '${BACKUP_DIR}/dev.db.${DATE}'"

# 备份上传文件
tar -czf "${BACKUP_DIR}/uploads.${DATE}.tar.gz" -C /opt/scripts-manager uploads

# 清理 30 天前的旧备份
find "${BACKUP_DIR}" -name "dev.db.*" -mtime +30 -delete
find "${BACKUP_DIR}" -name "uploads.*.tar.gz" -mtime +30 -delete
```

添加到 `crontab`（每天凌晨 2 点自动备份）：

```bash
0 2 * * * /opt/scripts-manager/backup.sh
```

---

## 常用运维命令

```bash
# 查看容器与健康检查状态
docker compose ps

# 实时查看日志
docker compose logs -f app

# 优雅重启（发送 SIGTERM，确保 SQLite WAL 安全关闭）
docker compose restart

# 手动拉取更新并重建
cd /opt/scripts-manager
git fetch origin main && git reset --hard origin/main
docker compose up -d --build --remove-orphans

# 停止服务
docker compose down
```

## 安全检查清单

1. 使用 `npm run hash-password` 配置 `ADMIN_PASSWORD_HASH`，勿在 `.env` 中保存弱密码或明文密码。
2. 确保 `.env` 权限为 `600`，`data/` 与 `uploads/` 权限为 `700`。
3. 保持 `ALLOW_PUBLIC_SCRIPT_ACCESS=false`，在后台按需签发临时 `iex (irm '<signed-url>')` 执行链接。
4. 仅通过 HTTPS 反向代理暴露服务，防火墙禁止外部直接访问 3000 端口。
5. 定期轮换 `JWT_SECRET`（轮换后所有历史会话与旧签名链接将立即失效）并定期验证 WAL 备份可恢复性。
