// pan and zoom for the YouTube viewer, as pure functions of a view so they can be tested.
// a 360 video is steered through YouTube's spherical properties (degrees); any other video
// is zoomed by enlarging the player inside the stage and sliding it.
export const ZOOM_STEP=1.077,FIELD_OF_VIEW_RANGE=[30,120],FLAT_SCALE_RANGE=[1,8];
const clamp=(value,low,high)=>Math.min(high,Math.max(low,value));
// wheel notches, clamped so a trackpad swipe cannot overshoot
const notches=deltaY=>clamp(deltaY/100,-3,3);
const radians=degrees=>degrees*Math.PI/180,degrees=radians=>radians*180/Math.PI;
// YouTube measures the field of view along the longer edge of the player
const focalLength=view=>Math.max(view.width,view.height)/2/Math.tan(radians(view.fov)/2);
// measured in Chrome (2026-11-22): YouTube's yaw falls as the view turns right; its pitch rises looking up
const YAW_PER_RIGHT_TURN=-1;
// how far a screen point sits from the centre of a rectilinear view, in degrees (right and up positive)
function offsetAngles(view,x,y){const focal=focalLength(view);return {yaw:degrees(Math.atan((x-view.width/2)/focal)),pitch:degrees(Math.atan((view.height/2-y)/focal))};}
export function clampSphere(view){return {...view,yaw:(view.yaw%360+360)%360,pitch:clamp(view.pitch,-90,90),fov:clamp(view.fov,...FIELD_OF_VIEW_RANGE)};}
// the direction under the cursor stays under it
export function zoomSphere(view,x,y,deltaY){
 const before=offsetAngles(view,x,y),zoomed=clampSphere({...view,fov:view.fov*Math.pow(ZOOM_STEP,notches(deltaY))}),after=offsetAngles(zoomed,x,y);
 return clampSphere({...zoomed,yaw:zoomed.yaw+YAW_PER_RIGHT_TURN*(before.yaw-after.yaw),pitch:zoomed.pitch+before.pitch-after.pitch});
}
// drag: the scene moves with the cursor
export function panSphere(view,fromX,fromY,toX,toY){
 const from=offsetAngles(view,fromX,fromY),to=offsetAngles(view,toX,toY);
 return clampSphere({...view,yaw:view.yaw+YAW_PER_RIGHT_TURN*(from.yaw-to.yaw),pitch:view.pitch+from.pitch-to.pitch});
}
// x and y are the enlarged player's top-left corner in the stage; it always covers the stage
export const wholeFlat=(width,height)=>({width,height,scale:1,x:0,y:0});
export function clampFlat(view){const scale=clamp(view.scale,...FLAT_SCALE_RANGE);return {...view,scale,x:clamp(view.x,view.width*(1-scale),0),y:clamp(view.y,view.height*(1-scale),0)};}
export function zoomFlat(view,x,y,deltaY){
 const scale=clamp(view.scale*Math.pow(ZOOM_STEP,-notches(deltaY)),...FLAT_SCALE_RANGE),ratio=scale/view.scale;
 return clampFlat({...view,scale,x:x-(x-view.x)*ratio,y:y-(y-view.y)*ratio});
}
export function panFlat(view,fromX,fromY,toX,toY){return clampFlat({...view,x:view.x+toX-fromX,y:view.y+toY-fromY});}
