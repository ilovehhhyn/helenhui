import { useEffect, useState, useSyncExternalStore } from "react";
import type { ClientConfig } from "../shared/config";
import { BlockControls } from "./block-controls";
import { pageHasBlocks } from "./blocks";
import { Bubble } from "./bubble";
import { SidenoteCard, type Range } from "./sidenote-card";
import { slashItems } from "./commands";
import { CORNERS } from "./corner-drag";
import type { EditingHost } from "./page";
import { usePageClicks } from "./page-clicks";
import { IDLE_RUN, type Run } from "./run";
import { INITIAL_SESSION, Session } from "./session";
import { Slash } from "./slash";
import { OUTLINE_COLORS, Toolbar } from "./toolbar";

const MODES = ["read", "edit"] as const;
type Mode = (typeof MODES)[number];

const MODE_KEY = "draft:mode";
const OUTLINE_KEY = "draft:outline";
const CORNER_KEY = "draft:corner";
const OUTLINES: string[] = OUTLINE_COLORS.map((color) => color.value);
const unsubscribed = () => () => undefined;
const noSlash = () => null;

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    return allowed.find((value) => value === saved) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function useStored<T extends string>(key: string, allowed: readonly T[], fallback: T) {
  const [value, setValue] = useState(() => readStored(key, allowed, fallback));
  useEffect(() => {
    writeStored(key, value);
  }, [key, value]);
  return [value, setValue] as const;
}

function subscribeToBlocks(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

export function Chrome({
  editingHost,
  host,
  inline,
}: {
  editingHost: EditingHost;
  host: HTMLElement;
  inline: boolean;
}) {
  const [mode, setMode] = useStored(MODE_KEY, MODES, "read");
  const [outline, setOutline] = useStored(OUTLINE_KEY, OUTLINES, OUTLINE_COLORS[0].value);
  const [stored, setCorner] = useStored(CORNER_KEY, CORNERS, "top-left");
  const corner = inline ? "bottom-left" : stored;
  const [session] = useState(() => new Session(editingHost));
  const { changed, config, notice, redoable, run, writing } = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    () => INITIAL_SESSION,
  );
  const hasBlocks = useSyncExternalStore(subscribeToBlocks, pageHasBlocks, () => false);
  const snapshot = useRunSnapshot(run);
  const { onRedo, onUndo } = history(session);

  useEffect(() => session.load(), [session]);

  useEffect(() => {
    document.documentElement.dataset.draftMode = mode;
    session.setEditable(mode === "edit");
    return () => {
      delete document.documentElement.dataset.draftMode;
    };
  }, [mode, session]);

  useEffect(() => {
    host.style.setProperty("--outline", outline);
    document.documentElement.style.setProperty("--draft-outline", outline);
    return () => {
      document.documentElement.style.removeProperty("--draft-outline");
    };
  }, [outline, host]);

  useShortcuts({
    editing: mode === "edit",
    hasRun: () => session.getSnapshot().run !== null,
    onClose: () => {
      void session.close();
    },
    onLeave: () => setMode("read"),
    onRedo,
    onToggle: () => setMode(toggled),
    onUndo,
  });
  usePageClicks(host, session, mode === "edit");

  if (!(hasBlocks && config)) {
    return null;
  }

  const editing = mode === "edit";
  const busy = snapshot.saving || writing;
  const toolbar = (
    <Toolbar
      busy={busy}
      changed={changed}
      corner={corner}
      editing={editing}
      inline={inline}
      onCorner={setCorner}
      onOpen={session.canOpen ? () => session.openInEditor() : undefined}
      onOutline={setOutline}
      onRedo={onRedo}
      onRevert={() => session.revert()}
      onToggle={() => setMode(toggled)}
      onUndo={onUndo}
      outline={outline}
      redoable={redoable}
    />
  );

  return (
    <>
      <PageLayer config={config} editing={editing} host={host} run={run} session={session} />
      <div className="layer">
        {!inline && toolbar}
        {notice && (
          <div className="notice" data-corner={corner} role="status">
            {notice}
          </div>
        )}
      </div>
      {inline && toolbar}
    </>
  );
}

function PageLayer({
  config,
  editing,
  host,
  run,
  session,
}: {
  config: ClientConfig;
  editing: boolean;
  host: HTMLElement;
  run: Run | null;
  session: Session;
}) {
  const [page, setPage] = useState<HTMLDivElement | null>(null);
  return (
    <div className="page" ref={setPage}>
      {editing && (
        <BlockControls
          host={host}
          inserts={slashItems(config, "")}
          lineOf={session.canOpen ? session.lineOf : undefined}
          onDelete={(block) => session.removeBlock(block)}
          onInsert={(block, item) => session.insertAfter(block, item.insert ?? item.apply)}
          onMove={(block, target) => session.moveBlock(block, target)}
          pageOrigin={() => page?.getBoundingClientRect() ?? { left: 0, top: 0 }}
        />
      )}
      {run && <RunMenu config={config} key={run.id} run={run} />}
    </div>
  );
}

function RunMenu({ config, run }: { config: ClientConfig; run: Run }) {
  const slash = useSyncExternalStore(run.slash.subscribe, run.slash.getSnapshot, noSlash);
  const [composing, setComposing] = useState<Range | null>(null);
  if (slash) {
    return <Slash run={run} slash={slash} />;
  }
  return (
    <>
      <Bubble
        composing={composing !== null}
        config={config}
        onNote={config.sidenoteTag ? setComposing : undefined}
        run={run}
      />
      {config.sidenoteTag && (
        <SidenoteCard
          tag={config.sidenoteTag}
          composing={composing}
          onComposed={() => setComposing(null)}
          run={run}
        />
      )}
    </>
  );
}

function useRunSnapshot(run: Run | null) {
  return useSyncExternalStore(
    run?.subscribe ?? unsubscribed,
    run?.getSnapshot ?? (() => IDLE_RUN),
    () => IDLE_RUN,
  );
}

function history(session: Session) {
  return {
    onRedo: session.canRedo ? () => session.redo() : undefined,
    onUndo: session.canUndo ? () => session.undo() : undefined,
  };
}

const toggled = (mode: Mode): Mode => (mode === "edit" ? "read" : "edit");

interface ShortcutOptions {
  editing: boolean;
  hasRun: () => boolean;
  onClose: () => void;
  onLeave: () => void;
  onRedo?: () => void;
  onToggle: () => void;
  onUndo?: () => void;
}

const hasMod = (event: KeyboardEvent) => event.metaKey || event.ctrlKey;

function toggleKey(event: KeyboardEvent, options: ShortcutOptions) {
  if (!(hasMod(event) && event.altKey && event.code === "KeyE")) {
    return false;
  }
  event.preventDefault();
  options.onToggle();
  return true;
}

function escapeKey(event: KeyboardEvent, options: ShortcutOptions) {
  if (event.key !== "Escape" || !options.editing || event.defaultPrevented || isTyping()) {
    return false;
  }
  if (options.hasRun()) {
    options.onClose();
  } else {
    options.onLeave();
  }
  return true;
}

function historyKey(event: KeyboardEvent, options: ShortcutOptions) {
  const step = event.shiftKey ? options.onRedo : options.onUndo;
  if (
    !(options.editing && hasMod(event) && step) ||
    event.key?.toLowerCase() !== "z" ||
    options.hasRun() ||
    isTyping()
  ) {
    return false;
  }
  event.preventDefault();
  step();
  return true;
}

const SHORTCUTS = [toggleKey, escapeKey, historyKey];

function useShortcuts(options: ShortcutOptions) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      SHORTCUTS.some((handle) => handle(event, options));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
}

function isTyping() {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return (
    active instanceof HTMLElement &&
    (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))
  );
}
