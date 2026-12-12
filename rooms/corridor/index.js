// 廊下と隣の部屋（7・9）。壁に付いた名札や扉の配置は objects.json に書く
import { defineRoom } from 'metaroom';
import objects from './objects.json';

export default defineRoom({ id: 'corridor', requires: ['furniture'], objects });
