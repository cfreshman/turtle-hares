uniform float uColorMode;
uniform vec3  uColors[16];
uniform float uColorCount;
uniform float uHueSpeed;
uniform float uTime;
uniform float uEnergy;
uniform float uOpacity;
uniform float uColorVariance;
uniform float uSoftness;

varying vec3  vNormal;
varying float vNoise;

vec3 hueShift(vec3 c, float s) {
  vec3 k = vec3(0.57735);
  return c * cos(s * 6.2832) + cross(k, c) * sin(s * 6.2832) + k * dot(k, c) * (1.0 - cos(s * 6.2832));
}

vec3 sampleColors(float t) {
  float s  = clamp(t, 0.0, 1.0) * (uColorCount - 1.0);
  int   lo = int(s);
  int   hi = min(lo + 1, int(uColorCount) - 1);
  return mix(uColors[lo], uColors[hi], fract(s));
}

void main() {
  vec2  uv = gl_PointCoord - 0.5;
  float d  = length(uv);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, uSoftness, d);

  vec3 col;
  if (uColorMode < 0.5) {
    col = uColors[0];
  } else if (uColorMode < 1.5) {
    col = sampleColors(vNormal.y * 0.5 + 0.5);
  } else if (uColorMode < 2.5) {
    col = sampleColors(uEnergy);
  } else {
    col = hueShift(uColors[0], uTime * uHueSpeed);
  }

  col = clamp(col + col * vNoise * uColorVariance, 0.0, 2.0);
  gl_FragColor = vec4(col, a * uOpacity);
}
