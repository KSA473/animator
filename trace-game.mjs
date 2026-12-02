// Trace the same geometry that the Animator canvas receives from the program.
const $ = id => document.getElementById(id);
const overlay = $('trace-overlay'), ctx = overlay.getContext('2d');
const panel = $('trace-controls'), message = $('trace-message');
let graph = null, state = 'choose', current = null, active = null;
let used = new Set(), pointer = null, previous = null, revision = 0;
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const cross = (a,b) => a.x*b.y-a.y*b.x;
const minus = (a,b) => ({x:a.x-b.x,y:a.y-b.y});
const EPS = 1e-7;

// Split crossing and overlapping lines at all their junctions, and merge
// coincident pieces: they appear as one visible line to the player.
function makeGraph(paths) {
  const segments=[];
  for (const path of paths) for(let i=0;i+3<path.pts.length;i+=2) {
    const a={x:path.pts[i],y:path.pts[i+1]},b={x:path.pts[i+2],y:path.pts[i+3]};
    if(distance(a,b)>EPS) segments.push({a,b,cuts:[0,1]});
  }
  if(segments.length>1200) throw new Error('This drawing is too detailed for the tracing game. Try fewer lines.');
  const add=(s,t)=>{if(t>=-EPS && t<=1+EPS) s.cuts.push(Math.max(0,Math.min(1,t)));};
  for(let i=0;i<segments.length;i++) for(let j=i+1;j<segments.length;j++) {
    const s=segments[i],t=segments[j],r=minus(s.b,s.a),v=minus(t.b,t.a),q=minus(t.a,s.a),den=cross(r,v);
    if(Math.abs(den)>EPS) {
      const u=cross(q,v)/den,w=cross(q,r)/den;
      if(u>=-EPS&&u<=1+EPS&&w>=-EPS&&w<=1+EPS){add(s,u);add(t,w);}
    } else if(Math.abs(cross(q,r))<EPS) {
      const rr=r.x*r.x+r.y*r.y,vv=v.x*v.x+v.y*v.y;
      const param=(p,o,d,dd)=>((p.x-o.x)*d.x+(p.y-o.y)*d.y)/dd;
      add(s,param(t.a,s.a,r,rr));add(s,param(t.b,s.a,r,rr));
      add(t,param(s.a,t.a,v,vv));add(t,param(s.b,t.a,v,vv));
    }
  }
  const nodes=[],edges=[],nodeMap=new Map(),edgeSet=new Set();
  function node(p){const key=`${Math.round(p.x*1000)},${Math.round(p.y*1000)}`;if(nodeMap.has(key))return nodeMap.get(key);const id=nodes.length;nodes.push(p);nodeMap.set(key,id);return id;}
  for(const s of segments){
    const cuts=s.cuts.sort((a,b)=>a-b).filter((v,i,a)=>i===0||v-a[i-1]>EPS);
    const at=t=>({x:s.a.x+(s.b.x-s.a.x)*t,y:s.a.y+(s.b.y-s.a.y)*t});
    for(let i=1;i<cuts.length;i++){
      const a=node(at(cuts[i-1])),b=node(at(cuts[i]));if(a===b)continue;
      const key=a<b?`${a}:${b}`:`${b}:${a}`;
      if(!edgeSet.has(key)){edgeSet.add(key);edges.push({a,b});}
    }
  }
  return {nodes,edges};
}
// An undirected drawing can be traced in one stroke exactly when all
// its edges are connected and it has zero or two odd-degree junctions.
function canTrace(graph) {
  if (!graph.edges.length) return false;
  const neighbors = graph.nodes.map(() => []);
  for (const {a, b} of graph.edges) { neighbors[a].push(b); neighbors[b].push(a); }
  const start = neighbors.findIndex(list => list.length > 0);
  const seen = new Set([start]), stack = [start];
  while (stack.length) {
    for (const next of neighbors[stack.pop()]) {
      if (!seen.has(next)) { seen.add(next); stack.push(next); }
    }
  }
  const connected = neighbors.every((list, i) => !list.length || seen.has(i));
  const odd = neighbors.filter(list => list.length % 2 === 1).length;
  return connected && (odd === 0 || odd === 2);
}
function reset(){state='choose';current=null;active=null;pointer=null;previous=null;used=new Set();overlay.style.pointerEvents='none';ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,overlay.width,overlay.height);message.textContent=graph?.edges.length?'Can you trace the whole drawing without lifting or repeating a line?':'There are no lines to trace yet.';}
function resize(){const canvas=$('animation-canvas');if(!canvas)return false;const r=canvas.getBoundingClientRect();Object.assign(overlay.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});const w=Math.round(r.width*devicePixelRatio),h=Math.round(r.height*devicePixelRatio);if(overlay.width!==w)overlay.width=w;if(overlay.height!==h)overlay.height=h;return true;}
function paint(){
  if(!resize() || !graph)return;
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,overlay.width,overlay.height);
  ctx.setTransform(overlay.width/1000,0,0,overlay.height/1000,overlay.width/2,overlay.height/2);
  ctx.lineCap='round';ctx.lineJoin='round';
  graph.edges.forEach((e,i)=>{const a=graph.nodes[e.a],b=graph.nodes[e.b];ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineWidth=used.has(i)?8:5;ctx.strokeStyle=used.has(i)?'#58e2be':'#f5c542';ctx.stroke();});
  if(current!==null){const p=graph.nodes[current];ctx.beginPath();ctx.arc(p.x,p.y,8,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();}
}
function fail(text){state='lost';pointer=null;overlay.style.pointerEvents='none';message.textContent=text+' Press Try again to retry.';paint();}
function point(event){const r=overlay.getBoundingClientRect();return {x:(event.clientX-r.left)/r.width*1000-500,y:(event.clientY-r.top)/r.height*1000-500};}
function projection(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,t=((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy),clamped=Math.max(0,Math.min(1,t));return {t,off:Math.hypot(p.x-a.x-clamped*dx,p.y-a.y-clamped*dy)};}
function advance(p){
  if(state!=='tracing')return;const origin=graph.nodes[current];
  if(active===null){
    if(distance(p,origin)<8)return;
    const candidates=graph.edges.map((edge,index)=>({edge,index})).filter(({edge,index})=>!used.has(index)&&(edge.a===current||edge.b===current)).map(({edge,index})=>{const next=edge.a===current?edge.b:edge.a;return {index,next,...projection(p,origin,graph.nodes[next])};}).filter(c=>c.t>0&&c.off<18).sort((a,b)=>a.off-b.off);
    if(!candidates.length){if(distance(p,origin)>20)fail('That route leaves the remaining lines.');return;}active=candidates[0];
  }
  const pr=projection(p,origin,graph.nodes[active.next]);if(pr.off>22||pr.t<-.2){fail('You went off the line.');return;}
  const length=distance(origin,graph.nodes[active.next]);
  const nearEnd=distance(p,graph.nodes[active.next])<Math.min(12,length*.2);
  if(pr.t>=.98 || (pr.t>=.75 && nearEnd)){used.add(active.index);current=active.next;active=null;paint();if(used.size===graph.edges.length){state='won';pointer=null;overlay.style.pointerEvents='none';message.textContent='You won! You traced the entire drawing in one continuous line.';}}
}
window.addEventListener('animator-drawing',event=>{revision++;try{graph=makeGraph(event.detail);reset();}catch(error){graph=null;reset();message.textContent=error.message;}});
$('trace-yes').addEventListener('click',()=>{if(!graph?.edges.length)return;reset();state='ready';overlay.style.pointerEvents='auto';paint();message.textContent='Start at a line junction or endpoint, then drag continuously over every line.';});
$('trace-no').addEventListener('click',()=>{if(!graph?.edges.length)return;if(canTrace(graph)){fail('This drawing can be traced in one stroke.');}else{state='won';overlay.style.pointerEvents='none';message.textContent='Correct! This drawing cannot be traced in one continuous line.';}});
$('trace-reset').addEventListener('click',reset);
$('trace-hide').addEventListener('click',()=>{reset();panel.style.display='none';$('trace-show').style.display='block';});
$('trace-show').addEventListener('click',()=>{panel.style.display='block';$('trace-show').style.display='none';});
window.addEventListener('resize',()=>{if(state!=='choose')paint();});
overlay.addEventListener('pointerdown',event=>{if(state!=='ready')return;const p=point(event);let best=-1,bestDistance=22;graph.nodes.forEach((node,index)=>{const d=distance(p,node);if(d<bestDistance){best=index;bestDistance=d;}});if(best<0){message.textContent='Please start at a line endpoint or intersection.';return;}event.preventDefault();current=best;previous=p;pointer=event.pointerId;state='tracing';overlay.setPointerCapture(pointer);message.textContent='Keep tracing without lifting or repeating a line.';paint();});
overlay.addEventListener('pointermove',event=>{if(state!=='tracing'||event.pointerId!==pointer)return;event.preventDefault();const p=point(event),start=previous,steps=Math.max(1,Math.ceil(distance(start,p)/2));for(let i=1;i<=steps&&state==='tracing';i++)advance({x:start.x+(p.x-start.x)*i/steps,y:start.y+(p.y-start.y)*i/steps});previous=p;});
function release(event){if(state==='tracing'&&event.pointerId===pointer)fail('You lifted before tracing the whole drawing.');}
overlay.addEventListener('pointerup',release);overlay.addEventListener('pointercancel',release);
