# 星屑文库

一个温柔的、只属于你的同人文收藏地。黑色银河主题，支持密码门、昵称、作品/CP/标签筛选、系列合集、上一章/下一章、作者有话说、以及微博 / Lofter 链接抓取。

## 特性

- **视觉**：深空黑底 + 淡灰蓝点缀，Canvas 星空与毛玻璃卡片。
- **密码门**：访问前需输入密码与昵称。Demo 阶段为前端 SHA-256 校验；接入后端后升级为服务端校验。
- **标签筛选**：按作品、按 CP、按标签筛选文章。
- **合集**：系列作品可组成合集，合集内章节按序号排序。
- **上一章 / 下一章**：系列文章页自动显示相邻章节导航。
- **作者有话说**：每篇文章顶部可展示作者寄语。
- **添加文章**：支持粘贴微博 / Lofter 链接，后端抓取正文与排版（后端需部署 Cloudflare Worker）。
- **外部链接**：每篇文章保留原文链接，可跳转微博 / Lofter。

## 项目结构

```
fanfic-site/
├── index.html              # 入口页面（SPA）
├── preview.html            # 自动过门预览页（仅用于本地截图，可删）
├── assets/
│   ├── style.css           # 银河主题样式
│   ├── starfield.js        # Canvas 星空背景
│   └── app.js              # 路由、渲染、密码、抓取接口
├── data/
│   └── articles.json       # 文章数据与站点配置
├── scraper.js              # Node 抓取脚本（本地 / 云端跑）
├── worker.js                 # Cloudflare Worker 后端示例
└── README.md
```

## 默认密码

| 用途 | 密码 |
| --- | --- |
| 浏览（访客）密码 | `starlight` |
| 管理员密码 | `moonlight` |

可在「管理」后台直接修改这两项；修改后哈希仅存于服务端 D1，不再出现在前端源码。

## 本地预览

```bash
cd fanfic-site
python3 -m http.server 8080
# 打开 http://localhost:8080
```

密码：`starlight`。

## 部署到 GitHub Pages

1. 在 GitHub 新建一个空仓库（例如 `my-fanfic`）。
2. 把本目录推到仓库主分支：

```bash
git init
git add .
git commit -m "init: 星屑文库"
git branch -M main
git remote add origin https://github.com/你的用户名/my-fanfic.git
git push -u origin main
```

3. 仓库 → **Settings → Pages → Branch** 选择 `main` / `root`，保存。
4. 几分钟后访问 `https://你的用户名.github.io/my-fanfic/`。

> 如果你希望由 AI 直接推送，请提供一个 GitHub Personal Access Token（`repo` 权限），我可以帮你完成仓库创建和推送。

## 已接入后端：Cloudflare Workers + D1

本站当前已接入真实后端，数据（站点设置 / 合集 / 文章 / 评论 / 点赞 / 访客 / 文章单独密码）全部持久化在 Cloudflare **D1 数据库**，多人共享、刷新不丢、换设备可见。

- **后端地址**：`https://starlit.yeatszheng0916.workers.dev`
- **数据层**：`assets/app.js` 里的 `CONFIG.API_BASE` 已指向该地址。若留空，则回退到本浏览器 `localStorage`（仅单浏览器留存，演示用）。
- **后端代码**：`worker.js`（ES Module 格式），存储用 D1 表 `store(k, value)`，键为 `site` / `series` / `articles` / `visitors`。

### 自己重新部署后端

1. 安装 Wrangler：`npm install -g wrangler`（或本地 `npm i wrangler`）。
2. 在 Cloudflare 创建 D1 数据库（名称 `starlit`），得到 `database_id`。
3. 把 `database_id` 填进 `wrangler.toml` 的 `database_id` 字段。
4. 设置具备 **Workers + D1** 权限的 Cloudflare API Token，然后部署：

```bash
CLOUDFLARE_API_TOKEN=你的token npx wrangler deploy --name starlit
```

5. 部署完成后，将 `assets/app.js` 的 `CONFIG.API_BASE` 改为 `https://starlit.<你的子域名>.workers.dev`，提交推送即可。

> 站点首次启动会自动写入默认 `site` 配置；文章与合集可在「管理」后台或「添加文章」页录入。也可直接用 D1 的 `INSERT` 预先导入示例数据。

## 使用抓取脚本（Node）

如果你不想用 Worker，也可以本地运行抓取脚本，把微博 / Lofter 转成文章 JSON：

```bash
# 查看抓取结果
node scraper.js "https://weibo.com/xxxxx"

# 直接追加到 data/articles.json
node scraper.js "https://weibo.com/xxxxx" --append
```

> 微博 / Lofter 页面结构可能变化，且部分页面需要登录 Cookie 才能看到完整正文。抓取脚本用通用启发式提取，复杂页面可传入 `--cookie` 或进一步手动修正。

## 关于安全

- 浏览密码与管理员密码在服务端以 SHA-256 哈希存储于 D1，前端不再暴露明文或哈希。
- 管理员写操作通过前端携带的 `x-admin` 头识别。这是「熟人小圈层」级别的演示鉴权，并非生产级强鉴权（知道管理员密码者即可操作）。若面向公开大流量，建议额外加一层服务端会话 / JWT 校验。
- 不要把 GitHub Token 和 Cloudflare Token 写进代码仓库；Cloudflare Token 仅用于部署期，部署后可定期轮换。

## 示例数据

当前仓库内置 5 篇示例文章、2 个合集，可在确认效果后逐步删除或替换为你的真文。

---

星屑文库 · 愿你收藏的故事，都被温柔以待。
