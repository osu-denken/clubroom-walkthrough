// Webカメラの顔・手の追跡。処理は createPlayer（metaroom の createFaceTracking）が行い、ここでは部室のポーズへ渡す
import { player, playerRules } from '../player/player.js';
import { setTrackedHandPose, setTrackedHeadPose } from './pose.js';

Object.assign(playerRules, { onHeadPose: setTrackedHeadPose, onHands: setTrackedHandPose });
export const isFaceTrackingEnabled = player.faceTracking.enabled;
export const toggleFaceTracking = player.faceTracking.toggle;
