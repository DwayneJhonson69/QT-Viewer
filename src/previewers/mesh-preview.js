/**
 * Three.js WebGL 3D Mesh and Material previewer.
 * Supports orbit, zoom, pan, wireframe toggle, grid & axes toggles,
 * basic 3-point lighting, and OBJ/JSON export.
 */

import * as THREE from "three";
import { OrbitControls } from "../../vendor/three/OrbitControls.js";
import { downloadSingleAsset } from "../export/export-manager.js";

export function mountMeshPreview(container, asset) {
  const { positions, normals, uvs, indices, vertexCount, triangleCount } = asset.previewData;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  if (normals) {
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  } else {
    geometry.computeVertexNormals();
  }
  if (uvs) {
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  }
  if (indices) {
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  }
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();

  const material = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.55,
    metalness: 0.15,
    side: THREE.DoubleSide
  });

  const mesh = new THREE.Mesh(geometry, material);

  return mountThreeViewport(container, {
    asset,
    object: mesh,
    material,
    geometry,
    badges: [
      `Vertices: ${vertexCount.toLocaleString()}`,
      `Triangles: ${triangleCount.toLocaleString()}`,
      `Normals: ${normals ? "Yes" : "Computed"}`,
      `UV0: ${uvs ? "Yes" : "No"}`
    ],
    downloadLabel: "Download OBJ"
  });
}

export function mountMaterialPreview(container, asset) {
  const matData = asset.previewData;
  const geometry = new THREE.SphereGeometry(1, 48, 32);

  // Pick main texture if resolved in bundle
  const resolved = matData.resolvedTextures || {};
  const mainTexInfo = resolved._MainTex || resolved._BaseMap || Object.values(resolved).find((t) => t?.rgba);

  const colorEntry = (matData.colors || []).find((c) => c.name === "_Color" || c.name === "_BaseColor");
  const cVal = colorEntry?.value || { r: 0.78, g: 0.82, b: 0.9, a: 1 };
  const metallic = (matData.floats || []).find((f) => f.name === "_Metallic")?.value ?? 0.15;
  const smoothness = (matData.floats || []).find((f) => f.name === "_Glossiness" || f.name === "_Smoothness")?.value ?? 0.5;

  let mapTexture = null;
  if (mainTexInfo?.rgba && mainTexInfo.width && mainTexInfo.height) {
    mapTexture = new THREE.DataTexture(
      new Uint8Array(mainTexInfo.rgba),
      mainTexInfo.width,
      mainTexInfo.height,
      THREE.RGBAFormat
    );
    mapTexture.flipY = true;
    mapTexture.colorSpace = THREE.SRGBColorSpace;
    mapTexture.needsUpdate = true;
  }

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cVal.r, cVal.g, cVal.b),
    metalness: Math.max(0, Math.min(1, metallic)),
    roughness: Math.max(0.05, Math.min(1, 1 - smoothness)),
    map: mapTexture,
    transparent: cVal.a < 0.99,
    opacity: cVal.a
  });

  const mesh = new THREE.Mesh(geometry, material);

  const noticeText = `Preview uses a standard WebGL PBR approximation${matData.shaderName ? ` (original Unity shader "${matData.shaderName}" cannot be executed directly in WebGL)` : " (original Unity shader cannot be executed in WebGL)"}.`;

  return mountThreeViewport(container, {
    asset,
    object: mesh,
    material,
    geometry,
    extraTexture: mapTexture,
    noticeText,
    badges: [
      `Shader: ${matData.shaderName || "Referenced"}`,
      `Textures: ${(matData.textures || []).length}`,
      `Colors: ${(matData.colors || []).length}`,
      `Floats: ${(matData.floats || []).length}`
    ],
    downloadLabel: "Download Material JSON"
  });
}

function mountThreeViewport(container, opts) {
  const { asset, object, material, geometry, extraTexture = null, badges = [], downloadLabel, noticeText = null } = opts;

  const wrapper = document.createElement("div");
  wrapper.className = "preview-mesh-shell";

  const toolbar = document.createElement("div");
  toolbar.className = "preview-toolbar";
  toolbar.innerHTML = `
    <div class="preview-toolbar-group">
      ${badges.map((b) => `<span class="pill">${escapeHtml(b)}</span>`).join("")}
    </div>
    <div class="preview-toolbar-group">
      <button type="button" class="btn-sm" data-action="wireframe" aria-pressed="false">Wireframe</button>
      <button type="button" class="btn-sm active" data-action="grid" aria-pressed="true">Grid</button>
      <button type="button" class="btn-sm active" data-action="axes" aria-pressed="true">Axes</button>
      <button type="button" class="btn-sm" data-action="reset">Reset Camera</button>
      <button type="button" class="btn-sm btn-primary" data-action="download">${escapeHtml(downloadLabel)}</button>
    </div>
  `;

  wrapper.appendChild(toolbar);

  if (noticeText) {
    const banner = document.createElement("div");
    banner.className = "preview-notice";
    banner.textContent = noticeText;
    wrapper.appendChild(banner);
  }

  const canvasHost = document.createElement("div");
  canvasHost.className = "three-canvas-host";
  wrapper.appendChild(canvasHost);
  container.replaceChildren(wrapper);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  } catch (err) {
    canvasHost.innerHTML = `<div class="empty-state"><p>WebGL context could not be initialized: ${escapeHtml(err.message)}</p></div>`;
    return () => {};
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x0b0e14, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  // Lighting
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.85);
  scene.add(hemi);
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.3);
  keyLight.position.set(5, 8, 6);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x818cf8, 0.55);
  rimLight.position.set(-5, -3, -6);
  scene.add(rimLight);

  scene.add(object);

  // Frame object nicely
  const box = new THREE.Box3().setFromObject(object);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 0.1);

  const gridSize = Math.max(4, Math.ceil(maxDim * 2.5));
  const grid = new THREE.GridHelper(gridSize, 20, 0x334155, 0x1e293b);
  grid.position.y = box.min.y;
  scene.add(grid);

  const axes = new THREE.AxesHelper(maxDim * 0.75);
  scene.add(axes);

  function resetCamera() {
    const dist = maxDim * 1.9;
    camera.position.set(center.x + dist * 0.7, center.y + dist * 0.55, center.z + dist * 0.85);
    camera.near = Math.max(0.001, dist / 500);
    camera.far = Math.max(100, dist * 50);
    camera.updateProjectionMatrix();
    controls.target.copy(center);
    controls.update();
  }
  resetCamera();

  canvasHost.appendChild(renderer.domElement);

  const resize = () => {
    const w = canvasHost.clientWidth || 640;
    const h = canvasHost.clientHeight || 420;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(canvasHost);

  let rafId = 0;
  let disposed = false;
  function animate() {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  toolbar.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "wireframe") {
      material.wireframe = !material.wireframe;
      btn.classList.toggle("active", material.wireframe);
      btn.setAttribute("aria-pressed", String(material.wireframe));
    } else if (action === "grid") {
      grid.visible = !grid.visible;
      btn.classList.toggle("active", grid.visible);
      btn.setAttribute("aria-pressed", String(grid.visible));
    } else if (action === "axes") {
      axes.visible = !axes.visible;
      btn.classList.toggle("active", axes.visible);
      btn.setAttribute("aria-pressed", String(axes.visible));
    } else if (action === "reset") {
      resetCamera();
    } else if (action === "download") {
      downloadSingleAsset(asset);
    }
  });

  return () => {
    disposed = true;
    cancelAnimationFrame(rafId);
    ro.disconnect();
    controls.dispose();
    geometry.dispose();
    material.dispose();
    if (extraTexture) extraTexture.dispose();
    renderer.dispose();
  };
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
