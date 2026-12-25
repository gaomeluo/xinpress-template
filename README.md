# 新页 XinPress · 免数据库、带 CMS 后台的静态站模板

Hugo 静态站 + GitHub 仓库即数据库 + Cloudflare Pages 托管 + 仿 WordPress 后台。零服务器、零数据库、零月费。

## 这套「标准系统」与「演示站」的区别

| 项目 | 演示站 `web.inurl.link` | 你安装的标准系统 |
|---|---|---|
| 右上角「模板预览 / 企业官网 / 个人博客 / 单页落地」按钮 | 有 | **没有**（构建产物中完全不含该代码） |
| 只读演示账号 `demo / demo123456` | 有 | **没有**（服务端不开启） |
| 管理员账号 | 已预置 | 首次打开 `/admin/` 自己创建 |
| 示例文章 / 头像 / 个人社交链接 / 评论仓库 | 演示内容 | 全部中性化，无演示者个人信息 |
| 站内链接新窗口打开 | 是（方便对比预览） | 否，仅站外链新窗口 |
| 单页 `/lxx/` 的 `noindex` | 有 | 无，可被搜索引擎收录 |

> 演示站与标准系统共用同一套程序，区别仅在于构建参数 `demo=true` 与部署环境变量 `DEMO_MODE=1`；这两项在标准系统默认关闭。

## 特性

- **账号密码登录**（PBKDF2 + KV 会话），服务端托管 GitHub 凭证，客户端零令牌
- **仿 WordPress 后台**：文章、页面、分类标签、媒体库、主题切换、站点设置、修改密码
- **三套自适应主题**：企业官网 / 个人博客 / 单页落地，后台一键切换，图文可改
- **可视化换肤 + 主题上传**：5 套预设配色、颜色选择器，也支持上传新页主题 ZIP 或 WordPress 主题 ZIP（提取配色生成兼容主题）
- **网站迁移向导**：输入老站网址，抓取内容并保留原 URL 路径
- **无损系统更新**：后台「↻ 系统更新」一键同步官方新版程序，自动保留全部设置、文章、图片与自定义主题
- **文章评论区**：Giscus（GitHub Discussions 驱动，免数据库），在后台「站点设置」填自己的仓库后开启

## 一键部署（约 5 分钟）

1. 点下方按钮，自动 fork 本模板到你的 GitHub 并创建 Cloudflare Pages 项目：

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/gaomeluo/xinpress-template)

2. 在 Cloudflare Pages 项目 `Settings → Functions` 里绑定一个 KV 命名空间（变量名 `XINPRESS_KV`）：
   - `Workers & Pages → KV → Create a namespace`，随便命名如 `XINPRESS_KV`
   - 回到 Pages 项目 → Settings → Functions → KV namespace bindings → Add binding，Variable name 填 `XINPRESS_KV`，选刚才建的命名空间
   - 建议同时在 `Settings → Environment variables` 添加 `SESSION_SECRET`（任意长随机字符串）以固定会话签名密钥

3. 在项目 `Settings → Environment variables` 添加两个 Secret：
   - `GITHUB_TOKEN` = 你的 GitHub Personal Access Token（勾选 `repo` 读写权限）
   - `GITHUB_REPO` = 你的仓库名 `owner/repo`（即第 1 步 fork 出来的仓库）

4. 打开 `https://<你的域名>/admin/`，首次访问创建管理员账号密码即可开始写作。

> 构建配置：Build command `hugo --minify`，Output directory `public`（Deploy 按钮会自动填好）。
> **不要**设置 `DEMO_SITE` / `DEMO_MODE` 变量，那是演示站专用开关。

## 保存即发布

后台保存 → 提交一次 GitHub commit → Cloudflare Pages 自动重建（约 1 分钟生效）。

若用 Deploy 按钮创建的项目已连 Git，天然自动重建；若用 wrangler 直接上传，可在仓库 `Settings → Secrets` 配置 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 并打开 `.github/workflows/deploy.yml` 自动部署。

## 系统更新（无损升级）

官方修复 bug 或发布新版本后，打开后台「↻ 系统更新」即可看到新版本与更新日志，点「立即更新」自动同步官方程序文件到你的仓库并触发 Cloudflare Pages 重建。

升级**只覆盖系统程序代码**（`layouts/`、`functions/`、`static/admin/`、`static/css/`、`static/images/`、`static/_headers`、`hugo.toml`、`data/version.json`、`.github/workflows/`），以下用户数据**绝对不会改动或删除**：

- `data/site.json`（站点设置、主题图文、导航与社交）
- `content/`（全部文章、页面、分类、标签）
- `static/uploads/`（后台上传的图片与媒体）
- `static/themes/`（上传或制作的自定义主题）
- `wrangler.toml`（你自己绑定的 KV 与站点名）

开发者发布新版本的方法：更新 `gaomeluo/xinpress-template` 的程序文件，并把 `data/version.json` 的 `version` 提高（如 `1.1.0` → `1.2.0`）、补充 `changelog`，客户后台即可收到更新提示。可通过 Pages 环境变量 `XINPRESS_UPSTREAM` 自定义上游仓库。

## 开启文章评论（可选）

默认关闭。要开启需：
1. 在自己的 GitHub 仓库启用 Discussions，并安装 [Giscus App](https://github.com/apps/giscus)
2. 到 [giscus.app](https://giscus.app/) 生成配置，得到 `repo / repoId / category / categoryId`
3. 在后台「站点设置 → 评论区」填入并勾选启用

## 替换示例图文

`data/site.json` 中的头像、封面、Logo、社交链接、导航、姓名、邮箱均为中性示例，可在后台「站点设置」直接修改；默认图位于 `static/images/`（`xinpress-avatar.svg`、`xinpress-logo.svg`、`default-cover.svg`），替换文件即可全站换图。

## 老站迁移

后台「网站迁移」输入旧站网址，自动抓取正文与图片转成 Markdown，并写入 `url` 字段保留原链接；把老域名 CNAME 指向本站，访客网址不变。

## 目录结构

```
hugo.toml            Hugo 配置（params.demo 默认 false）
data/site.json       站点设置 + 三套主题图文（后台可改）
content/posts/       文章 Markdown
content/pages/       独立页面
layouts/partials/themes/  corporate / blog / landing 三套主题模板
static/admin/        仿 WordPress 后台
static/css/          基础样式 + 三套主题样式
static/images/       产品自带默认封面 / 头像 / Logo
functions/           Cloudflare Pages Functions（鉴权 / 内容 / 媒体 / 迁移）
```
