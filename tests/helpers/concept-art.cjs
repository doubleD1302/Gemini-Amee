'use strict';
// Responses for the offline Studio CLI stand-in.
function sample(title, paint, roof, window) {
  return {
    title, detail: 'Mái ' + title.toLowerCase() + ', cửa gỗ và cửa sổ sáng đèn.',
    layers: [
      ['#323641', 'M40 258 L159 229 L286 259 L167 293 Z'],
      ['#a86a43', 'M64 122 H253 V249 L157 276 L64 245 Z'],
      ['#fbd890', 'M65 130 L161 149 V274 L65 245 Z'],
      ['#57362b', 'M93 253 V195 Q116 169 137 207 V266 Z'],
      [paint, roof],
      ['#593f39', 'M182 180 L227 168 V218 L182 231 Z'],
      ['#ffee93', window],
      ['#ffc157', 'M119 230 H124 V236 H119 Z'],
    ],
  };
}
const art = [
  sample('Đỏ gạch', '#e86c55', 'M35 142 L105 38 L210 24 L283 144 L160 170 L105 77 Z', 'M188 185 L221 176 V211 L188 222 Z'),
  sample('Xanh ngọc', '#45988d', 'M35 135 Q54 27 155 36 Q259 17 284 137 L160 167 Z', 'M191 184 L219 177 V211 L191 222 Z'),
  sample('Tím hoa cà', '#AD85E5', 'M29 134 L79 65 L240 44 L289 137 L158 173 L109 95 Z', 'M190 192 Q201 167 218 183 V211 L190 220 Z'),
  sample('Xanh lam', '#588ced', 'M35 135 Q54 27 155 36 Q259 17 284 137 L160 167 Z', 'M191 184 L219 177 V211 L191 222 Z'),
];
module.exports = { initial: JSON.stringify({ samples: art.slice(0, 3) }), revised: JSON.stringify({ samples: art.slice(3) }) };
