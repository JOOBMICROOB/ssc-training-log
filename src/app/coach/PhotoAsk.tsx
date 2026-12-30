import { useState } from "react";
import { Modal } from "./ProgramModals";

/** Asked once per account on this device, and only of who has no photo yet. */
export function PhotoAsk({ have, id, onAdd }: { have: boolean; id: string; onAdd: () => void }) {
  const key = `ssc.coach.photoAsk.${id}`;
  const [seen, setSeen] = useState(() => { try { return localStorage.getItem(key) === "1"; } catch { return true; } });
  if (have || seen) return null;
  const close = () => { setSeen(true); try { localStorage.setItem(key, "1"); } catch { /* asked again next time */ } };
  return (
    <Modal title="Zet je profielfoto erbij" sub="Zo herkennen je atleten en de andere coaches je meteen. Je kan ze later altijd wijzigen." onClose={close}>
      <div className="cc-modal-foot">
        <button type="button" className="cc-xbtn" onClick={close}>Nu niet</button>
        <button type="button" className="cc-mini cc-mini-solid" onClick={() => { onAdd(); close(); }}>Kies een foto</button>
      </div>
    </Modal>
  );
}
