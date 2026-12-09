import { setFaceTrackingWeights } from './avatar-loader.js';
import { setTrackedHandPose, setTrackedHeadPose } from './pose.js';
import { viewMode } from '../player/camera.js';
import { VIEW, createElement, showToast } from '../core/util.js';

const TASKS_VISION_VERSION = '1.3.0';
const TASKS_VISION_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}`;
const FACE_LANDMARKER_MODEL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_LANDMARKER_MODEL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const FACE_INFERENCE_INTERVAL_MS = 125;
const HAND_INFERENCE_INTERVAL_MS = 200;
const MIN_INFERENCE_GAP_MS = 40;
const CALIBRATION_FRAMES = 10;

const panel = createElement('section', 'face-tracking-panel hidden');
panel.innerHTML = `
  <video data-face-source autoplay muted playsinline hidden aria-hidden="true"></video>
  <div class="face-tracking-controls">
    <span data-face-status>準備中</span>
    <button type="button" data-face-stop>停止</button>
  </div>`;
document.body.appendChild(panel);
const cameraVideo = panel.querySelector('[data-face-source]');
const status = panel.querySelector('[data-face-status]');
cameraVideo.muted = true;
panel.addEventListener('pointerdown', (event) => event.stopPropagation());
panel.querySelector('[data-face-stop]').addEventListener('click', () => {
  stopFaceTracking();
  showToast('Webカメラトラッキング: オフ');
});

export let faceTrackingEnabled = false;
let faceTrackingStarting = false;
let generation = 0;
let cameraStream = null;
let faceLandmarker = null;
let handLandmarker = null;
let frameRequest = 0;
let lastFaceInferenceAt = -Infinity;
let lastHandInferenceAt = -Infinity;
let lastInferenceAt = -Infinity;
let calibrationCount = 0;
let calibrationYaw = 0;
let calibrationPitch = 0;
let neutralYaw = 0;
let neutralPitch = 0;

function resetCalibration() {
  calibrationCount = 0;
  calibrationYaw = 0;
  calibrationPitch = 0;
  neutralYaw = 0;
  neutralPitch = 0;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function activation(value, threshold = 0.18, full = 1) {
  return clamp((value - threshold) / (full - threshold), 0, 1);
}

function updateFacialExpressions(categories) {
  const score = Object.fromEntries(categories.map(({ categoryName, score: value }) => [categoryName, value]));
  const max = (...names) => Math.max(0, ...names.map((name) => score[name] || 0));
  setFaceTrackingWeights({
    joy: activation(max('mouthSmileLeft', 'mouthSmileRight'), 0.2),
    angry: activation(max('browDownLeft', 'browDownRight'), 0.25),
    sad: activation(max('mouthFrownLeft', 'mouthFrownRight'), 0.2),
    mouthOpen: activation(max('jawOpen'), 0.12, 0.65),
    surprised: activation(max('eyeWideLeft', 'eyeWideRight'), 0.2),
    blink: activation(max('eyeBlinkLeft', 'eyeBlinkRight'), 0.12, 0.55)
  });
}

function updateHeadPose(landmarks) {
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  const nose = landmarks[1];
  const chin = landmarks[152];
  if (!leftEye || !rightEye || !nose || !chin) return;

  const eyeCenterX = (leftEye.x + rightEye.x) / 2;
  const eyeCenterY = (leftEye.y + rightEye.y) / 2;
  const eyeSpan = Math.abs(rightEye.x - leftEye.x);
  const faceHeight = chin.y - eyeCenterY;
  if (eyeSpan < 0.04 || faceHeight < 0.04) return;

  const yawSignal = (nose.x - eyeCenterX) / eyeSpan;
  const pitchSignal = (nose.y - eyeCenterY) / faceHeight;
  if (calibrationCount < CALIBRATION_FRAMES) {
    calibrationYaw += yawSignal;
    calibrationPitch += pitchSignal;
    calibrationCount++;
    if (calibrationCount === CALIBRATION_FRAMES) {
      neutralYaw = calibrationYaw / calibrationCount;
      neutralPitch = calibrationPitch / calibrationCount;
      status.textContent = '顔・手を追跡中';
    }
    return;
  }

  const yawDirection = viewMode === VIEW.THIRD ? -1 : 1;
  setTrackedHeadPose({
    yaw: clamp((yawSignal - neutralYaw) * 2.2 * yawDirection, -0.65, 0.65),
    pitch: clamp((pitchSignal - neutralPitch) * 2.5, -0.5, 0.5)
  });
}

function updateHandPose(result) {
  const hands = {};
  result.landmarks?.forEach((landmarks, index) => {
    const side = result.handedness?.[index]?.[0]?.categoryName?.toLowerCase();
    const wrist = landmarks[0];
    const palm = landmarks[9];
    if ((side === 'left' || side === 'right') && wrist && palm) {
      hands[side] = { x: wrist.x, y: wrist.y, z: palm.z };
    }
  });
  setTrackedHandPose(hands);
}

function processFrame(timestamp) {
  if (!faceTrackingEnabled || !faceLandmarker) return;
  frameRequest = requestAnimationFrame(processFrame);
  if (cameraVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
  const faceDue = timestamp - lastFaceInferenceAt >= FACE_INFERENCE_INTERVAL_MS;
  const handDue = handLandmarker && timestamp - lastHandInferenceAt >= HAND_INFERENCE_INTERVAL_MS;
  if ((!faceDue && !handDue) || timestamp - lastInferenceAt < MIN_INFERENCE_GAP_MS) return;
  const facePriority = faceDue ? (timestamp - lastFaceInferenceAt) / FACE_INFERENCE_INTERVAL_MS : -1;
  const handPriority = handDue ? (timestamp - lastHandInferenceAt) / HAND_INFERENCE_INTERVAL_MS : -1;
  const runFaceInference = faceDue && facePriority >= handPriority;
  lastInferenceAt = timestamp;

  try {
    if (runFaceInference) {
      lastFaceInferenceAt = timestamp;
      const result = faceLandmarker.detectForVideo(cameraVideo, timestamp);
      const categories = result.faceBlendshapes?.[0]?.categories;
      const landmarks = result.faceLandmarks?.[0];
      if (!categories || !landmarks) {
        setFaceTrackingWeights(null);
        setTrackedHeadPose(null);
        status.textContent = '顔を認識できません';
        return;
      }
      updateFacialExpressions(categories);
      updateHeadPose(landmarks);
    } else if (handLandmarker) {
      lastHandInferenceAt = timestamp;
      updateHandPose(handLandmarker.detectForVideo(cameraVideo, timestamp));
    }
  } catch (error) {
    console.error('顔トラッキングの処理に失敗しました', error);
    stopFaceTracking();
    showToast('顔トラッキングの処理に失敗しました');
  }
}

function stopFaceTracking() {
  generation++;
  faceTrackingStarting = false;
  faceTrackingEnabled = false;
  cancelAnimationFrame(frameRequest);
  frameRequest = 0;
  const stream = cameraStream;
  cameraStream = null;
  stream?.getTracks().forEach((track) => track.stop());
  cameraVideo.pause();
  cameraVideo.srcObject = null;
  panel.classList.add('hidden');
  faceLandmarker?.close();
  faceLandmarker = null;
  handLandmarker?.close();
  handLandmarker = null;
  setFaceTrackingWeights(null);
  setTrackedHeadPose(null);
  setTrackedHandPose(null);
  resetCalibration();
}

async function startFaceTracking() {
  if (!navigator.mediaDevices?.getUserMedia) {
    showToast('この環境ではWebカメラを利用できません。HTTPS接続か確認してください');
    return;
  }
  const requestId = ++generation;
  faceTrackingStarting = true;
  showToast('Webカメラトラッキングを準備しています');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 320, max: 640 },
        height: { ideal: 240, max: 480 }
      },
      audio: false
    });
    if (requestId !== generation) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    cameraStream = stream;
    stream.getVideoTracks().forEach((track) => {
      track.addEventListener(
        'ended',
        () => {
          if (cameraStream === stream) {
            stopFaceTracking();
            showToast('Webカメラトラッキングを停止しました');
          }
        },
        { once: true }
      );
    });
    cameraVideo.srcObject = stream;
    panel.classList.remove('hidden');
    status.textContent = 'モデル読み込み中';
    await cameraVideo.play();

    const { FaceLandmarker, FilesetResolver, HandLandmarker } = await import(`${TASKS_VISION_BASE}/vision_bundle.mjs`);
    if (requestId !== generation) return;
    const vision = await FilesetResolver.forVisionTasks(`${TASKS_VISION_BASE}/wasm`);
    if (requestId !== generation) return;
    const faceTask = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true
    });
    if (requestId !== generation) {
      faceTask.close();
      return;
    }
    faceLandmarker = faceTask;
    const handTask = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: HAND_LANDMARKER_MODEL },
      runningMode: 'VIDEO',
      numHands: 2
    });
    if (requestId !== generation) {
      handTask.close();
      return;
    }
    handLandmarker = handTask;
    faceTrackingEnabled = true;
    faceTrackingStarting = false;
    lastFaceInferenceAt = -Infinity;
    lastHandInferenceAt = performance.now();
    lastInferenceAt = -Infinity;
    resetCalibration();
    status.textContent = '正面を向いてください';
    frameRequest = requestAnimationFrame(processFrame);
    showToast('Webカメラトラッキング: オン');
  } catch (error) {
    if (requestId !== generation) return;
    console.warn('Webカメラトラッキングを開始できませんでした', error);
    stopFaceTracking();
    showToast('Webカメラを開始できませんでした。カメラの許可と通信環境を確認してください');
  }
}

export function toggleFaceTracking() {
  if (faceTrackingEnabled || faceTrackingStarting) {
    stopFaceTracking();
    showToast('Webカメラトラッキング: オフ');
    return;
  }
  void startFaceTracking();
}
