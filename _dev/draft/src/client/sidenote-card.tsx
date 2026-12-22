import { type Editor, getMarkRange, posToDOMRect } from "@tiptap/core";
import type { Mark } from "@tiptap/pm/model";
import { type FocusEvent, type KeyboardEvent, useEffect, useRef } from "react";
import { Anchored } from "./anchored";
import { newSidenoteId, readSidenote, rewriteNote, type Side, sidenoteOpen } from "./sidenote-tag";
import type { Run } from "./run";

export interface Range {
  from: number;
  to: number;
}

interface Active {
  mark: Mark;
  range: Range;
  note: string;
  side: Side;
}

/** Where the page puts a note: 2.5rem out from the column, as in the site's stylesheet. */
const MARGIN_GAP = 40;

/**
 * The margin note being written (`composing`, the range the toolbar's Note button picked)
 * or the one under the caret, drawn where the page draws it. Leaving the field saves;
 * Enter saves and returns to the text; Escape backs out. An empty note removes the
 * sidenote, and a new one reaches the MDX only once it has text, so backing out leaves
 * no trace.
 */
export function SidenoteCard({
  run,
  tag,
  composing,
  onComposed,
}: {
  run: Run;
  tag: string;
  composing: Range | null;
  onComposed: () => void;
}) {
  const { editor } = run;
  const field = useRef<HTMLTextAreaElement>(null);
  const { active, range, side, note } = cardTarget(editor, tag, composing);
  usePendingHighlight(editor, composing);

  const save = (event: FocusEvent<HTMLTextAreaElement>) => {
    const text = event.currentTarget.value.trim();
    if (text === note) {
      onComposed();
    } else if (composing) {
      addSidenote(editor, tag, composing, text);
      onComposed();
    } else if (active) {
      replaceSidenote(editor, tag, active, text);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.currentTarget.value = note;
    } else if (!(event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing)) {
      return;
    }
    event.preventDefault();
    editor.commands.focus();
  };

  return (
    <Anchored
      className="sidenote-card"
      context={editor.view.dom}
      focus={composing ? field : undefined}
      gap={MARGIN_GAP}
      label="Sidenote"
      open={range !== null}
      placement={`${side}-start`}
      rect={() => range && marginRect(editor, range.from, side)}
      role="dialog"
    >
      <textarea
        aria-label="Sidenote"
        className="note-field"
        defaultValue={note}
        key={`${range?.from}:${note}`}
        onBlur={save}
        onKeyDown={onKeyDown}
        placeholder="Note"
        ref={field}
        rows={1}
      />
    </Anchored>
  );
}

/** A zero-width rect on the column's edge, level with the noted line. */
function marginRect(editor: Editor, pos: number, side: Side): DOMRect {
  const column = editor.view.dom.getBoundingClientRect();
  const line = posToDOMRect(editor.view, pos, pos);
  return new DOMRect(side === "left" ? column.left : column.right, line.top, 0, line.height);
}

const PENDING = "draft-pending-sidenote";

/**
 * Keeps the words being noted visibly marked while focus is in the note field, where
 * the editor's own selection is hidden. Uses the CSS Custom Highlight API, so the
 * document is untouched until the note is saved.
 */
function usePendingHighlight(editor: Editor, range: Range | null) {
  useEffect(() => {
    if (!range) {
      return;
    }
    const start = editor.view.domAtPos(range.from);
    const end = editor.view.domAtPos(range.to);
    const dom = document.createRange();
    dom.setStart(start.node, start.offset);
    dom.setEnd(end.node, end.offset);
    CSS.highlights.set(PENDING, new Highlight(dom));
    return () => {
      CSS.highlights.delete(PENDING);
    };
  }, [editor, range]);
}

/** The note being written wins over the one under the caret. */
function cardTarget(editor: Editor, tag: string, composing: Range | null) {
  if (composing) {
    return { active: null, range: composing, side: "right" as Side, note: "" };
  }
  const active = activeSidenote(editor, tag);
  return {
    active,
    range: active?.range ?? null,
    side: active?.side ?? "right",
    note: active?.note ?? "",
  };
}

function activeSidenote(editor: Editor, tag: string): Active | null {
  const { $from } = editor.state.selection;
  const type = editor.schema.marks.jsx;
  const mark = [$from.nodeAfter, $from.nodeBefore]
    .flatMap((node) => node?.marks ?? [])
    .find((m) => m.type === type && m.attrs.name === tag);
  const range = mark && getMarkRange($from, type, mark.attrs);
  if (!(mark && range)) {
    return null;
  }
  const { note, side } = readSidenote(tag, mark.attrs.open as string);
  return { mark, range, note, side };
}

function sidenoteMark(editor: Editor, tag: string, open: string) {
  return editor.schema.marks.jsx.create({ close: `</${tag}>`, name: tag, open });
}

function addSidenote(editor: Editor, tag: string, range: Range, note: string) {
  const mark = sidenoteMark(editor, tag, sidenoteOpen(tag, { id: newSidenoteId(), note }));
  editor
    .chain()
    .command(({ tr }) => {
      tr.addMark(range.from, range.to, mark);
      return true;
    })
    .focus(range.to)
    .run();
}

/** Rewrites the note in place; an emptied note takes the sidenote with it. */
function replaceSidenote(editor: Editor, tag: string, active: Active, note: string) {
  const { from, to } = active.range;
  editor
    .chain()
    .command(({ tr }) => {
      tr.removeMark(from, to, active.mark);
      if (note) {
        const open = rewriteNote(tag, active.mark.attrs.open as string, note);
        tr.addMark(from, to, sidenoteMark(editor, tag, open));
      }
      return true;
    })
    .run();
}
