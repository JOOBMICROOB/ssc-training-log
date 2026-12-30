import { changeShared, getSharedData } from "./athleteData";

/**
 * Photos of the coaches: seen by each other in the console and by their athletes on "Your coach". One shared
 * list (`app_shared`: everybody signed in reads it, only coaches write). The nutritionist's own photo is in her own row.
 */
const KEY = "staffPhotos", NOA = "/assets/coach-noa.jpg";
type Photos = Record<string, { name: string; photo: string; at: number }>;
const all = () => getSharedData<Photos>(KEY, {});
const plain = (s: string) => s.trim().toLowerCase();

/** By code (console) or by name: an athlete's app only knows what their coach is called. */
export function staffPhoto(who: { code?: string; name: string }): string | undefined {
  const m = all(), hit = (who.code && m[who.code]) || Object.values(m).find((x) => plain(x.name) === plain(who.name));
  return hit?.photo || (/^noa\b/i.test(who.name) ? NOA : undefined);
}
export const isNoaPhoto = (src: string) => src === NOA;
export const setStaffPhoto = (code: string, name: string, photo: string): Promise<boolean> =>
  changeShared<Photos>(KEY, {}, (m) => ({ ...m, [code]: { name, photo, at: Date.now() } }));

/** Choose a picture: a small square, light enough to travel everywhere. */
export function pickSquare(size = 220): Promise<string> {
  return new Promise((done) => {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" });
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const side = Math.min(img.width, img.height), canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
        canvas.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        URL.revokeObjectURL(url);
        done(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = url;
    };
    input.click();
  });
}
