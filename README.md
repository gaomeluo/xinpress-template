# 轻页 LitePress · 免数据库、带后台编辑的静态站模板

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/gaomeluo/litepress-template)

Hugo 静态站 + GitHub 仓库即数据库 + Cloudflare Pages 托管 + 自带浏览器文章后台。零服务器、零数据库、零月费，MIT 开源。

## 发布者：把本模板变成可一键部署的公开仓库

1. 把本目录推到你的 GitHub 公开仓库（例如 `gaomeluo/litepress-template`）
2. 仓库 Settings → 勾选 **Template repository**（这样客户也能用 `Use this template` 复制）
3. 把本 README 顶部按钮链接里的 `gaomeluo/litepress-template` 换成你的真实仓库名
4. 在产品官网 `product-site/index.html` 底部脚本里，把 `TEMPLATE_REPO` 改成同一个仓库名

## 客户：一键部署（约 3 分钟）

1. 点上方 **Deploy to Cloudflare** 按钮（或产品官网的按钮），Cloudflare 自动把模板复制到你的 GitHub 并创建 Pages 项目
   - 若手动连接：Build command `hugo --minify`，Output directory `public`，环境变量 `HUGO_VERSION` = `0.145.0`
2. 打开 `https://<你的域名>/editor/`，填 **仓库 `owner/repo`** + **GitHub PAT**，点「登录并进入」

保存文章 = 向仓库提交一次 commit → Cloudflare 自动重建 → 约 1 分钟上线。**部署后无需改任何代码。**

> 若想连「推仓库」都省掉：把仓库建好后，Cloudflare Pages 也支持从 GitHub Template 一键创建；本仓库设为 Template 后，点 `Use this template` 即可。

## GitHub PAT 怎么拿

| 方式 | 步骤 |
|---|---|
| Classic（推荐，最简单） | [点此创建](https://github.com/settings/tokens/new?scopes=repo&description=Static+Blog+Editor) → 勾选 `repo` → Generate token → 复制 `ghp_...` |
| Fine-grained | Settings → Developer settings → Fine-grained tokens → 仅选本仓库 → 勾 **Contents: Read & write** |

令牌只存在你本机浏览器的 `localStorage`，不经过本站服务器存储；Cloudflare Function 只做反代，且必须带令牌才放行。

## 主要能力

- 新建 / 编辑 / 删除文章，草稿与发布分离，改 slug 自动迁移文件
- Vditor 分屏 Markdown 编辑（CDN 不可用时自动降级为原生 textarea + 实时预览）
- 工具栏一键加格式、插入表格 / 代码块、本地图片上传入仓、明暗主题切换
- 本地自动草稿、字数统计、未保存离开提醒、Ctrl+S 发布 / Ctrl+Shift+S 存草稿
- 文章存 `content/posts/*.md`，前台由 Hugo 生成静态 HTML，含分类、标签、RSS、TOC

## 目录结构

```
├── hugo.toml                 # 站点名 / baseURL / 描述（改这里定制前台）
├── content/posts/            # 文章 Markdown（后台直接读写这里）
├── layouts/                  # 前台模板
├── static/css/style.css      # 前台样式
├── static/editor/            # 后台编辑器（index.html / editor.css / editor.js）
├── static/img/uploads/       # 后台上传的图片
└── functions/
    ├── api/v3/[[path]].js    # GitHub API 受控反代（白名单 + 强制令牌）
    ├── oauth-config.js       # 检测是否启用 OAuth
    └── auth*.js              # 可选 GitHub OAuth 登录
```

## 可选：换成 GitHub OAuth 登录

PAT 模式已能一键使用；若想让后台出现「GitHub 登录」按钮：

1. 去 GitHub → Settings → Developer settings → OAuth Apps → New OAuth App
   - Authorization callback URL：`https://<你的域名>/auth/callback`
2. 在 Cloudflare Pages → Settings → Environment variables 添加 `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`
3. 重新部署，后台即出现 OAuth 登录按钮

## 安全与限制

- `/api/v3` 已强制校验 Authorization 并限制路径白名单，但**任何拿到你 PAT 的人都能改仓库**，请勿泄露令牌
- 保存文章后需等 Cloudflare 重新构建（通常 1 分钟）才在前台可见
- 改 slug 会改变文章 URL，旧链接不会自动 301；如需保留请在 `functions/` 自行加重定向
- 图片以 base64 直接入仓，适合个人博客；大量图片建议改用图床或 R2
