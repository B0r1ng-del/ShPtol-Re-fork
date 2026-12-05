// Original deployment dial. The 65x112 arrow is trimmed: its arc centre is at (-27,55.5), outside the image.
// Rotate in the board plane before applying the camera's ground foreshortening.
const POINT = {x:0,y:0,s:0,depth:0};
const FALLBACKS = new WeakMap();
function fallbackTexture(P) {
  let texture=FALLBACKS.get(P);if(texture)return texture;
  const cv=document.createElement('canvas');cv.width=cv.height=128;const g=cv.getContext('2d');
  g.strokeStyle='#fff';g.lineWidth=5;g.beginPath();g.arc(64,64,58,0,Math.PI*2);g.stroke();
  const av=document.createElement('canvas');av.width=64;av.height=128;const a=av.getContext('2d');
  a.strokeStyle='#fff';a.lineWidth=8;a.beginPath();a.arc(0,64,58,-.9,.8);a.stroke();
  a.fillStyle='#fff';a.beginPath();a.moveTo(63,64);a.lineTo(41,47);a.lineTo(41,81);a.closePath();a.fill();
  texture={ring:P.Texture.from(cv),arrow:P.Texture.from(av)};FALLBACKS.set(P,texture);return texture;
}
export function createFacingIndicator(ctx) {
  const P = ctx.P || globalThis.PIXI, root = new P.Container(), turn = new P.Container();
  root.addChild(turn);
  const ringUrl = ctx.assets?.ui?.('battle/sprite_direction_ring');
  const arrowUrl = ctx.assets?.ui?.('battle/sprite_direction_arrow');
  const native=!!(ringUrl&&arrowUrl),textures=native?{ring:P.Texture.from(ringUrl),arrow:P.Texture.from(arrowUrl)}:fallbackTexture(P);
  const ring = new P.Sprite(textures.ring); ring.anchor.set(.5); ring.tint = 0xd4d5c9; ring.alpha = .65;turn.addChild(ring);
  // Restore the trimmed arc's centre to the white ring's centre. Draw last so orange covers the white circumference.
  const arrow=new P.Sprite(textures.arrow);arrow.anchor.set(0,.5);arrow.position.set(native?27:0,0);arrow.tint=0xffa42b;turn.addChild(arrow);
  root.directionTurn = turn;
  return root;
}

export function updateFacingIndicator(root, cam, x, y, z, step, alpha, visible) {
  const p = cam.project(x, y, z + .012, POINT);
  // [ASSUMED] .74 tile, fitted to the owner's original-client screenshots (the previous full-tile dial was oversized).
  const diameter = p.s * .74 / 128;
  root.position.set(p.x, p.y);
  root.scale.set(diameter, diameter * Math.cos(cam.tilt * Math.PI / 180));
  root.directionTurn.rotation = -Math.atan2(step[1], step[0]);
  root.alpha = .95 * alpha;
  root.visible = visible;
}
