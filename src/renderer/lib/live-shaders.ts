export const shaderStyles = [
  { value: 'spectral', label: 'Spectral drape' },
  { value: 'grain', label: 'Slow grain field' },
  { value: 'contour', label: 'Contour lines' },
  { value: 'ghost', label: 'Ghost Veil' },
  { value: 'stars', label: 'Starscape' },
  { value: 'aurora', label: 'Polar Aurora' },
  { value: 'custom', label: 'Custom GLSL' }
] as const

export type ShaderStyle = typeof shaderStyles[number]['value']

export const isReactiveShader = (style: ShaderStyle): boolean => style === 'ghost' || style === 'stars' || style === 'aurora' || style === 'custom'

export const shaderSourceLimit = 8192

export const defaultShaderSource = `vec3 shade(vec2 uv, float time, vec2 pointer, float audio, vec3 tint) {
  float fold = uv.y - 0.5 - sin(uv.x * 8.0 - time * 2.0) * 0.17;
  float ribbon = exp(-abs(fold) * 16.0);
  float glow = exp(-length(uv - pointer) * 9.0);
  return tint * (ribbon * (0.45 + audio) + glow * 0.24);
}`
