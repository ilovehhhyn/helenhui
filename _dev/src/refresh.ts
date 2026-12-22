// Keeps an open page in step with the post on disk by swapping in freshly served blocks, so an open editor survives a save.

import { sidecar } from "../draft/src/client/api";
import { fileBlocks } from "../draft/src/client/blocks";
import { firstFile } from "../draft/src/client/blocks";
import { SAMPLES } from "../draft/src/shared/wrapper";
import { WRAPPER } from "../draft/src/shared/wrapper";
import { BLOCK_KEY } from "./served-blocks";
import { planRefresh } from "./served-blocks";

declare global {
  interface Window {
    /** Set by the MathJax script that the research posts load. */
    MathJax?: { typesetPromise?: (elements: Element[]) => Promise<void> };
  }
}

// Well under the 3000 ms after which the vendored client gives up waiting and reloads the page.
const REFRESH_INTERVAL_MS = 400;
const TAG_NAMES = [WRAPPER.file, WRAPPER.start, WRAPPER.end, WRAPPER.type, WRAPPER.version];
const SERVED_SELECTOR = `:scope > [${WRAPPER.file}], :scope > [${SAMPLES}]`;

/** Polls the sidecar for the post's version and refreshes the page's blocks when they are behind it. */
export function watchPost(): void {
  let checking = false;
  const timer = setInterval(() => {
    if (checking || document.hidden) {
      return;
    }
    checking = true;
    refreshWhenBehind()
      .catch((error: unknown) => {
        clearInterval(timer);
        console.error("draft: the page stopped following the post; reload it.", error);
      })
      .finally(() => {
        checking = false;
      });
  }, REFRESH_INTERVAL_MS);
}

async function refreshWhenBehind(): Promise<void> {
  const file = firstFile();
  if (file === null) {
    return;
  }
  const { hash } = await sidecar.source(file);
  const isBehind = fileBlocks(file).some((block) => block.version !== hash);
  if (isBehind) {
    await swapBlocks();
  }
}

// Only the stretch of blocks that a save changed is replaced. Elements the editor added (its open editor,
// a move preview) are not served blocks and are never touched.
async function swapBlocks(): Promise<void> {
  const response = await fetch(location.href, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`the server answered ${response.status} for ${location.href}`);
  }
  const served = new DOMParser().parseFromString(await response.text(), "text/html");
  const next = served.querySelector("article");
  const article = document.querySelector("article");
  if (next === null || article === null) {
    throw new Error("the page and its served copy must both contain an <article>");
  }
  const page = [...article.querySelectorAll(SERVED_SELECTOR)];
  const fresh = [...next.querySelectorAll(SERVED_SELECTOR)];
  const keyOf = (element: Element): string => element.getAttribute(BLOCK_KEY) ?? "";
  const plan = planRefresh(page.map(keyOf), fresh.map(keyOf));
  for (const [pageIndex, freshIndex] of plan.kept) {
    copyTags(fresh[freshIndex], page[pageIndex]);
  }
  const inserted = plan.inserted.flatMap((index) => {
    const element = fresh[index];
    return element === undefined ? [] : [document.importNode(element, true)];
  });
  const anchor = plan.insertBefore === null ? null : (page[plan.insertBefore] ?? null);
  for (const index of plan.removed) {
    page[index]?.remove();
  }
  for (const element of inserted) {
    article.insertBefore(element, anchor);
  }
  await window.MathJax?.typesetPromise?.(inserted);
}

// A kept block takes the fresh block's range and version. Its inline style stays, because the client hides
// and shows blocks through it.
function copyTags(from: Element | undefined, to: Element | undefined): void {
  if (from === undefined || to === undefined) {
    return;
  }
  for (const name of TAG_NAMES) {
    const value = from.getAttribute(name);
    if (value !== null) {
      to.setAttribute(name, value);
    }
  }
}
