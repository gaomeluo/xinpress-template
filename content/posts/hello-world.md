---
title: "你好，这是第一篇文章"
date: 2026-12-24T20:00:00+08:00
slug: hello-world
categories: ["随笔"]
tags: ["开始"]
cover: ""
draft: false
---

欢迎使用这套 **免数据库、带后台编辑的静态站**。

## 它怎么工作

- 文章以 Markdown 文件存在你的 GitHub 仓库 `content/posts/` 里，**GitHub 就是数据库**
- 打开 `/editor` 填一次 GitHub 令牌，即可在浏览器里新建、编辑、删除、发布文章
- 点「发布」会向仓库提交一次 commit，Cloudflare Pages 自动重新构建，约 1 分钟生效

## 写作语法

支持标准 Markdown，选中文字点工具栏即可加格式，无需手写符号：

- **加粗**、`行内代码`、[链接](https://example.com)、引用块
- 代码块：

```js
console.log('hello, static site');
```

去 `/editor` 试着改一改这篇文章吧。
