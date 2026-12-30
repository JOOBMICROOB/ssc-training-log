import { useEffect, useRef, useState } from "react";
import { canSearch, type Catalog } from "../../../lib/nutrition/catalog";
import type { Food } from "../../../lib/nutrition/types";

/** Hits from the big product list while somebody types: asked once the typing pauses, and an old answer never replaces a newer one. */
export function useCatalog(catalog: Catalog, q: string) {
  const [r, setR] = useState<{ q: string; hits: Food[]; state: "" | "busy" | "offline" }>({ q: "", hits: [], state: "" }), seen = useRef(new Map<string, Food>());
  const ask = q.trim();
  useEffect(() => {
    if (!canSearch(ask)) { setR({ q: ask, hits: [], state: "" }); return; }
    let on = true; setR((o) => ({ ...o, state: "busy" }));
    const t = setTimeout(() => void catalog.find(ask).then((hits) => { if (!on) return; hits?.forEach((f) => seen.current.set(f.id, f)); setR({ q: ask, hits: hits ?? [], state: hits ? "" : "offline" }); }), 280);
    return () => { on = false; clearTimeout(t); };
  }, [catalog, ask]);
  return { hits: ask ? r.hits : [], state: r.state, known: (id: string) => seen.current.get(id) };
}
