// Keeps an open page in step with the post on disk by swapping in freshly served blocks, so an open editor survives a save.

import { sidecar } from "../draft/src/client/api";
import { fileBlocks } from "../draft/src/client/blocks";
import { firstFile } from "../draft/src/client/blocks";
import { SAMPLES } from "../draft/src/shared/wrapper";
import { WRAPPER } from "../draft/src/shared/wrapper";

declare global {
  interface Window {
    /** Set by the MathJax script that the research posts load. */
    MathJax?: { typesetPromise?: (elements: Element[]) => Promise<void> };
  }
}

// Well under the 3000 ms after which the vendored client gives up waiting and reloads the page.
const REFRESH_INTERVAL_MS = 400;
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

// Elements the editor added (its open editor, a move preview) are not served blocks and stay in place.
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
  const fresh = [...next.querySelectorAll(SERVED_SELECTOR)].map((element) =>
    document.importNode(element, true),
  );
  for (const stale of article.querySelectorAll(SERVED_SELECTOR)) {
    stale.remove();
  }
  article.append(...fresh);
  await window.MathJax?.typesetPromise?.(fresh);
}
