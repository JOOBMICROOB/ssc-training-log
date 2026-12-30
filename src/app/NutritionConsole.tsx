import { lazy, Suspense, useEffect, useState } from "react";
import "./coach/coach.css";
import { ProgramPage } from "./coach/ProgramPage";
import { AthletePanels } from "./coach/AthleteProfileView";
import { Avatar } from "./coach/Avatar";
import { PhotoAsk } from "./coach/PhotoAsk";
import { staffPhoto } from "../lib/data/staffPhotos";
import { viewDashboard } from "../lib/data/athleteData";
import { getClients, setRealAthletes, subscribeCoach } from "./coach/coachData";
import { ModuleSwitch, useModule } from "./coach/ModuleSwitch";
import { InstallHint, NetBar } from "./coach/PhoneNav";
import { usePhone } from "./coach/phone";
import "./coach/coach-phone.css";
import { Icon } from "./coach/Icon";
import { openAppearance } from "./athlete/appearance";
import type { StaffRights } from "../lib/nutrition/access";
import { startNutritionistSync, getNutritionistPhoto, setNutritionistPhoto, stampNutritionist, type CoachSession } from "../lib/auth/coachAuth";

const NutritionModule = lazy(() => import("./coach/nutrition/NutritionModule"));

const coachOf = (athleteId: string) => viewDashboard(athleteId).coach?.name ?? "";

/**
 * Read-only console for the nutritionist (Jess). Lists every athlete a coach
 * flagged "nutrition" and shows each one's training program via the normal
 * ProgramPage in read-only mode — she follows along, changes nothing. All
 * writes are blocked server-side too (RLS has no nutritionist write policy).
 */
export function NutritionConsole({ session, rights, onSignOut }: { session: CoachSession; rights?: StaffRights | null; onSignOut: () => void }) {
  const [, force] = useState(0);
  const phone = usePhone();
  const [ready, setReady] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<"program" | "info">("program");
  const [photo, setPhoto] = useState<string | null>(null);

  useEffect(() => subscribeCoach(() => force((n) => n + 1)), []);

  // Pick a new profile photo → save it + push the card to every followed athlete.
  const pickPhoto = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const size = 256;
          const side = Math.min(img.width, img.height);
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          canvas.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
          const url = canvas.toDataURL("image/jpeg", 0.82);
          setPhoto(url);
          void setNutritionistPhoto(url);
        };
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    };
    input.click();
  };

  useEffect(() => {
    let alive = true;
    const sync = async () => {
      const [list, p] = await Promise.all([startNutritionistSync(), getNutritionistPhoto()]);
      if (!alive) return;
      setRealAthletes(list);
      setPhoto(p);
      setReady(true);
      void stampNutritionist(p); // refresh the card on every athlete (incl. newly flagged)
    };
    void sync();
    const onVis = () => { if (document.visibilityState === "visible") void sync(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", sync);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", sync);
    };
  }, []);

  const clients = getClients().filter((c) => c.nutrition);
  const selected = clients.find((c) => c.athleteId === selectedId) ?? clients[0];
  const [module, setModule] = useModule(!!rights?.nutrition);
  const switcher = rights?.nutrition ? <ModuleSwitch value={module} onPick={setModule} /> : null;
  if (module === "nutrition" && ready) {
    return <Suspense fallback={<div className="cc" />}><NutritionModule onTraining={() => setModule("training")} session={session} rights={rights!} clients={clients} selectedId={selected?.athleteId ?? null} onSelect={setSelectedId} onSync={async () => setRealAthletes(await startNutritionistSync())} onSignOut={onSignOut} switcher={switcher} /></Suspense>;
  }

  return (
    <div className="cc">
      <header className="cc-bar">
        {switcher ?? <div className="cc-brand">
          <img className="cc-emblem" src="/assets/logo-emblem-white.png" alt="" />
          <span className="cc-brand-txt">Nutrition console</span>
        </div>}
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12 }}>
          <Avatar src={photo ?? undefined} name={session.name} size={34} />
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span className="cc-cell-s">{session.name}</span>
            <button className="cc-mini" style={{ padding: "3px 8px", fontSize: 13 }} onClick={pickPhoto}>Change photo</button>
          </div>
          <button className="cc-ico" title="Appearance: light, dark or automatic" aria-label="Appearance" onClick={() => openAppearance()}><Icon name="moon" /></button>
          <button className="cc-mini" onClick={onSignOut}>Sign out</button>
        </div>
      </header>
      <NetBar />
      {ready && <PhotoAsk have={!!photo} id={session.code} onAdd={pickPhoto} />}

      {!ready ? (
        <div style={{ display: "grid", placeItems: "center", minHeight: "60vh", color: "var(--muted)" }}>Loading nutrition athletes…</div>
      ) : clients.length === 0 ? (
        <div style={{ display: "grid", placeItems: "center", minHeight: "60vh", color: "var(--muted)", textAlign: "center", padding: 24 }}>
          No nutrition athletes yet. A coach ticks “Nutrition” on an athlete to share their training here.
        </div>
      ) : (
        <div className="cc-follow" style={{ display: "grid", gridTemplateColumns: "250px 1fr", gap: 18, padding: 18, alignItems: "start" }}>
          {phone ? (
            <div className="cc-follow-pick">
              <InstallHint />
              <select className="cc-day-select" aria-label="Athlete" value={selected?.athleteId ?? ""} onChange={(e) => setSelectedId(e.target.value)}>
                {clients.map((c) => <option key={c.athleteId} value={c.athleteId}>{c.name}</option>)}
              </select>
            </div>
          ) : <aside className="cc-panel cc-corner" style={{ position: "relative", padding: 10 }}>
            <i />
            <div className="cc-side-k" style={{ padding: "4px 8px 8px" }}>Nutrition athletes · {clients.length}</div>
            {clients.map((c) => (
              <button
                key={c.athleteId}
                className={`cc-athlete-menu-item${c.athleteId === selected?.athleteId ? " cc-current" : ""}`}
                style={{ width: "100%" }}
                onClick={() => setSelectedId(c.athleteId)}
              >
                <Avatar src={c.avatar} name={c.name} size={26} />
                <span>{c.name}</span>
                {coachOf(c.athleteId) && <span style={{ marginLeft: "auto" }} title={`Coach ${coachOf(c.athleteId)}`}><Avatar src={staffPhoto({ name: coachOf(c.athleteId) })} name={coachOf(c.athleteId)} size={24} /></span>}
              </button>
            ))}
          </aside>}
          <main style={{ minWidth: 0 }}>
            {selected && (
              <>
                <div className="cc-follow-tabs" style={{ display: "flex", gap: 6, marginBottom: 14 }}>
                  <button className="cc-chip" aria-current={view === "program"} onClick={() => setView("program")}>Program</button>
                  <button className="cc-chip" aria-current={view === "info"} onClick={() => setView("info")}>Info &amp; progress</button>
                </div>
                {view === "program" ? (
                  <ProgramPage
                    key={selected.athleteId}
                    athleteId={selected.athleteId}
                    athleteName={selected.name}
                    avatar={selected.avatar}
                    live
                    readOnly
                  />
                ) : (
                  <AthletePanels key={selected.athleteId} client={selected} interactiveBw readOnly />
                )}
              </>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
