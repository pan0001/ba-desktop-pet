import * as THREE from '../assets/vendor/three/three.module.min.js';

export const GLOW = 0, RING = 1, STREAK = 2, STAR = 3, SMOKE = 4, SHARD = 5, BEAM = 6;
export const LANCE = 7, BURST = 8;
const capacity = 320;

// All shapes are procedural. The orthographic camera looks along -Z, so
// these world-space sprites share one transparent draw and no texture atlas.
export function createDuelBatch(scene) {
  const geometry = new THREE.BufferGeometry();
  function attribute(name, size, dynamic = true) {
    const attr = new THREE.BufferAttribute(new Float32Array(capacity * 4 * size), size);
    geometry.setAttribute(name, attr);
    if (dynamic) attr.setUsage(THREE.DynamicDrawUsage);
    return attr;
  }
  const positions = attribute('position', 3), colors = attribute('color', 4);
  const shapes = attribute('shape', 1), uv = attribute('uv', 2, false);
  const indices = [];
  for (let i = 0; i < capacity * 4; i += 4) {
    uv.setXY(i,-1,-1).setXY(i+1,1,-1).setXY(i+2,1,1).setXY(i+3,-1,1);
    indices.push(i, i+1, i+2, i+2, i+3, i);
  }
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    transparent: true, toneMapped: false, depthTest: false, depthWrite: false,
    vertexShader: `
      attribute vec4 color;
      attribute float shape;
      varying vec2 v;
      varying vec4 tint;
      varying float mode;
      void main() {
        v = uv;
        tint = color;
        mode = shape;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 v;
      varying vec4 tint;
      varying float mode;
      void main() {
        vec2 p = abs(v);
        float r = length(v);
        float a;
        if (mode < .5) {
          a = exp(-4.8 * r * r) * (1. - smoothstep(.8, 1., r));
        } else if (mode < 1.5) {
          float band = abs(r - .86);
          float aa = clamp(fwidth(r), .014, .08);
          a = 1. - smoothstep(.018, .018 + aa, band);
          a += .25 * (1. - smoothstep(.0, .13, band));
        } else if (mode < 2.5) {
          float t = .5 + .5 * v.x;
          a = smoothstep(0., .86, t) * (1. - smoothstep(.3 * t, .4 + .6 * t, p.y));
        } else if (mode < 3.5) {
          a = 1. - smoothstep(.56, 1., p.x + p.y + 7. * p.x * p.y);
        } else if (mode < 4.5) {
          float edge = r + .08 * sin(11. * v.x) * sin(9. * v.y + .8);
          a = (1. - smoothstep(.54, .93, edge)) * (.65 + .35 * v.y);
        } else if (mode < 5.5) {
          a = 1. - smoothstep(.78, 1., max(p.x, p.y) + .35 * (p.x + p.y));
        } else if (mode < 6.5) {
          a = 1. - smoothstep(.1, 1., p.y);
        } else if (mode < 7.5) {
          // Uneven diamond with the widest part close to the gun barrel.
          float edge = p.y + max(-2.5 * (v.x + .6), .625 * (v.x + .6));
          float aa = clamp(fwidth(edge) * .5, .03, .35);
          a = 1. - smoothstep(1. - aa, 1. + aa, edge);
        } else {
          // Eight points with alternating lengths for a sharp impact silhouette.
          vec2 q = vec2(max(p.x, p.y), min(p.x, p.y));
          float edge = min(q.x + 3.8*q.y, 1.1*(q.x+q.y) + 2.7*(q.x-q.y));
          float aa = clamp(fwidth(edge) * .5, .015, .21);
          a = 1. - smoothstep(1. - aa, 1. + aa, edge);
        }
        gl_FragColor = vec4(tint.rgb, tint.a * min(a, 1.));
        #include <colorspace_fragment>
      }`
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Duel sparks';
  mesh.renderOrder = 10;
  mesh.frustumCulled = mesh.visible = false;
  scene.add(mesh);

  let vertices = 0;
  function draw(shape, x, y, angle, radius, height, color, opacity) {
    if (vertices >= capacity * 4 || opacity <= .002 || radius <= 0 || height <= 0) return;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const u = dx * radius, v = dy * radius, w = -dy * height, h = dx * height;
    positions.setXYZ(vertices, x-u-w, y-v-h, 0);
    positions.setXYZ(vertices+1, x+u-w, y+v-h, 0);
    positions.setXYZ(vertices+2, x+u+w, y+v+h, 0);
    positions.setXYZ(vertices+3, x-u+w, y-v+h, 0);
    for (let i = 0; i < 4; i++) {
      colors.setXYZW(vertices, color.r, color.g, color.b, Math.min(opacity, 1));
      shapes.setX(vertices++, shape);
    }
  }

  return {
    draw,
    begin() { vertices = 0; },
    end() {
      mesh.visible = vertices > 0;
      geometry.setDrawRange(0, vertices / 4 * 6);
      if (!mesh.visible) return;
      for (const buffer of [positions, colors, shapes]) {
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, vertices * buffer.itemSize);
        buffer.needsUpdate = true;
      }
    },
    get count() { return mesh.visible ? vertices / 4 : 0; },
    dispose() {
      mesh.removeFromParent();
      mesh.visible = false;
      geometry.dispose();
      material.dispose();
    }
  };
}
