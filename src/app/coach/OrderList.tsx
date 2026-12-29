import { useRef, useState } from "react";
import { exName } from "../../lib/program/exerciseNames";
import type { ExRow } from "./coachProgram";
import type { Loc } from "./programOps";
import type { Api } from "./ProgramWeek";
import { rowTarget, setLine } from "./programView";
import { Icon } from "./Icon";

/** Where a dragged line lands: past the middle of a neighbour is past that neighbour. */
export function landing(boxes: { top: number; height: number }[], from: number, dy: number): number {
  const mid = (i: number) => boxes[i].top + boxes[i].height / 2, at = mid(from) + dy;
  let to = from;
  while (to > 0 && at < mid(to - 1)) to--;
  while (to < boxes.length - 1 && at > mid(to + 1)) to++;
  return to;
}

/**
 * The exercises of one session as short lines, only to put them in order: drag the grip (finger or
 * mouse) or use the arrows. Pointer events instead of the desktop's drag and drop, which a phone doesn't have.
 */
export function OrderList({ api, weekId, loc, rows }: { api: Api; weekId: string; loc: Loc; rows: ExRow[] }) {
  const box = useRef<HTMLDivElement>(null), start = useRef({ y: 0, boxes: [] as { top: number; height: number }[] });
  const [drag, setDrag] = useState<{ id: string; from: number; to: number; dy: number } | null>(null);
  const name = (r: ExRow, i: number) => exName(r.name) || `Exercise ${i + 1}`;
  const drop = () => {
    if (!drag) return;
    setDrag(null);
    if (drag.to === drag.from) return;
    const rest = rows.filter((r) => r.id !== drag.id);
    api.drop({ weekId, loc, before: rest[drag.to]?.id ?? null }, JSON.stringify({ row: { weekId, loc, exId: drag.id } }));
  };
  const nudge = (r: ExRow, dir: -1 | 1) => api.nudge({ weekId, loc, exId: r.id }, dir);
  return (
    <div className="cc-order" ref={box} role="list" aria-label="Order of the exercises">
      {rows.map((r, i) => {
        const mine = drag?.id === r.id, size = drag ? start.current.boxes[drag.from]?.height ?? 0 : 0;
        const shift = !drag || mine ? drag && mine ? drag.dy : 0 : i > drag.from && i <= drag.to ? -size : i < drag.from && i >= drag.to ? size : 0;
        return (
          <div key={r.id} role="listitem" className={`cc-order-row${mine ? " cc-held" : ""}`} style={drag ? { transform: `translateY(${shift}px)` } : undefined}>
            <button
              type="button" className="cc-grip" aria-label={`Drag ${name(r, i)}, or use the arrow keys`}
              onPointerDown={(e) => {
                if (e.button) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                start.current = { y: e.clientY, boxes: [...box.current!.children].map((x) => ({ top: (x as HTMLElement).offsetTop, height: (x as HTMLElement).offsetHeight })) };
                setDrag({ id: r.id, from: i, to: i, dy: 0 });
              }}
              onPointerMove={(e) => { if (mine) { const dy = e.clientY - start.current.y; setDrag({ ...drag!, dy, to: landing(start.current.boxes, drag!.from, dy) }); } }}
              onPointerUp={drop} onPointerCancel={() => setDrag(null)}
              onKeyDown={(e) => {
                const dir = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0, el = e.currentTarget;
                if (dir) { e.preventDefault(); nudge(r, dir); requestAnimationFrame(() => el.focus()); }
              }}
            ><Icon name="list" className="sm" /></button>
            <span className="t"><b>{name(r, i)}</b><small>{r.sets} × {setLine(r.intensity === "seconds" || /amrap/i.test(r.reps) ? "" : r.reps, rowTarget(r))}</small></span>
            <button type="button" className="cc-order-by" aria-label={`Move ${name(r, i)} up`} disabled={i === 0} onClick={() => nudge(r, -1)}><Icon name="down" className="sm cc-flip" /></button>
            <button type="button" className="cc-order-by" aria-label={`Move ${name(r, i)} down`} disabled={i === rows.length - 1} onClick={() => nudge(r, 1)}><Icon name="down" className="sm" /></button>
          </div>
        );
      })}
    </div>
  );
}
