/** The supplied Tree Massivo character recipe. Disabled editor effects stay
 * recorded here; this backdrop renders its active character-mode pipeline. */
export const asciiRecipe = {
  renderMode: 'characters', bgMode: 'solid', bgBlur: 12, bgOpacity: 100,
  cellSize: 13, coverage: 81, invert: false, styleBlend: 'screen',
  charSet: 'standard', customChars: '', brightness: 95, contrast: 52,
  edgeEmphasis: 51, density: 0,
  toneCurve: [{x:0,y:0},{x:1,y:1},{x:0.6126373683955698,y:0.6999226163100309}],
  tint: '#0059ff', tintOpacity: 68, overlayBlend: 'color',
  saturation: 145, grayscale: 2, blurType: 'off', blurAmount: 35,
  blurAngle: 0, directionalBothSides: false, tiltFocus: 35, tiltPosition: 50,
  tiltFeather: 15, lensFocus: 40, blurCenterX: 50, blurCenterY: 50,
  progressivePosition: 55, progressiveReverse: false,
  pfx: {
    vignette: {enabled:true,intensity:35}, scanLines: {enabled:true,intensity:28},
    chromatic: {enabled:true,intensity:40}, bloom: {enabled:true,intensity:60},
    filmGrain: {enabled:false,intensity:40}, glitch: {enabled:false,intensity:20},
    pixelate: {enabled:false,intensity:15}, halftone: {enabled:false,intensity:20},
    filmDust: {enabled:false,intensity:20},
  },
  animated: true, animStyle: 'wave',
  animSpeed: {enabled:true,intensity:125}, animIntensity: {enabled:true,intensity:70},
  lights: {enabled:true,points:[
    {x:0.271532824439724,y:0.4073253807054874,radius:25,intensity:74},
    {x:0.6963503204122947,y:0.3119250399899848,radius:21,intensity:80},
    {x:0.4481752493085652,y:0.7684838134141756,radius:13,intensity:80},
  ]},
  mask: {enabled:true,tool:'freehand',brushSize:30,showOverlay:false,invert:false,
    dataUrl:'https://assets.21st.dev/ascii-recipes/masks/user_3HndcNed68bInJp2c1LKM23BqGO/4f54f74a-a2a2-4b8e-a2e7-0616fc2a2c1e.png',shapes:[]},
} as const
