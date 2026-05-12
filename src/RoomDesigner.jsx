import { useState, useEffect, useRef, Suspense, useCallback } from "react";
import * as THREE from "three";

// ─── Constants ────────────────────────────────────────────────────────────────
const PRODUCTS = [
  { id: "bed",            label: "Single Bed",     file: "Bed_Single.glb",      icon: "🛏️",  w: 1.0, d: 2.0 },
  { id: "desk",           label: "Desk",           file: "Desk.glb",            icon: "🪑",  w: 1.2, d: 0.6 },
  { id: "execchair",      label: "Executive Chair",file: "Executive_Chair.glb", icon: "🪑",  w: 0.7, d: 0.7 },
  { id: "officechair",    label: "Office Chair",   file: "Office_Chair.glb",    icon: "💺",  w: 0.6, d: 0.6 },
  { id: "standingdesk",   label: "Standing Desk",  file: "Standing_Desk.glb",   icon: "🖥️",  w: 1.4, d: 0.7 },
];

const ROOM_W = 5;   // metres
const ROOM_D = 5;
const ROOM_H = 2.8;
const GRID   = 0.25;
const snap   = v => Math.round(v / GRID) * GRID;

let _nextId = 1;
const uid   = () => _nextId++;

// ─── GLB Loader (vanilla Three.js – no external npm) ─────────────────────────
async function loadGLB(url) {
  const { GLTFLoader } = await import(
    "https://cdn.jsdelivr.net/npm/three@0.157.0/examples/jsm/loaders/GLTFLoader.js"
  );
  return new Promise((res, rej) => {
    new GLTFLoader().load(url, gltf => res(gltf.scene), undefined, rej);
  });
}

// ─── useThreeScene ─────────────────────────────────────────────────────────--
function useThreeScene(canvasRef) {
  const sceneRef    = useRef(null);
  const rendererRef = useRef(null);
  const cameraRef   = useRef(null);
  const rafRef      = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Renderer
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type    = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace   = THREE.SRGBColorSpace;
    rendererRef.current = renderer;

    // Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf5f2ee);
    sceneRef.current = scene;

    // Camera – isometric-ish perspective from top-right
    const aspect = canvas.clientWidth / canvas.clientHeight;
    const camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 100);
    camera.position.set(ROOM_W * 1.3, ROOM_H * 2.2, ROOM_D * 1.8);
    camera.lookAt(ROOM_W / 2, 0, ROOM_D / 2);
    cameraRef.current = camera;

    // Lights
    const ambient = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight(0xfff8f0, 1.8);
    sun.position.set(8, 12, 6);
    sun.castShadow = true;
    sun.shadow.camera.left  = -8;
    sun.shadow.camera.right =  8;
    sun.shadow.camera.top   =  8;
    sun.shadow.camera.bottom= -8;
    sun.shadow.mapSize.set(2048, 2048);
    scene.add(sun);

    // Floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_W, ROOM_D),
      new THREE.MeshLambertMaterial({ color: 0xe8ddd0 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(ROOM_W / 2, 0, ROOM_D / 2);
    floor.receiveShadow = true;
    scene.add(floor);

    // Grid
    const grid = new THREE.GridHelper(Math.max(ROOM_W, ROOM_D), Math.max(ROOM_W, ROOM_D) / GRID, 0xb0a898, 0xb0a898);
    grid.position.set(ROOM_W / 2, 0.001, ROOM_D / 2);
    grid.material.opacity = 0.35;
    grid.material.transparent = true;
    scene.add(grid);

    // Walls
    const wallMat = new THREE.MeshLambertMaterial({ color: 0xfaf6f1, side: THREE.BackSide });
    const walls   = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM_W, ROOM_H, ROOM_D),
      wallMat
    );
    walls.position.set(ROOM_W / 2, ROOM_H / 2, ROOM_D / 2);
    scene.add(walls);

    // Resize
    const onResize = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    onResize();
    window.addEventListener("resize", onResize);

    // Render loop
    const loop = () => {
      rafRef.current = requestAnimationFrame(loop);
      renderer.render(scene, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener("resize", onResize);
      renderer.dispose();
    };
  }, [canvasRef]);

  return { sceneRef, cameraRef, rendererRef };
}

// ─── PlacedItem ────────────────────────────────────────────────────────────--
// Manages one 3D object in the scene
function usePlacedItems(sceneRef) {
  const meshMap = useRef({});   // id → THREE.Group
  const loaded  = useRef({});   // file → Promise<scene>

  const getModel = useCallback(async (file) => {
    if (!loaded.current[file]) {
      loaded.current[file] = loadGLB(`/uploads/${file}`);
    }
    const src = await loaded.current[file];
    return src.clone(true);
  }, []);

  const add = useCallback(async (item) => {
    const scene = sceneRef.current;
    if (!scene) return;
    const obj = await getModel(item.file);

    // Auto-scale to nominal size
    const box = new THREE.Box3().setFromObject(obj);
    const sz  = box.getSize(new THREE.Vector3());
    const s   = Math.min(item.w / sz.x, item.d / sz.z, ROOM_H * 0.9 / sz.y);
    obj.scale.setScalar(s);

    // Ground it
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y = -box2.min.y;
    obj.position.x = item.x;
    obj.position.z = item.z;
    obj.rotation.y = item.rot || 0;

    obj.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });

    // Outline group
    const group = new THREE.Group();
    group.add(obj);
    group.userData.itemId = item.id;
    scene.add(group);
    meshMap.current[item.id] = group;
  }, [sceneRef, getModel]);

  const remove = useCallback((id) => {
    const scene = sceneRef.current;
    const obj   = meshMap.current[id];
    if (scene && obj) { scene.remove(obj); delete meshMap.current[id]; }
  }, [sceneRef]);

  const update = useCallback((id, x, z, rot) => {
    const obj = meshMap.current[id];
    if (!obj) return;
    obj.position.x = x;
    obj.position.z = z;
    if (rot !== undefined) obj.rotation.y = rot;
  }, []);

  const highlight = useCallback((id, on) => {
    const obj = meshMap.current[id];
    if (!obj) return;
    obj.traverse(c => {
      if (c.isMesh && c.material) {
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        mats.forEach(m => { m.emissive?.set(on ? 0x3377ff : 0x000000); });
      }
    });
  }, []);

  return { add, remove, update, highlight, meshMap };
}

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function RoomDesigner() {
  const canvasRef = useRef(null);
  const { sceneRef, cameraRef, rendererRef } = useThreeScene(canvasRef);
  const { add, remove, update, highlight, meshMap } = usePlacedItems(sceneRef);

  const [items,       setItems]       = useState([]);   // { id, file, label, x, z, rot, w, d }
  const [selected,    setSelected]    = useState(null); // id
  const [dragging,    setDragging]    = useState(null); // id
  const [camAngle,    setCamAngle]    = useState(0);    // orbit Y
  const [camElev,     setCamElev]     = useState(55);   // degrees
  const [arSupported, setArSupported] = useState(false);
  const [arActive,    setArActive]    = useState(false);
  const [toast,       setToast]       = useState(null);
  const orbitRef  = useRef(null);   // { startX, startY, startAngle, startElev }
  const dragRef   = useRef(null);   // drag state

  // ── Check WebXR AR support
  useEffect(() => {
    if (navigator.xr) {
      navigator.xr.isSessionSupported("immersive-ar").then(ok => setArSupported(ok));
    }
  }, []);

  // ── Sync camera from angle/elevation state
  useEffect(() => {
    const camera = cameraRef.current;
    if (!camera) return;
    const r     = ROOM_W * 1.8;
    const elRad = (camElev * Math.PI) / 180;
    const aRad  = (camAngle * Math.PI) / 180;
    camera.position.set(
      ROOM_W / 2 + r * Math.cos(elRad) * Math.sin(aRad),
      r * Math.sin(elRad),
      ROOM_D / 2 + r * Math.cos(elRad) * Math.cos(aRad)
    );
    camera.lookAt(ROOM_W / 2, 0.5, ROOM_D / 2);
  }, [camAngle, camElev, cameraRef]);

  // ── Raycast helper
  const raycast = useCallback((clientX, clientY) => {
    const canvas   = canvasRef.current;
    const camera   = cameraRef.current;
    const scene    = sceneRef.current;
    if (!canvas || !camera || !scene) return null;
    const rect     = canvas.getBoundingClientRect();
    const ndcX     = ((clientX - rect.left) / rect.width)  * 2 - 1;
    const ndcY    = -((clientY - rect.top)  / rect.height) * 2 + 1;
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);
    // Floor plane y=0
    const plane  = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const target = new THREE.Vector3();
    raycaster.ray.intersectPlane(plane, target);
    return target;
  }, [cameraRef, sceneRef]);

  // ── Hit test for existing items
  const hitItem = useCallback((clientX, clientY) => {
    const canvas   = canvasRef.current;
    const camera   = cameraRef.current;
    const scene    = sceneRef.current;
    if (!canvas || !camera || !scene) return null;
    const rect = canvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width)  * 2 - 1;
    const ndcY = -((clientY - rect.top)  / rect.height) * 2 + 1;
    const ray  = new THREE.Raycaster();
    ray.setFromCamera({ x: ndcX, y: ndcY }, camera);
    const objs = Object.values(meshMap.current);
    const hits = ray.intersectObjects(objs, true);
    if (!hits.length) return null;
    let obj = hits[0].object;
    while (obj.parent && !obj.userData.itemId) obj = obj.parent;
    return obj.userData.itemId || null;
  }, [cameraRef, sceneRef, meshMap]);

  // ── Add product
  const addProduct = useCallback(async (product) => {
    const id   = uid();
    const item = { ...product, id, x: snap(ROOM_W / 2), z: snap(ROOM_D / 2), rot: 0 };
    setItems(prev => [...prev, item]);
    await add(item);
    setSelected(id);
    showToast(`${product.label} placed`);
  }, [add]);

  // ── Select
  const selectItem = useCallback((id) => {
    setSelected(prev => {
      if (prev) highlight(prev, false);
      if (id)   highlight(id,   true);
      return id;
    });
  }, [highlight]);

  // ── Delete selected
  const deleteSelected = useCallback(() => {
    if (!selected) return;
    remove(selected);
    setItems(prev => prev.filter(i => i.id !== selected));
    setSelected(null);
  }, [selected, remove]);

  // ── Rotate selected
  const rotateSelected = useCallback(() => {
    if (!selected) return;
    setItems(prev => prev.map(i => {
      if (i.id !== selected) return i;
      const rot = (i.rot + Math.PI / 2) % (Math.PI * 2);
      update(i.id, i.x, i.z, rot);
      return { ...i, rot };
    }));
  }, [selected, update]);

  // ── Toast
  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2000);
  };

  // ── Pointer events on canvas
  const pointerDown = useCallback((e) => {
    const hit = hitItem(e.clientX, e.clientY);
    if (hit) {
      selectItem(hit);
      dragRef.current = { id: hit, startX: e.clientX, startY: e.clientY, moved: false };
      setDragging(hit);
    } else {
      // Start orbit
      orbitRef.current = { startX: e.clientX, startY: e.clientY, startAngle: camAngle, startElev: camElev };
      selectItem(null);
    }
  }, [hitItem, selectItem, camAngle, camElev]);

  const pointerMove = useCallback((e) => {
    if (dragRef.current) {
      // Drag item on floor
      dragRef.current.moved = true;
      const pt = raycast(e.clientX, e.clientY);
      if (!pt) return;
      const item = items.find(i => i.id === dragRef.current.id);
      if (!item) return;
      const hw = item.w / 2, hd = item.d / 2;
      const nx = snap(Math.max(hw, Math.min(ROOM_W - hw, pt.x)));
      const nz = snap(Math.max(hd, Math.min(ROOM_D - hd, pt.z)));
      update(item.id, nx, nz);
      setItems(prev => prev.map(i => i.id === item.id ? { ...i, x: nx, z: nz } : i));
    } else if (orbitRef.current) {
      const dx = e.clientX - orbitRef.current.startX;
      const dy = e.clientY - orbitRef.current.startY;
      setCamAngle(orbitRef.current.startAngle - dx * 0.4);
      setCamElev(Math.max(15, Math.min(85, orbitRef.current.startElev + dy * 0.3)));
    }
  }, [raycast, items, update]);

  const pointerUp = useCallback(() => {
    dragRef.current  = null;
    orbitRef.current = null;
    setDragging(null);
  }, []);

  // ── WebXR AR
  const launchAR = useCallback(async () => {
    if (!arSupported) { showToast("AR not supported on this device"); return; }
    try {
      const session = await navigator.xr.requestSession("immersive-ar", {
        requiredFeatures: ["hit-test", "dom-overlay"],
        domOverlay: { root: document.body },
      });
      setArActive(true);
      const renderer = rendererRef.current;
      renderer.xr.enabled = true;
      renderer.xr.setSession(session);
      session.addEventListener("end", () => {
        setArActive(false);
        renderer.xr.enabled = false;
      });
      showToast("AR mode active – tap to place furniture");
    } catch (err) {
      showToast("AR failed: " + err.message);
    }
  }, [arSupported, rendererRef]);

  const selectedItem = items.find(i => i.id === selected);

  return (
    <div style={styles.root}>
      {/* ── Header */}
      <header style={styles.header}>
        <div style={styles.logo}>
          <span style={styles.logoIcon}>🪴</span>
          <span style={styles.logoText}>RoomDraft</span>
        </div>
        <div style={styles.headerActions}>
          {arSupported && (
            <button style={styles.arBtn} onClick={launchAR}>
              {arActive ? "Exit AR" : "View in AR"}
            </button>
          )}
        </div>
      </header>

      <div style={styles.body}>
        {/* ── Sidebar */}
        <aside style={styles.sidebar}>
          <div style={styles.sideSection}>
            <p style={styles.sideLabel}>PRODUCTS</p>
            {PRODUCTS.map(p => (
              <button key={p.id} style={styles.productBtn} onClick={() => addProduct(p)}>
                <span style={styles.productIcon}>{p.icon}</span>
                <div>
                  <div style={styles.productName}>{p.label}</div>
                  <div style={styles.productSize}>{p.w}m × {p.d}m</div>
                </div>
                <span style={styles.addPlus}>+</span>
              </button>
            ))}
          </div>

          {/* ── Selection panel */}
          {selectedItem && (
            <div style={styles.sideSection}>
              <p style={styles.sideLabel}>SELECTED</p>
              <div style={styles.selPanel}>
                <div style={styles.selName}>{selectedItem.label}</div>
                <div style={styles.selCoords}>
                  X: {selectedItem.x.toFixed(2)}m &nbsp;|&nbsp; Z: {selectedItem.z.toFixed(2)}m
                </div>
                <div style={styles.selActions}>
                  <button style={styles.actionBtn} onClick={rotateSelected}>⟳ Rotate</button>
                  <button style={{...styles.actionBtn, ...styles.deleteBtn}} onClick={deleteSelected}>🗑 Remove</button>
                </div>
              </div>
            </div>
          )}

          <div style={styles.sideSection}>
            <p style={styles.sideLabel}>PLACED ({items.length})</p>
            {items.length === 0 && <p style={styles.emptyHint}>Add products from the list above</p>}
            {items.map(it => (
              <div
                key={it.id}
                style={{ ...styles.placedRow, ...(it.id === selected ? styles.placedRowSel : {}) }}
                onClick={() => selectItem(it.id)}
              >
                <span style={styles.placedIcon}>{PRODUCTS.find(p => p.id === it.id.toString().replace(/\d+/,"") || p.file === it.file)?.icon || "📦"}</span>
                <span style={styles.placedName}>{it.label}</span>
              </div>
            ))}
          </div>

          <div style={styles.hints}>
            <p style={styles.hintLine}>🖱 Drag canvas to orbit</p>
            <p style={styles.hintLine}>✋ Drag furniture to move</p>
            <p style={styles.hintLine}>⟳ Use rotate to turn item</p>
          </div>
        </aside>

        {/* ── 3D Canvas */}
        <div style={styles.canvasWrap}>
          <canvas
            ref={canvasRef}
            style={{ ...styles.canvas, cursor: dragging ? "grabbing" : "default" }}
            onPointerDown={pointerDown}
            onPointerMove={pointerMove}
            onPointerUp={pointerUp}
            onPointerLeave={pointerUp}
          />
          <div style={styles.roomLabel}>Room: {ROOM_W}m × {ROOM_D}m × {ROOM_H}m</div>
        </div>
      </div>

      {/* ── Toast */}
      {toast && <div style={styles.toast}>{toast}</div>}
    </div>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = {
  root: {
    display: "flex", flexDirection: "column",
    height: "100vh", width: "100vw",
    fontFamily: "'Helvetica Neue', Helvetica, Arial, sans-serif",
    background: "#f5f2ee", color: "#1a1a1a",
    overflow: "hidden",
  },
  header: {
    display: "flex", alignItems: "center", justifyContent: "space-between",
    padding: "0 20px", height: 52,
    background: "#fff", borderBottom: "1px solid #e5e0d8",
    flexShrink: 0,
  },
  logo: { display: "flex", alignItems: "center", gap: 8 },
  logoIcon: { fontSize: 22 },
  logoText: { fontSize: 17, fontWeight: 600, letterSpacing: "0.02em", color: "#1a1a1a" },
  headerActions: { display: "flex", gap: 10 },
  arBtn: {
    padding: "6px 14px", borderRadius: 6, border: "1.5px solid #1a1a1a",
    background: "#1a1a1a", color: "#fff", fontSize: 13, fontWeight: 500,
    cursor: "pointer",
  },
  body: {
    display: "flex", flex: 1, overflow: "hidden",
  },
  sidebar: {
    width: 240, background: "#fff", borderRight: "1px solid #e5e0d8",
    display: "flex", flexDirection: "column", overflowY: "auto",
    flexShrink: 0,
  },
  sideSection: {
    padding: "14px 16px", borderBottom: "1px solid #f0ece5",
  },
  sideLabel: {
    fontSize: 10, fontWeight: 700, letterSpacing: "0.1em",
    color: "#999", margin: "0 0 10px",
  },
  productBtn: {
    display: "flex", alignItems: "center", gap: 10,
    width: "100%", padding: "8px 10px",
    background: "none", border: "1px solid #e5e0d8", borderRadius: 8,
    marginBottom: 6, cursor: "pointer", textAlign: "left",
    transition: "background 0.15s",
  },
  productIcon: { fontSize: 20, flexShrink: 0 },
  productName: { fontSize: 13, fontWeight: 500, color: "#1a1a1a" },
  productSize: { fontSize: 11, color: "#999", marginTop: 1 },
  addPlus: {
    marginLeft: "auto", fontSize: 18, color: "#bbb", fontWeight: 300,
  },
  selPanel: {
    background: "#f9f7f4", borderRadius: 8, padding: "10px 12px",
  },
  selName: { fontSize: 14, fontWeight: 600, marginBottom: 4 },
  selCoords: { fontSize: 11, color: "#777", marginBottom: 10 },
  selActions: { display: "flex", gap: 6 },
  actionBtn: {
    flex: 1, padding: "6px 0", borderRadius: 6,
    border: "1px solid #e5e0d8", background: "#fff",
    fontSize: 12, cursor: "pointer", fontWeight: 500,
  },
  deleteBtn: { borderColor: "#ffcccc", color: "#cc3333", background: "#fff5f5" },
  placedRow: {
    display: "flex", alignItems: "center", gap: 8,
    padding: "6px 8px", borderRadius: 6, marginBottom: 4,
    cursor: "pointer", border: "1px solid transparent",
  },
  placedRowSel: { background: "#eff4ff", border: "1px solid #c0d0ff" },
  placedIcon: { fontSize: 16 },
  placedName: { fontSize: 13 },
  emptyHint: { fontSize: 12, color: "#bbb", margin: 0 },
  hints: { padding: "12px 16px", marginTop: "auto" },
  hintLine: { fontSize: 11, color: "#aaa", margin: "2px 0" },
  canvasWrap: { flex: 1, position: "relative", overflow: "hidden" },
  canvas: { width: "100%", height: "100%", display: "block", touchAction: "none" },
  roomLabel: {
    position: "absolute", bottom: 14, right: 16,
    fontSize: 11, color: "#999", background: "rgba(255,255,255,0.8)",
    padding: "3px 8px", borderRadius: 4,
  },
  toast: {
    position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)",
    background: "#1a1a1a", color: "#fff", padding: "8px 20px",
    borderRadius: 20, fontSize: 13, fontWeight: 500,
    pointerEvents: "none", zIndex: 1000,
  },
};
