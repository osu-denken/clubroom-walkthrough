// 部室（8）。置いてある物の配置と性質は objects.json に書く
import { defineRoom } from 'metaroom';
import objects from './objects.json';

export default defineRoom({ id: 'room8', requires: ['furniture', 'inspect'], objects });
