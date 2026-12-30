const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
export const credits = (n: number) => whole.format(n) + " cr";
export const units = (n: number) => whole.format(n) + (n === 1 ? " unit" : " units");
export const kilometres = (km: number) =>
  km < 1 ? whole.format(km * 1000) + " m" : (km < 10 ? one : whole).format(km) + " km";
export function duration(seconds: number) {
  if (seconds < 60) return Math.max(0, Math.round(seconds)) + " s";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes + " min";
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return Math.floor(hours / 24) + (hours < 48 ? " day" : " days");
  return hours + " h" + (minutes % 60 ? " " + (minutes % 60) + " min" : "");
}
export const clock = (unix: number, withSeconds = false) =>
  new Date(unix * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", ...(withSeconds ? { second: "2-digit" } : {}) });
/** "a", "a and b", "a, b and c" */
export const list = (words: string[]) =>
  words.length < 2 ? words.join("") : words.slice(0, -1).join(", ") + " and " + words.at(-1);
