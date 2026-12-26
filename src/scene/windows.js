// Everything seen through a window. One shader per theme: `view` paints the country outside, `glass` what clings to the pane.
import * as THREE from 'three';

const COMMON = `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<3;i++){ s+=a*vn(p); p*=2.07; a*=.5; } return s; }
uniform float uTime,uDawn,uTravel,uSweep,uSweepA,uOut; varying vec2 vUv; varying vec3 vW;
// things blown past the train
float streak(vec2 p, float sc, float speed, float len){
  p*=sc; p.x+=uTravel*speed*sc; p.y+=p.x*.12+uTime*.25*sc;
  vec2 id=floor(vec2(p.x/len,p.y)); vec2 f=fract(vec2(p.x/len,p.y))-.5;
  float r=h21(id);
  f.y+=(h21(id+3.)-.5)*.6;
  return step(.72,r)*smoothstep(.13,.0,abs(f.y))*smoothstep(.5,.05,abs(f.x));
}
// the trackside light sliding by
float passing(float along, float wide){ return uSweepA*exp(-abs(along-uSweep)*wide); }
// beads of water on the pane, each holding a small bright picture of outside
vec3 beads(vec3 c, vec2 p, float sc, float some, vec3 light){
  vec2 q=p*sc, id=floor(q); float r=h21(id), r2=h21(id+7.3);
  vec2 o=fract(q)-.5-(vec2(r2,fract(r2*9.7))-.5)*.5;
  float rad=.1+.17*fract(r*13.1), d=length(o*vec2(1.,.82));
  float m=smoothstep(rad,rad*.72,d)*step(1.-some,r);
  c=mix(c, c*.55+light*(.35-.55*o.y/rad), m*.75);
  return c+light*1.4*m*smoothstep(rad*.34,0.,length(o-vec2(-.3,.38)*rad));
}
`;

// Heights: the sill is at 1.0 m, the top of the pane at 1.95 m. `p.x` runs along the train.
const WINTER = `
uniform sampler2D uFrost;
// blizzard by night, a snowy platform at first light
vec3 view(vec2 p, float side, float speed){
  float along=p.x, h=p.y;
  vec3 night=mix(vec3(.010,.016,.028), vec3(.035,.055,.085), smoothstep(1.0,2.0,h));
  night+=vec3(.012,.018,.026)*fbm(vec2((along+uTravel*1.4)*1.3, h*2.));
  // moon, far hills, near pines: each slides past at its own pace
  float moon=length(vec2((fract(along*.11+side*.2)-.5)*9., h-1.82));
  night+=vec3(.55,.66,.8)*(smoothstep(.09,.07,moon)*.7+exp(-moon*4.)*.3)*step(0.,side);
  float far=1.36+fbm(vec2(along*.7+uTravel*.12,side*3.))*.34;
  night=mix(night, vec3(.020,.032,.052)+vec3(.05,.07,.10)*smoothstep(far-.07,far,h), step(h,far));
  float tx=along*2.3+uTravel*.9; float ti=floor(tx);
  float tall=1.14+h21(vec2(ti,side))*.3*step(.35,h21(vec2(ti,5.)));
  float tree=smoothstep(.0,.03,(tall-h)*.55-abs(fract(tx)-.5)*(.55+.2*fract(h*17.)));
  night=mix(night, vec3(.005,.009,.015), tree*step(1.,h));
  float drift=1.14+fbm(vec2(along*1.6+uTravel*2.2,1.))*.1;
  night=mix(night, vec3(.075,.105,.15)*(.8+.3*vn(p*6.+vec2(uTravel*8.,0.))), step(h,drift));
  float s=streak(p,13.,1.0,1.+speed*5.)*.55+streak(p+7.,23.,.7,1.+speed*4.)*.3+streak(p+3.,7.,1.6,1.+speed*6.)*.35;
  night+=vec3(.5,.62,.72)*s*(.55+uSweepA*exp(-abs(along-uSweep)*.9)*2.2);
  night+=vec3(.95,.62,.3)*uSweepA*exp(-abs(along-uSweep)*2.6)*.55;
  // first light: snow country and the long viaduct
  vec3 day=mix(vec3(.82,.48,.34), vec3(.22,.30,.52), smoothstep(1.25,2.0,h));
  float peaks=1.52+fbm(vec2(along*.8,2.))*.34;
  day=mix(day, mix(vec3(.45,.45,.62),vec3(.78,.62,.66),smoothstep(peaks-.12,peaks,h)), step(h,peaks));
  float deck=1.55+along*.008;
  float arch=abs(fract(along*3.4)-.5)/3.4;
  float hole=step(length(vec2(arch, max(h-(deck-.19),0.))),.108)*step(h,deck-.05);
  float bridge=step(h,deck)*(1.-hole)*step(1.12,h);
  day=mix(day, vec3(.045,.026,.040)+vec3(.05,.028,.018)*vn(p*40.), bridge);
  day=mix(day, vec3(.012,.008,.012), bridge*step(abs(h-(deck-.052)),.007));
  day=mix(day, vec3(.86,.80,.90), step(h,deck+.014)*step(deck,h));
  day=mix(day, vec3(.04,.025,.035), step(abs(fract(along*7.)-.5),.04)*step(deck,h)*step(h,deck+.05));
  float valley=1.14+fbm(vec2(along*1.3,7.))*.08;
  day=mix(day, vec3(.52,.57,.74)*(.85+.15*vn(p*9.)), step(h,valley));
  vec2 fl=p*16.+vec2(sin(uTime*.6+p.y*3.)*.6, uTime*2.2);
  day+=vec3(.6)*step(.9,h21(floor(fl)))*smoothstep(.3,.05,length(fract(fl)-.5));
  return mix(night,day,uDawn);
}
// frost: ferns from the corners, a different crop on every pane
vec3 glass(vec3 col, vec2 p, float side){
  float pane=floor((p.x+.65)/1.3);
  vec2 fu=vUv; if(h21(vec2(pane,side))>.5) fu.x=1.-fu.x;
  float f=texture2D(uFrost,fu).r;
  vec3 ice=mix(vec3(.16,.24,.32), vec3(.86,.8,.85), uDawn)*(.65+.55*vn(p*90.));
  ice+=vec3(.5,.34,.16)*passing(p.x,1.5);
  col=mix(col, ice, smoothstep(.03,.9,f)*.93);
  return col+vec3(.6,.75,.9)*step(.985,h21(floor(p*160.)))*f*.5;
}`;

const DESERT = `
// a low sun behind mesas; full daylight when the journey ends
vec3 view(vec2 p, float side, float speed){
  float along=p.x, h=p.y, up=smoothstep(1.12,1.95,h);
  vec3 dusk=mix(vec3(.66,.17,.04), vec3(.050,.026,.085), up);
  dusk=mix(dusk, vec3(.34,.055,.075), .55*smoothstep(.15,.5,up)*smoothstep(1.,.5,up));
  vec3 c=mix(dusk, mix(vec3(.95,.66,.40),vec3(.16,.34,.62),up), uDawn);
  float cloud=smoothstep(.46,.72,fbm(vec2(along*.7+uTravel*.05,h*8.)));
  c+=mix(vec3(.42,.085,.05),vec3(.5,.42,.36),uDawn)*cloud*smoothstep(.1,.45,up)*smoothstep(1.1,.5,up);
  float sun=length(vec2((fract(along*.11+side*.2)-.5)*9., h-1.44));
  c+=vec3(1.7,.62,.14)*(smoothstep(.19,.175,sun)+exp(-sun*2.6)*.26);
  float mesa=1.16+.36*smoothstep(.47,.56,vn(vec2(along*.55+uTravel*.11,side*3.+4.)))+.018*vn(vec2(along*6.+uTravel*1.2,1.));
  float band=step(.5,fract(h*13.+vn(vec2(along*3.+uTravel*.6,2.))*.7));
  c=mix(c, mix(vec3(.105,.022,.020),vec3(.62,.25,.13),uDawn)*(.72+.36*band)+vec3(.12,.03,.01)*smoothstep(mesa-.03,mesa,h), step(h,mesa));
  // saguaros
  float tx=along*1.1+uTravel*.9, id=floor(tx), r=h21(vec2(id,side+9.));
  float x=(fract(tx)-.5)/1.1+(r-.5)*.3, tall=1.24+r*.24, arm=1.16+.1*fract(r*7.), s2=r>.7?1.:-1.;
  float body=smoothstep(.026,.021,length(vec2(x,max(h-tall,0.))));
  body=max(body, smoothstep(.017,.013,length(vec2(x*s2-.064, max(h-arm-.10,0.)+max(arm-h,0.)))));
  body=max(body, step(abs(h-arm),.014)*step(0.,x*s2)*step(x*s2,.066));
  c=mix(c, mix(vec3(.010,.006,.010),vec3(.09,.13,.06),uDawn), body*step(.40,r));
  float dune=1.10+fbm(vec2(along*1.1+uTravel*1.5,3.))*.13;
  c=mix(c, mix(vec3(.19,.055,.024),vec3(.80,.50,.28),uDawn)*(.78+.34*vn(vec2(along*5.+uTravel*7.,h*30.))), step(h,dune));
  float s=streak(p,11.,1.3,5.)*.5+streak(p+5.,21.,.8,4.)*.4;
  return c+vec3(.62,.30,.13)*s*speed*(.5+passing(along,.9)*2.)+vec3(.95,.55,.22)*passing(along,2.6)*.5;
}
// dust packed into the corners of the pane
vec3 glass(vec3 c, vec2 p, float side){
  vec2 e=min(vUv,1.-vUv);
  float f=smoothstep(.20,0.,e.y*(vUv.y<.5?.8:1.7)+vn(p*7.)*.09)+smoothstep(.12,0.,e.x+vn(p*8.)*.07)*.6;
  return mix(c, mix(vec3(.115,.045,.020),vec3(.55,.38,.24),uDawn)*(.7+.5*vn(p*80.)), min(f,1.)*.72);
}`;

const NEON = `
vec3 tube(float k){ return k<.34?vec3(1.,.08,.48):k<.67?vec3(.05,.72,.95):k<.86?vec3(.55,.18,1.):vec3(1.,.55,.10); }
// towers, signs and rain
vec3 view(vec2 p, float side, float speed){
  float along=p.x, h=p.y, up=smoothstep(1.05,1.95,h);
  vec3 c=mix(mix(vec3(.17,.028,.15),vec3(.012,.011,.042),up), mix(vec3(.90,.46,.48),vec3(.26,.30,.60),up), uDawn);
  c+=vec3(.05,.02,.08)*fbm(vec2(along*.8+uTravel*.1,h*4.));
  for(int i=0;i<2;i++){ // two ranks of towers
    float n=float(i), k=mix(2.3,1.5,n), a=along*k+uTravel*mix(.16,.42,n)+n*3.7, b=floor(a), r=h21(vec2(b,side+n*5.));
    float x=fract(a), top=mix(1.44,1.22,n)+mix(.42,.36,n)*r;
    vec2 g=vec2(x*mix(9.,11.,n),h*mix(40.,30.,n)), ci=floor(g);
    float on=step(.62,h21(ci+b*17.+n))*step(.28,fract(g.x))*step(.34,fract(g.y))*step(.08,x)*step(x,.92);
    float q=h21(ci+b*3.+2.);
    vec3 lit=q<.45?vec3(.10,.42,.55):q<.7?vec3(.55,.10,.42):vec3(.62,.40,.16);
    vec3 wall=mix(mix(vec3(.030,.018,.062),vec3(.012,.010,.030),n), mix(vec3(.34,.26,.42),vec3(.17,.14,.26),n), uDawn);
    c=mix(c, wall+lit*on*mix(.34,.62,n)*(1.-uDawn*.55), step(h,top)*step(.04,x));
    c+=vec3(1.,.08,.10)*step(.6,r)*exp(-length(vec2((x-.5)/k,h-top-.02))*110.)*(.5+.5*sin(uTime*2.+b)); // aircraft lights
  }
  // the near street: black roofs with signs on them
  float a=along*.8+uTravel*.95, b=floor(a), r=h21(vec2(b,side+2.)), x=(fract(a)-.5)/.8;
  float top=1.07+.20*r;
  c=mix(c, mix(vec3(.004,.004,.010),vec3(.07,.055,.10),uDawn), step(h,top)*step(abs(x),.52));
  float k=fract(r*9.1), live=step(.25,fract(r*23.)); vec2 half_=vec2(.05+.09*k,.05+.10*fract(r*31.));
  vec2 o=vec2(x-(k-.5)*.4, h-top-half_.y-.045), e=abs(o)-half_;
  float d=length(max(e,0.))+min(max(e.x,e.y),0.);
  float flick=.82+.18*step(.12,fract(sin(floor(uTime*9.)+b*7.)*91.7));
  vec3 t=tube(fract(r*57.));
  c=mix(c, vec3(.006,.005,.014), step(d,.0)*live*(1.-uDawn));
  float bars=step(.45,fract(o.y*34.+.2))*step(.3,h21(vec2(floor(o.x*46.),floor(o.y*34.+.2)+b)))*step(d,-.016);
  c+=(t*(smoothstep(.010,.003,abs(d))*2.1+exp(-max(d,0.)*17.)*.20)+tube(fract(r*83.))*bars*1.1)*live*flick*(1.-uDawn*.6);
  c+=step(abs(o.x),.004)*step(top,h)*step(h,top+.05)*vec3(.02);
  // wet road, holding the colours
  float wet=smoothstep(1.075,1.0,h);
  c=mix(c, t*(.10+.30*vn(vec2(along*22.+uTravel*20.,h*9.)))*exp(-abs(x)*3.)*live+vec3(.012,.010,.028), wet*.9);
  // rain, leaning back with the speed
  float s=0.;
  for(int i=0;i<2;i++){
    float n=float(i), sc=mix(46.,27.,n); vec2 q=vec2(p.x*sc-p.y*sc*.42*speed, p.y*mix(3.4,2.3,n)+uTime*mix(4.6,5.8,n));
    float id=floor(q.x); q.y+=h21(vec2(id,n))*9.; float f=fract(q.y);
    s+=step(.5,h21(vec2(id,floor(q.y)+n*3.)))*smoothstep(.34,.0,abs(fract(q.x)-.5))*smoothstep(0.,.1,f)*smoothstep(.42,.1,f)*mix(.5,1.,n);
  }
  return c+vec3(.30,.30,.52)*s*(.32+passing(along,.9)*1.6)+vec3(1.,.25,.65)*passing(along,2.4)*.55;
}
vec3 glass(vec3 c, vec2 p, float side){
  vec3 l=mix(vec3(.13,.07,.20),vec3(.8,.6,.8),uDawn);
  c=beads(c,p,34.,.42,l); c=beads(c,p+3.1,17.,.20,l);
  // one drop in a few runs down the pane
  float id=floor(p.x*15.), r=h21(vec2(id,4.)), y=fract(p.y*.8+uTime*(.05+.10*r)+r*7.), x=(fract(p.x*15.)-.5)+sin(p.y*30.+r*9.)*.12;
  return c+l*.9*step(.62,r)*smoothstep(.13,.02,abs(x))*smoothstep(0.,.02,y)*smoothstep(.30,.02,y);
}`;

const MARSH = `
// drowned trees under a green moon
vec3 view(vec2 p, float side, float speed){
  float along=p.x, h=p.y, up=smoothstep(1.05,1.95,h);
  vec3 c=mix(mix(vec3(.050,.105,.060),vec3(.007,.020,.017),up), mix(vec3(.72,.74,.50),vec3(.34,.48,.44),up), uDawn);
  c+=vec3(.02,.045,.026)*fbm(vec2(along*.9+uTravel*.07,h*4.+uTime*.02));
  float moon=length(vec2((fract(along*.11+side*.2)-.5)*9., h-1.72));
  c+=mix(vec3(.52,.80,.46),vec3(.8,.8,.6),uDawn)*(smoothstep(.15,.14,moon)*(.62+.25*vn(p*14.))+exp(-moon*2.8)*.20);
  float far=1.24+fbm(vec2(along*2.2+uTravel*.22,side*3.))*.26;
  c=mix(c, mix(vec3(.018,.042,.028),vec3(.40,.47,.36),uDawn), step(h,far));
  for(int i=0;i<2;i++){ // bare trees
    float n=float(i), k=mix(1.7,1.0,n), a=along*k+uTravel*mix(.5,1.,n)+n*2.3, id=floor(a), r=h21(vec2(id,side+n*4.));
    float lean=(h-1.1)*(r-.5)*.5, x=(fract(a)-.5)/k+(r-.5)*.25-lean, tall=1.50+.42*r;
    float w=mix(.016,.026,n)*smoothstep(tall+.02,1.0,h)+.002, m=step(abs(x)+sin(h*40.+r*9.)*.002,w)*step(h,tall);
    for(int j=0;j<4;j++){
      float q=float(j), y0=1.24+q*.095+fract(r*(7.+q))*.05, dir=mod(q+floor(r*2.),2.)<.5?1.:-1., len=.20-.032*q;
      float bx=x*dir, by=h-y0-bx*(.55+.5*fract(r*(3.+q)))-sin(bx*38.+q)*.008;
      m=max(m, step(0.,bx)*step(bx,len)*smoothstep(.009,.005,abs(by)+bx*.022));
      float tw=bx-len*.55; // and a twig on each branch
      m=max(m, step(0.,tw)*step(tw,.055)*smoothstep(.006,.003,abs(by-tw*1.1)));
    }
    c=mix(c, mix(mix(vec3(.010,.022,.016),vec3(.003,.006,.005),n),vec3(.13,.14,.11),uDawn), m*step(.22,r));
  }
  // black water with the moon in it
  float shore=1.085+vn(vec2(along*2.+uTravel*2.,6.))*.02;
  float rip=vn(vec2(along*9.+uTravel*9.,h*110.+uTime*.8));
  c=mix(c, mix(vec3(.007,.017,.013),vec3(.34,.42,.36),uDawn)+vec3(.16,.27,.16)*smoothstep(.62,.95,rip)*(.35+exp(-moon*1.2)), step(h,shore));
  // banks of fog, then lights that keep up with the train
  float fog=fbm(vec2(along*1.1+uTravel*.5+uTime*.05,h*5.-uTime*.03));
  c=mix(c, mix(vec3(.062,.110,.075),vec3(.72,.76,.62),uDawn), smoothstep(.28,.75,fog)*smoothstep(1.62,1.04,h)*.72);
  for(int i=0;i<3;i++){
    float n=float(i), a=along*.62+uTravel*.05*(n-1.)+n*.37+sin(uTime*.23+n)*.1, id=floor(a), r=h21(vec2(id,n+side));
    vec2 o=vec2((fract(a)-.5)/.62+sin(uTime*.5+r*20.)*.09, h-1.19-.2*r-sin(uTime*.8+r*30.)*.035);
    float d=length(o);
    c+=vec3(.30,1.,.42)*step(.35,r)*(exp(-d*75.)*1.7+exp(-d*13.)*.17)*(.7+.3*sin(uTime*1.7+r*40.))*(1.-uDawn*.8);
  }
  return c+vec3(.45,.95,.5)*passing(along,2.4)*.4;
}
// mist breathed onto the lower half, and wet
vec3 glass(vec3 c, vec2 p, float side){
  vec3 l=mix(vec3(.035,.070,.045),vec3(.7,.75,.6),uDawn);
  c=mix(c, l*1.1, smoothstep(.45,0.,vUv.y+vn(p*5.)*.22)*.5);
  return beads(c,p,38.,.24,l);
}`;

const DEEP = `
// the sea floor: light from above, weed, and company
vec3 view(vec2 p, float side, float speed){
  float along=p.x, h=p.y, up=smoothstep(1.0,1.95,h);
  vec3 c=mix(mix(vec3(.003,.018,.034),vec3(.014,.125,.170),up), mix(vec3(.05,.34,.40),vec3(.45,.90,.86),up), uDawn);
  float ray=vn(vec2(along*2.6+h*1.3+uTime*.10,uTime*.13))*vn(vec2(along*6.+h*3.-uTime*.16,3.));
  c+=vec3(.10,.42,.46)*smoothstep(.18,.62,ray)*up*(.5+uDawn);
  float far=1.20+fbm(vec2(along*1.1+uTravel*.16,side*3.))*.46;
  c=mix(c, mix(vec3(.005,.040,.058),vec3(.10,.42,.46),uDawn), step(h,far));
  // a shoal, and one or two larger shapes behind it
  for(int i=0;i<2;i++){
    float n=float(i), k=mix(.35,3.2,n), rows=mix(2.2,11.,n), row=floor(h*rows+n*.3), go=mod(row,2.)<.5?1.:-1.;
    float a=along*k+go*uTime*mix(.05,.30,n)+uTravel*mix(.06,.5,n)+h21(vec2(row,n))*7., r=h21(vec2(floor(a),row+side*9.));
    vec2 o=vec2((fract(a)-.5)/k*-go, (fract(h*rows+n*.3)-.5+(r-.5)*.4)/rows)/mix(3.4,1.,n);
    o.y+=sin(o.x*60.-uTime*7.+r*20.)*.0022;
    float bd=1.-smoothstep(.85,1.,length(o*vec2(24.,68.)));
    float tl=step(o.x,-.034)*step(-.058,o.x)*step(abs(o.y),(-.034-o.x)*.75+.002);
    float near=n*step(.50,smoothstep(.2,.8,vn(vec2(along*.7+uTime*.05,side*5.)))+r*.3)+(1.-n)*step(.62,r);
    vec3 skin=mix(vec3(.004,.030,.046), vec3(.16,.42,.46)*(.5+smoothstep(-.004,.010,o.y)), n);
    c=mix(c, mix(skin,skin*2.2+.05,uDawn), max(bd,tl)*near);
  }
  // jellyfish, lit from inside
  float ja=along*.5+uTravel*.10, ji=floor(ja), jr=h21(vec2(ji,side+3.));
  vec2 j=vec2((fract(ja)-.5)/.5+(jr-.5)*.6, h-1.56-.16*sin(uTime*.22+jr*20.)-(jr-.5)*.2);
  float beat=1.+.13*sin(uTime*1.9+jr*9.), bell=length(j*vec2(1./beat,1.15*beat));
  float dome=smoothstep(.078,.070,bell)*step(-.012,j.y);
  float strings=step(j.y,-.006)*smoothstep(-.21,-.04,j.y)*smoothstep(.55,.95,cos((j.x+sin(j.y*26.+uTime*1.6)*.009)*230.))*step(abs(j.x),.052);
  c+=vec3(.95,.34,.72)*step(.45,jr)*(dome*(.12+.55*smoothstep(.045,.076,bell))+strings*.30+exp(-length(j)*13.)*.13);
  // weed, leaning with the current
  for(int i=0;i<2;i++){
    float n=float(i), k=mix(5.,2.6,n), a=along*k+uTravel*mix(.9,1.6,n), id=floor(a), r=h21(vec2(id,side+n*3.));
    float x=(fract(a)-.5)/k+sin(h*8.+uTime*.9+r*20.)*.030*(h-1.)*2., tall=1.16+.52*r;
    float leaf=(.010+.012*abs(sin(h*46.+r*9.)))*mix(.7,1.25,n)*smoothstep(tall,tall-.22,h);
    c=mix(c, mix(mix(vec3(.004,.046,.044),vec3(.002,.018,.020),n),vec3(.05,.26,.20),uDawn), step(abs(x),leaf)*step(.38,r));
  }
  float floor_=1.07+fbm(vec2(along*1.7+uTravel*2.2,1.))*.08;
  c=mix(c, mix(vec3(.018,.072,.082),vec3(.44,.66,.56),uDawn)*(.75+.4*vn(vec2(along*8.+uTravel*10.,h*40.))), step(h,floor_));
  // bubbles
  for(int i=0;i<2;i++){
    float n=float(i), sc=mix(19.,10.,n); vec2 q=vec2(p.x*sc+uTravel*mix(3.,5.,n)+sin(p.y*20.+uTime*2.)*.12, p.y*sc-uTime*mix(2.6,2.,n));
    vec2 id=floor(q), o=fract(q)-.5; float r=h21(id+n*5.), rad=.09+.14*fract(r*17.), d=length(o);
    c+=vec3(.30,.70,.74)*step(.80,r)*(smoothstep(.045,.0,abs(d-rad))*.42+smoothstep(.06,0.,length(o-vec2(-.4,.4)*rad))*.6);
  }
  return c+vec3(.25,.85,.95)*passing(along,2.)*.4;
}
// thick glass, bright at its edge
vec3 glass(vec3 c, vec2 p, float side){
  vec2 e=min(vUv,1.-vUv); float f=min(e.x*.98,e.y);
  c*=.62+.38*smoothstep(0.,.10,f);
  c+=mix(vec3(.03,.16,.19),vec3(.3,.6,.6),uDawn)*smoothstep(.030,.004,f);
  return beads(c,p,30.,.10,vec3(.04,.15,.17));
}`;

const VIEWS = { winter: WINTER, desert: DESERT, neon: NEON, marsh: MARSH, deep: DEEP };

export function windowMaterial(uniforms, view) {
  return new THREE.ShaderMaterial({
    fog: false, uniforms,
    vertexShader: `varying vec2 vUv; varying vec3 vW;
      void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `${COMMON}${VIEWS[view]}
      void main(){
        vec2 p=vec2(vW.z,vW.y); float side=sign(vW.x);
        vec3 col=glass(view(p,side,1.-uDawn),p,side)*(1.-uOut*.5);
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
