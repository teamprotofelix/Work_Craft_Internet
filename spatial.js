/* Spatial projection of the structured execution tree. Coordinates never define execution order. */
(function(root) {
  'use strict';
  const WC=root.WC||(typeof require==='function'?require('./data.js'):null);
  const NODE_WIDTH=244,NODE_HEIGHT=142,GAP_X=96,GAP_Y=88;
  // The DOM uses these same dimensions (CSS variables on .sketch-lane-ports).
  // Reserve the maximum six branch ports for placement, so adding a lane later
  // does not invalidate a layout. Camera bounds use the currently visible size.
  const LANE_PORT_TOP=147,LANE_PORT_HEIGHT=25,LANE_PORT_GAP=5,LANE_PORT_COLUMNS=2;
  const NODE_TOP_BORDER=3,SIDE_PORT_PAD=18,PLACEMENT_CLEARANCE=12,MAX_BRANCH_PORTS=6;
  const MIN_ZOOM=.001,MAX_ZOOM=2.5,COORD_LIMIT=50000;
  function nodeHeight(node,reserve=false) {
    const count=node.branches?(reserve?MAX_BRANCH_PORTS:node.branches.length):node.children?1:0;
    const rows=Math.ceil(count/LANE_PORT_COLUMNS);
    return rows?LANE_PORT_TOP+NODE_TOP_BORDER+rows*LANE_PORT_HEIGHT+(rows-1)*LANE_PORT_GAP:NODE_HEIGHT;
  }
  // x/y remain the card body's origin; reserve the side-port hit targets too.
  function nodeBounds(node,position=node.position||node,reserve=false) {
    return {x:position.x-SIDE_PORT_PAD,y:position.y,width:NODE_WIDTH+SIDE_PORT_PAD*2,height:nodeHeight(node,reserve)};
  }
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  // Only the inner body may grow; reserve neighboring card and port hit areas.
  function canEmphasize(node,nodes){
    const p=node.position;if(!p)return false;
    const x=p.x-NODE_WIDTH*.025-2,y=p.y-NODE_HEIGHT*.025-2,w=NODE_WIDTH*1.05+4,h=NODE_HEIGHT*1.05+4;
    return !nodes.some(other=>{const n=other.node||other;if(n.id===node.id||!n.position)return false;const b=nodeBounds(n);return x<b.x+b.width&&x+w>b.x&&y<b.y+b.height&&y+h>b.y;});
  }
  function worldToScreen(point,camera) {return {x:point.x*camera.zoom+camera.x,y:point.y*camera.zoom+camera.y};}
  function screenToWorld(point,camera) {return {x:(point.x-camera.x)/camera.zoom,y:(point.y-camera.y)/camera.zoom};}
  function zoomAt(camera,point,nextZoom) {
    const zoom=clamp(nextZoom,MIN_ZOOM,MAX_ZOOM),world=screenToWorld(point,camera);
    return {x:point.x-world.x*zoom,y:point.y-world.y*zoom,zoom};
  }
  function flatten(steps) {
    const result=[];
    function visit(list,lane,depth) {
      list.forEach((node,index)=>{
        result.push({node,id:node.id,lane,index,depth});
        if(node.branches)node.branches.forEach(branch=>visit(branch.steps,'branch:'+node.id+':'+branch.id,depth+1));
        if(node.children)visit(node.children,'loop:'+node.id,depth+1);
      });
    }
    visit(steps,'root',0);return result;
  }
  function bounds(nodes,frames=[],padding=0) {
    const rects=nodes.map(entry=>{
      const node=entry.node||entry,p=node.position||node;
      return entry.width||entry.height?{x:p.x,y:p.y,width:entry.width||NODE_WIDTH,height:entry.height||NODE_HEIGHT}:nodeBounds(node,p);
    }).concat(frames).filter(r=>Number.isFinite(r.x)&&Number.isFinite(r.y)&&Number.isFinite(r.width)&&Number.isFinite(r.height));
    if(!rects.length)return {x:-padding,y:-padding,width:NODE_WIDTH+padding*2,height:NODE_HEIGHT+padding*2};
    const left=Math.min(...rects.map(r=>r.x)),top=Math.min(...rects.map(r=>r.y));
    const right=Math.max(...rects.map(r=>r.x+r.width)),bottom=Math.max(...rects.map(r=>r.y+r.height));
    return {x:left-padding,y:top-padding,width:right-left+padding*2,height:bottom-top+padding*2};
  }
  function fitCamera(box,width,height,padding=70) {
    const w=Math.max(1,Number(width)||1),h=Math.max(1,Number(height)||1);
    const zoom=clamp(Math.min(Math.max(1,w-padding*2)/Math.max(1,box.width),Math.max(1,h-padding*2)/Math.max(1,box.height),1),MIN_ZOOM,MAX_ZOOM);
    return {x:w/2-(box.x+box.width/2)*zoom,y:h/2-(box.y+box.height/2)*zoom,zoom};
  }
  function measureLane(list) {
    if(!list.length)return {width:NODE_WIDTH,height:NODE_HEIGHT};
    const items=list.map(measureNode);
    return {width:items.reduce((sum,r)=>sum+r.width,0)+GAP_X*(items.length-1),height:Math.max(...items.map(r=>r.height))};
  }
  function measureNode(node) {
    if(node.branches){
      const rows=node.branches.map(b=>measureLane(b.steps));
      return {width:NODE_WIDTH+GAP_X+Math.max(...rows.map(r=>r.width)),height:Math.max(nodeHeight(node,true),rows.reduce((sum,r)=>sum+r.height,0)+GAP_Y*(rows.length-1))};
    }
    if(node.children){const child=measureLane(node.children);return {width:NODE_WIDTH+GAP_X+child.width,height:Math.max(nodeHeight(node,true),child.height)};}
    return {width:NODE_WIDTH,height:NODE_HEIGHT};
  }
  // Keep user-positioned cards fixed, but never stack automatically placed cards.
  function findFreePosition(preferred,occupied=[],node={}) {
    const origin={x:clamp(preferred.x,-COORD_LIMIT,COORD_LIMIT),y:clamp(preferred.y,-COORD_LIMIT,COORD_LIMIT)};
    // Accept old bare coordinates as ordinary cards, and full nodes for
    // branch/loop-aware collision detection in every production caller.
    const rects=occupied.map(o=>nodeBounds(o,o.position||o,true));
    const free=p=>{
      const a=nodeBounds(node,p,true),gap=PLACEMENT_CLEARANCE;
      return rects.every(b=>a.x+a.width+gap<=b.x||b.x+b.width+gap<=a.x||a.y+a.height+gap<=b.y||b.y+b.height+gap<=a.y);
    };
    if(free(origin))return origin;
    const stepY=nodeHeight({branches:[]},true)+GAP_Y,stepX=NODE_WIDTH+GAP_X;
    // With at most 64 cards, each obstacle excludes at most two candidates
    // per ray (including port bounds and clearance). The inward horizontal
    // ray has >= 50,000 units of room; 130 * 340 < 50,000.
    for(let r=1;r<=2*occupied.length+2;r++){
      for(const [dx,dy] of [[0,r*stepY],[0,-r*stepY],[r*stepX,0],[-r*stepX,0]]){
        const p={x:clamp(origin.x+dx,-COORD_LIMIT,COORD_LIMIT),y:clamp(origin.y+dy,-COORD_LIMIT,COORD_LIMIT)};
        if(free(p))return p;
      }
    }
    throw Error('새 카드를 놓을 빈 공간을 찾지 못했습니다.');
  }
  function layout(steps,{force=false}={}) {
    const occupied=force?[]:flatten(steps).map(({node})=>node).filter(node=>node.position);
    function place(list,x,y) {
      const space=measureLane(list);let cursor=x;
      list.forEach(node=>{
        const extent=measureNode(node),top=y+(space.height-extent.height)/2;
        if(force||!node.position){
          node.position=findFreePosition({x:cursor,y:top+(extent.height-nodeHeight(node,true))/2},occupied,node);
          occupied.push(node);
        }
        if(node.branches){let row=top;node.branches.forEach(branch=>{const size=measureLane(branch.steps);place(branch.steps,cursor+NODE_WIDTH+GAP_X,row);row+=size.height+GAP_Y;});}
        if(node.children)place(node.children,cursor+NODE_WIDTH+GAP_X,top);
        cursor+=extent.width+GAP_X;
      });
    }
    place(steps,0,0);return describe(steps);
  }
  function describe(steps) {
    const nodes=flatten(steps),lanes=[],edges=[],targets=[];
    const nodeMap=new Map(nodes.map(entry=>[entry.id,entry.node]));
    function edge(from,to,lane,index,kind,label) {if(from&&to)edges.push({from:from.id,to:to.id,lane,index,kind,label:label||''});}
    function visit(list,key,title,parent,branchIndex,depth,after,exitKind='sequence') {
      const parentId=parent?.id||null;
      const lane={key,title,parentId,index:branchIndex,steps:list,depth};lanes.push(lane);
      for(let i=0;i<=list.length;i++){
        let p;
        if(list[i]?.position)p={x:list[i].position.x-48,y:list[i].position.y+NODE_HEIGHT/2};
        else if(i&&list[i-1]?.position){const last=list[i-1],box=bounds(flatten([last]));p={x:box.x+box.width+48,y:last.position.y+NODE_HEIGHT/2};}
        else if(parent?.position){const count=parent.branches?.length||1;p={x:parent.position.x+NODE_WIDTH+GAP_X,y:parent.position.y+NODE_HEIGHT/2+(branchIndex-(count-1)/2)*(NODE_HEIGHT+GAP_Y)};}
        else p={x:0,y:NODE_HEIGHT/2};
        targets.push({key,index:i,parentId,label:title+' · '+(i+1)+'번째 위치',...p});
      }
      list.forEach((node,index)=>{
        const next=list[index+1]||after,kind=index+1<list.length?'sequence':exitKind;
        if(node.branches){
          node.branches.forEach((branch,j)=>{
            const childKey='branch:'+node.id+':'+branch.id,label=node.config?.mode==='condition'?(j===0?'참':'거짓'):branch.name;
            if(branch.steps.length)edge(node,branch.steps[0],childKey,0,'branch',label);
            else edge(node,next,childKey,0,'branch',label+' · 빈 경로');
            visit(branch.steps,childKey,branch.name,node,j,depth+1,next,'join');
          });
        } else if(node.children){
          const childKey='loop:'+node.id;
          if(node.children.length)edge(node,node.children[0],childKey,0,'loop','반복 처리');
          else edge(node,next,key,index+1,kind,'빈 반복');
          visit(node.children,childKey,'반복할 카드',node,0,depth+1,next,'join');
        } else edge(node,next,key,index+1,kind,kind==='join'?'결과 합류':'');
      });
    }
    visit(steps,'root','전체 흐름',null,0,0,null);
    return {nodes,lanes,edges,targets,nodeMap};
  }
  // Compare execution structure, not camera, coordinates or configuration.
  function structureKey(description){
    return JSON.stringify(description.lanes.map(lane=>[lane.key,lane.steps.map(n=>n.id)]));
  }
  function resolveConnectionSource(description,source){
    if(!source)return null;
    if(source.id){
      const entry=description.nodes.find(n=>n.id===source.id);
      return entry&&WC.byId[entry.node.card]?.cat!=='출력'?{key:entry.lane,index:entry.index+1,id:entry.id}:null;
    }
    const lane=description.lanes.find(l=>l.key===source.key&&l.parentId);
    return lane?{key:lane.key,index:0,id:lane.parentId}:null;
  }
  const api={NODE_WIDTH,NODE_HEIGHT,GAP_X,GAP_Y,MIN_ZOOM,MAX_ZOOM,COORD_LIMIT,LANE_PORT_TOP,LANE_PORT_HEIGHT,LANE_PORT_GAP,LANE_PORT_COLUMNS,nodeHeight,nodeBounds,canEmphasize,flatten,layout,describe,findFreePosition,structureKey,resolveConnectionSource,bounds,fitCamera,worldToScreen,screenToWorld,zoomAt,sanitizePosition:WC.sanitizePosition,sanitizeSketchbook:WC.sanitizeSketchbook};
  root.WCSpatial=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
