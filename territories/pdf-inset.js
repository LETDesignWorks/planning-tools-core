// Pixel coordinates throughout. The left pane always contains the entire
// boundary. The reserved right pane never obscures a road label or address.
export const overviewPane = 820;
export const pageWidth = 1350;
const margin = 12;
const inside = (b, x, y, pad = 0) =>
  x >= b.left + pad && x <= b.right - pad && y >= b.top + pad && y <= b.bottom - pad;
const separated = (a,b,gap) => a.left >= b.right + gap || a.right <= b.left - gap ||
  a.top >= b.bottom + gap || a.bottom <= b.top - gap;
const moved = label => Math.hypot(label.anchorX - label.x, label.anchorY - label.y);

function difficultPins(layout, threshold = 18) {
  const targets = new Set([...layout.overlapPairs, ...layout.leaderCrossings].flat());
  for (const label of layout.labels) {
    if ((label.fontSize <= 18 && moved(label) > 8) || moved(label) > (label.pin?.warnings.length ? 45 : threshold)) targets.add(label);
  }
  for (const marker of layout.avoidMarkers) if (moved(marker) > 40) targets.add(marker);
  return [...targets];
}

export function needsInset(layout) {
  // Limit insets to territories that can retain readable print label sizes.
  return layout.labels.length >= 2 && layout.labels.length <= 65 && difficultPins(layout).length > 0;
}

// Zoom around the exact upper-left world coordinate of the source frame.
// Pixel offsets include fractional tile scale on both sides of a zoom level.
export function zoomedViewport(base, source, width, height) {
  const ratio = width / (source.right - source.left);
  const zoomLevel = base.zoom + Math.log2(base.scale * ratio);
  const zoom = Math.min(18, Math.ceil(zoomLevel));
  return { width, height, zoom, scale: 2 ** (zoomLevel - zoom),
    left: (base.left + source.left) * ratio, top: (base.top + source.top) * ratio };
}

export function planStreetInset(base, layout, hasKey) {
  // Prefer a single cluster of hard conflicts. Short, clear leaders
  // elsewhere on the overview don't warrant a separate enlargement.
  const hard = difficultPins(layout, 35);
  const targets = hard.length ? hard : difficultPins(layout);
  if (!targets.length || layout.labels.length > 65) return null;
  const xs = targets.map(p => p.anchorX), ys = targets.map(p => p.anchorY);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
  const width = 492, height = hasKey ? 330 : 410;
  const left = pageWidth - width - 18;
  const top = hasKey ? 66 : Math.min(base.height - height - 55, Math.max(78, y - height / 2));
  const frame = {left, top, right:left+width, bottom:top+height};
  const maxRatio = Math.min(4, 8 / (base.scale * 2 ** (base.zoom - 18)),
    (width - 124) / Math.max(1, Math.max(...xs) - Math.min(...xs)),
    (height - 116) / Math.max(1, Math.max(...ys) - Math.min(...ys)));
  // Slide the window slightly to keep a pin or a red warning off its edge.
  for (let ratio = maxRatio; ratio >= 1.8; ratio -= .2) {
    const w = width / ratio, h = height / ratio;
    for (const dx of [0,-.12,.12,-.24,.24]) for (const dy of [0,-.12,.12,-.24,.24]) {
      const left = Math.max(margin, Math.min(base.width - w - margin, x + (dx - .5) * w));
      const top = Math.max(margin, Math.min(base.height - h - 42, y + (dy - .5) * h));
      const source = {left,top,right:left+w,bottom:top+h};
      if (!targets.every(p => inside(source,p.anchorX,p.anchorY,42/ratio))) continue;
      const selected = p => inside(source,p.anchorX,p.anchorY);
      const zoomed = layout.labels.filter(selected), retained = layout.labels.filter(p => !selected(p));
      if (zoomed.length < 2 || zoomed.length > 18 || !zoomed.every(p => inside(source,p.anchorX,p.anchorY,36/ratio))) continue;
      const outside = p => separated(source,{
        left:Math.min(p.bounds.left,p.anchorX), right:Math.max(p.bounds.right,p.anchorX),
        top:Math.min(p.bounds.top,p.anchorY), bottom:Math.max(p.bounds.bottom,p.anchorY)
      },7);
      // Keep the entire original warning on the overview, never bisect it.
      if (layout.avoidMarkers.some(p => selected(p)
        ? !inside(source,p.bounds.left,p.bounds.top,5) || !inside(source,p.bounds.right,p.bounds.bottom,5)
        : !outside(p))) continue;
      if (retained.some(p => !outside(p))) continue;
      return { source, frame, ratio, zoomed, retained,
        houses:zoomed.flatMap(p => p.houses),
        avoids:layout.avoidMarkers.filter(selected).flatMap(p => p.records),
        viewport:zoomedViewport(base,source,width,height) };
    }
  }
  return null;
}

export function readableInset(plan, map) {
  if (!map?.dataUrl || !map.completeTiles || map.streetLayout.unplaced.length || map.dots.length) return false;
  const {labels,avoidMarkers,overlapPairs,leaderCrossings} = map.labelLayout;
  if (overlapPairs.length || leaderCrossings.length ||
      labels.some(p => p.fontSize < 18 || moved(p) > (p.pin?.warnings.length ? 55 : 38))) return false;
  const complete = (expected, printed) => expected.length === printed.length &&
    expected.every(record => printed.includes(record));
  return complete(plan.houses,labels.flatMap(p => p.houses)) &&
    complete(plan.avoids,avoidMarkers.flatMap(p => p.records));
}

// Put the translucent connector underneath every pin, warning and street name.
export function drawInsetFrame(doc, map, box) {
  const {source,frame,ratio} = map.inset;
  const scale = box.width / map.viewport.width;
  const rect = b => ({x:box.x + b.left*scale, y:box.y + b.top*scale,
    width:(b.right-b.left)*scale, height:(b.bottom-b.top)*scale});
  const from = rect(source), to = rect(frame);
  const blue = [0,102,137], white = [255,255,255];
  const x = from.x + from.width, y = from.y;
  doc.saveGraphicsState();
  doc.setFillColor(...blue);
  doc.setGState(new doc.GState({opacity:.13}));
  doc.lines([[to.x-x,to.y-y],[0,to.height],[x-to.x,y+from.height-to.y-to.height]],x,y,[1,1],'F',true);
  doc.restoreGraphicsState();
  for (const halo of [true,false]) {
    doc.setDrawColor(...(halo ? white : blue));
    doc.setLineWidth(halo ? .038 : .014);
    doc.line(x,y,to.x,to.y);
    doc.line(x,y+from.height,to.x,to.y+to.height);
    doc.setLineWidth(halo ? .065 : .031);
    doc.rect(from.x,from.y,from.width,from.height);
  }
  const bar = .33;
  doc.setFillColor(...white);
  doc.rect(to.x-.04,to.y-bar-.04,to.width+.08,to.height+bar+.08,'F');
  doc.setFillColor(...blue);
  doc.rect(to.x-.017,to.y-bar,to.width+.034,bar,'F');
  doc.setTextColor(...white);
  doc.setFont(doc.conventionFonts?.heading || 'helvetica',doc.conventionFonts?.heading ? 'normal':'bold');
  doc.setFontSize(13);
  doc.text('Street detail',to.x+.11,to.y-.105);
  doc.setFont(doc.conventionFonts?.body || 'helvetica','bold');
  doc.setFontSize(10);
  doc.text(ratio.toFixed(1).replace(/\.0$/, '') + '×',to.x+to.width-.11,to.y-.11,{align:'right'});
  return to;
}

// Fit magnified patches into real gaps in the overview before making the
// overview narrower. Work in projection pixels so no pin moves independently.
const extent = p => ({
  left:Math.min(p.bounds.left, p.anchorX), top:Math.min(p.bounds.top, p.anchorY),
  right:Math.max(p.bounds.right, p.anchorX), bottom:Math.max(p.bounds.bottom, p.anchorY)
});
const boxAt = (x,y,w,h) => ({left:x, top:y, right:x+w, bottom:y+h});
const boundsOf = pins => ({
  left:Math.min(...pins.map(p=>p.anchorX)), top:Math.min(...pins.map(p=>p.anchorY)),
  right:Math.max(...pins.map(p=>p.anchorX)), bottom:Math.max(...pins.map(p=>p.anchorY))
});

function nearbyPatches(layout, targets = difficultPins(layout)) {
  const all = [...layout.labels, ...layout.avoidMarkers];
  const remaining = new Set(targets);
  const groups = [];
  while (remaining.size) {
    const cluster = [remaining.values().next().value];
    remaining.delete(cluster[0]);
    for (const p of cluster) {
      for (const q of remaining) {
        if (Math.abs(p.anchorX-q.anchorX)<115 && Math.abs(p.anchorY-q.anchorY)<95) {
          cluster.push(q); remaining.delete(q);
        }
      }
    }
    // Keep immediate neighbours together even when some were legible already.
    const b=boundsOf(cluster);
    const neighbours = all.filter(p=> p.anchorX>=b.left-60 && p.anchorX<=b.right+60 &&
      p.anchorY>=b.top-45 && p.anchorY<=b.bottom+45);
    groups.push(neighbours);
  }
  // Neighbour windows can share a pin even when their difficult pins formed
  // separate groups. Merge those windows before assigning any source frames.
  const distinct = [];
  for (const group of groups) {
    const combined = new Set(group);
    for (let i=0; i<distinct.length;) {
      if (distinct[i].some(pin=>combined.has(pin))) {
        distinct.splice(i,1)[0].forEach(pin=>combined.add(pin));
        i=0;
      } else i++;
    }
    distinct.push([...combined]);
  }
  const joined = [...new Set(distinct.flat())];
  if (joined.length < 2) return [];
  distinct.sort((a,b)=>boundsOf(a).top-boundsOf(b).top || boundsOf(a).left-boundsOf(b).left);
  // Small courts fit in two columns of three without changing print size.
  const result = distinct.length >= 2 && distinct.length <= 6 ? [distinct] : [];
  result.push([joined]);
  return result;
}

function sourceOptions(base, layout, targets) {
  const b = boundsOf(targets), cx=(b.left+b.right)/2, cy=(b.top+b.bottom)/2;
  const dx=b.right-b.left, dy=b.bottom-b.top;
  // Size the street patch to its pins, not a fixed portrait or landscape
  // window. Space for a short court and a long row often lies side by side.
  const compact = [Math.max(224, Math.ceil(dx*1.7+110)), Math.max(166, Math.ceil(dy*1.7+112))];
  const sizes = dx >= dy
    ? [[520,265],[430,228],[364,196],[430,166],[345,162],[580,205],compact,[480,340],[320,252],[305,280],[330,189],[332,260],[640,290]]
    : [[360,370],[310,325],[260,390],[425,300],[300,470],[265,248],[225,238],[300,218],[245,210],compact];
  const options = [], seen = new Set();
  for (const [width,height] of sizes) {
    const maxRatio = Math.min(Math.max(dx,dy)<25 ? 8 : 5, 8 / (base.scale * 2 ** (base.zoom-18)),
      (width-110)/Math.max(dx,1), (height-112)/Math.max(dy,1));
    for (const ratio of [maxRatio,maxRatio*.85,maxRatio*.7]) {
      if (ratio < 1.65) break;
      const w=width/ratio, h=height/ratio;
      if (w > base.width-12 || h > base.height-42) continue;
      // A cul-de-sac near a map edge can still have a complete crop. Slide
      // the source inward before testing its pin margins instead of rejecting
      // the centered crop merely because its empty border crosses the map.
      const left=Math.max(6,Math.min(base.width-w-6,cx-w/2));
      const top=Math.max(6,Math.min(base.height-h-36,cy-h/2+10/ratio));
      const source = boxAt(left,top,w,h);
      const contains = p => inside(source,p.anchorX,p.anchorY);
      const zoomed=layout.labels.filter(contains), warnings=layout.avoidMarkers.filter(contains);
      if (!zoomed.length || zoomed.length>24 || zoomed.length+warnings.length<2 ||
        !targets.every(contains) || ![...zoomed,...warnings].every(p=>inside(source,p.anchorX,p.anchorY,32/ratio))) continue;
      if (layout.avoidMarkers.some(p=>!contains(p) && !separated(source,extent(p),5))) continue;
      const key=[width,height,left,top,ratio].map(value=>value.toFixed(4)).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({source,ratio,width,height,zoomed,houses:zoomed.flatMap(p=>p.houses),
        avoids:warnings.flatMap(p=>p.records),viewport:zoomedViewport(base,source,width,height)});
    }
  }
  return options;
}

// A numbered tab beside each source lets a reader match it to the inset
// without a line cutting through houses, street names or a second inset.
function intersectsSegment(box, [start,end], pad = 8) {
  const left=box.left-pad,right=box.right+pad,top=box.top-pad,bottom=box.bottom+pad;
  if (Math.max(start.x,end.x)<left || Math.min(start.x,end.x)>right ||
      Math.max(start.y,end.y)<top || Math.min(start.y,end.y)>bottom) return false;
  // Clip the actual line, not its bounding box: a long diagonal can pass
  // beside an inset even when its bounding box contains the whole map.
  let enter=0,exit=1;
  for (const [origin,delta,min,max] of [[start.x,end.x-start.x,left,right],
    [start.y,end.y-start.y,top,bottom]]) {
    if (!delta) {
      if (origin<min || origin>max) return false;
    } else {
      const a=(min-origin)/delta,b=(max-origin)/delta;
      enter=Math.max(enter,Math.min(a,b));
      exit=Math.min(exit,Math.max(a,b));
      if (enter>exit) return false;
    }
  }
  return true;
}

function placeFrames(base, plans, barriers, boundarySegments) {
  const clear = box => box.left>=6 && box.top>=6 && box.right<=base.width-6 && box.bottom<=base.height-37 &&
    barriers.every(other=>separated(box,other,8));
  const clearBoundary = box => boundarySegments.every(segment=>!intersectsSegment(box,segment));
  const result = plans.map((plan,i)=>({...plan,number:i+1}));
  // Static obstructions do not change while backtracking. Calculate the
  // candidate positions once, then reject only the newly placed frames.
  const candidates = result.map(plan=>{
    const w=plan.width,h=plan.height+44;
    const xmax=base.width-w-12,ymax=base.height-h-45,positions=[];
    for (let x=12; x<=xmax+24; x+=24) for(let y=12; y<=ymax+24; y+=24) {
      const rect=boxAt(Math.min(x,xmax),Math.min(y,ymax),w,h);
      if (!clear(rect) || !clearBoundary(rect)) continue;
      const edge=Math.min(rect.left-12,xmax-rect.left,rect.top-12,ymax-rect.top);
      const delta=Math.hypot(rect.left+w/2-(plan.source.left+plan.source.right)/2,
        rect.top+h/2-(plan.source.top+plan.source.bottom)/2);
      positions.push({rect,score:edge*3+delta*.15+(rect.left===xmax?0:6)});
    }
    return positions.sort((a,b)=>a.score-b.score);
  });
  let attempts=0;
  function labelSources(){
    const before = barriers.length;
    for (const plan of result) {
      const {source:s}=plan;
      const tag = [[s.left,s.top-40],[s.right-30,s.top-40],[s.left-40,s.top],
      [s.right+10,s.top],[s.left,s.bottom+10],[s.right-30,s.bottom+10]]
      .map(([x,y])=>boxAt(x,y,30,30)).find(box=>clear(box) && clearBoundary(box));
      if (!tag) { barriers.length=before; return false; }
      barriers.push(tag);
      plan.tag=tag;
    }
    return true;
  }
  // Search along each outside edge, then consider open areas in the interior.
  function place(i) {
    if (++attempts > 2048) return false;
    if (i===result.length) return labelSources();
    const plan=result[i];
    for (const {rect} of candidates[i].filter(({rect})=>clear(rect)).slice(0,24)) {
      barriers.push(rect);
      plan.cover=rect; plan.frame={...rect,top:rect.top+44};
      if (place(i+1)) return true;
      barriers.pop();
    }
    return false;
  }
  return place(0) ? result : null;
}

// Try the preferred shapes for every cluster before moving far down any
// single cluster's options. Bound the three-way search without changing the
// exact source coordinates or accepting an unreadable crop.
function diverseSourceShapes(options) {
  const shapes=new Map();
  for (const plan of options) {
    const key=plan.width+','+plan.height;
    if (!shapes.has(key)) shapes.set(key,[]);
    shapes.get(key).push(plan);
  }
  const families=[...shapes.values()].sort((a,b)=>
    a[0].width*(a[0].height+44)-b[0].width*(b[0].height+44));
  const choices=[];
  // Three stacked details need compact shapes early in the bounded search.
  // Give every shape its best zoom before considering its weaker variants.
  for (let variant=0;variant<3;variant++)
    for (const family of families) if (family[variant]) choices.push(family[variant]);
  return choices;
}

function* sourceCombinations(options) {
  if (options.some(items=>!items.length)) return;
  const maximum=options.reduce((sum,items)=>sum+items.length-1,0);
  const limit=options.length>2?768:1536;
  let yielded=0;
  function* choices(index,remaining,selected) {
    if (index===options.length) {
      if (!remaining) yield selected;
      return;
    }
    for (let offset=0;offset<options[index].length&&offset<=remaining;offset++)
      yield* choices(index+1,remaining-offset,[...selected,options[index][offset]]);
  }
  for (let rank=0;rank<=maximum;rank++) {
    for (const plans of choices(0,rank,[])) {
      if (yielded++>=limit) return;
      yield plans;
    }
  }
}

export function* openStreetPlans(base,layout,boundarySegments=[]) {
  const compass = boxAt(base.width-49,0,49,49);
  const targets = difficultPins(layout);
  const attempts = nearbyPatches(layout, targets);
  // When several optional enlargements compete for the same space, first
  // resolve the illegible pins. A short leader can stay on the main map.
  const essential = [...new Set([...layout.overlapPairs.flat(), ...layout.leaderCrossings.flat(),
    ...layout.labels.filter(label=>!label.pin?.warnings.length && moved(label)>40)])];
  if (essential.length && essential.length < targets.length) {
    for (const groups of nearbyPatches(layout, essential)) {
      if (!attempts.some(other=>other.length===groups.length &&
        groups.every((g,i)=>g.length===other[i].length && g.every(p=>other[i].includes(p))))) attempts.push(groups);
    }
  }
  for (const groups of attempts) {
    const options=groups.map(group=>sourceOptions(base,layout,group));
    for (const plans of sourceCombinations(groups.length>2?options.map(diverseSourceShapes):options)) {
      if (plans.some((plan,i)=>plans.slice(i+1).some(other=>!separated(plan.source,other.source,10)))) continue;
      const selected = new Set(plans.flatMap(plan=>plan.zoomed));
      const retained = layout.labels.filter(p=>!selected.has(p));
      const fixed = [compass,...retained.map(extent),...layout.avoidMarkers.map(extent)];
      if (plans.some(({source})=>!separated(source,compass,6) ||
        retained.some(p=>!separated(source,extent(p),6)))) continue;
      const frames = placeFrames(base,plans,[...fixed,...plans.map(plan=>plan.source)],boundarySegments);
      if (frames) yield {frames, retained, zoomed:[...selected]};
    }
  }
}

export function drawOpenFrame(doc,plan,box,viewport) {
  const scale=box.width/viewport.width;
  const rect=b=>({x:box.x+b.left*scale,y:box.y+b.top*scale,
    width:(b.right-b.left)*scale,height:(b.bottom-b.top)*scale});
  const source=rect(plan.source), tag=rect(plan.tag), to=rect(plan.frame), cover=rect(plan.cover);
  const color=[[5,75,132],[92,61,144],[0,102,103],[135,74,25],[53,83,46],[39,51,80]][plan.number-1] || [5,75,132];
  for (const halo of [true,false]) {
    doc.setDrawColor(...(halo?[255,255,255]:color)); doc.setLineWidth(halo ? .062 : .027);
    doc.rect(source.x,source.y,source.width,source.height);
  }
  doc.setFillColor(...color); doc.setDrawColor(255,255,255); doc.setLineWidth(.018);
  doc.roundedRect(tag.x,tag.y,tag.width,tag.height,.04,.04,'FD');
  doc.setTextColor(255,255,255);
  doc.setFont(doc.conventionFonts?.body || 'helvetica','bold'); doc.setFontSize(11);
  doc.text(String(plan.number),tag.x+tag.width/2,tag.y+tag.height*.75,{align:'center'});
  doc.setFillColor(255,255,255);
  doc.rect(cover.x-.038,cover.y-.038,cover.width+.076,cover.height+.076,'F');
  doc.setFillColor(...color);
  doc.rect(cover.x-.013,cover.y,cover.width+.026,to.y-cover.y,'F');
  const heading = plan.number + '   STREET DETAIL';
  doc.setFontSize(9);
  const room = cover.width - .30 - doc.getTextWidth(plan.ratio.toFixed(1)+'×');
  doc.setFontSize(10);
  doc.setFontSize(Math.min(10, 10 * room / doc.getTextWidth(heading)));
  doc.text(heading,cover.x+.10,to.y-.112);
  doc.setFontSize(9);
  doc.text(plan.ratio.toFixed(1)+'×',cover.x+cover.width-.1,to.y-.112,{align:'right'});
  return {to,color};
}
