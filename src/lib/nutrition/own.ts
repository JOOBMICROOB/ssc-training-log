import { supabase } from "../supabase";
import { idbKv } from "./kv";
import { SharedFoods, SharedRecipes } from "./sharedFoods";
import { NutriStore, type Sb } from "./store";

/** The signed-in athlete's store, one per app session, so switching modules is instant. */
export type Own = { store: NutriStore; foods: SharedFoods; library: SharedRecipes };
let own: { userId: string; it: Own } | null = null;
const kv = idbKv(), sb = supabase as unknown as Sb;

export function openOwn(userId: string): Own {
  if (own?.userId === userId) return own.it;
  own?.it.store.close();
  const it = { store: new NutriStore(sb, userId, kv), foods: new SharedFoods(sb, kv), library: new SharedRecipes(sb, kv) };
  own = { userId, it };
  void it.store.open().then(() => it.store.sync());
  for (const l of [it.foods, it.library]) void l.open().then(() => l.sync());
  return it;
}
/** Signed out: nothing about food stays on this phone (unsent changes wait for the same person). */
export async function forgetOwn() { const o = own; own = null; await o?.it.store.forget(); }
