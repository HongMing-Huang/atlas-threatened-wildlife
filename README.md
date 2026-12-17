# Atlas · 全球受威胁物种监测

Atlas 是一个**公益、非商业**的全球受威胁动物探索平台。它把 GBIF 的分布记录、Wikidata 与 IUCN Red List 的保护等级、Wikimedia Commons 的授权图片，收敛到一张可交互的 3D 地球和一份可引用的物种档案里。

- 在线体验：https://atlasdemo.traesite.cn
- 产品需求：[docs/PRD.md](docs/PRD.md)
- 研究笔记与设计资料：[docs/README.md](docs/README.md)

> 本项目仅限**非商业用途**，代码采用 PolyForm Noncommercial License 1.0.0。数据与图片遵循各自来源的许可证，详见[许可证与数据使用](#许可证与数据使用)。

## 这是什么

保护数据并不少，缺的是「被看见」和「被理解」。Atlas 不做物种百科，而是先回答三个问题：

1. **全球哪里最紧迫？** 地球上的光点按保护等级着色，陆地按区域紧迫度着色。
2. **这只动物为什么受威胁？** 点击光点打开物种档案，查看等级、记录数、分布国家、栖息地、主要威胁和来源链接。
3. **这些数字可信吗？** 每个视图都绑定一个不可变发布版本，排行榜、档案和变化记录都能追溯到同一份快照。

## 核心能力

- **3D 地球探索**：拖拽旋转、滚轮缩放、自动旋转；点击光点附近的任意位置即可选中物种，点击国家筛选区域。
- **物种档案**：保护等级、GBIF 记录数、国家分布、栖息地、威胁、变化历史、图片署名与 IUCN / GBIF 外链。
- **排行榜**：按国家、物种、类群三个维度排序；地区紧迫度采用可解释的 `3×CR + 2×EN + 1×VU`。
- **版本变化**：对比两次发布之间的等级变化，标注来源升级、来源变更、重新评估等原因。
- **开放数据**：查看发布历史、来源构成、图片覆盖、同步健康度，并导出 CSV 清单。
- **方法透明**：数据来源、评分规则、同步节奏、已知限制和 API 接口全部公开。
- **中英双语**：EN / 中文即时切换；`Atlas` 名称保持不翻译。
- **低带宽友好**：列表与表格可替代地球完成同样的查找；图片占位、gzip、ETag 与长缓存减少等待。

## 数据来源

| 来源 | 用途 | 许可与说明 |
| --- | --- | --- |
| [GBIF](https://www.gbif.org) | 分类主干、观测数量、国家分布、代表性坐标 | 观测记录沿用各数据集许可证（CC0 / CC BY / CC BY-NC 等） |
| [Wikidata P141](https://www.wikidata.org/wiki/Property:P141) | 未配置 IUCN 令牌时的保护等级镜像 | CC0，社区维护，可能落后于最新评估 |
| [IUCN Red List API](https://api.iucnredlist.org) | 配置令牌后的权威保护等级 | 遵循 IUCN 使用条款；仅限非商业保护用途，需署名与引用 |
| [Wikimedia Commons](https://commons.wikimedia.org) | 物种图片回退（经 Wikidata P18） | 逐文件 CC0 / CC BY / CC BY-SA，档案内展示署名 |
| [iNaturalist](https://www.inaturalist.org)（经 GBIF） | 物种档案的主要图片 | 逐图 CC0 / CC BY / CC BY-SA / CC BY-NC，档案内展示署名 |

同步管线会为每个物种抓取 GBIF 分类与观测、按优先级选择保护等级来源，并把图片下载、压缩后打包为同源资源，避免依赖第三方图床。

## 技术栈

- **前端**：React 19、Vite 8、React Router、nuqs、react-globe.gl / three.js、lucide-react
- **后端**：Node.js 20、Hono、PostgreSQL 16、pg
- **数据**：TypeScript 适配器（GBIF、Wikidata、Wikimedia Commons、IUCN）
- **工程**：pnpm workspace、Vitest、Docker、esbuild 自包含生产包

## 仓库结构

```text
Atlas/
├── apps/
│   ├── api/                 # Hono API、数据库 schema、同步与发布脚本、生产服务器
│   │   ├── scripts/         # setup / seed / sync / snapshot / SEO / 生产构建
│   │   └── src/             # server.ts、prod-server.ts、snapshot-api.ts 等
│   └── web/                 # React + Vite 单页应用
│       └── src/
│           ├── components/  # 地球、物种列表、档案卡、概览卡、外壳
│           ├── pages/       # 探索、排行、变化、方法、数据
│           ├── lib/         # API 客户端、i18n、格式化、SEO
│           └── styles/      # 设计令牌与页面样式
├── packages/
│   └── data/                # GBIF / Wikidata / Commons / IUCN 适配器与同步逻辑
├── docs/                    # PRD、研究笔记、设计参考
├── fixtures/                # 种子数据
├── Dockerfile
├── docker-compose.yml
└── site.config.json
```

## 本地运行

环境要求：Node.js 20+、pnpm 10+、PostgreSQL 16。

```bash
pnpm install

# 1. 配置环境变量
cp apps/api/.env.example apps/api/.env
# 编辑 DATABASE_URL、DATABASE_ADMIN_URL，按需填写 ATLAS_ADMIN_TOKEN / IUCN_API_TOKEN

# 2. 创建数据库并写入基础目录
pnpm db:setup
pnpm seed

# 3. 同时启动 Web 与 API
pnpm dev:all
```

- Web：http://localhost:5173
- API：http://localhost:8787

`pnpm seed` 会写入种子物种并生成一份基线发布，打开页面即可看到完整界面。需要真实 GBIF / Wikidata / IUCN 数据时再执行 `pnpm sync`（耗时较长，可配置 IUCN 令牌）。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 仅启动 Web |
| `pnpm dev:api` | 仅启动 API |
| `pnpm dev:all` | 同时启动 Web 与 API |
| `pnpm db:setup` | 创建数据库并应用 schema |
| `pnpm seed` | 写入种子物种与基线发布 |
| `pnpm sync` | 全量同步 GBIF / Wikidata / IUCN 数据并发布新版本 |
| `pnpm discover` | 从 GBIF 发现新的候选物种 |
| `pnpm test` | 运行全部测试 |
| `pnpm build:prod` | 构建 Web、生产服务器、快照与图片包 |
| `pnpm start:prod` | 本地运行生产构建 |
| `pnpm docker:up` | 使用 Docker Compose 启动 |

## 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | 是 | PostgreSQL 连接串；生产环境存在时切换为实时数据库模式 |
| `DATABASE_ADMIN_URL` | 本地初始化 | 用于创建数据库的管理连接 |
| `PORT` | 否 | API 端口，开发默认 `8787`，生产默认 `8000` |
| `ATLAS_ADMIN_TOKEN` | 否 | 策展令牌；未设置时所有写入接口关闭 |
| `IUCN_API_TOKEN` | 否 | IUCN Red List API 令牌；未设置时保护等级回退到 Wikidata P141 |
| `SYNC_INTERVAL_MINUTES` | 否 | 定时同步间隔，默认 `360`；设为 `0` 关闭调度 |

真实 `.env` 不应提交到仓库，`.gitignore` 已排除。

## 数据同步与发布

1. `sync` 逐个抓取目录内物种的 GBIF 分类、观测记录与国家分布。
2. 配置 IUCN 令牌时优先使用 IUCN 等级，否则使用 Wikidata P141。
3. 每次同步写入一个**不可变发布版本**，并生成等级变化条目与证据链接。
4. 排行、档案、变化页和导出都绑定该版本；分享链接不会随之后的数据漂移。
5. 敏感物种只保留代表性采样点，不公开精确坐标。

## 生产构建与部署

```bash
pnpm build:prod
pnpm start:prod
```

`build:prod` 会：

- 构建 Web 静态资源并生成可引用的物种静态页、sitemap、robots 与 llms.txt；
- 从数据库导出一份 `snapshot.json`，并把远程图片压缩、打包为同源图片包；
- 用 esbuild 生成自包含的 Node.js 20 生产服务器 `apps/api/dist/prod-server.js`。

生产服务器有两种模式：

- **快照模式**（无 `DATABASE_URL`）：只读，直接服务 `snapshot.json`、静态页面和图片包，适合公开演示。
- **数据库模式**（有 `DATABASE_URL`）：走完整 API，支持实时读取、策展写入与定时同步。

## API 概览

| 接口 | 说明 |
| --- | --- |
| `GET /api/meta` | 发布版本、等级构成、类群、国家、许可证、同步状态 |
| `GET /api/species` | 筛选与分页的物种目录 |
| `GET /api/species/:id` | 物种档案、威胁、国家、变化历史 |
| `GET /api/regions` | 国家紧迫度与代表物种 |
| `GET /api/points` | 地球使用的采样分布点 |
| `GET /api/leaderboard` | 国家 / 物种 / 类群排行 |
| `GET /api/comparison` | 两次发布之间的等级变化 |
| `GET /api/events` | 同步完成的 SSE 事件流 |
| `POST /api/sync` | 策展人手动同步（Bearer 令牌） |

## 国际化

- 语言状态保存在浏览器 `localStorage` 的 `atlas-lang`，默认英文。
- 导航、探索页、物种卡、地球提示、排行、变化、数据与方法页均已中英双语。
- 站点名称 `Atlas` 不参与翻译。
- 新增文案优先使用 `t(key)` 字典；长页面可使用 `tr(en, zh)` 就地双语。

## 许可证与数据使用

### 代码

本项目代码采用 **[PolyForm Noncommercial License 1.0.0](LICENSE.md)**，仅允许非商业用途，包括个人学习、研究、教学、慈善机构、教育机构、公共研究机构、环保组织与政府机构的使用。任何商业用途均需另行获得书面许可。

### 数据与图片

- **GBIF**：观测记录沿用各自数据集许可证，使用时请遵循 [GBIF 引用规范](https://www.gbif.org/citation-guidelines)。
- **Wikidata**：CC0。
- **IUCN Red List**：数据遵循 IUCN 使用条款，仅限非商业保护用途；本项目不在仓库中再分发 IUCN 原始数据，公开部署时请自行配置合法令牌。
- **Wikimedia Commons / iNaturalist**：逐图许可证，署名与许可证展示在对应物种档案中；再分发图片时请保留原始署名与许可。

仓库不包含数据库快照、图片缓存与生成的静态页面；这些内容由构建流程在本地生成。

## 参与

- 仅接受非商业用途的 Issue 与 Pull Request。
- 数据更正可通过站内「变化」页提交，需附来源链接并经过审核。
- 请勿提交受版权保护的图片、敏感物种精确坐标或任何密钥。

## 致谢

感谢 GBIF、IUCN、Wikidata、Wikimedia Commons 与 iNaturalist 提供开放的生物多样性数据与影像。
