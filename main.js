import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// ─── Canvas & Scene ───────────────────────────────────────────────────────────
const canvas = document.querySelector('canvas.webgl');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x393E46);
scene.fog = new THREE.FogExp2(0x393E46, 0.025);

// ─── Lighting ─────────────────────────────────────────────────────────────────
scene.add(new THREE.AmbientLight(0xffffff, 0.9));
const dirLight = new THREE.DirectionalLight(0xffffff, 2.0);
dirLight.position.set(5, 8, 5);
dirLight.castShadow = true;
scene.add(dirLight);

// ─── Grid Floor ───────────────────────────────────────────────────────────────
const GROUND_Y     = -1.5;
const GROUND_LEVEL = 0;
const grid = new THREE.GridHelper(500, 250, 0xffffff, 0xffffff);
grid.position.y = GROUND_Y;
scene.add(grid);

// ─── Clock ────────────────────────────────────────────────────────────────────
const clock = new THREE.Clock();

// ─── Input ────────────────────────────────────────────────────────────────────
const keys = { w: false, a: false, s: false, d: false, ' ': false };
window.addEventListener('keydown', (e) => {
    const k = e.key === ' ' ? ' ' : e.key.toLowerCase();
    if (k in keys) { e.preventDefault(); keys[k] = true; }
});
window.addEventListener('keyup', (e) => {
    const k = e.key === ' ' ? ' ' : e.key.toLowerCase();
    if (k in keys) keys[k] = false;
});

// ─── Pointer Lock (kunci mouse ke canvas) ─────────────────────────────────────
canvas.addEventListener('click', () => canvas.requestPointerLock());

// ─── PUBG-style Camera State ──────────────────────────────────────────────────
const camState = {
    yaw:   0,          // rotasi horizontal (kiri-kanan)
    pitch: 0.25,       // rotasi vertikal   (atas-bawah), dalam radian
    distance: 4.5,     // jarak dari model
    offsetRight: 0.6,  // geser ke kanan (efek bahu kanan)
    offsetUp: 1.4,     // tinggi pivot dari posisi model
};
const PITCH_MIN = -0.4;   // batas bawah (tidak terlalu ke bawah)
const PITCH_MAX =  1.0;   // batas atas  (tidak kebalik)
const MOUSE_SENSITIVITY = 0.002;

document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== canvas) return;
    camState.yaw   -= e.movementX * MOUSE_SENSITIVITY;
    camState.pitch -= e.movementY * MOUSE_SENSITIVITY;
    camState.pitch  = Math.max(PITCH_MIN, Math.min(PITCH_MAX, camState.pitch));
});

// Zoom dengan scroll
canvas.addEventListener('wheel', (e) => {
    camState.distance = Math.max(2, Math.min(12, camState.distance + e.deltaY * 0.01));
});

// ─── Physics / Movement ───────────────────────────────────────────────────────
const MOVE_SPEED  = 0.07;
const JUMP_FORCE  = 0.18;
const GRAVITY     = 0.012;
const ROTATE_LERP = 0.14;

let velocityY   = 0;
let isGrounded  = true;
let jumpPressed = false;
let currentAngleY = 0;
let targetAngleY  = 0;

function lerpAngle(cur, tgt, t) {
    let d = tgt - cur;
    while (d >  Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return cur + d * t;
}

// ─── Model ────────────────────────────────────────────────────────────────────
let model = null;
let mixer = null;
const loader = new GLTFLoader();

loader.load(
    '/Robot Omagad.glb',
    (gltf) => {
        model = gltf.scene;
        model.position.set(0, GROUND_LEVEL, 0);
        scene.add(model);
        if (gltf.animations?.length > 0) {
            mixer = new THREE.AnimationMixer(model);
            mixer.clipAction(gltf.animations[0]).play();
        }
    },
    (xhr) => console.log((xhr.loaded / xhr.total * 100).toFixed(1) + '% loaded'),
    (err) => console.error(err)
);

// ─── Camera & Renderer ────────────────────────────────────────────────────────
const sizes = { width: window.innerWidth, height: window.innerHeight };

const camera = new THREE.PerspectiveCamera(60, sizes.width / sizes.height, 0.1, 200);
scene.add(camera);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(sizes.width, sizes.height);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;

window.addEventListener('resize', () => {
    sizes.width  = window.innerWidth;
    sizes.height = window.innerHeight;
    camera.aspect = sizes.width / sizes.height;
    camera.updateProjectionMatrix();
    renderer.setSize(sizes.width, sizes.height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
});

// Hint UI
const hint = document.createElement('div');
hint.style.cssText = `
    position:fixed; bottom:20px; left:50%; transform:translateX(-50%);
    color:rgba(255,255,255,0.5); font-family:sans-serif; font-size:13px;
    pointer-events:none; z-index:999; text-align:center;
`;
hint.textContent = 'Klik layar untuk mengaktifkan mouse | WASD = jalan | SPACE = lompat | Scroll = zoom';
document.body.appendChild(hint);

document.addEventListener('pointerlockchange', () => {
    hint.style.opacity = document.pointerLockElement === canvas ? '0' : '1';
});

// ─── Reusable Vectors ─────────────────────────────────────────────────────────
const _forward = new THREE.Vector3();
const _right   = new THREE.Vector3();
const _up      = new THREE.Vector3(0, 3, 0);
const _pivot   = new THREE.Vector3();
const _camPos  = new THREE.Vector3();

// ─── Game Loop ────────────────────────────────────────────────────────────────
const tick = () => {
    const dt = clock.getDelta();
    if (mixer) mixer.update(dt);

    if (model) {
        // ── Arah horizontal dari yaw kamera ──
        _forward.set(
            Math.sin(camState.yaw),
            0,
            Math.cos(camState.yaw)
        );
        _right.crossVectors(_up, _forward).normalize(); // kiri-kanan

        // ── WASD Movement ──
        const moveDir = new THREE.Vector3();
        if (keys.w) moveDir.addScaledVector(_forward, -3);
        if (keys.s) moveDir.addScaledVector(_forward,  3);
        if (keys.a) moveDir.addScaledVector(_right,   -3);
        if (keys.d) moveDir.addScaledVector(_right,    3);

        const isMoving = moveDir.lengthSq() > 0;
        if (isMoving) {
            moveDir.normalize();
            model.position.addScaledVector(moveDir, MOVE_SPEED);
            targetAngleY = Math.atan2(moveDir.x, moveDir.z);
        }

        // ── Smooth Rotation ──
        currentAngleY   = lerpAngle(currentAngleY, targetAngleY, ROTATE_LERP);
        model.rotation.y = currentAngleY;

        // ── Jump ──
        const wantJump = keys[' '];
        if (wantJump && !jumpPressed && isGrounded) {
            velocityY  = JUMP_FORCE;
            isGrounded = false;
        }
        jumpPressed = wantJump;

        if (!isGrounded) {
            velocityY        -= GRAVITY;
            model.position.y += velocityY;
            if (model.position.y <= GROUND_LEVEL) {
                model.position.y = GROUND_LEVEL;
                velocityY        = 0;
                isGrounded       = true;
            }
        }

        // ── PUBG Camera Positioning ──
        // Pivot = titik bahu di atas model
        _pivot.copy(model.position).add(new THREE.Vector3(0, camState.offsetUp, 0));

        // Posisi kamera = pivot + offset bahu kanan + mundur sejarak distance
        // Gunakan yaw & pitch untuk menghitung posisi kamera di sekitar pivot
        const cosPitch = Math.cos(camState.pitch);
        const sinPitch = Math.sin(camState.pitch);
        const cosYaw   = Math.cos(camState.yaw);
        const sinYaw   = Math.sin(camState.yaw);

        // Offset bahu kanan (relatif ke arah kamera)
        const shoulderOffsetX = camState.offsetRight * cosYaw;
        const shoulderOffsetZ = camState.offsetRight * (-sinYaw);

        _camPos.set(
            _pivot.x + sinYaw * cosPitch * camState.distance + shoulderOffsetX,
            _pivot.y + sinPitch          * camState.distance,
            _pivot.z + cosYaw * cosPitch * camState.distance + shoulderOffsetZ
        );

        camera.position.copy(_camPos);

        // Kamera selalu melihat ke pivot
        camera.lookAt(_pivot);
    }

    renderer.render(scene, camera);
    window.requestAnimationFrame(tick);
};

tick();