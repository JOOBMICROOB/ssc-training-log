import { ICONS, type IconName } from "../athlete/icons";

/** The app's line icons (shared with the athlete app) as a React element. */
export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  return <svg className={`n-i ${className}`} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}
