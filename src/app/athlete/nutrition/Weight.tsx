import { T } from "../../../lib/i18n";
import { useState } from "react";
import { planOn } from "../../../lib/nutrition/calc";
import { WeightView, type WeightData } from "../weight/WeightView";
import { useNutri } from "./state";
import { Trends } from "./Trends";
import { Seg } from "./ui";

/** What the shared weight page needs, from the side of Nutrition. */
export function useWeightData(): WeightData {
  const n = useNutri(), { weights, classLimit, className, meet, plans } = n.data;
  return { athleteId: n.athleteId, today: n.today, weights, classLimit, className, meet, goal: planOn(plans, n.today)?.goal ?? null, startsOn: n.side.startsOn, blocks: n.side.blocks, say: n.say };
}
/** Weigh-ins and what they do over time, next to the averages of food and water. */
export function WeightTrends({ onDay }: { onDay: (d: string) => void }) {
  const [tab, setTab] = useState<"weight" | "trends">("weight"), w = useWeightData();
  return <><h1>{T("Trends")}</h1><Seg label={T("Show")} value={tab} options={[["weight", T("Weight")], ["trends", T("Food and water")]]} onPick={setTab} style={{ margin: "16px 0 4px" }} />{tab === "weight" ? <WeightView w={w} /> : <Trends onDay={onDay} />}</>;
}
