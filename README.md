# 新页 XinPress · 免数据库、带 CMS 后台的静态站模板

Hugo 静态站 + GitHub 仓库即数据库 + Cloudflare Pages 托管 + 仿 WordPress 后台。零服务器、零数据库、零月费。

特性：
- **账号密码登录**（PBKDF2 + KV 会话），服务端托管 GitHub 凭证，客户端零令牌
- **仿 WordPress 后台**：文章、页面、分类标签、媒体库、主题切换、站点设置、修改密码
- **三套自适应主题**：企业官网 / 个人博客 / 单页落地，后台一键切换，图文可改
- **网站迁移向导**：输入老站网址，抓取内容并保留原 URL 路径

## 一键部署（约 5 分钟）

1. 点下方按钮，自动 fork 本模板到你的 GitHub 并创建 Cloudflare Pages 项目：

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/gaomeluo/xinpress-template)

2. 在 Cloudflare Pages 项目 `Settings → Functions` 里绑定一个 KV 命名空间（变量名 `XINPRESS_KV`）：
   - `Workers & Pages → KV → Create a namespace`，随便命名如 `XINPRESS_KV`
   - 回到 Pages 项目 → Settings → Functions → KV namespace bindings → Add binding，Variable name 填 `XINPRESS_KV`，选刚才建的命名空间

3. 在项目 `Settings → Environment variables` 添加两个 Secret：
   - `GITHUB_TOKEN` = 你的 GitHub Personal Access Token（勾选 `repo` 读写权限）
   - `GITHUB_REPO` = 你的仓库名 `owner/repo`（即第 1 步 fork 出来的仓库）

4. 打开 `https://<你的域名>/admin/`，首次访问创建管理员账号密码即可开始写作。

> 构建配置：Build command `hugo --minify`，Output directory `public`（Deploy 按钮会自动填好）。

## 保存即发布

后台保存 → 提交一次 GitHub commit → Cloudflare Pages 自动重建（约 1 分钟生效）。

若用 Deploy 按钮创建的项目已连 Git，天然自动重建；若用 wrangler 直接上传，可在仓库 `Settings → Secrets` 配置 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 并打开 `.github/workflows/deploy.yml` 自动部署。

## 老站迁移

后台「网站迁移」输入旧站网址，自动抓取正文与图片转成 Markdown，并写入 `url` 字段保留原链接；把老域名 CNAME 指向本站，访客网址不变。

## 目录结构

```
hugo.toml            Hugo 配置
data/site.json       站点设置 + 三套主题图文（后台可改）
content/posts/       文章 Markdown
content/pages/       独立页面
layouts/partials/themes/  corporate / blog / landing 三套主题模板
static/admin/        仿 WordPress 后台
static/css/          基础样式 + 三套主题样式
functions/           Cloudflare Pages Functions（鉴权 / 内容 / 媒体 / 迁移）
```
