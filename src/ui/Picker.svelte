<script lang="ts">
  import { tick } from 'svelte';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { app } from '../lib/app.svelte.ts';
  import { preloadCandles } from '../data/load.ts';
  import { TIERS, TIMEFRAMES, tierFor, type StockMeta, type Timeframe } from '../data/manifest.ts';
  import { fmtPct, fmtPrice, linePath } from '../lib/format.ts';
  import { getBest, getSort, setSort, type ChartSort } from '../lib/storage.ts';
  import Icon from './Icon.svelte';

  let { onpick, onback, oncover }: {
    onpick: (s: StockMeta, tf: Timeframe) => void;
    onback: () => void;
    oncover: (covered: boolean) => void;
  } = $props();

  const TF_SHORT: Record<Timeframe, string> = { '15m': '15m', '1h': '1h', '1d': 'Daily', '1wk': 'Weekly' };
  const TF_NOTE: Record<Timeframe, string> = {
    '15m': 'Last 60 days, 15-minute candles',
    '1h': 'Last 2 years, hourly candles',
    '1d': 'Last 5 years, daily candles',
    '1wk': 'Last 10 years, weekly candles',
  };

  let tf = $state<Timeframe>(app.tf);
  let query = $state('');
  let sort = $state<ChartSort>(getSort());

  const SORT_LABEL = { default: 'Default order', easiest: 'Easiest first', hardest: 'Hardest first' } as const satisfies Record<ChartSort, string>;
  const NEXT_SORT = { default: 'easiest', easiest: 'hardest', hardest: 'default' } as const satisfies Record<ChartSort, ChartSort>;

  const stocks = $derived(app.manifest?.stocks ?? []);
  const visible = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return stocks.filter((s) => s.tfs[tf] && (!q || s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)));
  });
  // best scores for this timeframe, read once rather than per row per keystroke
  const bests = $derived(new Map(stocks.map((s) => [s.symbol, getBest(s.symbol, tf)])));
  const groups = $derived.by(() => {
    if (sort === 'default') {
      return [
        { title: 'Indices', items: visible.filter((s) => s.index) },
        { title: 'Nifty 50 stocks', items: visible.filter((s) => !s.index) },
      ].filter((g) => g.items.length);
    }
    const dir = sort === 'easiest' ? 1 : -1;
    const ranked = visible.toSorted((a, b) => dir * ((a.tfs[tf]?.d ?? 0) - (b.tfs[tf]?.d ?? 0)));
    const tiers = TIERS.map((title) => ({ title, items: ranked.filter((s) => tierFor(s, tf) === title) }));
    return (dir > 0 ? tiers : tiers.toReversed()).filter((g) => g.items.length);
  });

  function cycleSort() {
    sort = NEXT_SORT[sort];
    setSort(sort);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (query) query = '';
    else onback();
  }

  function onSearchKey(e: KeyboardEvent) {
    const top = groups[0]?.items[0];
    if (e.key === 'Enter' && top) onpick(top, tf);
  }

  /** Radio-group keys: arrows move and select, wrapping at the ends. */
  async function onTfKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const n = TIMEFRAMES.length;
    tf = TIMEFRAMES[(TIMEFRAMES.indexOf(tf) + step + n) % n]!;
    const track = (e.currentTarget as HTMLElement).parentElement!;
    await tick();
    track.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }

  function random() {
    const pool = stocks.filter((s) => s.tfs[tf]);
    const s = pool[Math.floor(Math.random() * pool.length)];
    if (s) onpick(s, tf);
  }
</script>

<svelte:window onkeydown={onKey} />

<section
  class="sheet glass-strong"
  aria-label="Pick a chart"
  in:fly={{ y: 40, duration: 520, easing: cubicOut }}
  out:fly={{ y: 30, duration: 220 }}
  onintroend={() => oncover(true)}
  onoutrostart={() => oncover(false)}
>
  <header>
    <button class="icon-btn" type="button" aria-label="Back" onclick={onback}><Icon name="back" /></button>
    <h2>Pick a chart</h2>
    <button class="btn-glass pill random" type="button" onclick={random}><Icon name="shuffle" size={18} />Surprise me</button>
  </header>

  <div class="controls">
    <label class="search">
      <Icon name="search" size={18} />
      <input type="search" placeholder="Search {stocks.length || 54} stocks and indices" bind:value={query} onkeydown={onSearchKey} autocomplete="off" spellcheck="false" aria-label="Search stocks" />
    </label>
    <div class="track tfs" role="radiogroup" aria-label="Timeframe">
      {#each TIMEFRAMES as t (t)}
        <button type="button" role="radio" aria-checked={tf === t} tabindex={tf === t ? 0 : -1} class={{ on: tf === t }} onclick={() => (tf = t)} onkeydown={onTfKey}>{TF_SHORT[t]}</button>
      {/each}
    </div>
    <div class="noteline">
      <p class="note">{TF_NOTE[tf]}</p>
      <button class="sort" type="button" aria-label="Sort: {SORT_LABEL[sort]}. Change sort order" onclick={cycleSort}>
        <Icon name="sort" size={14} />{SORT_LABEL[sort]}
      </button>
    </div>
  </div>

  <div class="list">
    {#each groups as g (g.title)}
      <h3>{g.title}</h3>
      {#each g.items as s (s.symbol)}
        {const best = $derived(bests.get(s.symbol) ?? 0)}
        {const up = $derived((s.chg ?? 0) >= 0)}
        {const tier = $derived(tierFor(s, tf))}
        <button
          type="button"
          class={['row', { loading: app.loading === s.symbol }]}
          aria-busy={app.loading === s.symbol}
          onpointerenter={(e) => { if (e.pointerType === 'mouse') preloadCandles(s.symbol, tf); }}
          onpointerdown={() => preloadCandles(s.symbol, tf)}
          onfocus={() => preloadCandles(s.symbol, tf)}
          onclick={() => onpick(s, tf)}
        >
          <span class="id">
            <span class="symline"><span class="sym data">{s.symbol}</span>{#if best}<span class="best">Best {best}</span>{/if}</span>
            <span class="name">{#if tier}<span class="tier" data-tier={tier}><i></i><i></i><i></i><i></i>{tier}</span>{/if}{s.name}</span>
          </span>
          <svg class="spark" viewBox="0 0 72 28" preserveAspectRatio="none" aria-hidden="true">
            <path d={linePath(s.spark.map((v) => v / 99), 72, 28, 3)} class={up ? 'up' : 'down'} />
          </svg>
          <span class="quote">
            {#if s.last}<span class="data px">{fmtPrice(s.last, s.index)}</span>{/if}
            {#if s.chg !== undefined}<span class="data chg"><span class={up ? 'up' : 'down'}>{fmtPct(s.chg)}</span> <abbr title="over the last month">1M</abbr></span>{/if}
          </span>
        </button>
      {/each}
    {:else}
      <p class="empty">Nothing matches “{query.trim()}”. Try a ticker like TCS or a name like Infosys.</p>
    {/each}
  </div>
</section>

<style>
  .sheet {
    position: absolute;
    left: 0; right: 0; bottom: calc(-1 * var(--bleed-bottom)); /* rows slide under Safari's toolbar */
    top: calc(env(safe-area-inset-top) + 12px);
    border-radius: var(--r-panel) var(--r-panel) 0 0;
    border-bottom: 0;
    display: flex; flex-direction: column;
    box-shadow: var(--shadow);
    overflow: hidden;
  }
  header { display: flex; align-items: center; gap: var(--gap); padding: var(--pad) var(--pad) 0; }
  h2 { font-family: var(--font-display); font-weight: 400; font-size: 30px; letter-spacing: -0.02em; line-height: 1; flex: 1; }

  .controls { padding: var(--gap) var(--pad) 0; display: flex; flex-direction: column; gap: var(--gap); }
  .search {
    display: flex; align-items: center; gap: 10px; height: var(--h-control); padding: 0 14px;
    border-radius: var(--r-control); background: rgba(255, 238, 226, 0.07); border: 1px solid var(--line);
    color: var(--cream-3);
    transition: border-color 160ms var(--ease), background-color 160ms var(--ease);
  }
  .search:focus-within { border-color: rgba(255, 178, 140, 0.6); background: rgba(255, 238, 226, 0.1); }
  .search input { flex: 1; min-width: 0; background: none; border: 0; outline: none; font-size: 16px; color: var(--cream); caret-color: var(--rim); }
  .search input::placeholder { color: var(--cream-3); }
  .search input::-webkit-search-cancel-button { display: none; }

  .tfs button { height: calc(var(--h-control) - 8px); font-weight: 600; font-size: 14px; color: var(--cream-3); transition: background-color 160ms var(--ease), color 160ms var(--ease); }
  @media (hover: hover) { .tfs button:hover { color: var(--cream); } }
  .tfs button.on { background: var(--cream); color: #2a1236; }
  .noteline { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: -4px; }
  .note { font-size: 12.5px; color: var(--cream-3); padding: 0 4px; }
  /* a small label, with a tap area that overhangs into the gaps around it */
  .sort {
    flex: none; display: inline-flex; align-items: center; gap: 5px;
    min-height: 44px; margin-block: -12px; padding: 0 4px;
    font-size: 12.5px; font-weight: 600; color: var(--cream-2);
    transition: color 140ms var(--ease);
  }
  @media (hover: hover) { .sort:hover { color: var(--cream); } }

  .list { flex: 1; overflow-y: auto; padding: 4px calc(var(--pad) - 8px) calc(var(--edge-bottom) + var(--bleed-bottom)); -webkit-overflow-scrolling: touch; }
  h3 { font-size: 12.5px; font-weight: 600; color: var(--cream-3); padding: 20px 8px 6px; }
  .row {
    width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) 64px 96px; align-items: center; gap: 12px;
    min-height: 64px; padding: 8px; border-radius: var(--r-control); text-align: left;
    transition: background-color 140ms var(--ease), opacity 160ms var(--ease);
  }
  @media (hover: hover) { .row:hover { background: var(--glass-hover); } }
  .row:active { background: var(--glass-press); }
  .row.loading { background: var(--glass-press); }
  .row.loading .sym::after { content: ''; display: inline-block; width: 6px; height: 6px; margin-left: 8px; border-radius: 50%; background: var(--rim); vertical-align: middle; animation: pulse 0.8s ease-in-out infinite alternate; }
  @keyframes pulse { to { opacity: 0.2; } }
  .id { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .sym { font-weight: 600; font-size: 14px; color: var(--cream); }
  .name { font-size: 13px; color: var(--cream-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tier { display: inline-flex; align-items: center; gap: 1.5px; margin-right: 7px; font-weight: 600; color: var(--rim); }
  .tier i { width: 3px; height: 9px; border-radius: 1px; background: currentColor; opacity: 0.28; }
  .tier i:last-of-type { margin-right: 4px; }
  .tier[data-tier='Easy'] i:nth-child(-n + 1),
  .tier[data-tier='Medium'] i:nth-child(-n + 2),
  .tier[data-tier='Hard'] i:nth-child(-n + 3),
  .tier[data-tier='Brutal'] i { opacity: 1; }
  .symline { display: flex; align-items: baseline; gap: 8px; }
  .best { font-size: 12px; font-weight: 600; color: var(--rim); white-space: nowrap; }
  .spark { width: 64px; height: 28px; overflow: visible; }
  .spark path { fill: none; stroke-width: 1.6; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
  .spark path.up { stroke: var(--jade); }
  .spark path.down { stroke: var(--coral); }
  .quote { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
  .px { font-size: 13px; color: var(--cream); }
  .chg { font-size: 12px; }
  .chg abbr { color: var(--cream-3); text-decoration: none; }
  .empty { padding: 40px 16px; text-align: center; color: var(--cream-3); font-size: 15px; line-height: 1.5; }

  @media (max-width: 380px) {
    .random { width: var(--h-icon); padding: 0; font-size: 0; gap: 0; }
    .row { grid-template-columns: minmax(0, 1fr) 52px 88px; gap: 8px; }
    .spark { width: 52px; }
  }
  @media (min-width: 720px) {
    .sheet {
      left: 50%; right: auto; width: var(--w-sheet); transform: translateX(-50%);
      top: 6vh; bottom: 6vh; border-radius: var(--r-panel); border-bottom: 1px solid var(--line);
    }
  }

  /* a phone on its side: use the full height, and one row of controls */
  @media (max-height: 500px) and (min-width: 600px) {
    .sheet {
      width: min(760px, 100% - 2 * var(--gutter)); left: 50%; right: auto; transform: translateX(-50%);
      top: 8px; bottom: calc(-1 * var(--bleed-bottom)); border-radius: var(--r-panel) var(--r-panel) 0 0; border-bottom: 0;
    }
    .controls { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .noteline { grid-column: 1 / -1; }
  }
</style>
