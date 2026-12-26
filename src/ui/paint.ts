import type { Attachment } from 'svelte/attachments';
import { renderFighter, type Fighter } from '../render/fighters.ts';

/** Svelte attachment: paint a fighter head into a canvas sized by CSS. */
export const paintFighter = (fighter: Fighter): Attachment<HTMLCanvasElement> => (node) => {
  const css = node.clientWidth || 48;
  const img = renderFighter(fighter, css * (window.devicePixelRatio || 1) * 1.25);
  node.width = img.width;
  node.height = img.height;
  node.getContext('2d')!.drawImage(img, 0, 0);
};
