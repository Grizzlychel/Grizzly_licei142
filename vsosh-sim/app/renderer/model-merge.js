// Неподвижная модель из тысяч мелких частей (STEP → GLB) → по одной сетке на материал.
// Вид тот же, а вызовов отрисовки в сотни раз меньше: на слабом компьютере это главное.
// Общий модуль главного окна и редактора робота.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Склеить части модели root по материалам. Возвращает новую группу или root, если склеивать нечего. */
export function mergeStatic(root, minParts = 40) {
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  if (meshes.length < minParts) return root;
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const groups = new Map();                 // материал + набор атрибутов → части
  for (const m of meshes) {
    if (Array.isArray(m.material)) return root;   // части с несколькими материалами — не трогаем модель
    const g = m.geometry;
    const key = m.material.uuid + '|' + Object.keys(g.attributes).sort().join(',') + '|' + (g.index ? 'i' : 'n');
    if (!groups.has(key)) groups.set(key, { material: m.material, parts: [] });
    groups.get(key).parts.push(g.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)));
  }
  const out = new THREE.Group();
  for (const { material, parts } of groups.values()) {
    const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
    if (!merged) return root;               // несовместимые атрибуты — оставить как было
    out.add(new THREE.Mesh(merged, material));
  }
  return out;
}
