# PJSK 本地 3D 角色查看器：第二期（Phase 2）摄影棚捏脸与摆拍模式设计规格

> **文档状态**：已对齐确认（2026-12-26）
> **前置基线**：[`docs/phase1-design.md`](./phase1-design.md)（Phase 1 标准试衣间 + 按需手动本地磁盘缓存）
> **当前阶段**：Phase 2 —— 单人摄影棚捏脸、视线追踪、骨骼 Gizmo 摆拍、逐帧时间轴、跨角色动作、自定义打光背景与多画幅摄影方案

---

## 1. Phase 2 定位与核心范围

在 Phase 1 完成 1:1 标准试衣间与按需手动离线缓存的基础上，Phase 2 将应用升级为完整的**单人 3D 摄影棚摆拍工具（Studio Mode）**，同时严格继承 Phase 1 的三大架构契约（`CharacterActor` 实例封装、`LookState` 引擎解耦、`AssetResolver` 本地优先与**零静默落盘**红线）。

| 模块 | Phase 2 核心能力 |
|---|---|
| **界面与状态生命周期** | 右侧面板「衣柜 / 摄影棚」双模式切换（保持左侧大舞台最大化）；换装完整保留摆拍状态，换角色智能保留通用状态并清理专属物理骨修改。 |
| **脸部捏脸（59 通道）** | 按「眉毛（10）/ 眼睛（18）/ 口型（27）」分组提供中文语义标签、搜索与 `0~100%` 滑条；内置组合表情预设（套用预设时接管全部五官并归零未涉及通道防穿模）。 |
| **双模式视线追踪** | 基于 `BS_look`（4 通道）支持「自动看镜头（Look at Camera）」与「2D 视线摇杆盘（XY Pad）」手动定格，附带可选 `Neck` / `Head` 联动跟随权重滑条。 |
| **骨骼 Gizmo 与手势/物理** | 舞台 3D 关节悬浮圆点（可显隐）+ 右侧精简人形骨骼树双入口；固定局部坐标轴（Local Space）旋转（`Hip` 根骨额外开放平移）；支持左右镜像/对称、双手 30 节指骨快捷手势、风力吹拂与「定格物理」手动精调 `EX_*` 发丝/裙摆。 |
| **逐帧时间轴与跨角色动作** | 支持「入场段 / 循环段」切换、`±1 帧 (1/60s)` 微步进、倍速播放与跳帧静默物理预热；全 26 角色动作支持「身体 / 表情」独立混搭，新增轻量级 `motion` 离线缓存包并与「缓存当前穿搭」联动。 |
| **Toon 打光与舞台背景** | 支持镜头空间（View Space）与世界空间（World Space）光源切换、球面角度、主光染色、暗部强度、边缘光强度与描边粗细；支持团体渐变 / 自定义纯色（含绿幕）/ 双色渐变背景及展台底座、脚底阴影独立开关。 |
| **摄影镜头、多画幅截图与方案 JSON** | 解锁相机右键/双指平移（Pan）、低机位仰拍（保持水平无 Roll）与 FOV 焦距；舞台实时叠加取景安全框（自由 / `1:1` / `3:4` / `9:16` / `16:9`）与九宫格线，按框导出 `1x / 2x / 4x` 截图；摆拍方案支持 `localStorage` 与 `.json` 导入导出及分项勾选还原。 |

> **范围排除确认**：
> * 不包含跨角色借衣（Unrestricted）与跨角色换发染发（HairSwap）；
> * 不包含本地背景图片上传（确保全部背景配置可 100% 纯文本序列化进方案 JSON）；
> * 相机不引入荷兰角（Roll）旋转，骨骼 Gizmo 固定使用直观的 Local 局部轴，避免万向节与视角倾覆复杂度。

---

## 2. 界面架构与跨换装状态生命周期

### 2.1 右侧双模式工作台布局
沿用 `App.tsx` 的左右双栏骨架（宽屏并排占满视口高度，窄屏上下吸顶），绝不挤压左侧 3D 舞台面积：

1. **右侧顶栏主模式切换器**：
   * **`[ 衣柜 ]`**：展示 Phase 1 的两步角色选择器与「服装 / 发型 / 头饰」卡片网格；若当前存在生效中的摄影棚覆盖项，在顶栏旁以轻量圆点提示「摄影棚效果生效中」。
   * **`[ 摄影棚 ]`**：保持顶部紧凑角色/当前穿搭摘要条（可一键跳回衣柜），下方切换为摄影棚专属控制台：
     * **常驻快捷操作条**：撤销（Undo）、重做（Redo）、当前子页签重置、全局摆拍一键复位。
     * **四大功能子页签**：
       1. **`表情·视线`**：视线追踪模式与摇杆盘、头颈联动滑条、内置表情预设网格、眉/眼/嘴分组搜索与全量滑条。
       2. **`动作·姿势`**：跨角色身体/表情动作选择器（含单项离线缓存按钮）、手部左右手势预设、镜像/对称工具、SpringBone 风力与「定格物理」开关、分级人形骨骼树。
       3. **`灯光·背景`**：光源空间切换与球面方向盘、光照色彩/暗部/边缘光/描边粗细滑条、背景模式（团体渐变/纯色/双色渐变）与底座/脚底阴影开关。
       4. **`镜头·方案`**：FOV 焦距滑条、取景画幅比例与九宫格开关、`1x / 2x / 4x` 截图导出面板、本地预设收藏列表及 `.json` 导入导出（含分项还原勾选弹窗）。
2. **左侧舞台控件扩展**（`StageViewport.tsx`）：
   * 在底部毛玻璃浮动工具栏上方（或可折叠抽屉层）挂载**动作时间轴控制条**（播放/暂停、`Intro / Loop` 段切换、时间进度滑条、`±1 帧` 步进、倍速选择）与**关节辅助圆点显隐开关**。
   * 舞台画布内叠加可选的 **3D 关节圆点（Joint Overlay）** 与 **取景安全框遮罩（Safe-Frame & Rule-of-Thirds Grid）**（仅作 UI 辅助，截图导出时绝不入画）。

### 2.2 键盘快捷键规范
仅绑定高频低冲突快捷键；当焦点位于 `<input>`、`<textarea>`、`<select>` 或可编辑元素时自动屏蔽：
* `Ctrl + Z` / `Cmd + Z`：撤销上一步表情或骨骼 Pose 编辑。
* `Ctrl + Y` / `Ctrl + Shift + Z` / `Cmd + Shift + Z`：重做。
* `Space`：播放 / 暂停动作时间轴。

### 2.3 跨换装与跨角色状态保留矩阵

| 触发场景 | 表情与视线覆盖 | 通用人形骨骼 Pose（躯干/四肢/手指） | 物理风力参数 | 「定格物理」及 `EX_*` 头发/裙摆骨覆盖 | 跨角色借用动作设置 | 灯光、背景、底座与镜头构图 |
|---|---|---|---|---|---|---|
| **切换配色（Color）** | 保留 | 保留 | 保留 | 保留（原位热替换贴图） | 保留 | 保留 |
| **切换服装 / 发型 / 头饰** | 保留 | 保留 | 保留 | 保留（同名 `EX_*` 骨骼沿用，新部件独有物理骨回默认） | 保留 | 保留 |
| **切换角色 / 虚拟歌手支援团体** | **保留** | **保留** | **保留** | **自动清理 `EX_*` 专属物理骨覆盖并解除物理定格** | 若为「跟随当前角色默认」则切至新角色动作；若已手动指定借用某角色动作则保留 | **保留** |

---

## 3. 分层驱动管线与核心状态模型

### 3.1 `CharacterActor.tick(dt)` 每帧执行序
严格利用 `CharacterActor.ts` 预留的 `poseOverrideHook` 扩展每帧管线：

```text
1. Motion Layer       ──► MotionPlayer.tick(dt * playbackRate) 或 scrubTo(phase, time)
                          （按独立绑定的 bodyClip 与 faceClip 写入骨骼变换与默认 BlendShape）
2. Pose Override Hook ──► StudioPoseController.apply(actor, camera)
                          ├─ 2a. 应用通用人形骨骼手动覆盖（Hip 局部平移 + 各关节 Local 四元数旋转）
                          ├─ 2b. 叠加视线追踪的 Neck / Head 联动微转四元数
                          ├─ 2c. 应用五官 BlendShape 独立通道覆盖（或预设全五官接管）
                          └─ 2d. 解算并写入 BS_look（自动看镜头或 2D 摇杆盘）
3. Constraints Layer  ──► Costume3dPhysics.applyConstraints()
                          （始终执行 Aim / Position / Rotation / Parent 约束，保证手臂/大腿扭转辅助骨正确变形）
4. SpringBone Layer   ──► 分支执行：
                          ├─ 未定格物理：60Hz Verlet 积分（注入重力 + bone.force + 世界空间风力向量）
                          └─ 已定格物理：跳过 Verlet 积分，锁定定格瞬间的 EX_* 姿态并叠加用户对 EX_* 的手动 Gizmo 旋转
```

> **架构要点**：在 `physics.ts` 中将 `Costume3dPhysics.update()` 拆分为 `applyConstraints()` 与 `stepSprings(dt, windVector)` 两步，使得开启「定格物理」手动微调发丝和裙摆时，身体关节上的 `*Roll` / `*Assist` Unity 约束依然实时生效，不会导致肘部或肩部蒙皮塌陷。

### 3.2 摄影棚状态树（`StudioState`）与撤销栈
* **纯数据解耦**：所有摄影棚参数均定义为纯 JSON 可序列化的 `StudioState`（位于 `src/lib/studio/types.ts`，不持有任何 Three.js 实例引用）。
* **撤销/重做历史栈（Undo / Redo）**：
  * 仅针对高频创作态（**五官/视线参数、骨骼旋转与 Hip 位移、手势预设、物理定格与 `EX_*` 微调**）维护最多 `50` 步快照栈。
  * 连续拖动滑条或拖拽 Gizmo 时采用 **指针按下捕获基线（`pointerdown`）→ 拖动中实时预览 → 指针抬起提交单步历史（`pointerup`）** 的事务合并策略，避免单次拖动塞满历史栈。

---

## 4. 脸部捏脸（59 通道）与双模式视线追踪规格

### 4.1 五官 BlendShape 分组与语义映射
实测 PJSK 角色 `Face` 网格标准包含 **59 个 BlendShape**（按前缀天然划分为四组）：
* **眉毛 `BS_eyeblow.*`（10 通道）**：`eyeblow_happy`（开心眉）、`eyeblow_sad`（悲伤眉）、`eyeblow_kime`（认真/决胜眉）、`eyeblow_smile`（微笑眉）、`eyeblow_komari`（困扰八字眉）、`eyeblow_nikori`（弯弯笑眉）、`eyeblow_ikari`（生气眉）、`eyeblow_up`（挑眉）、`eyeblow_dw`（压眉）、`eyeblow_ce`（眉心聚拢）等。
* **眼睛 `BS_eye.*`（18 通道）**：`eye_happy`（笑眼弯弯）、`eye_close`（闭眼）、`eye_wink_L / R`（左/右单眼眨眼）、`eye_close_L / R`（左/右轻闭）、`eye_sad`（哀伤眼）、`eye_bikkuri`（惊讶瞪大）、`eye_jitome`（死鱼眼/半睁盯视）、`eye_kiritsu`（凛然眼）、`eye_wail`（哭泣眼）、`eye_nagomi`（柔和眯眼）、`eye_scale`（瞳孔缩放）、`eye_wup / wdw / elup`、`eye_chikara_L / R` 等。
* **口型 `BS_mouth.*`（27 通道）**：母音组（`mouth_a / i / u / e / o`、`a2~o2`、`i3 / e3`）与情绪口型组（`mouth_happy`、`mouth_niko`、`mouth_grin`、`mouth_niyari` 坏笑、`mouth_sad`、`mouth_mu` 嘟嘴、`mouth_fukigen` 不满、`mouth_odoroki` 惊讶、`mouth_shout` 呐喊、`mouth_kime`、`mouth_funbari`、`mouth_akire`、`mouth_spread / thin / up`）。
* **动态兼容兜底**：遍历当前 `actor.faceMeshes` 实际挂载的 `morphTargetDictionary` 动态生成通道列表；已知通道显示「中文语义名称 + 灰色原生短名」，未知新增通道自动归入「其他」组并原名展示，支持中英文模糊搜索。

### 4.2 单通道覆盖 vs 组合表情预设防穿模规则
维护 `expressionOverrides: Record<string, number>`（键为完整通道名如 `'BS_eye.eye_wink_L'`，值为 `0 ~ 1`）：
1. **单滑条微调**：仅将该通道写入 `expressionOverrides`，面板中该滑条高亮显示「已手动锁定」标记与单项复位小按钮；不在字典中的通道继续由 `MotionPlayer` 的 `face` 曲线驱动。
2. **套用内置组合表情预设**（如：*默认自然、元气笑颜、单眼 Wink、死鱼眼无语、害羞困扰、吃惊、认真决胜、歌唱 A/I/U/E/O*）：
   * 点击预设时，将当前模型**除 `BS_look.*` 外的全部五官通道一次性写入 `expressionOverrides`**：预设包含的通道设为目标权重，**预设未涉及的其余五官通道显式写入 `0`**。
   * 由此彻底切断底层 `face_loop` 动作残留的张嘴或眯眼权重，杜绝两套表情叠加导致嘴部/眼皮破面穿模；用户随后仍可在该预设基础上继续拖动任意单滑条叠改。
3. **「恢复动作表情」按钮**：一键清空 `expressionOverrides`，所有五官立即无缝恢复跟随当前动作时间轴。

### 4.3 双模式视线追踪（`BS_look` + 头颈联动）
PJSK 角色无独立眼球骨骼，视线完全由 4 个正交单向 BlendShape 驱动（水平向左 `BS_look.look_left`、向右 `BS_look.look_right`；垂直向上 `BS_look.look_up`、向下 `BS_look.look_down`）。

定义归一化视线状态 `(yaw, pitch) ∈ [-1, 1]²`：
* **模式 A：`off`（跟随原动作）**：不覆盖 `BS_look.*`，由当前面部动作曲线自然控制眼神。
* **模式 B：`manual`（2D 视线摇杆盘 XY Pad）**：用户在正方形摇杆盘上拖拽准星（支持双击回中心 `(0, 0)`），直接映射：
  * `look_right = max(0, yaw)`，`look_left = max(0, -yaw)`（注：按角色自身左右与屏幕观察视角对齐校准，确保准星拖向屏幕右侧时角色眼球看向屏幕右侧）
  * `look_up = max(0, pitch)`，`look_down = max(0, -pitch)`
* **模式 C：`camera`（自动看镜头 Look at Camera）**：
  * 每帧获取 `Head` 骨骼的世界坐标与世界旋转矩阵，将相机世界位置变换到 `Head` 的局部坐标系（考虑头饰挂点高度微偏至双眼中心，约 `Head` 局部 `+Y 0.08m, +Z 0.06m`）。
  * 计算相机相对角色面朝正前方的水平偏角 $\theta_x$ 与俯仰偏角 $\theta_y$，除以最大舒适眼球转角阈值（默认水平 `28°`、垂直 `20°`）并 `clamp` 至 `[-1, 1]`，实时驱动 `BS_look.*`。当相机绕到角色正后方（$|\theta_x| > 110°$）时平滑衰减归零，避免眼球极限翻白。
* **头/颈轻微联动跟随（`headFollowWeight: 0 ~ 1`，默认 `0.25`）**：
  * 当处于 `camera` 或 `manual` 模式且 `headFollowWeight > 0` 时，按当前视线方向按比例将旋转分摊叠加到 `Neck`（占 `35%`）与 `Head`（占 `65%`，单轴上限 `±18°`）的局部四元数上，塑造生动的转头回眸感。

---

## 5. 骨骼 Gizmo 摆拍、快捷手势与物理控制规格

### 5.1 可编辑人形骨骼白名单与双入口选取
PJSK `body` 骨架包含约 139 个节点，其中大量为 `CL_*Collider*` 碰撞体、`*Roll` / `*AssistHip` / `*EllbowSupport` 蒙皮扭转约束骨及 `*_offset / *_end`。为保证摆拍直观且不破坏蒙皮约束：

1. **分级人形骨骼树**：
   * **躯干与头部**：`Hip`（根骨，支持旋转 + 局部平移）、`Waist`、`Spine`、`Chest`、`Neck`、`Head`
   * **左上肢 / 右上肢**：`Left/Right_Shoulder`、`Left/Right_Arm`、`Left/Right_Elbow`、`Left/Right_Wrist`
   * **左手五指 / 右手五指**（默认折叠，展开可精确选单节）：`Thumb / Index / Middle / Ring / Pinky` 的 `01 ~ 03` 共 30 节指骨
   * **左下肢 / 右下肢**：`Left/Right_Thigh`、`Left/Right_Knee`、`Left/Right_Ankle`、`Left/Right_Toe`
   * **物理弹簧骨分组（仅在开启「定格物理」后解锁可点选）**：自动扫描当前角色与服装上的 `EX_*` 节点，按前缀归入「头发物理骨」「裙摆物理骨」「胸饰/配件物理骨」。
2. **舞台 3D 关节悬浮圆点（Joint Overlay）**：
   * 在主要躯干四肢关节（`Hip / Chest / Head / Shoulders / Arms / Elbows / Wrists / Thighs / Knees / Ankles`）的世界坐标投影位置渲染半透明交互圆点（手指与物理骨圆点仅在切换到对应分组或放大特写时按需显示，避免密集遮挡）。
   * 已手动修改过的关节圆点以主题高亮色标示；点击圆点即选中该关节并挂载 `TransformControls`，点击空白舞台取消选中；工具栏提供一键隐藏全部圆点与 Gizmo 的开关。

### 5.2 Local 坐标轴 Gizmo 与 `OrbitControls` 协同
* 使用 Three.js `TransformControls`，**固定设置 `space = 'local'`**。
* 普通骨骼仅启用 `mode = 'rotate'`；仅当选中 `Hip` 时在面板与浮动条显示 **`[ 旋转 | 平移 ]`** 切换（用于调整角色坐姿高度、悬空或前后站位）。
* 监听 `TransformControls` 的 `dragging-changed` 事件：拖拽 Gizmo 轴环期间自动令 `OrbitControls.enabled = false`，松开鼠标立即恢复相机环绕与平移，零手势冲突。
* **存储基准**：每根被修改的骨骼在 `boneOverrides` 中存储其**目标局部四元数 `quaternion: [x, y, z, w]`**（`Hip` 额外可选存储 `position: [x, y, z]`）。当用户从未覆盖状态首次抓起某根骨骼旋转时，以**当前帧动作曲线输出的实时局部姿态**作为初始起点无缝接管，而非突兀跳回 T-Pose。

### 5.3 左右镜像、对称复制与双手快捷手势
* **左右骨骼配对表**：基于 `Left_*` ↔ `Right_*` 命名自动配对；在 glTF 右手坐标系下对局部旋转四元数 $(x, y, z, w)$ 执行跨角色矢状面（YZ 平面）镜像反射变换，提供：
  * **「左 → 右复制」** / **「右 → 左复制」**
  * **「左右姿态互换（Flip Pose）」**（同时镜像躯干 `Hip / Waist / Spine / Chest / Neck / Head` 的偏航与滚转分量）
* **双手快捷手势预设**（可分别作用左手、右手或双手）：
  * 内置 **自然微曲、握拳、五指张开、比耶（V 字）、食指指点、轻握麦克风/道具** 6 套标准指骨局部四元数模板，一键写入对应一侧 15 节指骨覆盖，省去逐节调整 30 根手指骨的繁琐操作；套用后仍可点选任意单节指骨微调。

### 5.4 SpringBone 风力吹拂与「定格物理」精调
1. **实时物理风力控制**（默认模式 `physicsFrozen = false`）：
   * 提供 **风向水平角（`0° ~ 360°`）**、**风力强度（`0 ~ 100%`）** 与 **微风律动开关（Gust）**。
   * 在 `physics.ts` 的 `stepBone` 积分步中，在原有重力与 `bone.force` 基础上叠加风力加速度向量（开启微风律动时乘以平滑双频正弦包络 $0.75 + 0.25\sin(\omega t)$），同时完整保留原有的球体/胶囊体防穿模碰撞推离与摆角限制。
2. **「定格物理」手动精调模式**（`physicsFrozen = true`）：
   * 开启瞬间：捕获当前帧所有 `SpringBone` 节点的实时局部四元数作为冻结基线，暂停 Verlet 积分步（保留 Unity Constraints 正常运行）。
   * 冻结期间：骨骼树解锁全部 `EX_*` 头发/裙摆/飘带节点，用户可用 Local 旋转 Gizmo 手动摆出夸张的静态定格飘发与裙摆造型。
   * 关闭定格：清空 `EX_*` 物理骨覆盖并恢复实时 Verlet 物理自然回落。

---

## 6. 动作时间轴逐帧定位、跨角色借动作与轻量离线缓存

### 6.1 分段逐帧时间轴与物理静默预热
扩展 `MotionPlayer`（`src/lib/stage/motion.ts`）：
* **分段精确控制**：显式暴露当前活动段 `phase: 'intro' | 'loop' | 'rest'`、当前段总时长 `duration`（取 `max(body.stop, face.stop)`）、当前时间 `time` 及播放倍速 `playbackRate`（支持 `0.25x / 0.5x / 1.0x / 1.5x / 2.0x`）。
* **单段循环锁**：在摄影棚调试 `Intro` 入场段时，支持开启「当前段循环」而不自动跳入 `Loop`，方便反复观察入场动作细节。
* **逐帧定位与微步进**：
  * 点击时间轴或拖动滑块调用 `scrubTo(phase, targetTime)`（自动暂停播放并精确采样 `applyBoundClip`）。
  * 提供 **`-1 帧 (-1/60s)`** 与 **`+1 帧 (+1/60s)`** 按钮，支持在当前段内精确卡点截取最完美的一瞬。
* **跳帧物理静默预热（Warm-up Settling）**：
  * 当处于未定格物理状态且发生拖动进度条、跳帧或切段时，若直接用大 `dt` 更新 Verlet 会导致裙摆与长发瞬间剧烈弹飞。
  * 因此在 `scrubTo` 完成骨骼采样并应用 `poseOverrideHook` 后，自动调用 `physics.settle(rootGroup, 24)`——先重置弹簧骨至当前骨骼基准位，再在同一帧内静默推演 `24` 步（相当于 `0.4s`）固定 `1/60s` 物理积分（含当前风力与碰撞），使头发和裙摆平滑自然垂落到位。

### 6.2 身体与表情解耦的跨角色借动作
经线上资产实测，全 26 名角色（`01_00 ~ 26_00`）的试衣间动作具有**统一的归一化 `Hip` 静止高度（`0.5922`）与完全一致的 CRC-32 骨骼相对路径**，任意角色体型（`ladies` / `mens`）互相借用均无脚底悬空或陷地问题：

* **独立动作源状态**：
  * `bodyMotionSource: 'self' | RoleRef`（默认 `'self'` 跟随当前角色，可切换为任意 1~26 号角色的试衣间身体动作 `motion` + `motion_loop`）。
  * `faceMotionSource: 'self' | 'follow-body' | RoleRef`（默认 `'self'` 保持当前角色原生表情神态；可切为 `'follow-body'` 同步借用源角色表情，或指定第三名角色的表情动作 `face` + `face_loop`）。
* 在开启顶栏「仅看已缓存」或处于离线模式时，跨角色动作下拉列表自动过滤为仅展示本地已拥有对应动作资产的角色（已缓存其 `role-base` 或已缓存其轻量 `motion` 包的角色）。

### 6.3 轻量级 `motion` 离线缓存包契约
严格遵守**零静默落盘**原则：日常切换借用外角色动作仅走 `AssetResolver` 在线流式加载；仅当用户主动点击缓存时才写入 `cache/`。

扩展 `server/cachePackager.ts`、`server/cacheStore.ts` 与 `CacheManagerModal.tsx`：
1. **新增缓存目标类型**：
   ```ts
   type CacheSaveTarget =
     | { kind: 'costume'; costumeNumber: number }
     | { kind: 'hair'; costume3dId: number }
     | { kind: 'head'; headGroupKey: string }
     | { kind: 'motion'; sourceCharacterId: number; sourceUnit: string }
   ```
2. **轻量打包清单（`motion:<server>:<cid>-<unit>`）**：
   * 仅下载并落盘源角色的：
     1. `costume/role/<cid>-<unit>` 目录文档与 `.asset.json`；
     2. `role.motions` 下的 4 段动作资产（`motion`、`face`、`motion_loop`、`face_loop` 的 `.asset.json` 与 `clip` 曲线 blob，总计仅约 `100 ~ 300 KB`）。
   * **绝不连带下载**源角色的默认素体 `face` 3D 模型与贴图，避免跨角色借动作造成数十倍的无谓磁盘占用；若该源角色此前已缓存过完整 `role-base`，则所有 `sha256` blob 100% 自动命中去重。
3. **交互与联动**：
   * 动作选择器旁提供单项「缓存该角色动作包」按钮与已缓存徽标。
   * 当当前穿搭借用了外角色的身体或表情动作时，点击舞台右上角 **「缓存当前穿搭」** 会自动将该外角色的轻量 `motion` 包并入本次保存任务，确保断网离线重开时整套穿搭 + 借用动作均可完整还原。
   * 顶栏「缓存管理」弹窗新增「动作包」分类统计与单项移除支持（底层沿用 `blobs/` 引用计数安全回收）。

---

## 7. 自定义 Toon 打光、舞台背景与底座控制

### 7.1 Toon 着色器光照与描边 Uniform 升级
在保持 Phase 1 原版默认观感（参数默认值与 Phase 1 像素级一致）的前提下，升级 `src/lib/stage/materials.ts` 的 GLSL Uniforms：

| 参数 | 类型与范围 | 默认值（1:1 对齐 Phase 1） | 着色器行为说明 |
|---|---|---|---|
| `lightSpace` | `'view' \| 'world'` | `'view'` | `'view'` 下主光固定于相机镜头空间；`'world'` 下在每帧渲染前由 `StageController` 将世界空间方向向量乘以相机 `viewMatrix` 法线矩阵变换后传入 `uLightDir`，实现转镜头观察侧光、逆光与轮廓光。 |
| `azimuth` / `elevation` | `-180°~180°` / `-60°~85°` | 对应 `normalize(-0.35, 0.55, 0.76)` | 球面方位角与仰角，辅以直观的 2D 光照球拖拽控件。 |
| `lightColor` & `lightIntensity` | Hex 颜色 + `0.5 ~ 1.5` | `#ffffff`, `1.0` | 主光色温/染色（如夕阳暖橙、舞台霓虹蓝紫）；乘算在亮部输出上，**脸部平坦材质（`shade = 0`）同样乘算该主光染色**，保证角色脸部与身体在有色灯光下色调统一且依然不产生球面脏阴影。 |
| `shadowStrength` & `ambientTint` | `0 ~ 1.5` + Hex 颜色 | `1.0`, `#ffffff` | 调节暗部 `_ShadowTex` 与亮部之间的对比深浅（`0` 为全平光无阴影，`>1` 加深暗部戏剧感）及暗部环境补光染色。 |
| `rimIntensity` | `0 ~ 0.6` | `0.10` | 边缘光（Rim Light）强度滑条；逆光摆拍时可拉高勾勒发丝与服装轮廓。 |
| `outlineWidth` | `0 ~ 0.0040` | `0.0016` | 实时更新全部 `#outline` 背面网格的 `outlineWidth` uniform（设为 `0` 等效关闭描边，近景特写可调细使五官发丝更精致）。 |

### 7.2 舞台背景与底座/阴影开关
* **三种纯数据背景模式**（同步作用于舞台容器实时预览与 `captureScreenshot` 非透明导出合成）：
  1. **`unit-gradient`（默认）**：基于当前角色团体代表色的柔和径向渐变（Phase 1 原版风格）。
  2. **`solid`（自定义纯色）**：任意拾色器颜色 + 快捷预设色板（纯白 `#FFFFFF`、深灰摄影棚 `#1E222A`、绿幕 `#00FF00`、蓝幕 `#0047BB`）。
  3. **`linear-gradient` / `radial-gradient`（双色自定义渐变）**：自定义起止双色与渐变角度（`0° ~ 360°`）或径向中心扩散。
* **舞台底座独立开关**：
  * `showPlatform: boolean`（默认 `true`）：控制 3D 圆形展台圆柱体与地面大阴影显隐；关闭后角色悬浮于纯背景中，配合仰拍视角不受底座遮挡。
  * `showFeetShadow: boolean`（默认 `true`）：独立控制角色脚底接触阴影贴片显隐（即使隐藏圆形展台，也可单独保留脚底柔和落地阴影增强立体感；当开启透明底 PNG 截图时，底座与脚底阴影仍按透明抠图规范自动隐藏）。

---

## 8. 摄影相机、取景安全框截图与摆拍方案 JSON

### 8.1 摄影相机自由度升级
升级 `StageController.ts` 中的 `OrbitControls` 与 `PerspectiveCamera`：
* **解锁平移构图（Pan）**：`controls.enablePan = true`，`controls.screenSpacePanning = true`（桌面端右键拖拽 / Shift+左键拖拽，触屏双指平移），支持三分法偏心构图、全身坐姿与局部特写。
* **解锁低机位仰拍**：放宽 `maxPolarAngle` 至 `Math.PI - 0.10`（约 `174°`），配合隐藏圆形展台后可自由拍摄低角度仰视大图；**保持相机 `up = (0, 1, 0)` 水平锁定，不设镜头 Roll 倾斜**。
* **焦距视角（FOV）控制**：提供 `12° ~ 55°` FOV 滑条（默认 `24°` 标准人像中长焦；调小至 `12°~16°` 消除透视畸变适合拍精致半身像，调大至 `35°~50°` 增强广角张力）；调整 FOV 时可选「保持主体视觉大小（Dolly Zoom 联动微调相机距离）」或纯变焦。
* **快捷机位复位**：保留「全身标准机位」「头部特写机位」一键归位（同时复位 Pan 偏移中心与默认 `24°` FOV）。

### 8.2 取景安全框构图与 1x / 2x / 4x 精确裁切截图
* **实时取景框遮罩（Safe-Frame Overlay）**：
  * 画幅比例选项：**`自由视口（自适应当前舞台宽高）`**、**`1:1`（方形头像）**、**`3:4`（卡牌/立绘竖屏）**、**`9:16`（手机壁纸竖屏）**、**`16:9`（横屏壁纸）**。
  * 选择固定比例时，在舞台内计算最大内接目标矩形，四周以半透明暗角遮罩压暗，框内可开关**九宫格三分线 / 中心十字辅助线**。
* **高清截图导出（`1x / 2x / 4x`）**：
  * 支持选择导出倍率（`1x` 基准视口、`2x` 高清默认、`4x` 超清印刷级，自动根据浏览器 `MAX_RENDERBUFFER_SIZE` / `MAX_TEXTURE_SIZE` 做安全上限钳制防崩溃）与「透明底 PNG / 含背景 PNG」。
  * 渲染时精确按取景框目标宽高比设置相机 `aspect`（或使用 `camera.setViewOffset` 对齐框选视区），确保**导出的图片像素比例与用户在取景框内看到的构图 100% 严丝合缝**，不含外部暗角遮罩与任何 UI 辅助线。

### 8.3 摆拍方案保存与分项还原 JSON（`studio-preset` v1）

```ts
export interface StudioPresetDocument {
  format: 'pjsk-3dviewer-studio-preset'
  version: 1
  name: string
  createdAt: number
  /** 可选参考信息（仅用于界面展示来源或用户主动勾选「同步切换到该穿搭」时读取） */
  lookHint?: {
    server: string
    characterId: number
    unit: string
    costumeNumber: number
    colorId: number
    hair: number | null
    head: number | null
  }
  expression: {
    overrides: Record<string, number>
    gazeMode: 'off' | 'manual' | 'camera'
    gazeYaw: number
    gazePitch: number
    headFollowWeight: number
  }
  pose: {
    motionPhase: 'intro' | 'loop' | 'rest'
    motionTime: number
    playing: boolean
    playbackRate: number
    bodyMotionSource: 'self' | { characterId: number; unit: string }
    faceMotionSource: 'self' | 'follow-body' | { characterId: number; unit: string }
    boneOverrides: Record<
      string,
      { quaternion: [number, number, number, number]; position?: [number, number, number] }
    >
    physicsFrozen: boolean
    wind: { angleDeg: number; strength: number; gust: boolean }
  }
  environment: {
    lighting: {
      space: 'view' | 'world'
      azimuthDeg: number
      elevationDeg: number
      lightColor: string
      lightIntensity: number
      shadowStrength: number
      ambientTint: string
      rimIntensity: number
      outlineWidth: number
      outlinesVisible: boolean
    }
    background: {
      kind: 'unit-gradient' | 'solid' | 'linear-gradient' | 'radial-gradient'
      colorA: string
      colorB: string
      angleDeg: number
      showPlatform: boolean
      showFeetShadow: boolean
    }
  }
  camera: {
    position: [number, number, number]
    target: [number, number, number]
    fov: number
    aspectPreset: 'free' | '1:1' | '3:4' | '9:16' | '16:9'
  }
}
```

* **双渠道存取（零服务端落盘污染）**：
  1. **浏览器本地预设库（`localStorage`）**：一键命名收藏常用机位/表情/姿势方案，支持重命名、覆盖更新与删除。
  2. **`.json` 文件导出与导入**：支持将任意方案下载为 `<方案名>.studio.json` 分享或备份，支持从本地选择 `.json` 文件载入并校验格式版本。
* **分项勾选还原（Selective Apply）**：
  * 从预设列表点击应用或导入 `.json` 时，提供分项勾选开关（默认全选前四项，穿搭默认不勾选）：
    * `[x] 表情与视线`
    * `[x] 骨骼姿势、时间轴与物理`
    * `[x] 灯光与舞台背景`
    * `[x] 镜头机位与画幅`
    * `[ ] 切换至方案记录的角色与穿搭`（仅当 `lookHint` 存在时可选）

---

## 9. 建议代码模块划分与测试验收标准

### 9.1 新增与改动文件规划
```text
src/
├── lib/
│   ├── studio/
│   │   ├── types.ts                # StudioState、StudioPresetDocument v1、默认常量与序列化校验
│   │   ├── blendshapes.ts          # 59 通道中文语义表、分组检索、内置组合表情预设与防穿模覆盖逻辑
│   │   ├── gaze.ts                 # Look-at-Camera 头部局部夹角投影、2D XY 映射与头颈跟随四元数求解
│   │   ├── skeleton.ts             # 可编辑人形骨骼树白名单、左右镜像反射公式与 6 套双手快捷手势模板
│   │   ├── history.ts              # 50 步事务合并 Undo / Redo 状态栈
│   │   └── StudioPoseController.ts # 挂载至 CharacterActor.poseOverrideHook 的运行时协调器
│   └── stage/
│       ├── materials.ts            # 升级 Toon Uniforms（view/world 光源、染色、暗部、Rim、描边粗细）
│       ├── motion.ts               # 扩展 scrubTo、单帧步进、playbackRate 与独立 body/face 动作绑定
│       ├── physics.ts              # 拆分 applyConstraints / stepSprings、注入风力向量与 settle(24) 预热
│       └── StageController.ts      # 接入 TransformControls、Joint Overlay、相机 Pan/FOV、背景与按画幅 1x/2x/4x 截图
├── components/
│   ├── StudioPanel.tsx             # 右侧摄影棚主面板（含撤销栏与四大子页签容器）
│   ├── studio/
│   │   ├── ExpressionGazeTab.tsx   # 视线摇杆盘 + 表情预设 + 眉/眼/嘴滑条
│   │   ├── MotionPoseTab.tsx       # 跨角色动作选择器 + 手势/镜像 + 风力/物理定格 + 骨骼树
│   │   ├── EnvironmentTab.tsx      # 2D 球面灯光控制器 + 着色器滑条 + 背景与底座设置
│   │   └── CameraPresetTab.tsx     # FOV/画幅构图 + 1x/2x/4x 导出 + 方案库与分项导入导出
│   └── StageTimelineBar.tsx        # 舞台底部逐帧定位时间轴与关节辅助圆点显隐控制
server/
└── cachePackager.ts                # 新增 kind: 'motion' 轻量角色动作离线包打包支持
```

### 9.2 测试与验收基线
1. **自动化单元测试（Vitest）**：
   * `tests/blendshapes.test.ts`：验证单滑条仅覆盖单通道、点击组合表情预设时未涉及五官通道显式归零且不污染 `BS_look.*`。
   * `tests/gaze.test.ts`：验证相机位于角色正前/左/右/上/下及背后死角时的 `BS_look` 权重输出与头颈分摊四元数边界。
   * `tests/skeleton.test.ts`：验证 `Left_* ↔ Right_*` 四元数镜像对称幂等性（镜像两次还原自身）、骨骼白名单过滤与跨角色切换时自动剥离 `EX_*` 物理骨覆盖。
   * `tests/history.test.ts`：验证拖动事务合并、`Ctrl+Z / Ctrl+Y` 50 步栈回退与分支截断。
   * `tests/studioPreset.test.ts`：验证 `StudioPresetDocument` v1 JSON 导入校验与分项勾选合并还原逻辑。
   * `tests/cacheStore.test.ts` & `motion.test.ts`：验证 `MotionPlayer.scrubTo` 边界精度与 `kind: 'motion'` 轻量动作包离线索引/引用计数删除。
2. **静态检查与构建红线**：
   * `pnpm test`、`pnpm lint`、`pnpm build` 全部零警告零错误通过；
   * 日常浏览、换装、调光、摆拍、借用未缓存外角色动作及保存方案 JSON 过程中，本地磁盘 `cache/` 目录严格保持**零静默写入**。
