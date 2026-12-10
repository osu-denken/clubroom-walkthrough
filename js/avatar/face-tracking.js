// Webカメラの顔・手の追跡。処理は metaroom の createFaceTracking が行う
import { createFaceTracking } from 'metaroom/avatar/face-tracking.js';
import { setFaceTrackingWeights } from './avatar-loader.js';
import { setTrackedHandPose, setTrackedHeadPose } from './pose.js';
import { viewMode } from '../player/camera.js';
import { t } from '../core/i18n.js';
import { VIEW, showToast } from '../core/util.js';

const tracking = createFaceTracking({
  t,
  showToast,
  onExpressions: setFaceTrackingWeights,
  onHeadPose: setTrackedHeadPose,
  onHands: setTrackedHandPose,
  mirrored: () => viewMode === VIEW.THIRD
});
export const isFaceTrackingEnabled = tracking.enabled;
export const toggleFaceTracking = tracking.toggle;
