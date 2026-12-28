type Point = {x:number; y:number};
type Bounds = {left:number; top:number; right:number; bottom:number};
type Part = {text:string; dim?:boolean};
export type LabelBox = {x:number; y:number; w:number; h:number};
const measure = document.createElement("canvas").getContext("2d")!;
const clamp = (n:number,min:number,max:number) => Math.max(min,Math.min(max,n));

// Split the curve at its intersections with the viewport. This also finds the
// short visible section of a long route when both stops are off screen.
function intersections(a:number,c:number,b:number,edge:number) {
  const q=a-2*c+b, r=2*(c-a), s=a-edge;
  if (Math.abs(q)<1e-8) return r ? [-s/r] : [];
  const disc=r*r-4*q*s;
  if (disc<0) return [];
  const root=Math.sqrt(disc);
  return [(-r-root)/(2*q),(-r+root)/(2*q)];
}

export function routeLabel(a:Point,c:Point,b:Point,bounds:Bounds,parts:Part[],occupied:LabelBox[]) {
  const {left,right,top,bottom}=bounds;
  const maxWidth=right-left-14;
  if (maxWidth<20) return;
  measure.font="700 11px system-ui";
  const lines:Part[]=[];
  let width=0;
  for (const part of parts) {
    let line="";
    function push() {
      if (!line) return;
      lines.push({text:line,dim:part.dim});
      width=Math.max(width,measure.measureText(line).width);
      line="";
    }
    for (const word of part.text.split(/\s+/)) {
      if (line && measure.measureText(line+" "+word).width>maxWidth) push();
      if (measure.measureText(word).width>maxWidth) {
        for (const ch of word) {
          if (measure.measureText(line+ch).width>maxWidth) push();
          line+=ch;
        }
      } else line+=(line ? " " : "")+word;
    }
    push();
  }
  const w=Math.ceil(width)+8,h=lines.length*14+4;
  if (!lines.length || h>bottom-top-6) return;
  const cuts=[0,1,...[left,right].flatMap(x=>intersections(a.x,c.x,b.x,x)),
    ...[top,bottom].flatMap(y=>intersections(a.y,c.y,b.y,y))].filter(t=>t>=0 && t<=1).sort((u,v)=>u-v);
  const position=(t:number)=>({x:(1-t)**2*a.x+2*t*(1-t)*c.x+t*t*b.x,y:(1-t)**2*a.y+2*t*(1-t)*c.y+t*t*b.y});
  let best: {box:LabelBox;anchor:Point;angle:number;lines:Part[];score:number}|undefined;
  for (let i=1;i<cuts.length;i++) {
    const start=cuts[i-1],end=cuts[i];
    if (end<=start) continue;
    const mid=position((start+end)/2);
    if (mid.x<left || mid.x>right || mid.y<top || mid.y>bottom) continue;
    for (let step=0;step<=12;step++) {
      const t=start+(end-start)*step/12, anchor=position(t);
      const box={x:clamp(anchor.x-w/2,left+3,right-w-3),y:clamp(anchor.y-h-4,top+3,bottom-h-3),w,h};
      const collision=occupied.some(r=>box.x<r.x+r.w && box.x+w>r.x && box.y<r.y+r.h && box.y+h>r.y);
      const score=(collision ? 1e5 : 0)+Math.abs(t-.58)*60+Math.hypot(box.x+w/2-anchor.x,box.y+h+4-anchor.y);
      if (!best || score<best.score) {
        const angle=Math.atan2((1-t)*(c.y-a.y)+t*(b.y-c.y),(1-t)*(c.x-a.x)+t*(b.x-c.x))*180/Math.PI;
        best={box,anchor,angle,lines,score};
      }
    }
  }
  if (best) occupied.push(best.box);
  return best;
}
