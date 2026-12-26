import { CheckCircle2, Database, HardDriveDownload, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { DEFAULT_SERVER } from '@/lib/config'
import { AssetResolver, type LocalCacheSnapshot } from '@/lib/resolver/AssetResolver'
import { CharacterActor } from '@/lib/stage/CharacterActor'

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** idx).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`
}

export default function App() {
  const stageHostRef = useRef<HTMLDivElement | null>(null)
  const [cacheManifest, setCacheManifest] = useState<LocalCacheSnapshot | null>(null)
  const [cacheStatus, setCacheStatus] = useState<'loading' | 'ready' | 'offline'>('loading')

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/cache/manifest', { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return (await res.json()) as LocalCacheSnapshot
      })
      .then((manifest) => {
        setCacheManifest(manifest)
        setCacheStatus('ready')
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setCacheStatus('offline')
      })

    return () => controller.abort()
  }, [])

  useEffect(() => {
    const host = stageHostRef.current
    if (!host) return

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20)
    camera.position.set(0, 1.15, 2.8)
    camera.lookAt(0, 0.85, 0)

    // Procedural circular platform baseline
    const platformGeo = new THREE.CylinderGeometry(0.68, 0.72, 0.04, 48)
    const platformMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
    })
    const platform = new THREE.Mesh(platformGeo, platformMat)
    platform.position.y = -0.02
    scene.add(platform)

    const ringGeo = new THREE.RingGeometry(0.62, 0.65, 64)
    ringGeo.rotateX(-Math.PI / 2)
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x22a39f,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
    })
    const ring = new THREE.Mesh(ringGeo, ringMat)
    ring.position.y = 0.002
    scene.add(ring)

    const actor = new CharacterActor()
    scene.add(actor.rootGroup)

    let renderer: THREE.WebGLRenderer | null = null
    let frameId = 0

    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      host.appendChild(renderer.domElement)

      const resize = () => {
        if (!renderer) return
        const width = Math.max(1, host.clientWidth)
        const height = Math.max(1, host.clientHeight)
        camera.aspect = width / height
        camera.updateProjectionMatrix()
        renderer.setSize(width, height, false)
      }

      resize()
      const observer = new ResizeObserver(resize)
      observer.observe(host)

      let prev = performance.now()
      const renderLoop = (now: number) => {
        const dt = Math.min(0.1, (now - prev) / 1000)
        prev = now
        actor.tick(dt)
        ring.rotation.z += dt * 0.25
        renderer?.render(scene, camera)
        frameId = requestAnimationFrame(renderLoop)
      }
      frameId = requestAnimationFrame(renderLoop)

      return () => {
        cancelAnimationFrame(frameId)
        observer.disconnect()
        actor.dispose()
        platformGeo.dispose()
        platformMat.dispose()
        ringGeo.dispose()
        ringMat.dispose()
        renderer?.dispose()
        renderer?.domElement.remove()
      }
    } catch {
      actor.dispose()
      platformGeo.dispose()
      platformMat.dispose()
      ringGeo.dispose()
      ringMat.dispose()
      return undefined
    }
  }, [])

  const resolver = new AssetResolver({
    server: DEFAULT_SERVER,
    manifest: cacheManifest,
  })
  const cachedItemsCount = cacheManifest ? Object.keys(cacheManifest.items).length : 0

  return (
    <div className="studio-shell">
      <header className="topbar" id="studio-topbar">
        <div className="topbar-brand">
          <h1>PJSK 本地 3D 角色查看器</h1>
          <span className="topbar-tag">Phase 1 基线就绪</span>
        </div>
        <div className="topbar-status">
          <span className="status-chip" id="server-region-chip">
            <Sparkles size={14} />
            默认区服：{resolver.server.toUpperCase()}
          </span>
          <span className="status-chip" id="local-cache-chip">
            <Database size={14} />
            {cacheStatus === 'ready'
              ? `本地缓存：${cachedItemsCount} 项 (${formatBytes(cacheManifest?.totalBytes ?? 0)})`
              : cacheStatus === 'loading'
                ? '正在连接本地缓存服务…'
                : '纯静态模式（无本地缓存服务）'}
          </span>
        </div>
      </header>

      <main className="workspace-grid" id="studio-workspace">
        <section className="stage-pane" id="stage-viewport-section" aria-label="3D 角色舞台">
          <div className="stage-canvas-host" ref={stageHostRef} id="stage-canvas-host" />
          <div className="stage-overlay-title" id="stage-overlay-info">
            <strong>Three.js r162 透明舞台管线已就绪</strong>
            <span>线上数据源：{resolver.onlineRootUrl}</span>
          </div>
        </section>

        <aside className="wardrobe-pane" id="wardrobe-inspector-panel" aria-label="架构与环境状态">
          <h2>环境与架构基线状态</h2>
          <ul className="check-list">
            <li className="check-item">
              <CheckCircle2 size={18} color="#22a39f" />
              <div>
                <strong>CharacterActor &amp; Three.js r162</strong>
                <span>独立封装骨架、表情网格与 60Hz 物理生命周期，兼容上游 Toon / 描边着色器。</span>
              </div>
            </li>
            <li className="check-item">
              <CheckCircle2 size={18} color="#22a39f" />
              <div>
                <strong>LookState 纯数据解耦</strong>
                <span>换装规则与 Three.js 渲染实例分离，支持 URL 同步与后续摄影棚扩展。</span>
              </div>
            </li>
            <li className="check-item">
              <HardDriveDownload size={18} color="#22a39f" />
              <div>
                <strong>AssetResolver + 零静默落盘本地缓存 API</strong>
                <span>
                  日常浏览直连 CDN 不写盘；手动触发保存时按 SHA-256 去重写入 <code>cache/</code>。
                </span>
              </div>
            </li>
          </ul>
        </aside>
      </main>

      <footer className="credits-footer" id="studio-credits-footer">
        <span>
          3D 资源分发与引擎参考：
          <a href="https://pjsk.moe" target="_blank" rel="noreferrer">
            Moesekai (pjsk.moe)
          </a>{' '}
          · 主数据与解包工具支持：Team-Haruki · 开源协议：GNU AGPL-3.0
        </span>
        <span>
          游戏原始美术与角色版权归 SEGA / Colorful Palette / Crypton Future Media 所有，仅限本地学习与同人预览交流。
        </span>
      </footer>
    </div>
  )
}
