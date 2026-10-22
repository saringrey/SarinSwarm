import {describe,it,expect} from 'vitest'
import {normalizePreferences} from '../src/renderer/lib/preferences'

describe('forest palette migration',()=>{
  it('moves only the prior default colors into the darker forest palette',()=>{
    const prefs=normalizePreferences({metricsVersion:1,backgroundColor:'#0b1718',surfaceColor:'#132b28',accentColor:'#c8eacb',shaderColor:'#9ddcf1'})
    expect(prefs).toMatchObject({backgroundColor:'#050907',surfaceColor:'#0c1410',accentColor:'#4f9567',shaderColor:'#77b68f',paletteVersion:1})
  })
  it('preserves custom colors and explicit choices after the palette migration',()=>{
    expect(normalizePreferences({backgroundColor:'#101020',surfaceColor:'#202030',accentColor:'#ffaabb'})).toMatchObject({backgroundColor:'#101020',surfaceColor:'#202030',accentColor:'#ffaabb'})
    expect(normalizePreferences({paletteVersion:1,accentColor:'#c8eacb'}).accentColor).toBe('#c8eacb')
  })
})
