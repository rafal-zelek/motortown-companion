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
export function drawTerrain(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.translate(world.minX, world.minY);
  ctx.scale(unit, unit);
  ctx.lineJoin = "round";
  function shore(use: Element) {
    ctx.strokeStyle = use.getAttribute("stroke")!;
    ctx.lineWidth = Number(use.getAttribute("stroke-width"));
    ctx.stroke(land);
  }
  ctx.fillStyle = coast.getAttribute("fill")!;
  ctx.fill(land, "evenodd");
  shore(coast);
  ctx.save();
  ctx.clip(land, "evenodd");
  for (const layer of layers) {
    ctx.fillStyle = layer.color;
    ctx.fill(layer.path, "evenodd");
  }
  ctx.restore();
  shore(outline);
  ctx.restore();
}
