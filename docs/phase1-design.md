# PJSK 本地 3D 角色查看器：架构规划与第一期（Phase 1）设计基线

> **文档状态**：已对齐确认（2026-12-25）
> **当前阶段**：Phase 1 —— 1:1 复刻标准试衣间核心 + 按需手动本地磁盘缓存
> **参考上游**：[StarMoe-org/Moesekai](https://github.com/StarMoe-org/Moesekai)（`web/src/lib/costume3d/`，AGPL-3.0）

---

## 1. 项目愿景与分期演进路线

本项目旨在构建一个运行于本地、体验流畅且支持离线收藏的《世界计划 缤纷舞台！feat. 初音未来》（Project SEKAI）**单人 3D 角色查看与摄影棚摆拍工具**。采用**分期演进、地基先行**的迭代策略：

| 阶段 | 定位 | 核心内容 |
|---|---|---|
| **Phase 1（当前基线）** | **标准试衣间 + 手动本地缓存** | 1:1 复刻线上标准角色换装、Toon 渲染与描边、入场/待机动作、SpringBone 物理防穿模、高清透明截图；新增**按需手动本地磁盘缓存**与**离线浏览模式**。 |
| **Phase 2** | **摄影棚捏脸与摆拍模式** | 开放脸部全量 BlendShape 表情滑条与预设、视线追踪（眼球朝向控制）、骨骼 Gizmo 手动摆 Pose、动作进度条逐帧定位、自定义打光方向与背景。 |

> **注**：原规划中的「多人同屏舞台」与「独立 3D MV 播放器」已拆分规划为独立姐妹项目，详见 [future-stage-mv-project.md](./future-stage-mv-project.md)。

---

## 2. 为后续扩展预留的核心架构契约

为了确保 Phase 2 的摄影棚摆拍能平滑接入，同时方便独立姐妹项目直接复用本项目的资产读取与穿搭数据层，Phase 1 代码实现遵守以下三条架构边界：

1. **角色实例封装（`CharacterActor`）**：
   * 将舞台中的角色封装为独立的 `CharacterActor` 类，内部自包含：`rootGroup`、`bodyRoot`、`rig`（骨骼哈希表）、`faceMeshes`（含 BlendShape 通道索引）、`motionPlayer`、`physics` 以及当前穿搭拥有的贴图引用。
   * 清晰分离「动作驱动层」「手动 Pose 覆盖层（Phase 2）」与「物理后处理层」，方便 Phase 2 无痛挂载骨骼 Gizmo 与表情滑条。
2. **穿搭状态与渲染引擎解耦（`LookState`）**：
   * 角色选择、换装规则解算（`resolveLook`）输出纯数据结构 `ResolvedLook`，不依赖任何 Three.js 对象，便于状态持久化、URL 同步及跨项目复用。
3. **本地优先的统一资源解析层（`AssetResolver`）**：
   * 渲染层不直接拼接线上 CDN URL，统一通过 `AssetResolver` 请求目录、JSON 文档、GLB 模型与贴图。
   * `AssetResolver` 内部遵循 **「查本地缓存索引 → 命中则读本地磁盘文件 → 未命中则读线上 CDN（不自动落盘）」** 的透明回退机制。

---

## 3. 上游数据源与资产格式规范

### 3.1 线上数据源
* **3D 导出资源站**：`https://storage.pjsk.moe/<region>/`（备用线路 `https://storage.exmeaning.com/<region>/`，官方支持 `CORS *`，界面需保留对 Moesekai / Team-Haruki 的致谢署名）。
* **支持区服**：`cn`（默认）、`jp`、`tw`、`kr`、`en`。
* **服装主数据与 2D 缩略图**：
  * 服装名称、部件 2D 缩略图 `assetbundleName`、来源（卡牌/商店等）、发布时间从主数据（`moe_costume.json` / 各服 masterdata）及中文翻译表获取，使得切换到日服等外服时仍可回退显示中文译名。

### 3.2 版本锁定与资产层级
1. **目录列表与版本锁定（`directory-listing` v1）**：
   * 请求 `<base>/<region>/costume/role/` 获取角色目录清单及当前 `published_version`。
   * 锁定本次会话线上读取根路径为 `<base>/<region>@<published_version>/`，避免单次会话内混用不同导出版本。
2. **角色目录（`costume/role/<characterId>-<unit>.json`，`costume-role` v1）**：
   * 包含该角色（Role）的体型标识 `figure`、专属肤色（`skin.default`、`skin.shadow1`）、试衣间动作资产映射 `motions`（`motion`、`face`、`motion_loop`、`face_loop`）、全部可用部件 `parts`（`body` / `hair` / `head`）、头饰配套默认发型表 `defaultHairs`、头饰与发型冲突互斥表 `notAvailable`。
3. **服装变体文档（`costume/<costumeNumber>`，`costume` v1）**：
   * 列出该套服装在可穿角色与各配色（`colorId`）下的具体部件 ID 与模型引用（`body`、`face`、`accessory` 及其配色贴图 `_C` / `_S` / `_H` 资产名、挂点 `attach`）。
4. **3D 模型部件（`costume-model` v2）**：
   * `model.glb`：标准 glTF 网格与骨骼，Unity 材质信息存储在 `material.userData.unity`（含 shader 名与 `_MainTex` / `_ShadowTex` / `_ValueTex` 对应的图片槽位索引）。加载 GLB 时使用 `LoadingManager.setURLModifier` 将内置图片 URI 拦截为 1×1 透明图，实际贴图按配色资产的 `sha256` 独立加载与缓存。
   * `components.json`（可选）：原 Unity Prefab 上的物理与约束组件（`UTJ.SpringManager`、`Sekai.SekaiSpringBone`、`SpringSphereCollider`、`SpringCapsuleCollider` 及四类 Unity Constraints）。
   * `<asset>@costume-optional-transform`（可选，仅 `head_optional` 头饰）：按当前脸型 ID 微调头饰的局部 `pos / rot / scale`。
5. **动作曲线（`costume-motion` v1 / `clip` v2）**：
   * 存储 Unity 原生 `AnimationClip` 曲线（`constant` 常量、`dense` 密集采样、`streamed` 分段三次多项式），通过骨骼路径或 BlendShape 通道名的 **CRC-32** 无符号哈希绑定目标。

---

## 4. Phase 1 标准试衣间核心规格

### 4.1 选择状态与换装规则（`look.ts`）
```ts
interface Costume3dSelection {
  server: "cn" | "jp" | "tw" | "kr" | "en"; // 默认 "cn"
  characterId: number;                       // 1 ~ 26
  unit: string;                              // 角色所属团体（虚拟歌手可切 piapro + 5 个支援团体）
  costumeNumber: number;                     // 服装编号
  colorId: number;                           // 配色编号（1=原色, 2~4=异色）
  hair: number | null;                       // costume3dId；null = 跟随服装
  head: number | null;                       // costume3dId；0 = 无头饰；null = 跟随服装
}
```
* **URL 与本地状态同步**：将非默认参数实时同步至 URL query（`?server=...&ch=...&u=...&c=...&col=...&hair=...&head=...`），并把最近一次浏览的角色与团体记入 `localStorage`。
* **级联切换规则**：
  * 切角色 / 切虚拟歌手团体版本：若新角色也能穿当前服装则保留服装与配色，否则切至该角色最新一套服装；清空手动指定的 `hair` 和 `head`（因其 ID 归属原角色）。
  * 切服装：尽量保留原 `colorId`（不存在则回退到 `1`），**保留手动指定的发型与头饰覆盖**（方便固定发型试穿不同衣服）。
  * 切配色：仅替换材质贴图，**不重建几何体与物理实例，不重置当前正在播放的动作进度**。
* **游戏原版互斥与联动规则**：
  * **整头造型（`headType === "head_and_hair"`）**：头饰本身包含完整脸与头发，直接作为 `face` 加载，禁用并隐藏独立发型选择。
  * **头饰自带默认发型（`defaultHairs`）**：手动选择某头饰且未手动指定发型时，自动切换为其配套发型。
  * **禁止组合（`notAvailable`）**：当所选头饰与当前发型冲突时，自动回退为该头饰的默认发型并通过轻提示告知用户。
  * *注：Phase 1 仅限角色本人衣柜，暂不包含跨角色借衣（Unrestricted）与跨角色 3D 换发染发（HairSwap）。*

### 4.2 多部件骨骼缝合（`assembly.ts`）
1. **主从骨架绑定（`attachFace`）**：以 `body` 为主骨架；遍历 `face` 中的所有 `SkinnedMesh`，将其 `skeleton.bones` 中与 `body` 同名的骨骼替换为 `body` 对应骨骼实例并重新 `bind`；将 `face` 独有的非网格子节点（头发骨骼 `EX_*`、头饰挂点 `a01`~`a10`）挂载到 `body` 同名父骨骼下。
2. **节点可见性**：遍历场景隐藏 `userData.active === false` 或 `userData.enabled === false` 的节点。
3. **头饰挂载与脸型偏移**：将 `accessory` 挂到 `Head/aNN` 对应节点下，并根据当前生效的脸型 ID 应用 `costume-optional-transform` 中的局部变换修正。
4. **鞋高抬升**：读取 `body` 内 `OffsetValue` 节点的位置并复制给 `PositionOffset` 节点。

### 4.3 卡通渲染与背面描边（`materials.ts`）
自定义 GLSL `ShaderMaterial` 复刻 `Sekai/Live/Character/Toon`：
* **赛璐璐明暗二分**：主光源固定于视图空间 `normalize(-0.35, 0.55, 0.76)`；亮部取 `_MainTex`，暗部取 `_ShadowTex`（缺失时用 `base.rgb * vec3(0.80, 0.76, 0.84)` 兜底），通过 `smoothstep(0.44, 0.50, ndl)` 过渡，并叠加视角边缘光（Rim Light）。
* **动态肤色注入**：当存在 `_ValueTex` 时，按 `step(0.5, valueTex.r)` 提取皮肤遮罩，亮部乘算角色 `skin.default`，暗部替换为 `base.rgb * skin.shadow1`。
* **脸部与眼部特化**：脸部非头发材质设 `shade = 0`（平坦光照，避免球面法线脏阴影）；`Eye-Highlight` 着色器采用 `MeshBasicMaterial` + `AdditiveBlending` + `depthWrite: false` 渲染眼神白点。
* **背面法线外扩描边（Inverted-Hull Outline）**：对非眼部（排除 `eye|ehl|eyelash|eyebrow`）网格创建共享 `geometry`、`skeleton` 和 `morphTargetInfluences` 的 `THREE.BackSide` 描边网格，顶点沿法线外扩 `outlineWidth * vColor.r`，片元输出 `base.rgb * 0.38`。

### 4.4 动作与物理管线（`motion.ts` + `physics.ts`）
每帧按严格顺序执行：**`MotionPlayer.tick(dt)` → `Unity Constraints` → `60Hz SpringBone Verlet`**。
* **动作与表情**：
  * 解析 `clip` 文档曲线，计算 `bodyRoot` 下骨骼相对路径及脸部 `morphTargetDictionary` 名称的 CRC-32 进行绑定。
  * 实时完成 Unity 左手系到 glTF 右手系变换（位置 `(-x, y, z)`，四元数 `(x, -y, -z, w)`，欧拉角 `YXZ`）。
  * 默认先播放一次入场（`motion` + `face`），无缝衔接循环（`motion_loop` + `face_loop`）；支持暂停、重播入场、一键切回 T-Pose（静止姿态）。
* **约束与弹簧骨物理**：
  * 在加载后静止姿态（Rest Pose）初始化 `AimConstraint`、`PositionConstraint`、`RotationConstraint`、`ParentConstraint` 的基准偏移，每帧动作后按权重混合求解。
  * 固定 `1/60 s` 步长（单帧最多追赶 4 步）运行 `SekaiSpringBone` Verlet 积分：施加刚度回弹、阻尼与重力，维持骨长，执行球体与胶囊体碰撞推离，施加绕支点的 Y/Z 摆角限制，最后将骨尖方向反推回骨骼旋转并按 `dynamicRatio` 混合。

### 4.5 界面布局与舞台体验
* **双栏布局**（宽屏左右并排占满视口高度，窄屏上下吸顶）：
  * **左侧大舞台**：透明 WebGL 画布 + 基于当前角色团体代表色的柔和径向渐变背景 + 程序化 2D Canvas 绘制的圆形展台与脚底接触阴影；左上角悬浮当前服装/角色/配色标题；底部居中毛玻璃浮动工具栏（全身视角、头部特写、播放/暂停、重播入场、T-Pose、自动旋转转台、描边开关、2x 高清截图［可选透明底 PNG］、全屏）。
  * **右侧衣柜面板**：顶部两步角色选择器（先选团体图标 → 再选角色头像；虚拟歌手额外显示支援团体版本行）；下方为带计数与搜索框的「服装 / 发型 / 头饰」三标签页卡片网格（服装与头饰卡片底部直接展示配色圆点/小图，点击直接换色）。
* **无缝切换与性能守卫**：
  * 切换角色或服装时保留舞台旧模型继续播放，待新模型全部加载装配完成后在**同一帧原子替换**；快速连续点击通过 `AbortController` 取消旧请求。
  * 页面隐藏（`visibilitychange`）或舞台滚出视口（`IntersectionObserver`）时暂停渲染循环；贴图按 `sha256` 维护 LRU 缓存并自动释放超限显存。

---

## 5. Phase 1 核心新功能：按需手动本地磁盘缓存系统

### 5.1 核心设计原则
1. **零静默落盘**：日常浏览、试穿、换色全部直连线上 CDN（仅利用内存/浏览器会话缓存），**绝不自动往本地硬盘写任何文件**。
2. **显式触发、完整离线闭环**：只有用户主动点击卡片上的「缓存到本地」按钮（或舞台上的「缓存当前穿搭」）时，才由本地服务下载并持久化到项目缓存目录。
3. **内容寻址去重 + 跨版本永久有效**：
   * 所有模型（`.glb`）、贴图（`.webp` / `.png`）、组件（`components.json`）、动作（`clip.json`）均以其 **`sha256` 内容哈希**作为物理文件名存储。
   * 多套服装共用的通用贴图或素体在磁盘上只存一份；
   * 本地维护独立的 `manifest.json` 索引，将「角色目录 / 服装配置 / 部件资产名」映射到本地 `sha256` 文件。**即使未来线上服务器更新了 `published_version`，已缓存到本地的角色和服装依然 100% 命中本地索引，永远不会失效重下。**

### 5.2 本地缓存目录结构
默认存放于项目根目录下的 `cache/`（加入 `.gitignore`，可通过配置修改路径）：

```text
cache/
├── manifest.json                         # 本地缓存总账本（已缓存的角色、单品包、资产映射表、引用计数与体积统计）
├── blobs/                                # 按内容 sha256 去重存储的 3D 核心文件池
│   ├── a1/
│   │   └── a1b2c3d4...ef.glb
│   └── f8/
│       └── f8e9d0c1...23.webp
├── assets/                               # 资产描述文档（<region>/<assetName>.asset.json 等结构化元数据）
├── masterdata/                           # 离线必需的服装主数据子集与中文翻译映射（按已缓存条目增量合并）
└── thumbnails/                           # 已缓存角色头像与服装/部件 2D 缩略图（确保断网时衣柜卡片图片完整显示）
```

### 5.3 「智能完整离线包」打包粒度规范
每次点击保存时，后端缓存服务会解析依赖树并一次性拉取齐备（已存在于 `blobs/` 的 `sha256` 自动跳过不重下）：

| 用户触发动作 | 自动打包落盘的完整内容清单 |
|---|---|
| **前置自动补齐：角色基础包**<br>（首次缓存某角色名下的任意服装/发型/头饰时自动触发） | 1. 该角色的 `costume/role/<cid>-<unit>.json` 完整目录文档；<br>2. 角色默认基础脸（`slot = hair, costumeNumber = 0`）的 `model.glb`、`components.json` 与全部贴图；<br>3. 角色试衣间 4 段动作资产（`motion`、`face`、`motion_loop`、`face_loop`）；<br>4. 角色头像图标及衣柜基础元数据。 |
| **缓存一套「服装」卡片** | 1. 若所属角色基础包未缓存，先补齐上述「角色基础包」；<br>2. `costume/<costumeNumber>` 服装配置文档及该服装在 `moe_costume` 中的名称/译名条目；<br>3. 该角色在此服装下的 `body` 模型（`model.glb` + `components.json`）及**该服装全部可用配色（`colorId` 1~4）**的 `_C / _S / _H` 贴图；<br>4. 该服装自带的配套 `face` / `hair` 模型与贴图，以及全部配色下的配套 `head` 头饰模型、贴图与 `@costume-optional-transform` 偏移文档；<br>5. 该套服装及配套部件在衣柜展示所需的全部 2D 缩略图。 |
| **单独缓存某款「发型」卡片** | 1. 按需补齐角色基础包；<br>2. 该发型对应的 `face` 模型（`model.glb` + `components.json` + 全贴图）及 2D 缩略图。 |
| **单独缓存某组「头饰」卡片** | 1. 按需补齐角色基础包；<br>2. 该头饰组全部配色的模型、贴图、`@costume-optional-transform` 文档；<br>3. 若该头饰在 `defaultHairs` 中绑定了特定配套发型或属于 `head_and_hair` 整头模型，一并缓存对应模型与贴图，外加 2D 缩略图。 |
| **舞台快捷「缓存当前穿搭」** | 对当前角色选中的「服装 + 当前手动覆盖的发型（如有）+ 当前手动覆盖的头饰（如有）」执行上述完整打包。 |

### 5.4 本地缓存 API 与前端交互
* **本地 API 契约（由本地开发/运行服务提供）**：
  * `GET /api/cache/manifest`：获取已缓存的角色、服装、发型、头饰集合及总磁盘占用。
  * `POST /api/cache/save`：提交缓存任务（支持按服装、发型、头饰或组合保存），返回流式/轮询下载进度（文件完成数 / 总数、已下载字节）。
  * `DELETE /api/cache/item`：删除指定单品或指定角色的全部缓存；底层对 `blobs/` 执行引用计数检查，仅物理删除不再被任何已存单品引用的孤立文件。
  * `GET /api/cache/blob/:sha256` & `GET /api/cache/file/...`：以零延迟静态流返回本地已缓存资产。
* **界面交互**：
  * **衣柜卡片角标**：每张服装 / 发型 / 头饰卡片右上角提供缓存按钮——未缓存显示「下载图标」（悬停提示「保存到本地离线包」），下载中显示环形进度，完成后显示常驻绿色/主题色「已缓存 ✓」徽标。
  * **顶栏「仅看已缓存」开关**：开启后，角色选择器与衣柜三个标签页自动过滤为仅展示本地已缓存的角色和单品；**完全断网启动项目时，自动检测离线状态并默认开启此模式**，实现纯离线秒开浏览与换装。
  * **顶栏「缓存管理」抽屉/弹窗**：展示本地缓存总占用体积、缓存目录路径，支持按角色分组查看已缓存的服装/发型/头饰数量与大小，支持单项移除或按角色一键清空。

---

## 6. 开源合规与致谢要求

* 本项目参考并复用 [StarMoe-org/Moesekai](https://github.com/StarMoe-org/Moesekai) 的 3D 换装解析与着色器设计，项目源码整体遵循 **GNU AGPL-3.0** 许可证开源合规要求。
* 页面底部显著标注资源与数据致谢：
  * 3D 资源分发与引擎参考：**Moesekai (`pjsk.moe`)**
  * 游戏主数据与解包工具支持：**Team-Haruki**
  * 游戏原始美术与角色版权归 **SEGA / Colorful Palette / Crypton Future Media** 所有，本工具仅限本地学习与同人预览交流使用。
