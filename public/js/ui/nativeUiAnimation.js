// Unity AnimationCurve interpolation, quaternion/scale/event indexing, and node state evaluation.

function roundNum(n) {
  return Math.round(n * 100000) / 100000;
}

/**
 * Evaluate a Unity float AnimationCurve (with step tangents and weighted cubic Hermite/Bezier segments).
 * @param {Array<object>} keys
 * @param {number} time
 * @returns {number}
 */
export function nativeCurveAt(keys, time) {
  if (!keys?.length) return 0;
  if (time <= keys[0].time) return keys[0].value;
  let i = 1;
  while (i < keys.length && time > keys[i].time) i++;
  if (i === keys.length) return keys.at(-1).value;
  const a = keys[i - 1], b = keys[i], dt = b.time - a.time;
  if (!(dt > 0)) return b.value;
  if (!Number.isFinite(a.outSlope) || !Number.isFinite(b.inSlope)) return time < b.time ? a.value : b.value;
  const x = (time - a.time) / dt;
  const wa = (a.weightedMode & 2) ? a.outWeight : 1 / 3;
  const wb = (b.weightedMode & 1) ? b.inWeight : 1 / 3;
  let u = x;
  if (wa !== 1 / 3 || wb !== 1 / 3) {
    let lo = 0, hi = 1;
    for (let j = 0; j < 28; j++) {
      u = (lo + hi) / 2;
      const v = 1 - u;
      const tx = 3 * v * v * u * wa + 3 * v * u * u * (1 - wb) + u * u * u;
      if (tx < x) lo = u; else hi = u;
    }
  }
  const v = 1 - u;
  return v * v * v * a.value
    + 3 * v * v * u * (a.value + a.outSlope * dt * wa)
    + 3 * v * u * u * (b.value - b.inSlope * dt * wb)
    + u * u * u * b.value;
}

/**
 * Evaluate a vector/quaternion curve ({ x, y, z, [w] }) at time t using axis-wise Hermite when finite slopes exist.
 * @param {Array<object>} keys
 * @param {number} time
 * @param {boolean} [isQuat=false]
 */
export function nativeVectorAt(keys, time, isQuat = false) {
  if (!keys?.length) return isQuat ? { x: 0, y: 0, z: 0, w: 1 } : { x: 1, y: 1, z: 1 };
  const axes = isQuat ? ['x', 'y', 'z', 'w'] : ['x', 'y', 'z'];
  const evalAxis = (axis) => {
    const axisKeys = keys.map((k) => ({
      time: k.time,
      value: k.value?.[axis] ?? (isQuat && axis === 'w' ? 1 : 0),
      inSlope: k.inSlope?.[axis] ?? 0,
      outSlope: k.outSlope?.[axis] ?? 0,
      weightedMode: k.weightedMode || 0,
      inWeight: k.inWeight?.[axis] ?? 1 / 3,
      outWeight: k.outWeight?.[axis] ?? 1 / 3,
    }));
    return nativeCurveAt(axisKeys, time);
  };
  if (time <= keys[0].time) {
    const k0 = keys[0].value || {};
    const out = {};
    for (const ax of axes) out[ax] = k0[ax] ?? (isQuat && ax === 'w' ? 1 : 0);
    return out;
  }
  if (time >= keys.at(-1).time) {
    const kl = keys.at(-1).value || {};
    const out = {};
    for (const ax of axes) out[ax] = kl[ax] ?? (isQuat && ax === 'w' ? 1 : 0);
    return out;
  }
  if (!isQuat) {
    const out = {};
    for (const ax of axes) out[ax] = evalAxis(ax);
    return out;
  }
  let idx = 1;
  while (idx < keys.length && time > keys[idx].time) idx++;
  const a = keys[idx - 1], b = keys[idx], dt = b.time - a.time;
  const f = dt > 0 ? Math.max(0, Math.min(1, (time - a.time) / dt)) : 1;
  const qa = a.value || { x: 0, y: 0, z: 0, w: 1 };
  let qb = b.value || { x: 0, y: 0, z: 0, w: 1 };
  const dot = (qa.x || 0) * (qb.x || 0) + (qa.y || 0) * (qb.y || 0) + (qa.z || 0) * (qb.z || 0) + (qa.w ?? 1) * (qb.w ?? 1);
  if (dot < 0) qb = { x: -(qb.x || 0), y: -(qb.y || 0), z: -(qb.z || 0), w: -(qb.w ?? 1) };
  const q = {
    x: (qa.x || 0) + ((qb.x || 0) - (qa.x || 0)) * f,
    y: (qa.y || 0) + ((qb.y || 0) - (qa.y || 0)) * f,
    z: (qa.z || 0) + ((qb.z || 0) - (qa.z || 0)) * f,
    w: (qa.w ?? 1) + ((qb.w ?? 1) - (qa.w ?? 1)) * f,
  };
  const len = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

function unwrapAngle(angle, prev) {
  if (prev == null || !Number.isFinite(prev)) return angle;
  while (angle - prev > 180) angle -= 360;
  while (angle - prev < -180) angle += 360;
  return angle;
}

/**
 * Convert Unity left-handed quaternion {x,y,z,w} to CSS rotation string.
 * Pure 2D Z-rotations emit `rotate(deg)`; 3D X/Y rotations (e.g. round card flip) emit perspective + rotateX/Y/Z.
 * @param {{x?:number,y?:number,z?:number,w?:number}|null|undefined} q
 * @param {{x?:number,y?:number,z?:number}|null} [prevEuler]
 * @returns {{ css: string, euler: {x:number,y:number,z:number}, is3d: boolean }}
 */
export function quatToCss3d(q, prevEuler = null) {
  if (!q) return { css: 'rotate(0deg)', euler: { x: 0, y: 0, z: 0 }, is3d: false };
  const rawX = Number(q.x) || 0, rawY = Number(q.y) || 0, rawZ = Number(q.z) || 0;
  const rawW = Number.isFinite(q.w) ? q.w : 1;
  const len = Math.hypot(rawX, rawY, rawZ, rawW) || 1;
  const x = rawX / len, y = rawY / len, z = rawZ / len, w = rawW / len;
  if (Math.abs(x) < 1e-4 && Math.abs(y) < 1e-4) {
    const rz = unwrapAngle(-2 * Math.atan2(z, w) * 180 / Math.PI, prevEuler?.z);
    return { css: `rotate(${roundNum(rz)}deg)`, euler: { x: 0, y: 0, z: rz }, is3d: false };
  }
  if (Math.abs(y) < 1e-4 && Math.abs(z) < 1e-4) {
    const rx = unwrapAngle(2 * Math.atan2(x, w) * 180 / Math.PI, prevEuler?.x);
    return {
      css: `perspective(900px) rotateX(${roundNum(rx)}deg)`,
      euler: { x: rx, y: 0, z: 0 },
      is3d: true,
    };
  }
  // General quaternion to XYZ Euler in Unity, mapped via diag(1, -1, -1) into CSS right-handed axes (+rx, -ry, -rz).
  const sinr = 2 * (w * x + y * z);
  const cosr = 1 - 2 * (x * x + y * y);
  const rx = unwrapAngle(Math.atan2(sinr, cosr) * 180 / Math.PI, prevEuler?.x);
  const sinp = Math.max(-1, Math.min(1, 2 * (w * y - z * x)));
  const ry = unwrapAngle(-Math.asin(sinp) * 180 / Math.PI, prevEuler?.y);
  const siny = 2 * (w * z + x * y);
  const cosy = 1 - 2 * (y * y + z * z);
  const rz = unwrapAngle(-Math.atan2(siny, cosy) * 180 / Math.PI, prevEuler?.z);
  return {
    css: `perspective(900px) rotateX(${roundNum(rx)}deg) rotateY(${roundNum(ry)}deg) rotateZ(${roundNum(rz)}deg)`,
    euler: { x: rx, y: ry, z: rz },
    is3d: true,
  };
}

const clipIndexes = new WeakMap();

export function clipIndex(clip) {
  let index = clipIndexes.get(clip);
  if (index) return index;
  index = {
    duration: 0,
    tracks: new Map(),
    scales: new Map(),
    rotations: new Map(),
    positions: new Map(),
    events: [],
  };
  const scanDuration = (arr) => {
    for (const c of arr || []) {
      for (const k of c?.curve?.m_Curve || []) {
        if (Number.isFinite(k.time) && k.time > index.duration) index.duration = k.time;
      }
    }
  };
  for (const c of clip?.m_FloatCurves || []) {
    const p = c.path || '';
    if (!index.tracks.has(p)) index.tracks.set(p, []);
    index.tracks.get(p).push(c);
  }
  for (const c of clip?.m_ScaleCurves || []) {
    const p = c.path || '';
    if (!index.scales.has(p)) index.scales.set(p, []);
    index.scales.get(p).push(c);
  }
  for (const c of clip?.m_RotationCurves || []) {
    const p = c.path || '';
    if (!index.rotations.has(p)) index.rotations.set(p, []);
    index.rotations.get(p).push(c);
  }
  for (const c of clip?.m_PositionCurves || []) {
    const p = c.path || '';
    if (!index.positions.has(p)) index.positions.set(p, []);
    index.positions.get(p).push(c);
  }
  scanDuration(clip?.m_FloatCurves);
  scanDuration(clip?.m_ScaleCurves);
  scanDuration(clip?.m_RotationCurves);
  scanDuration(clip?.m_PositionCurves);
  for (const ev of clip?.m_Events || []) {
    if (!ev) continue;
    const t = Number(ev.time) || 0;
    if (t > index.duration) index.duration = t;
    index.events.push({
      time: t,
      functionName: ev.functionName || '',
      data: ev.data ?? '',
      floatParameter: ev.floatParameter ?? 0,
      intParameter: ev.intParameter ?? 0,
    });
  }
  index.events.sort((a, b) => a.time - b.time);
  clipIndexes.set(clip, index);
  return index;
}

export function nativeClipDuration(clip) {
  return clip ? clipIndex(clip).duration : 0;
}

export function nativeClipEvents(clip) {
  return clip ? clipIndex(clip).events : [];
}

export function nativeClipEventsInRange(clip, prevTime, nextTime) {
  if (!clip) return [];
  const evs = clipIndex(clip).events;
  if (!evs.length) return [];
  return evs.filter((e) => (prevTime <= 0 && e.time === 0) || (e.time > prevTime && e.time <= nextTime));
}

export function relativeClipPath(nodePath, root) {
  if (!root || nodePath === root) return '';
  if (nodePath.startsWith(root + '/')) return nodePath.slice(root.length + 1);
  return null;
}

/**
 * Evaluate animated node state at time t across float, scale, rotation, and position curves.
 * @param {object} node
 * @param {Array<{clip:object, time:number, root:string, loop?:boolean}>} animations
 */
export function nativeAnimatedNode(node, animations) {
  let next = node;
  for (const { clip, time, root, loop = false } of animations || []) {
    if (!clip) continue;
    const rel = relativeClipPath(node.path, root);
    if (rel === null) continue;
    const index = clipIndex(clip);
    const duration = index.duration;
    const at = loop && duration > 0 && Number.isFinite(time) ? time % duration : time;
    const tracks = index.tracks.get(rel);
    const scales = index.scales.get(rel);
    const rotations = index.rotations.get(rel);
    const positions = index.positions.get(rel);
    if (!tracks?.length && !scales?.length && !rotations?.length && !positions?.length) continue;
    if (next === node) {
      next = {
        ...node,
        rect: node.rect ? structuredClone(node.rect) : null,
        image: node.image ? structuredClone(node.image) : null,
        text: node.text ? structuredClone(node.text) : null,
      };
    }
    for (const c of tracks || []) {
      const val = nativeCurveAt(c.curve.m_Curve, at);
      const [attr, axis] = c.attribute.split('.');
      if (attr === 'm_Alpha') next.alpha = val;
      else if (attr === 'm_FillAmount' && next.image) next.image.fill = val;
      else if (attr === 'm_Color') {
        if (next.image?.color && axis) next.image.color[axis] = val;
        if (next.text?.color && axis) next.text.color[axis] = val;
      } else if (attr === 'm_IsActive' || attr === 'm_Enabled') next.active = val >= 0.5;
      else if (attr === 'm_Interactable') next.interactable = val >= 0.5;
      else if (attr === 'm_BlocksRaycasts') next.blocksRaycasts = val >= 0.5;
      else if (attr === 'm_Spacing') next.spacing = val;
      else if (next.rect?.[attr] && axis) next.rect[attr][axis] = val;
    }
    if (scales?.length && next.rect) {
      const sv = nativeVectorAt(scales[0].curve?.m_Curve, at, false);
      next.rect.m_LocalScale = { x: sv.x, y: sv.y, z: sv.z };
    }
    if (rotations?.length && next.rect) {
      next.rect.m_LocalRotation = nativeVectorAt(rotations[0].curve?.m_Curve, at, true);
    }
    if (positions?.length && next.rect?.m_AnchoredPosition) {
      const pv = nativeVectorAt(positions[0].curve?.m_Curve, at, false);
      next.rect.m_AnchoredPosition.x = pv.x;
      next.rect.m_AnchoredPosition.y = pv.y;
    }
  }
  return next;
}
