// Models and textures load normally from a web server. A page opened straight from
// the folder (file://) may not fetch files, so there they come from assets/offline.js.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

let offline;
export function assetUrl(path) {
  if (location.protocol !== 'file:') return Promise.resolve(path);
  offline ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'assets/offline.js';
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return offline.then(() => window.PORTFOLIO_OFFLINE[path]);
}

export const loadModel = path => assetUrl(path).then(url => new GLTFLoader().loadAsync(url)).then(gltf => gltf.scene);

let copter;                                   // shared by the hero and the simulator
export function loadCopter() {
  copter ||= loadModel('assets/models/copter.glb');
  return copter.then(model => model.clone(true));
}
