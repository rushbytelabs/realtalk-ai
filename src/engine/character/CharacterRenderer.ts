import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Attention } from "./Attention";
import { enhance_avatar } from "./enhance";
import { FaceAnimator, type FaceFrame, type FaceInput } from "./FaceAnimator";

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
      m.dispose();
    }
  });
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Owns the WebGL scene and its frame loop, fully outside React's render cycle. */
export class CharacterRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(22, 1, 0.05, 20);
  private model: THREE.Object3D | null = null;
  private face: FaceAnimator | null = null;
  private attention: Attention;
  private eyeHeight = 1.6;
  private eyeDepth = 0.1;
  private raf = 0;
  private last = 0;
  private loadId = 0;
  private observer: ResizeObserver;
  private container: HTMLElement;
  private input: () => FaceInput;

  private baseCam = new THREE.Vector3();
  private baseLookY = 1.5;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private rim2Light: THREE.DirectionalLight;
  private rimBase = new THREE.Color(0x5b7cff);
  private rimHot = new THREE.Color(0x9f6bff);
  private rim2Base = new THREE.Color(0x9a5bff);
  private rim2Hot = new THREE.Color(0xff3fb4);

  constructor(container: HTMLElement, input: () => FaceInput) {
    this.container = container;
    this.input = input;
    this.attention = new Attention(container);
    // Throws if WebGL is unavailable; the caller shows a fallback.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.domElement.className = "block h-full w-full";
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(room, 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    room.dispose();
    pmrem.dispose();

    this.keyLight = new THREE.DirectionalLight(0xffe9da, 1.7);
    this.keyLight.position.set(0.9, 2.2, 1.6);
    this.rimLight = new THREE.DirectionalLight(0x5b7cff, 2.6);
    this.rimLight.position.set(-1.6, 1.9, -1);
    this.rim2Light = new THREE.DirectionalLight(0x9a5bff, 1.6);
    this.rim2Light.position.set(1.6, 1.5, -1.2);
    this.scene.add(this.keyLight, this.rimLight, this.rim2Light);

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    this.raf = requestAnimationFrame(this.tick);
  }

  /** Parses a model that was already fetched as an ArrayBuffer (or a promise of one). */
  async load(buffer: Promise<ArrayBuffer> | ArrayBuffer) {
    const id = ++this.loadId;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const data = buffer instanceof ArrayBuffer ? buffer : await buffer;
    const gltf = await loader.parseAsync(data, "");
    if (id !== this.loadId) return disposeTree(gltf.scene);
    if (this.model) {
      this.scene.remove(this.model);
      disposeTree(this.model);
    }
    this.model = gltf.scene;
    this.model.traverse((o) => (o.frustumCulled = false));
    enhance_avatar(this.model, this.renderer.capabilities.getMaxAnisotropy());
    this.scene.add(this.model);
    this.model.updateMatrixWorld(true);
    const eye = this.model.getObjectByName("LeftEye");
    if (eye) {
      const p = eye.getWorldPosition(new THREE.Vector3());
      this.eyeHeight = p.y;
      this.eyeDepth = p.z;
    }
    this.face = new FaceAnimator(this.model);
    this.resize();
  }

  private resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    // Always full quality: up to 2x device pixel ratio, never downgraded.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Keep the whole head and a little shoulder in frame on any screen shape.
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const distance = Math.max(0.56 / (2 * tan), 0.38 / (2 * tan * aspect));
    const y = this.eyeHeight - 0.065;
    this.baseLookY = y;
    this.baseCam.set(0, y + 0.02, this.eyeDepth + distance);
    this.camera.position.copy(this.baseCam);
    this.camera.lookAt(0, y, 0);
    this.camera.updateProjectionMatrix();
  }

  /** Lighting and camera react to the voice and to how long the assistant has been watching. */
  private updateScene(frame: FaceFrame) {
    const attention = frame.attention;
    const reduced = attention.reducedMotion;
    const energy = reduced ? 0 : (this.face?.speechEnergy ?? 0);
    const creep = reduced ? 0 : (this.face?.creepLevel ?? 0);

    // Lights: brighter rims and shifting colour while speaking, dimmer and colder while staring.
    this.keyLight.intensity = 1.7 + energy * 0.25 - creep * 0.12;
    this.rimLight.color.copy(this.rimBase).lerp(this.rimHot, clamp01(energy * 0.85));
    this.rimLight.intensity = 2.6 + energy * 1.7 + creep * 0.3;
    this.rim2Light.color.copy(this.rim2Base).lerp(this.rim2Hot, clamp01(energy));
    this.rim2Light.intensity = 1.6 + energy * 1.8 + creep * 0.55;
    this.scene.environmentIntensity = 0.55 + energy * 0.12 - creep * 0.07;
    this.renderer.toneMappingExposure = 0.95 + energy * 0.06;

    // Camera: subtle parallax toward the pointer, gentle push-in on speech, closer during the stare.
    const px = attention.present && !reduced ? attention.x : 0;
    const py = attention.present && !reduced ? attention.y : 0;
    const t = performance.now() / 1000;
    const cam = this.camera;
    cam.position.set(
      this.baseCam.x + px * (0.012 + 0.02 * creep),
      this.baseCam.y + py * (0.008 + 0.012 * creep) + Math.sin(t * 0.7) * 0.004,
      this.baseCam.z - energy * 0.07 - creep * 0.05,
    );
    cam.lookAt(px * 0.015, this.baseLookY + py * 0.012, 0);
  }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    if (document.hidden) return;
    const input = this.input();
    const attention = this.attention.state();
    const frame: FaceFrame = { ...input, attention };
    const elapsed = now - this.last;
    if (elapsed < 1000 / 60 - 2) return;
    this.last = now;
    const dt = Math.min(elapsed / 1000, 0.1);
    this.face?.update(dt, frame);
    // A real weight shift: when she turns away while you work she also drifts half a step aside and back.
    if (this.model && this.face) {
      const away = this.face.awayAmount;
      const dir = this.face.awayDirection;
      this.model.position.x = dir * 0.045 * away;
      this.model.position.y = -0.012 * away;
      this.model.position.z = -0.045 * away;
    }
    this.updateScene(frame);
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.loadId++;
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.attention.dispose();
    if (this.model) disposeTree(this.model);
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
