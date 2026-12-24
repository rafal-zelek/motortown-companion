import { terrain } from "../map-content";
import { world } from "../game-profile";

// Parse Jeju's vector paths once. Tessellate at the current camera scale.
const svg = new DOMParser().parseFromString(terrain, "image/svg+xml");
const land = new Path2D(svg.querySelector("#land")!.getAttribute("d")!);
const layers = Array.from(svg.querySelectorAll("g path"), (p) => ({
  path: new Path2D(p.getAttribute("d")!),
  color: p.getAttribute("fill")!,
}));
const [coast, outline] = Array.from(svg.querySelectorAll("svg > use"));
const unit =
  world.size /
  svg.documentElement.getAttribute("viewBox")!.split(" ").map(Number)[2];
const dark: Record<string, string> = {
  "#ace2f7": "#09172b",
  "#bce5c8": "#183a3e",
  "#d8dce2": "#30394d",
  "#d9efd4": "#1c3238",
  "#dbe6df": "#223642",
  "#e5f0cf": "#253c3f",
  "#e8e9ed": "#303c50",
  "#f2e7d4": "#393942",
  "#f4dbcd": "#433846",
  "#f9fafb": "#293548",
  "#fff0c4": "#443d38",
  "#80cde9": "#21516b",
  "#98d9f3": "#183957",
};
export function drawTerrain(ctx: CanvasRenderingContext2D, night = false) {
  const color = (value: string) => (night ? (dark[value] ?? "#243448") : value);
  ctx.save();
  ctx.translate(world.minX, world.minY);
  ctx.scale(unit, unit);
  ctx.lineJoin = "round";
  function shore(use: Element) {
    ctx.strokeStyle = color(use.getAttribute("stroke")!);
    ctx.lineWidth = Number(use.getAttribute("stroke-width"));
    ctx.stroke(land);
  }
  ctx.fillStyle = color(coast.getAttribute("fill")!);
  ctx.fill(land, "evenodd");
  shore(coast);
  ctx.save();
  ctx.clip(land, "evenodd");
  for (const layer of layers) {
    ctx.fillStyle = color(layer.color);
    ctx.fill(layer.path, "evenodd");
  }
  ctx.restore();
  shore(outline);
  ctx.restore();
}
