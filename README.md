# PJSK 本地 3D 角色查看器 (`pjsk-3dviewer`)

运行于本地、支持按需手动磁盘离线缓存的《世界计划 缤纷舞台！feat. 初音未来》（Project SEKAI）单人 3D 角色换装与预览工具。

详细架构与第一期设计基线请参见 [`docs/phase1-design.md`](./docs/phase1-design.md)。

## 技术栈

- **前端与渲染**：Vite 8 + React 19 + TypeScript 6 + Three.js (`0.162.x`) + Vanilla CSS
- **本地离线缓存服务**：内置 Vite/Node 中间件提供 `/api/cache/*`（遵循**零静默落盘**与 `SHA-256` 内容寻址去重存储，默认落盘目录 `cache/` 已加入 `.gitignore`）
- **测试与代码检查**：Vitest + ESLint

## 常用命令

```bash
# 安装依赖
pnpm install

# 启动本地开发服务（含前端与 /api/cache/* 本地缓存接口）
pnpm dev

# 运行单元测试
pnpm test

# 运行代码静态检查
pnpm lint

# 类型检查并构建静态产物（可部署纯在线 HTML，或配合 Electron/Tauri 打包桌面应用）
pnpm build
```

## 致谢与开源协议

- **3D 资源分发与引擎参考**：[Moesekai (`pjsk.moe`)](https://pjsk.moe) / [StarMoe-org/Moesekai](https://github.com/StarMoe-org/Moesekai)
- **游戏主数据与解包工具支持**：Team-Haruki
- **开源许可证**：本项目遵循 [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE) 开源协议。
- **版权声明**：游戏原始美术与角色版权归 **SEGA / Colorful Palette / Crypton Future Media** 所有，本工具仅限本地学习与同人预览交流使用。
