# 部署指南 · 星屑文库（EdgeOne Pages，大陆可访问）

> 后端已从 Cloudflare Worker 迁移到 **EdgeOne Pages 边缘函数**（与前端同域，大陆稳定访问、不被墙）。
> 本仓库即部署源：`moone7/starlit-fanfic`，EdgeOne 项目已连接此仓库，push 到 `main` 会自动触发部署。

---

## 一、控制台里必须做的 3 件事

### 1. 设环境变量（核心，不设在密码门会永远进不去）

EdgeOne Pages 控制台 → 你的项目 → **设置 / 环境变量**，新增：

| 变量名 | 值 | 说明 |
|---|---|---|
| `PASSWORD_HASH` | 密码的 SHA-256 | 见下方「密码怎么算」。不填则密码门永远失败 |
| `GITHUB_TOKEN` | 有 `repo` 权限的 GitHub PAT | 用于「添加文章」写回本仓库。可用 `ghp_...` 那个 |
| `GITHUB_REPO` | `moone7/starlit-fanfic` | 文章写回目标仓库 |
| `GITHUB_PATH` | `data/articles.json` | 可省，默认即此值 |
| `GITHUB_BRANCH` | `main` | 可省，默认即此值 |

> ⚠️ 改完环境变量后，若部署未自动重跑，点一次「重新部署」。

### 2. 密码怎么算（PASSWARD_HASH）

在终端跑（把 `你的密码` 换成真实密码，默认是 `starlight`）：

```bash
printf '你的密码' | sha256sum
```

把输出的 64 位十六进制串填进 `PASSWORD_HASH`。
（默认密码 `starlight` 的哈希是 `1da0672bd372f181d79fd5391aaeda10d256ebfd95ddb09ab9b51e52affbdbfc`，可直接先用，之后务必改。）

### 3. 开通 KV（仅「访问记录」功能需要）

1. EdgeOne Pages 控制台 → **KV 存储** → 开通 → 新建命名空间（随意命名，如 `starlit`）。
2. 项目 → **设置 / 绑定** → 把该命名空间绑定到项目，**运行时变量名必须填 `STARLIT_KV`**（代码里写死的名字）。
3. 重新部署一次。

> 不绑 KV 也能跑：密码门、链接抓取、添加文章都正常；只是后台「访问记录」会显示空/回退提示。

---

## 二、验证部署是否成功

部署完成后，用你的 EdgeOne 域名（如 `xxx.edgeone.app`）测试：

```bash
# 1) 密码校验（应返回 {"ok":true}）
curl -XPOST https://你的域名/verify -H 'content-type: application/json' -d '{"password":"starlight"}'

# 2) 链接抓取（应返回抓取到的标题/正文）
curl "https://你的域名/fetch?url=文章链接"

# 3) 添加文章写回 GitHub（应返回 {"ok":true}，且仓库 data/articles.json 多一条）
curl -XPOST https://你的域名/articles -H 'content-type: application/json' \
  -d '{"article":{"id":"a_test","title":"测试","seriesId":null,"order":0,"fandom":"","cp":"","tags":[],"authorNote":"","cover":"✦","source":{"type":"manual","url":""},"updatedAt":"2026-07-16","content":"<p>hi</p>"}}'

# 4) 访问记录（绑了 KV 后应有数据）
curl https://你的域名/visit
```

---

## 三、本地管理后台 admin.html

仓库根目录的 `admin.html` 是**离线单文件后台**（数据存浏览器 localStorage，零网络请求）：
- 文章 / 合集增删改
- 站点设置（改密码会自动重算 SHA-256）
- 数据导入导出：导出标准 `articles.json`，覆盖仓库 `data/` 再推送即上线

本地预览：`python -m http.server` 后访问 `admin.html`，密码 `starlight`。

---

## 四、本地开发（可选）

想在本机跑后端逻辑，可用 EdgeOne 本地工具或等价方案：
- 把 `functions/` 目录当作边缘函数入口，配合同域前端调试。
- 设好上述环境变量后，前端 `CONFIG.BACKEND:true` 会自动走同域 `/verify` `/fetch` `/articles` `/visit`。

---

## 五、排查

| 现象 | 原因 | 解决 |
|---|---|---|
| 密码门永远进不去 | `PASSWORD_HASH` 没设 / 算错 | 按「二、2」重算并填入 |
| 添加文章失败 | `GITHUB_TOKEN`/`GITHUB_REPO` 没设或 token 无权限 | 检查环境变量，token 需 `repo` scope |
| 访问记录为空 | KV 未绑定或变量名不是 `STARLIT_KV` | 按「一、3」绑定 |
| 改了环境变量没生效 | 没重新部署 | 点「重新部署」 |
