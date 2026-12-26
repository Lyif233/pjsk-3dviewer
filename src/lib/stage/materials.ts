import * as THREE from 'three'
import type { Costume3dFile } from '@/types/costume3d'

const VERTEX_SHADER = /* glsl */ `
  #include <common>
  #include <color_pars_vertex>
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  uniform float outlineWidth;
  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewPos;
  void main() {
    vUv = uv;
    #include <color_vertex>
    #include <beginnormal_vertex>
    #include <morphnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    #include <morphtarget_vertex>
    #include <skinning_vertex>
    #ifdef OUTLINE
      #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
        float width = vColor.r;
      #else
        float width = 1.0;
      #endif
      transformed += normalize(objectNormal) * outlineWidth * width;
    #endif
    #include <project_vertex>
    vViewNormal = normalize(transformedNormal);
    vViewPos = -mvPosition.xyz;
  }
`

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D mainTex;
  uniform sampler2D shadowTex;
  uniform sampler2D valueTex;
  uniform float hasShadowTex;
  uniform float hasValueTex;
  uniform float shade;
  uniform vec3 skinColor;
  uniform vec3 skinShadow;
  uniform vec3 lightDir;
  uniform vec3 lightColor;
  uniform float lightIntensity;
  uniform float shadowStrength;
  uniform vec3 ambientTint;
  uniform float rimIntensity;
  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewPos;
  void main() {
    vec4 base = texture2D(mainTex, vUv);
    if (base.a < 0.5) discard;
    #ifdef OUTLINE
      gl_FragColor = vec4(base.rgb * 0.38, 1.0);
    #else
      vec3 shadow = hasShadowTex > 0.5 ? texture2D(shadowTex, vUv).rgb : base.rgb * vec3(0.80, 0.76, 0.84);
      float skin = hasValueTex > 0.5 ? step(0.5, texture2D(valueTex, vUv).r) : 0.0;
      vec3 lit = mix(base.rgb, base.rgb * skinColor, skin);
      shadow = mix(shadow, base.rgb * skinShadow, skin);
      vec3 litTinted = lit * lightColor * lightIntensity;
      vec3 shadowAdjusted = mix(lit, shadow, clamp(shadowStrength, 0.0, 1.0));
      if (shadowStrength > 1.0) {
        shadowAdjusted *= mix(1.0, 0.55, clamp(shadowStrength - 1.0, 0.0, 0.5) * 2.0);
      }
      vec3 shadowTinted = shadowAdjusted * ambientTint * mix(vec3(1.0), lightColor, 0.25) * mix(1.0, lightIntensity, 0.35);
      vec3 n = normalize(vViewNormal) * (gl_FrontFacing ? 1.0 : -1.0);
      float ndl = dot(n, lightDir) * 0.5 + 0.5;
      float light = mix(1.0, smoothstep(0.44, 0.50, ndl), shade);
      vec3 color = mix(shadowTinted, litTinted, light);
      float rim = pow(1.0 - clamp(dot(n, normalize(vViewPos)), 0.0, 1.0), 4.0);
      color += rim * rimIntensity * light * shade * lightColor;
      gl_FragColor = vec4(color, 1.0);
    #endif
    #include <colorspace_fragment>
  }
`

const SHARED_UNIFORMS = {
  lightDir: { value: new THREE.Vector3(-0.35, 0.55, 0.76).normalize() },
  lightColor: { value: new THREE.Color('#ffffff') },
  lightIntensity: { value: 1.0 },
  shadowStrength: { value: 1.0 },
  ambientTint: { value: new THREE.Color('#ffffff') },
  rimIntensity: { value: 0.1 },
  outlineWidth: { value: 0.0016 },
}

export interface ToonLightingUniformUpdate {
  lightDir?: THREE.Vector3
  lightColor?: string
  lightIntensity?: number
  shadowStrength?: number
  ambientTint?: string
  rimIntensity?: number
  outlineWidth?: number
}

export function updateToonLightingUniforms(update: ToonLightingUniformUpdate): void {
  if (update.lightDir) SHARED_UNIFORMS.lightDir.value.copy(update.lightDir).normalize()
  if (update.lightColor !== undefined) SHARED_UNIFORMS.lightColor.value.set(update.lightColor)
  if (update.lightIntensity !== undefined) SHARED_UNIFORMS.lightIntensity.value = update.lightIntensity
  if (update.shadowStrength !== undefined) SHARED_UNIFORMS.shadowStrength.value = update.shadowStrength
  if (update.ambientTint !== undefined) SHARED_UNIFORMS.ambientTint.value.set(update.ambientTint)
  if (update.rimIntensity !== undefined) SHARED_UNIFORMS.rimIntensity.value = update.rimIntensity
  if (update.outlineWidth !== undefined) SHARED_UNIFORMS.outlineWidth.value = update.outlineWidth
}

const BLANK_TEX = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
BLANK_TEX.needsUpdate = true

export interface SkinColors {
  default: string
  shadow1: string
}

interface ToonOptions {
  main: THREE.Texture | null
  shadow?: THREE.Texture | null
  value?: THREE.Texture | null
  shade: boolean
  skin: SkinColors | null
  outline?: boolean
}

function createToonMaterial({
  main,
  shadow = null,
  value = null,
  shade,
  skin,
  outline = false,
}: ToonOptions): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      mainTex: { value: main ?? BLANK_TEX },
      shadowTex: { value: shadow ?? BLANK_TEX },
      valueTex: { value: value ?? BLANK_TEX },
      hasShadowTex: { value: shadow ? 1 : 0 },
      hasValueTex: { value: value ? 1 : 0 },
      shade: { value: shade ? 1 : 0 },
      skinColor: { value: new THREE.Color(skin?.default ?? '#ffffff') },
      skinShadow: { value: new THREE.Color(skin?.shadow1 ?? '#e9b0bd') },
      lightDir: SHARED_UNIFORMS.lightDir,
      lightColor: SHARED_UNIFORMS.lightColor,
      lightIntensity: SHARED_UNIFORMS.lightIntensity,
      shadowStrength: SHARED_UNIFORMS.shadowStrength,
      ambientTint: SHARED_UNIFORMS.ambientTint,
      rimIntensity: SHARED_UNIFORMS.rimIntensity,
      outlineWidth: SHARED_UNIFORMS.outlineWidth,
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: outline ? THREE.BackSide : THREE.DoubleSide,
    vertexColors: true,
  })
  if (outline) {
    material.defines = { OUTLINE: '' }
  }
  return material
}

export type TextureLoaderFn = (file: Costume3dFile, srgb: boolean) => Promise<THREE.Texture | null>

export interface ColorTextures {
  main: () => Promise<THREE.Texture | null>
  shadow: () => Promise<THREE.Texture | null>
  value: () => Promise<THREE.Texture | null>
}

interface UnityMaterialExtras {
  shader?: string
  textures?: Record<string, { texture?: number | null }>
}

const isEyeMaterial = (name: string) => /eye|ehl|eyelash|eyebrow/i.test(name)

export async function dressPart(
  root: THREE.Object3D,
  options: {
    kind: 'body' | 'face' | 'accessory'
    skin: SkinColors | null
    colors: ColorTextures | null
    texture: TextureLoaderFn
    images: Array<Costume3dFile | null>
  },
): Promise<void> {
  const { kind, skin, colors, texture, images } = options
  const meshes: THREE.Mesh[] = []
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && !obj.userData.isOutline) {
      meshes.push(obj as THREE.Mesh)
    }
  })

  await Promise.all(
    meshes.map(async (mesh) => {
      mesh.frustumCulled = false
      const source = mesh.material as THREE.MeshStandardMaterial
      const unity = (source.userData?.unity ?? {}) as UnityMaterialExtras
      const slot = (name: string): Costume3dFile | null => {
        const index = unity.textures?.[name]?.texture
        return index == null ? null : (images[index] ?? null)
      }

      if (/Eye-Highlight/.test(unity.shader ?? '')) {
        const file = slot('_MainTex')
        const map = file ? await texture(file, true) : null
        const mat = new THREE.MeshBasicMaterial({
          map,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
        mat.userData.unity = unity
        mesh.material = mat
        mesh.visible = map !== null
        mesh.renderOrder = 2
        source.dispose()
        return
      }

      const useRecolor = Boolean(colors && slot('_MainTex'))
      const pickSlot = (
        colorSlot: (() => Promise<THREE.Texture | null>) | null,
        prop: string,
        srgb: boolean,
      ): Promise<THREE.Texture | null> => {
        const baseFile = slot(prop)
        if (!baseFile) return Promise.resolve(null)
        if (colorSlot) {
          return colorSlot().then((tex) => tex ?? texture(baseFile, srgb))
        }
        return texture(baseFile, srgb)
      }

      const [main, shadow, value] = await Promise.all([
        pickSlot(useRecolor ? colors!.main : null, '_MainTex', true),
        pickSlot(useRecolor ? colors!.shadow : null, '_ShadowTex', true),
        pickSlot(useRecolor ? colors!.value : null, '_ValueTex', false),
      ])

      const shade = !(kind === 'face' && !/hair/i.test(source.name))
      const toon = createToonMaterial({ main: main ?? source.map, shadow, value, shade, skin })
      toon.name = source.name
      toon.userData.unity = unity
      toon.userData.images = images
      mesh.material = toon
      mesh.userData.outline = !isEyeMaterial(source.name)
      source.dispose()
    }),
  )
}

/**
 * Hot-swaps color variation textures on an already-dressed part root in place
 * without rebuilding geometry, physics, or resetting animation progress.
 */
export async function recolorDressedPart(
  root: THREE.Object3D,
  options: {
    colors: ColorTextures | null
    texture: TextureLoaderFn
  },
): Promise<void> {
  const { colors, texture } = options
  const meshes: THREE.Mesh[] = []
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && !obj.userData.isOutline) {
      meshes.push(obj as THREE.Mesh)
    }
  })

  await Promise.all(
    meshes.map(async (mesh) => {
      const mat = mesh.material as THREE.ShaderMaterial
      if (!mat.isShaderMaterial || !mat.uniforms?.mainTex) return
      const unity = (mat.userData?.unity ?? {}) as UnityMaterialExtras
      const images = (mat.userData?.images ?? []) as Array<Costume3dFile | null>
      const slot = (name: string): Costume3dFile | null => {
        const index = unity.textures?.[name]?.texture
        return index == null ? null : (images[index] ?? null)
      }
      if (!slot('_MainTex')) return

      const pickSlot = (
        colorSlot: (() => Promise<THREE.Texture | null>) | null,
        prop: string,
        srgb: boolean,
      ): Promise<THREE.Texture | null> => {
        const baseFile = slot(prop)
        if (!baseFile) return Promise.resolve(null)
        if (colorSlot) {
          return colorSlot().then((tex) => tex ?? texture(baseFile, srgb))
        }
        return texture(baseFile, srgb)
      }

      const [main, shadow, value] = await Promise.all([
        pickSlot(colors ? colors.main : null, '_MainTex', true),
        pickSlot(colors ? colors.shadow : null, '_ShadowTex', true),
        pickSlot(colors ? colors.value : null, '_ValueTex', false),
      ])

      mat.uniforms.mainTex.value = main ?? BLANK_TEX
      mat.uniforms.shadowTex.value = shadow ?? BLANK_TEX
      mat.uniforms.valueTex.value = value ?? BLANK_TEX
      mat.uniforms.hasShadowTex.value = shadow ? 1 : 0
      mat.uniforms.hasValueTex.value = value ? 1 : 0

      const linkedOutline = mesh.userData.outlineMesh as THREE.Mesh | undefined
      const outlineMat = linkedOutline?.material as THREE.ShaderMaterial | undefined
      if (outlineMat?.uniforms?.mainTex) {
        outlineMat.uniforms.mainTex.value = main ?? BLANK_TEX
      }
    }),
  )
}

export function addOutlines(root: THREE.Object3D): void {
  const meshes: THREE.Mesh[] = []
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj.userData.outline && !obj.userData.isOutline) {
      meshes.push(obj as THREE.Mesh)
    }
  })

  for (const mesh of meshes) {
    const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms
    const material = createToonMaterial({
      main: uniforms.mainTex.value,
      shade: true,
      skin: null,
      outline: true,
    })
    const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh
    const outline: THREE.Mesh = skinned
      ? new THREE.SkinnedMesh(mesh.geometry, material)
      : new THREE.Mesh(mesh.geometry, material)

    outline.name = `${mesh.name}#outline`
    outline.frustumCulled = false
    outline.position.copy(mesh.position)
    outline.quaternion.copy(mesh.quaternion)
    outline.scale.copy(mesh.scale)
    if (skinned) {
      const source = mesh as THREE.SkinnedMesh
      ;(outline as THREE.SkinnedMesh).bind(source.skeleton, source.bindMatrix)
    }
    if (mesh.morphTargetInfluences) {
      outline.morphTargetInfluences = mesh.morphTargetInfluences
      outline.morphTargetDictionary = mesh.morphTargetDictionary
    }
    outline.userData.isOutline = true
    mesh.userData.outlineMesh = outline
    mesh.parent?.add(outline)
  }
}
