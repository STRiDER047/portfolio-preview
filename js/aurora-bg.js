(()=>{
const mobile=matchMedia('(max-width:820px), (hover:none) and (pointer:coarse)');
const allowWebgl=()=>!mobile.matches||Boolean(window.__previewHas&&window.__previewHas('webgl'));
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const vs=`attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;
const fs=`precision highp float;uniform vec2 r;uniform float t;uniform float s;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
void main(){vec2 uv=gl_FragCoord.xy/r;vec2 p=uv;p.x*=r.x/r.y;
vec3 col=vec3(.031,.027,.051);
float bands=0.;
for(int i=0;i<3;i++){float fi=float(i);
 float wave=noise(vec2(p.x*1.4+t*.03+fi*7.,t*.015+fi*3.));
 float center=.78-fi*.16+ (wave-.5)*.22;
 float d=abs(uv.y-center);
 bands+=exp(-d*d*22.)*(.55-fi*.13);}
vec3 aurora=mix(vec3(.35,.22,.85),vec3(.72,.48,1.),uv.x);
aurora=mix(aurora,vec3(.95,.42,.72),smoothstep(.65,1.,uv.x)*.35);
col+=aurora*bands*.15;
float stars=step(.9985,hash(floor(gl_FragCoord.xy/2.)));
col+=stars*.35*s;
float vig=smoothstep(1.25,.35,length(uv-vec2(.5,.45)));
col*=mix(.72,1.,vig);
gl_FragColor=vec4(col,1.);}`;
let c=null,gl=null,pr=null,uR=null,uT=null,uS=null,raf=0,frozen=false,readyMarked=false,stableFrames=0;
function markReady(){if(!readyMarked){readyMarked=true;document.documentElement.setAttribute('data-aurora-ready','1')}}
function sh(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);return s}
function draw(ms,immediate){gl.uniform2f(uR,c.width,c.height);gl.uniform1f(uT,reduced?8:ms*.001);gl.uniform1f(uS,mobile.matches?0.:1.);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);if(!readyMarked){if(immediate||reduced||frozen){markReady()}else{stableFrames+=1;if(stableFrames>=2)markReady()}}}
/* Step 7: phones/coarse pointers use the static CSS backdrop (assets/aurora-mobile.jpg) and never create a WebGL context. Desktop keeps 0.6 scale at full refresh rate and pauses while the tab is hidden. */
function size(){if(!gl)return;const s=.6;c.width=innerWidth*s;c.height=innerHeight*s;gl.viewport(0,0,c.width,c.height);if((reduced||frozen)&&!raf&&!document.hidden)draw(performance.now())}
function frame(ms){
  raf=0;
  if(!gl||document.hidden||!allowWebgl()||frozen)return;
  if(reduced){draw(ms);return}
  draw(ms);raf=requestAnimationFrame(frame);
}
function start(){if(!gl||!allowWebgl()||raf||document.hidden||frozen)return;raf=requestAnimationFrame(frame)}
function stop(){if(raf)cancelAnimationFrame(raf);raf=0}
function init(){
  if(gl||!allowWebgl())return;
  window.__PREVIEW_BUSY=true;
  try{
    c=document.createElement('canvas');c.id='aurora-bg';
    const stage=document.getElementById('bg-stage');
    (stage||document.body).prepend(c);
    gl=c.getContext('webgl');
    if(!gl){c.remove();c=null;document.documentElement.setAttribute('data-webgl-fallback','1');return}
    document.documentElement.removeAttribute('data-webgl-fallback');
    pr=gl.createProgram();gl.attachShader(pr,sh(gl.VERTEX_SHADER,vs));gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,fs));gl.linkProgram(pr);gl.useProgram(pr);
    const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    const loc=gl.getAttribLocation(pr,'p');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
    uR=gl.getUniformLocation(pr,'r');uT=gl.getUniformLocation(pr,'t');uS=gl.getUniformLocation(pr,'s');
    window.__AURORA_STAR_UNIFORM=mobile.matches?0:1;
    stableFrames=0;
    size();
    if(!reduced&&!frozen)start();
  }finally{
    requestAnimationFrame(()=>{window.__PREVIEW_BUSY=false});
  }
}
function destroy(){stop();readyMarked=false;stableFrames=0;document.documentElement.removeAttribute('data-aurora-ready');if(c){c.remove();c=null}gl=null;pr=null;uR=null;uT=null;uS=null}
function sync(){if(!allowWebgl())destroy();else init()}
addEventListener('preview:degraded',()=>{frozen=true;stop();if(gl&&!document.hidden)draw(performance.now());});
addEventListener('resize',()=>{if(gl)size()});
if(mobile.addEventListener)mobile.addEventListener('change',sync);
else if(mobile.addListener)mobile.addListener(sync);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){stop();return}
  if(!gl)return;
  if(reduced||frozen)draw(performance.now());else start();
});
requestAnimationFrame(()=>requestAnimationFrame(sync));
})();
