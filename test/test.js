const assert = require('assert');
const { Detect } = require('../www/detect.js');
const { Data } = require('../www/data.js');
const W = 240, H = 320;
function scene(angle) {
  const px = new Uint8Array(W * H * 4).fill(90), c = Math.cos(angle), s = Math.sin(angle);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x - 120) * c + (y - 160) * s, v = -(x - 120) * s + (y - 160) * c;
    if (Math.abs(u) < 60 && Math.abs(v) < 84) px.fill(Math.abs(u) < 50 && v < 0 && v > -70 ? 30 : 220, (y * W + x) * 4, (y * W + x) * 4 + 3);
  }
  return px;
}
for (const deg of [0, 15, -25]) {
  const q = Detect.detectCard(scene(deg * Math.PI / 180), W, H);
  assert(q, 'no detecta a ' + deg);
  assert(Math.abs(Detect.dist(q[0], q[1]) - 120) < 9, 'ancho ' + deg);
  assert(Math.abs(Detect.dist(q[1], q[2]) - 168) < 9, 'alto ' + deg);
  assert(q[0].y < q[3].y);
}
assert.strictEqual(Detect.detectCard(new Uint8Array(W * H * 4).fill(90), W, H), null);
const list = [{ cardNumber: '004/102', setName: 'Base Set' }, { cardNumber: '4/130', setName: 'Base Set 2' }];
assert.strictEqual(Data.pickPriced(list, { numero: '4/102', set: 'Base Set' }), list[0]);
assert.strictEqual(Data.pickPriced(list, { numero: '9/102', set: 'Base Set' }), null);
console.log('OK');
