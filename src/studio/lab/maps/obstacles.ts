import type { Prop } from '../mapLayout';

type Shape = 'box' | 'roof' | 'rock' | 'tent' | 'cylinder' | 'cone';
type Add = (
  shape: Shape,
  color: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  tilt?: number,
) => void;

// Non-blocking landmarks at walking scale. Collision remains on the logical grid.
export function scenery(prop: Prop, x: number, y: number, z: number, add: Add) {
  const part: Add = (shape, color, dx, dy, dz, w, h, d, tilt) =>
    add(shape, color, x + dx, y + dy, z + dz, w, h, d, tilt);
  const iron = '#273149',
    gold = '#ffbd42',
    glow = '#ffeb99',
    wood = '#89503c';
  switch (prop) {
    case 'lamp':
    case 'torch': {
      const height = prop === 'lamp' ? 1.45 : 0.78;
      part('cylinder', iron, 0, height / 2, 0, 0.085, height, 0.085);
      part('cylinder', iron, 0, 0.11, 0, 0.22, 0.22, 0.22);
      part('box', glow, 0, height, 0, 0.21, 0.32, 0.21);
      part('roof', iron, 0, height + 0.24, 0, 0.35, 0.17, 0.35);
      break;
    }
    case 'start':
    case 'exit':
    case 'banner':
    case 'checkpoint':
      part('cylinder', iron, -0.2, 0.75, 0, 0.065, 1.5, 0.065);
      part('cylinder', iron, -0.2, 0.06, 0, 0.39, 0.12, 0.39);
      part('rock', gold, -0.2, 1.53, 0, 0.16, 0.16, 0.16);
      part('box', prop === 'start' ? '#48efdd' : prop === 'exit' ? gold : '#e44450', 0.1, 1.21, 0, 0.59, 0.41, 0.08);
      part('rock', glow, 0.1, 1.21, 0, 0.18, 0.22, 0.12);
      break;
    case 'crystal':
      part('rock', '#a66af9', 0, 0.63, 0, 0.44, 0.86, 0.44);
      part('rock', '#ffb7ff', -0.08, 0.71, 0.08, 0.31, 0.57, 0.32);
      break;
    case 'chest':
      part('box', wood, 0, 0.23, 0, 0.72, 0.44, 0.54);
      part('box', iron, 0, 0.29, 0, 0.75, 0.06, 0.57);
      for (const u of [-0.26, 0.26]) part('box', gold, u, 0.24, 0, 0.07, 0.48, 0.57);
      part('box', gold, 0, 0.25, 0.29, 0.15, 0.13, 0.08);
      break;
    case 'campfire':
      for (let j = 0; j < 7; j++) {
        const a = (j * Math.PI * 2) / 7;
        part('rock', '#585870', Math.sin(a) * 0.36, 0.1, Math.cos(a) * 0.36, 0.26, 0.19, 0.26);
      }
      part('cone', '#ff6824', 0, 0.37, 0, 0.54, 0.73, 0.53);
      for (const u of [-0.11, 0.11]) part('cone', glow, u, 0.33, 0.14, 0.22, 0.47, 0.21, u * 3);
      break;
    case 'wheat':
      for (const u of [-0.21, 0, 0.21]) {
        part('cylinder', gold, u, 0.25, -u, 0.045, 0.5, 0.045);
        part('rock', '#fadc7c', u, 0.47, -u, 0.15, 0.32, 0.15, -u);
      }
      break;
    case 'pumpkin':
      part('rock', '#ed7b30', 0, 0.2, 0, 0.5, 0.42, 0.5);
      part('cylinder', '#296748', 0, 0.43, 0, 0.07, 0.16, 0.07);
      break;
    default:
      return false;
  }
  return true;
}

// Fixed silhouettes for the solid objects in the themed packs. Parts use
// tile units, measured from the centre of the floor under the object.
export function obstacle(
  prop: Prop,
  palette: string[],
  x: number,
  y: number,
  z: number,
  add: Add,
  frost = false,
  index = 0,
  valley = false,
) {
  const [base, dark, highlight, leaf, , wood, water, , stone, light, roof] = palette;
  const steel = '#45506c',
    gold = '#ffbc37',
    cyan = '#63fcff',
    straw = '#ecc257';
  const part: Add = (shape, color, dx, dy, dz, w, h, d, tilt) =>
    add(shape, color, x + dx, y + dy, z + dz, w, h, d, tilt);
  switch (prop) {
    case 'tree': {
      const blossom = valley && index % 4 === 3;
      const scale = 0.87 + (index % 5) * 0.06;
      part('cylinder', wood, 0, 0.42, 0, 0.19, 0.84, 0.19);
      if (frost || index % 4 === 1) {
        part('cone', leaf, 0, 0.89, 0, 1.08, 1.3, 1.08);
        part('cone', dark, 0, 1.3, 0, 0.88, 1.2 * scale, 0.88);
        part('cone', frost ? '#f1faff' : highlight, 0, 1.68, 0, 0.61, 0.8 * scale, 0.61);
      } else {
        part('rock', blossom ? '#ae476e' : leaf, 0, 1.05, 0, 1.08 * scale, 0.85, 1.08 * scale);
        for (const u of [-0.29, 0.29]) {
          part('cylinder', wood, u / 2, 0.74, 0, 0.09, 0.56, 0.09, -u * 2.1);
          part('rock', blossom ? '#ec8fac' : base, u, 1.23 + u * 0.28, u / 2, 0.84 * scale, 0.8, 0.89);
        }
        part('rock', blossom ? '#ffcbce' : highlight, 0.03, 1.51, 0, 0.87 * scale, 0.81 * scale, 0.87);
      }
      break;
    }
    case 'rock':
      part('rock', stone, 0, 0.23, 0, 0.84, 0.59, 0.72);
      part('rock', light, 0.14, 0.32, 0, 0.5, 0.48, 0.51);
      break;
    case 'house':
    case 'tower': {
      if (valley) {
        const floors = prop === 'tower' ? 2 : 1;
        part('box', stone, 0, 0.08, 0, 1.04, 0.16, 1.04);
        for (let k = 0; k < floors; k++) {
          const y = k * 0.94,
            r = 0.43 - k * 0.1;
          part('box', '#ffdf99', 0, y + 0.51, 0, 1.8 * r, 0.77, 1.8 * r);
          for (const dx of [-r, r])
            for (const dz of [-r, r]) {
              part('cylinder', '#b93d33', dx, y + 0.52, dz, 0.1, 0.9, 0.1);
              part('rock', '#ffb7ff', dx, y + 0.78, dz, 0.17, 0.21, 0.17);
            }
          part('box', wood, 0, y + 0.42, r, 0.31, 0.61, 0.045);
          part('box', gold, 0, y + 0.93, 0, r * 3, 0.06, r * 3);
          part('roof', '#29646a', 0, y + 1.24, 0, r * 3.3, 0.62, r * 3.3);
        }
        part('rock', gold, 0, floors * 0.94 + 0.61, 0, 0.14, 0.26, 0.14);
        break;
      }
      const h = prop === 'house' ? 0.93 : 1.55;
      part('box', prop === 'house' ? '#ffe4ac' : light, 0, h / 2, 0, 0.85, h, 0.84);
      part('roof', roof, 0, h + 0.3, 0, 1.1, 0.65, 1.1);
      part('box', wood, 0, 0.31, 0.426, 0.25, 0.62, 0.04);
      part('box', '#ffde78', 0, h * 0.65, 0, 0.86, 0.22, 0.22);
      part('box', stone, 0.26, h + 0.36, -0.1, 0.17, 0.6, 0.18);
      break;
    }
    case 'fence':
    case 'barricade':
      for (const u of [-0.35, 0.35]) part('box', wood, u, 0.39, 0, 0.12, 0.78, 0.14);
      if (prop === 'fence') {
        for (const v of [0.27, 0.6]) part('box', '#d3985b', 0, v, 0.08, 1, 0.11, 0.08);
      } else {
        part('box', gold, 0, 0.49, 0, 0.97, 0.32, 0.17);
        for (const u of [-0.3, 0, 0.3]) part('box', steel, u, 0.49, 0, 0.13, 0.32, 0.18, -0.49);
        for (const u of [-0.35, 0.35]) part('box', '#f15944', u, 0.79, 0, 0.13, 0.1, 0.15);
      }
      break;
    case 'windmill':
      part('cylinder', '#ffedc3', 0, 0.63, 0, 0.66, 1.26, 0.66);
      part('box', wood, 0, 0.27, 0.32, 0.26, 0.55, 0.06);
      part('cone', roof, 0, 1.56, 0, 0.78, 0.69, 0.78);
      for (const angle of [-Math.PI / 4, Math.PI / 4]) {
        part('box', wood, 0, 1.23, 0.41, 0.08, 1.3, 0.06, angle);
        for (const u of [-0.29, 0.29])
          part('box', '#fff9e6', u, 1.23 - Math.sign(angle) * u, 0.45, 0.15, 0.42, 0.06, angle);
      }
      part('rock', gold, 0, 1.23, 0.44, 0.23, 0.23, 0.1);
      break;
    case 'well':
      part('cylinder', light, 0, 0.2, 0, 0.82, 0.4, 0.82);
      part('cylinder', water, 0, 0.4, 0, 0.61, 0.02, 0.61);
      for (const u of [-0.34, 0.34]) part('box', wood, u, 0.66, 0, 0.09, 0.7, 0.09);
      part('roof', roof, 0, 1.15, 0, 0.96, 0.36, 0.86);
      break;
    case 'hay':
    case 'crate': {
      const hay = prop === 'hay';
      part('box', hay ? straw : wood, 0, 0.36, 0, 0.73, 0.72, 0.73);
      for (const u of [-0.27, 0.27]) {
        part('box', hay ? wood : '#d99658', u, 0.36, 0, 0.066, 0.75, 0.76);
        if (!hay) part('box', '#d99658', 0, 0.36 + u, 0, 0.76, 0.066, 0.75);
      }
      if (!hay) part('box', '#d99658', 0, 0.36, 0, 0.08, 0.69, 0.74, Math.PI / 4);
      break;
    }
    case 'tent':
      part('tent', leaf, 0, 0.44, 0, 0.99, 0.88, 0.89);
      part('tent', straw, 0, 0.41, 0, 0.9, 0.82, 0.91);
      part('tent', steel, 0, 0.28, 0.46, 0.53, 0.56, 0.02);
      break;
    case 'ore':
      part('rock', stone, 0, 0.26, 0, 0.94, 0.6, 0.84);
      for (const u of [-0.23, 0, 0.23])
        part('rock', u ? '#30b4dc' : cyan, u, u ? 0.46 : 0.62, 0.09, 0.24, 0.48, 0.28, -u * 2);
      break;
    case 'barrel':
    case 'reactor': {
      const reactor = prop === 'reactor',
        h = reactor ? 1.33 : 0.79;
      part('cylinder', reactor ? cyan : '#b87440', 0, h / 2, 0, 0.6, h, 0.6);
      for (const v of [0.12, h - 0.12]) part('cylinder', steel, 0, v, 0, 0.67, reactor ? 0.25 : 0.09, 0.67);
      if (reactor) for (const u of [-0.26, 0.26]) part('box', steel, u, h / 2, 0, 0.09, h, 0.36);
      break;
    }
    case 'terminal':
      part('box', steel, 0, 0.26, 0, 0.73, 0.52, 0.68);
      part('box', '#8398bd', 0, 0.8, -0.1, 0.8, 0.59, 0.3);
      part('box', '#123564', 0, 0.8, 0.06, 0.69, 0.47, 0.04);
      for (let i = 0; i < 3; i++) part('box', cyan, -i * 0.06, 0.71 + 0.1 * i, 0.09, 0.47 - i * 0.12, 0.04, 0.02);
      part('box', '#bccbe2', 0, 0.53, 0.2, 0.58, 0.04, 0.19);
      break;
    case 'car':
      part('box', roof, 0, 0.21, 0, 0.59, 0.22, 0.97);
      part('box', '#2d4a63', 0, 0.39, 0.03, 0.51, 0.19, 0.51);
      part('box', roof, 0, 0.5, 0.03, 0.5, 0.05, 0.4);
      for (const u of [-0.3, 0.3]) {
        for (const v of [-0.29, 0.29]) part('cylinder', '#282934', u, 0.12, v, 0.24, 0.1, 0.24, Math.PI / 2);
        part('box', '#fff1ae', u * 0.6, 0.23, -0.49, 0.15, 0.09, 0.02);
      }
      break;
    case 'crane':
      part('box', steel, -0.16, 0.1, 0, 0.65, 0.2, 0.64);
      part('box', gold, -0.23, 0.86, 0, 0.21, 1.55, 0.22);
      part('box', gold, 0.04, 1.5, 0, 1.08, 0.18, 0.19);
      part('box', steel, 0.38, 1.14, 0, 0.03, 0.57, 0.03);
      part('box', wood, 0.38, 0.73, 0, 0.31, 0.31, 0.31);
      break;
    default:
      return false;
  }
  return true;
}
