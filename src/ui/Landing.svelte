<script lang="ts">
  import { fade, fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { app } from '../lib/app.svelte.ts';
  import { fmtPrice } from '../lib/format.ts';
  import type { Fighter } from '../render/fighters.ts';
  import FighterToggle from './FighterToggle.svelte';
  import Icon from './Icon.svelte';

  let { onplay, onfighter, onmute }: {
    onplay: () => void;
    onfighter: (f: Fighter) => void;
    onmute: () => void;
  } = $props();

  const count = $derived(app.manifest?.stocks.length ?? 54);
</script>

<main class="landing" out:fade={{ duration: 180 }}>
  <button class="icon-btn mute" type="button" aria-label={app.muted ? 'Turn sound on' : 'Mute sound'} onclick={onmute}>
    <Icon name={app.muted ? 'muted' : 'sound'} />
  </button>

  <section class="hero" in:fly={{ y: 16, duration: 900, easing: cubicOut }}>
    <h1>Stochastick</h1>
    <p>Flappy Bird, flown through real Indian stock charts. Every candle is a real trading day.</p>
  </section>

  <section class="panel glass" in:fly={{ y: 28, duration: 900, delay: 120, easing: cubicOut }}>
    <div class="now">
      <span class="live" aria-hidden="true"></span>
      <span class="data">{app.demo.name || 'NIFTY 50'}</span>
      <span class="data dim">{app.demo.date}</span>
      {#if app.demo.price}
        <span class={['data px', app.demo.up ? 'up' : 'down']}>{fmtPrice(app.demo.price, true)}</span>
      {/if}
    </div>
    <FighterToggle value={app.fighter} onchange={onfighter} />
    <button class="btn-primary" type="button" onclick={onplay}>Pick a chart</button>
    <p class="foot">{count} NSE stocks &amp; indices · 4 timeframes · Data from Yahoo Finance · Not investment advice</p>
  </section>
</main>

<style>
  .landing {
    position: absolute; inset: 0;
    display: grid;
    grid-template-rows: 1fr auto;
    padding: var(--edge-top) var(--gutter) var(--edge-bottom);
    pointer-events: none;
  }
  .landing > * { pointer-events: auto; }
  .mute { position: absolute; top: var(--edge-top); right: var(--gutter); }

  .hero { align-self: start; text-align: center; padding-top: clamp(40px, 9vh, 96px); pointer-events: none; position: relative; isolation: isolate; }
  /* a pool of dusk, so the demo's pillars and price line pass behind the copy */
  .hero::before {
    content: ''; position: absolute; z-index: -1; left: 50%; bottom: -48px; transform: translateX(-50%);
    width: min(100vw, 640px); height: 220px;
    background: radial-gradient(closest-side, rgba(20, 8, 34, 0.55), rgba(20, 8, 34, 0));
  }
  h1 {
    font-family: var(--font-display); font-weight: 400;
    font-size: clamp(56px, 15.5vw, 136px); line-height: 0.95; letter-spacing: -0.035em;
    color: var(--cream);
    text-shadow: 0 2px 30px rgba(20, 8, 30, 0.3);
  }
  .hero p {
    margin: 16px auto 0; max-width: 30ch;
    font-size: clamp(16px, 1.4vw, 19px); line-height: 1.45; font-weight: 500;
    color: var(--cream-2);
    text-shadow: 0 1px 14px rgba(20, 8, 30, 0.45);
    text-wrap: balance;
  }

  .panel { justify-self: center; }
  .panel .btn-primary { width: 100%; }
  .now { display: flex; align-items: center; gap: 8px; padding: 0 4px; font-size: 12px; min-width: 0; }
  .now .dim { color: var(--cream-3); }
  .now .px { margin-left: auto; }
  .live {
    width: 7px; height: 7px; border-radius: 50%; background: var(--rim); flex: none;
    box-shadow: 0 0 0 3px rgba(255, 178, 140, 0.18);
    animation: live 2.4s var(--ease) infinite;
  }
  @keyframes live { 50% { box-shadow: 0 0 0 6px rgba(255, 178, 140, 0); } }

  .foot {
    text-align: center; padding: 0 4px;
    font-size: 11.5px; line-height: 1.5; color: var(--cream-3);
    text-wrap: balance;
  }

  @media (min-width: 900px) {
    .hero { padding-top: 10vh; }
  }

  /* a phone on its side: the title beside the panel, not above it */
  @media (max-height: 500px) and (min-width: 600px) {
    .landing { grid-template: minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 360px); gap: 24px; align-items: center; }
    .hero { align-self: center; padding-top: 0; }
    .hero::before { bottom: -72px; width: 100%; }
    h1 { font-size: clamp(46px, 8.4vw - 10px, 80px); }
    .mute { right: auto; left: var(--gutter); }
  }
</style>
