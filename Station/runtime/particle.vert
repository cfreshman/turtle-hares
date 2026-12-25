// ─── Simplex 3D Noise (Ashima Arts) ──────────────────────────────────────────
vec3 _m3(vec3 x){return x-floor(x*(1./289.))*289.;}
vec4 _m4(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 _pp(vec4 x){return _m4(((x*34.)+1.)*x);}
vec4 _ti(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1./6.,1./3.);const vec4 D=vec4(0.,.5,1.,2.);
  vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.-g;
  vec3 i1=min(g,l.zxy);vec3 i2=max(g,l.zxy);
  vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;
  i=_m3(i);
  vec4 p=_pp(_pp(_pp(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
  float n_=.142857142857;vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.*floor(p*ns.z*ns.z);vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.*x_);
  vec4 xx=x_*ns.x+ns.yyyy;vec4 yy=y_*ns.x+ns.yyyy;vec4 h=1.-abs(xx)-abs(yy);
  vec4 b0=vec4(xx.xy,yy.xy);vec4 b1=vec4(xx.zw,yy.zw);
  vec4 s0=floor(b0)*2.+1.;vec4 s1=floor(b1)*2.+1.;vec4 sh=-step(h,vec4(0.));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1v=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1v.xy,h.z);vec3 p3=vec3(a1v.zw,h.w);
  vec4 norm=_ti(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.);m=m*m;
  return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}

// ─── Uniforms & attributes ────────────────────────────────────────────────────
uniform float uTime;
uniform float uEnergy;
uniform float uBass;
uniform float uNoiseScale;
uniform float uFlowSpeed;
uniform float uDisplacement;
uniform float uBaseRadius;
uniform float uBassScale;
uniform float uPointSize;
uniform float uSparkle;
uniform float uFeather;

attribute vec2 aGrid;

varying vec3  vNormal;
varying float vNoise;

// ─── Noise axes (swizzled for smooth 3D flow) ─────────────────────────────────
float nX(float px, float py, float t, float fS) {
  return snoise(vec3(px * fS, (py + uFlowSpeed * t) * fS, 0.015 * t));
}
float nY(float px, float py, float t, float fS) {
  return snoise(vec3((py + uFlowSpeed * t) * fS, 0.015 * t, px * fS));
}
float nZ(float px, float py, float t, float fS) {
  return snoise(vec3(0.015 * t, px * fS, (py + uFlowSpeed * t) * fS));
}

void main() {
  float px = aGrid.x, py = aGrid.y;
  vec3  p  = vec3(px, py, 0.0);
  float fS = uNoiseScale;

  // Bass gates displacement: 25% floor keeps the sphere alive, full amplitude only on bass hits
  float dispScale = 0.25 + 0.75 * uBass;
  p.x += dispScale * uEnergy * uDisplacement * 0.579 * nX(px, py, uTime, fS);
  p.y += dispScale * uEnergy * uDisplacement * 0.500 * nY(px, py, uTime, fS);
  p.z += dispScale * uEnergy * uDisplacement * 0.605 * nZ(px, py, uTime, fS);

  // Sphere projection
  float radius = uBaseRadius + uBass * uBassScale;
  float dist   = length(p);
  if (dist > 0.001 && dist < radius) {
    vec3  sp   = normalize(p) * radius;
    float diff = length(sp - p);
    diff *= clamp(smoothstep(0.0, uFeather * radius, diff), 0.0, 1.0);
    p   += diff * normalize(p);
  }

  vNormal = normalize(p);
  vNoise  = nX(px, py, uTime, fS);

  gl_Position  = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  float spark  = snoise(vec3(aGrid * 30.0, uTime * 2.0)) * 0.5 + 0.5;
  gl_PointSize = uPointSize + spark * uEnergy * uSparkle;
}
