import { h } from '../../vendor/preact.module.js';
import { useEffect, useRef } from '../../vendor/hooks.module.js';
import { MinMax, MinMaxColor } from '../render/vfx/curves.js';

const ASSETS = '/assets/ui/shopCard/merge/';
let source;

function resources() {
  return source ??= fetch(ASSETS + 'particles.json').then(async response => {
    if (!response.ok) throw Error('Shop particle data unavailable');
    return Promise.all((await response.json()).map(async config => {
      const image = new Image();
      image.src = ASSETS + config.image;
      await image.decode();
      return { config, image };
    }));
  }).catch(() => { source = null; return []; });
}

function emitter({ config, image }) {
  return {
    config, image, particles: [], credit: 1,
    rate: new MinMax(config.rate), lifetime: new MinMax(config.life), speed: new MinMax(config.speed),
    size: new MinMax(config.size), sizeOverLife: new MinMax(config.sizeOverLife, 1),
    startColor: new MinMaxColor(config.color), colorOverLife: new MinMaxColor(config.colorOverLife),
  };
}

function update(em, time, dt, lite) {
  const { config, particles } = em;
  for (let i = particles.length - 1; i >= 0; i--) {
    if (time - particles[i].born >= particles[i].life) particles.splice(i, 1);
  }
  em.credit += dt * em.rate.at(time % config.duration / config.duration, Math.random()) * (lite ? .5 : 1);
  const next = Math.floor(em.credit);
  em.credit -= next;
  for (let i = 0; i < next && particles.length < config.max; i++) {
    const random = Math.random();
    const angle = Math.random() * Math.PI * 2;
    const radius = config.radius * 100 * Math.sqrt(1 - Math.random() * config.shape.radiusThickness);
    particles.push({
      born: time, random, life: em.lifetime.at(0, random),
      size: 100 * em.size.at(0, random), speed: 100 * em.speed.at(0, random),
      x: 79 + Math.cos(angle) * radius * config.shape.m_Scale.x,
      y: Math.min(171, config.y) + Math.sin(angle) * radius * .12,
      color: em.startColor.at(0, random, [1, 1, 1, 1]),
    });
  }
}

export function ShopMergeParticles() {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const tint = document.createElement('canvas');
    tint.width = tint.height = 64;
    const tintCtx = tint.getContext('2d');
    const color = [1, 1, 1, 1];
    let alive = true, frame, previous, time = 0;
    let emitters = [];
    const tick = now => {
      frame = requestAnimationFrame(tick);
      if (motion.matches) { previous = undefined; ctx.clearRect(0, 0, 158, 175); return; }
      const dt = previous === undefined ? 0 : Math.min(.2, (now - previous) / 1000) * .5;
      previous = now;
      time += dt;
      ctx.clearRect(0, 0, 158, 175);
      ctx.globalCompositeOperation = 'lighter';
      const lite = !!canvas.closest('.is-multi-merge');
      for (const em of emitters) {
        update(em, time, dt, lite);
        for (const p of em.particles) {
          const age = time - p.born, progress = age / p.life;
          const size = p.size * em.sizeOverLife.at(progress, p.random);
          if (size <= 0) continue;
          em.colorOverLife.at(progress, p.random, color);
          tintCtx.globalCompositeOperation = 'source-over';
          tintCtx.clearRect(0, 0, 64, 64);
          tintCtx.drawImage(em.image, 0, 0, 64, 64);
          tintCtx.globalCompositeOperation = 'source-in';
          tintCtx.fillStyle = `rgb(${[0, 1, 2].map(i => Math.round(255 * p.color[i] * color[i])).join(',')})`;
          tintCtx.fillRect(0, 0, 64, 64);
          ctx.globalAlpha = Math.max(0, Math.min(1, p.color[3] * color[3] * (lite ? .65 : 1)));
          ctx.drawImage(tint, p.x - size / 2, p.y - age * p.speed - size / 2, size, size);
        }
      }
    };
    resources().then(entries => {
      if (!alive || !entries.length) return;
      emitters = entries.map(emitter);
      frame = requestAnimationFrame(tick);
    });
    return () => { alive = false; cancelAnimationFrame(frame); };
  }, []);
  return h('canvas', { ref, class: 'scard__triple-particles', width: 158, height: 175 });
}
