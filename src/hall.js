// Orbitable viewer for the INSAT hall digital twin. Loads only when scrolled near.
import * as THREE from 'three';
import { loadModel } from './assets.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const box = document.getElementById('hall');
const hint = document.getElementById('hall-hint');

function start() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('hall-canvas'), antialias: true, alpha: true });
  } catch (e) { hint.textContent = 'This browser cannot show 3D.'; return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x4d463d, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(1, 2, 1.4);
  scene.add(sun);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  controls.autoRotateSpeed = 0.7;
  controls.enableZoom = false;                 // enabled on first click so the page can scroll
  controls.addEventListener('start', () => { controls.autoRotate = false; controls.enableZoom = true; });
  box.addEventListener('pointerleave', () => controls.enableZoom = false);

  loadModel('assets/models/hall.glb').then(model => {
    model.traverse(o => { if (o.isMesh) o.material.side = THREE.DoubleSide; });
    const bounds = new THREE.Box3().setFromObject(model);
    const centre = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
    model.position.sub(centre);
    scene.add(model);
    const r = size.length() / 2;
    camera.position.set(r * 0.6, r * 0.55, r * 0.75);
    camera.far = r * 20;
    camera.updateProjectionMatrix();
    controls.minDistance = r * 0.15;
    controls.maxDistance = r * 4;
    hint.textContent = 'Drag to rotate · scroll to zoom · right-drag to pan';
  }).catch(() => { hint.textContent = 'Model failed to load.'; });

  const resize = () => {
    renderer.setSize(box.clientWidth, box.clientHeight, false);
    camera.aspect = box.clientWidth / box.clientHeight;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(box);
  resize();

  new IntersectionObserver(entries => {
    renderer.setAnimationLoop(entries[entries.length - 1].isIntersecting ? () => { controls.update(); renderer.render(scene, camera); } : null);
  }).observe(box);
}

const near = new IntersectionObserver(entries => {
  if (entries.some(e => e.isIntersecting)) { near.disconnect(); start(); }
}, { rootMargin: '600px' });
near.observe(box);
