// -----------------------------------------------------------------------------
// PRACTICE DUMMY - solo-mode target that reports damage taken in the last 5s.
// -----------------------------------------------------------------------------
import * as THREE from 'three';

const WINDOW_MS = 5000;

export class TargetDummy {
  constructor(scene, feet) {
    this.scene = scene;
    this.history = [];
    this.lastShown = null;
    this.flash = 0;

    this.root = new THREE.Group();
    this.root.position.copy(feet);

    this.material = new THREE.MeshStandardMaterial({ color: 0xd9473a, roughness: 0.55 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.0, 4, 10), this.material);
    body.position.y = 0.9;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), this.material);
    head.position.y = 1.65;
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x555555 }),
    );
    post.position.y = 0.2;
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.45, 0.08, 16),
      new THREE.MeshStandardMaterial({ color: 0x444444 }),
    );
    base.position.y = 0.04;
    [body, head, post, base].forEach((m) => { m.castShadow = true; m.receiveShadow = true; this.root.add(m); });
    body.userData.dummy = this;
    head.userData.dummy = this;
    head.userData.isHeadshot = true;
    this.hitMeshes = [body, head];

    this.canvas = document.createElement('canvas');
    this.canvas.width = 512; this.canvas.height = 128;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false }));
    this.label.scale.set(2.4, 0.6, 1);
    this.label.position.y = 2.4;
    this.root.add(this.label);
    this.draw(0);

    scene.add(this.root);
  }

  takeDamage(amount) {
    this.history.push({ amount, t: performance.now() });
    this.flash = 0.12;
  }

  update(delta) {
    const now = performance.now();
    this.history = this.history.filter((h) => now - h.t <= WINDOW_MS);
    const total = Math.round(this.history.reduce((s, h) => s + h.amount, 0) * 10) / 10;
    if (total !== this.lastShown) this.draw(total);
    if (this.flash > 0) {
      this.flash -= delta;
      this.material.emissive.setRGB(this.flash > 0 ? 0.6 : 0, this.flash > 0 ? 0.5 : 0, 0);
    }
  }

  draw(total) {
    this.lastShown = total;
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(10,12,16,0.72)';
    ctx.beginPath();
    ctx.roundRect(12, 16, canvas.width - 24, canvas.height - 32, 22);
    ctx.fill();
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = total > 0 ? '#ffd04d' : '#ffffff';
    ctx.fillText(`Damage (5s): ${total}`, canvas.width / 2, canvas.height / 2);
    this.texture.needsUpdate = true;
  }

  destroy() {
    this.scene.remove(this.root);
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
    });
  }
}
