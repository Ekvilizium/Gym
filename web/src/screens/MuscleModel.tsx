// 3D-модель мышц (Écorché, CC BY-SA 4.0). three.js подгружается только здесь, динамически:
// экран «Карта нагрузки» открывается мгновенно, а тяжёлый чанк и модель приходят следом.
import {useEffect, useRef, useState} from 'react'

type Props = {
  /** Яркость группы от 0 до 1 в выбранном режиме. */
  levels: Record<string, number>
  /** Выбранная группа — подсвечивается золотым. */
  group: string
  onSelect: (group: string) => void
}
type Api = {paint: (levels: Record<string, number>, group: string) => void; turn: (degrees: number) => void}

const MODEL_URL = '/models/ecorche.meshopt.glb'

/** Группа мышц по анатомическому названию структуры модели. */
function groupOf(name: string) {
  return /pectoralis/.test(name) ? 'Грудь'
    : /deltoid/.test(name) ? 'Плечи'
    : /biceps brachii|brachialis/.test(name) ? 'Бицепс'
    : /triceps brachii/.test(name) ? 'Трицепс'
    : /brachioradialis|carpi|palmaris|pronator/.test(name) ? 'Предплечья'
    : /sternocleidomastoid|scalen|splenius/.test(name) ? 'Шея'
    : /rectus abdominis|oblique|transversus abdominis/.test(name) ? 'Пресс'
    : /gluteus/.test(name) ? 'Ягодицы'
    : /gastrocnemius|soleus/.test(name) ? 'Икры'
    : /quadriceps|vastus|rectus femoris|biceps femoris|semitendinosus|semimembranosus|adductor|sartorius/.test(name) ? 'Ноги'
    : /latissimus|trapezius|rhomboid|erector spinae|infraspinatus|teres major/.test(name) ? 'Спина' : ''
}

export default function MuscleModel({levels, group, onSelect}: Props) {
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const latest = useRef({levels, group, onSelect})
  latest.current = {levels, group, onSelect}
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed' | 'unsupported'>('loading')

  useEffect(() => {
    const el = host.current
    if (!el) return
    let disposed = false
    let cleanup = () => {}
    void (async () => {
      let modules
      try {
        modules = await Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js'),
          import('three/addons/libs/meshopt_decoder.module.js'), import('three/addons/controls/OrbitControls.js')])
      } catch { if (!disposed) setStatus('failed'); return }
      if (disposed) return
      const [THREE, {GLTFLoader}, {MeshoptDecoder}, {OrbitControls}] = modules
      type Mesh = import('three').Mesh<import('three').BufferGeometry, import('three').MeshStandardMaterial>

      let renderer: import('three').WebGLRenderer
      try { renderer = new THREE.WebGLRenderer({antialias: true, alpha: true}) } catch { setStatus('unsupported'); return }
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
      const canvas = renderer.domElement
      el.appendChild(canvas)

      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100)
      camera.position.set(0, 1.65, 6.7)
      const controls = new OrbitControls(camera, canvas)
      controls.target.set(0, 1.65, 0)
      controls.enablePan = false
      controls.enableDamping = !reduced       // инерция — тоже движение
      controls.minDistance = 3.5; controls.maxDistance = 9
      controls.minPolarAngle = 0.35; controls.maxPolarAngle = 2.8
      controls.update()
      scene.add(new THREE.HemisphereLight(0xffffff, 0x5a646e, 2.2))
      const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(3, 5, 4); scene.add(key)
      const rim = new THREE.DirectionalLight(0xffffff, 1.2); rim.position.set(-3, 3, -4); scene.add(rim)

      const meshes: Mesh[] = []
      let model: import('three').Object3D | undefined
      let frame = 0, spin = 0
      const release = (root: import('three').Object3D) => root.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return
        node.geometry.dispose()
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) material.dispose()
      })
      const invalidate = () => {
        if (frame || document.hidden || disposed) return
        frame = requestAnimationFrame(() => { frame = 0; controls.update(); renderer.render(scene, camera) })
      }

      const paint: Api['paint'] = (values, selected) => {
        const css = getComputedStyle(el)
        const read = (token: string, fallback: string) => new THREE.Color(css.getPropertyValue(token).trim() || fallback)
        const action = read('--action', '#1E4FD0'), gold = read('--gold-fill', '#EBB410')
        const base = read('--line-2', '#BEC5BD'), other = base.clone().lerp(read('--surface', '#FAFBF8'), 0.5)
        for (const mesh of meshes) {
          const name = mesh.userData.group as string
          const level = Math.max(0, Math.min(1, values[name] || 0))
          if (!name) mesh.material.color.copy(other)
          else if (name === selected) mesh.material.color.copy(gold)
          else mesh.material.color.copy(base).lerp(action, level > 0 ? 0.2 + 0.8 * level : 0)
        }
        invalidate()
      }
      const turn: Api['turn'] = degrees => {
        const radius = camera.position.distanceTo(controls.target)
        const from = Math.atan2(camera.position.x, camera.position.z)
        const raw = (degrees * Math.PI) / 180 - from
        const delta = Math.atan2(Math.sin(raw), Math.cos(raw))
        const place = (angle: number) => {
          camera.position.set(Math.sin(angle) * radius, controls.target.y, Math.cos(angle) * radius)
          controls.update(); invalidate()
        }
        cancelAnimationFrame(spin)
        if (reduced) { place(from + delta); return }
        const started = performance.now()
        const step = (now: number) => {
          const t = Math.min(1, (now - started) / 380)
          place(from + delta * (1 - (1 - t) ** 3))
          if (t < 1 && !disposed) spin = requestAnimationFrame(step)
        }
        spin = requestAnimationFrame(step)
      }

      // Касание без сдвига — выбор мышцы; со сдвигом — вращение.
      const ray = new THREE.Raycaster(), pointer = new THREE.Vector2()
      let startX = 0, startY = 0
      const down = (event: PointerEvent) => { startX = event.clientX; startY = event.clientY; cancelAnimationFrame(spin) }
      const up = (event: PointerEvent) => {
        if (Math.hypot(event.clientX - startX, event.clientY - startY) > 8) return
        const box = canvas.getBoundingClientRect()
        pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1)
        ray.setFromCamera(pointer, camera)
        const hit = ray.intersectObjects(meshes)[0]
        const name = hit?.object.userData.group as string | undefined
        if (name) latest.current.onSelect(name)
      }
      const resize = () => {
        const width = el.clientWidth, height = el.clientHeight
        if (!width || !height) return
        renderer.setSize(width, height, false)
        camera.aspect = width / height
        camera.updateProjectionMatrix()
        invalidate()
      }
      const visibility = () => { if (document.hidden) { cancelAnimationFrame(frame); frame = 0 } else invalidate() }
      const repaint = () => paint(latest.current.levels, latest.current.group)
      const sizes = new ResizeObserver(resize)
      const theme = new MutationObserver(repaint)
      const scheme = window.matchMedia('(prefers-color-scheme: dark)')

      canvas.addEventListener('pointerdown', down)
      canvas.addEventListener('pointerup', up)
      controls.addEventListener('change', invalidate)
      document.addEventListener('visibilitychange', visibility)
      scheme.addEventListener('change', repaint)
      theme.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']})
      sizes.observe(el)

      let cleaned = false
      cleanup = () => {
        if (cleaned) return
        cleaned = true
        cancelAnimationFrame(frame); cancelAnimationFrame(spin)
        sizes.disconnect(); theme.disconnect()
        scheme.removeEventListener('change', repaint)
        document.removeEventListener('visibilitychange', visibility)
        controls.removeEventListener('change', invalidate)
        canvas.removeEventListener('pointerdown', down)
        canvas.removeEventListener('pointerup', up)
        controls.dispose()
        if (model) release(model)
        renderer.dispose()
        renderer.forceContextLoss()
        canvas.remove()
        api.current = null
      }

      new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(MODEL_URL, gltf => {
        if (disposed) { release(gltf.scene); return }
        model = gltf.scene
        const box = new THREE.Box3().setFromObject(model)
        const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3())
        const scale = 3.1 / size.y
        model.scale.multiplyScalar(scale)
        model.position.sub(center.multiplyScalar(scale))
        model.position.y += 1.65
        model.traverse(node => {
          if (!(node instanceof THREE.Mesh)) return
          const label = String(node.userData.group || node.userData.name || node.name).toLowerCase()
          node.userData.group = groupOf(label)
          const old = node.material
          // Цвет вершин модели (оттенки тканей) не используется: тело нейтральное, цвет несёт только нагрузку.
          node.material = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 0.82, metalness: 0})
          for (const material of Array.isArray(old) ? old : [old]) material.dispose()
          meshes.push(node as Mesh)
        })
        scene.add(model)
        api.current = {paint, turn}
        repaint()
        setStatus('ready')
      }, undefined, () => {
        if (disposed) return
        cleanup()
        setStatus('failed')
      })
      resize()
    })()
    return () => { disposed = true; cleanup() }
  }, [])

  useEffect(() => { api.current?.paint(levels, group) }, [levels, group, status])

  if (status === 'failed' || status === 'unsupported')
    return <p className="banner" role="status">
      {status === 'failed' ? 'Модель не загрузилась — проверь сеть и открой экран ещё раз.' : 'На этом устройстве 3D недоступно.'} Все данные есть в списке групп.
    </p>
  return <div className="model">
    <div ref={host} role="img" aria-label="Анатомическая модель: чем ярче мышца, тем больше значение в выбранном режиме"
      style={{position: 'absolute', inset: 0, visibility: status === 'ready' ? 'visible' : 'hidden'}}/>
    {status === 'loading' && <div className="skeleton" style={{position: 'absolute', inset: 0, borderRadius: 0}} role="status" aria-label="Загрузка анатомической модели"/>}
    {status === 'ready' && <div className="model-tools">
      <button className="btn sm" onClick={() => api.current?.turn(0)}>Спереди</button>
      <button className="btn sm" onClick={() => api.current?.turn(180)}>Сзади</button>
    </div>}
  </div>
}
