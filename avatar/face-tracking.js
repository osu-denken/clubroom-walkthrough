// Webカメラの顔・手の追跡。処理と、追跡した向き・手のポーズへの反映は createPlayer（metaroom）が行う
import { player } from '../player/player.js';

export const isFaceTrackingEnabled = player.faceTracking.enabled;
export const toggleFaceTracking = player.faceTracking.toggle;
