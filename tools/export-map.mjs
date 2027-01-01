// Optional, after replacing the OSM tiles: node tools/export-map.mjs
// Store only the 2D features the full-screen map needs, in world metres.
import {readFileSync, writeFileSync} from 'node:fs';
const json = path => JSON.parse(readFileSync(new URL('../'+path, import.meta.url)));
const {chunks} = json('data/manifest.json');
const layers = {roads:[], buildings:[], lands:[], streams:[]};
const points = feature => feature.pts.map(([x,z]) => [Math.round(x),Math.round(z)]);
for (const {file} of chunks) {
  const tile = json(file);
  for (const road of tile.roads) {
    layers.roads.push({name:road.name, w:road.w, hw:road.hw, drivable:road.drivable, pts:points(road)});
  }
  for (const land of tile.lands) layers.lands.push({kind:land.kind, pts:points(land)});
  layers.buildings.push(...tile.buildings.map(points));
  layers.streams.push(...tile.streams.map(points));
}
// The overview park and water polygons already ship in manifest.minimap.
writeFileSync(new URL('../data/district.json', import.meta.url),JSON.stringify(layers)+'\n');
