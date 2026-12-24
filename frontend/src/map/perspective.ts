// The ground plane rotates about the car. Browser CSS and hit testing use
// the same focal length in CSS pixels. Labels stay on the flat overlay.
// WebKit can skew a large perspective-transformed canvas independently
// of its overlay. Use an orthographic tilt in that compositor.
const orthographic =
  CSS.supports("-webkit-touch-callout", "none") ||
  (/AppleWebKit/.test(navigator.userAgent) &&
    !/Chrome|Chromium|Android/.test(navigator.userAgent));
export class Perspective {
  amount = 0;
  get pitch() {
    return (this.amount * 50 * Math.PI) / 180;
  }
  get focal() {
    return orthographic ? Infinity : innerHeight * 1.85;
  }
  get anchor() {
    return (
      0.5 +
      this.amount * Math.min(0.25, Math.max(0.02, 0.5 - 145 / innerHeight))
    );
  }
  project(x: number, y: number) {
    if (!this.amount) return { x, y };
    const origin = innerHeight * this.anchor;
    const factor = 1 - ((y - origin) * Math.sin(this.pitch)) / this.focal;
    if (factor <= 0) return { x: Infinity, y: Infinity };
    return {
      x: innerWidth / 2 + (x - innerWidth / 2) / factor,
      y: origin + ((y - origin) * Math.cos(this.pitch)) / factor,
    };
  }
  inverse(x: number, y: number) {
    const origin = innerHeight * this.anchor;
    const dy =
      (y - origin) /
      (Math.cos(this.pitch) +
        ((y - origin) * Math.sin(this.pitch)) / this.focal);
    return {
      x:
        innerWidth / 2 +
        (x - innerWidth / 2) * (1 - (dy * Math.sin(this.pitch)) / this.focal),
      y: origin + dy,
    };
  }
  // Fixed overscan through the transition avoids reallocating every frame.
  plane(el: HTMLCanvasElement, night = false) {
    const w = innerWidth,
      h = innerHeight;
    const width = this.amount ? 2.06 * w : w,
      height = this.amount ? 3.05 * h : h;
    const left = (width - w) / 2,
      top = this.amount ? (2.4 - this.anchor) * h : 0;
    const ratio = Math.min(
      devicePixelRatio,
      2,
      Math.sqrt(6000000 / (width * height)),
      4096 / width,
      4096 / height,
    );
    if (
      el.width !== Math.round(width * ratio) ||
      el.height !== Math.round(height * ratio)
    ) {
      el.width = Math.round(width * ratio);
      el.height = Math.round(height * ratio);
    }
    el.style.width = width + "px";
    el.style.height = height + "px";
    el.style.transformOrigin =
      width / 2 + "px " + (top + h * this.anchor) + "px";
    el.style.transform = this.amount
      ? "translate3d(" +
        -left +
        "px," +
        -top +
        "px,0) " +
        (orthographic ? "" : "perspective(" + this.focal + "px) ") +
        "rotateX(" +
        this.pitch +
        "rad)"
      : "none";
    const ctx = el.getContext("2d", { alpha: false })!;
    ctx.setTransform(el.width / width, 0, 0, el.height / height, 0, 0);
    ctx.fillStyle = night ? "#09172b" : "#ace2f7";
    ctx.fillRect(0, 0, width, height);
    ctx.translate(left, top);
    return ctx;
  }
}
