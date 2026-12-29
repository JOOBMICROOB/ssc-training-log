import { WeighSheet as SharedSheet } from "../weight/WeightView";
import { useWeightData } from "./Weight";

/** A weigh-in, for today or an earlier day. Training shows the same number. */
export function WeighSheet({ date, onClose }: { date: string; onClose: () => void }) {
  return <SharedSheet w={useWeightData()} date={date} onClose={onClose} />;
}
