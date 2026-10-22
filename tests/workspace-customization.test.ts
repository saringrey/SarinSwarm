import {test,expect} from 'vitest'
import {normalizePane,paneDefaults} from '../src/renderer/lib/pane-appearance'
import {spotify,spotifyState} from '../src/main/spotify'

test('pane settings bound stored values and preserve valid customization',()=>{
  expect(normalizePane(null)).toEqual(paneDefaults)
  expect(normalizePane({title:'A\u0000gent',fontSize:500,accent:'red',fontFamily:'bogus',padding:'bogus',collapsed:'yes'})).toEqual({...paneDefaults,title:'Agent',fontSize:24})
  expect(normalizePane({fontSize:NaN,lineHeight:Infinity,scrollback:NaN})).toEqual(paneDefaults)
  expect(normalizePane({title:'Build',accent:'info',fontSize:16,fontFamily:'menlo',padding:'tight',collapsed:true})).toEqual({...paneDefaults,title:'Build',accent:'info',fontSize:16,fontFamily:'menlo',padding:'tight',collapsed:true})
})

test('custom pane colors and terminal controls normalize safely and independently',()=>{
  expect(normalizePane({title:'Build agent',accent:'custom',accentColor:'#56aaff',backgroundColor:'#0b0c0f',backgroundOpacity:72,glow:32,glowColor:'#84ddff',fontSize:17,fontFamily:'menlo',lineHeight:1.6,cursorStyle:'block',cursorBlink:false,scrollback:12000,padding:'roomy',collapsed:false})).toEqual({...paneDefaults,title:'Build agent',accent:'custom',accentColor:'#56aaff',backgroundColor:'#0b0c0f',backgroundOpacity:72,glow:32,glowColor:'#84ddff',fontSize:17,fontFamily:'menlo',lineHeight:1.6,cursorStyle:'block',cursorBlink:false,scrollback:12000,padding:'roomy'})
  expect(normalizePane({accent:'custom',accentColor:'red',backgroundColor:'rgba(0,0,0,.5)',backgroundOpacity:999,glow:999,glowColor:'rgb(0,0,0)',lineHeight:2.7,scrollback:2,cursorStyle:'invalid',cursorBlink:'yes'})).toEqual({...paneDefaults,accent:'custom',backgroundOpacity:100,glow:48,lineHeight:2,scrollback:100})
  expect(normalizePane({accent:'custom',accentColor:'#123abc',glow:-1,lineHeight:0.2,scrollback:500000})).toEqual({...paneDefaults,accent:'custom',accentColor:'#123abc',glow:0,lineHeight:1,scrollback:50000})
})

test('Spotify metadata is bounded and arbitrary commands are rejected',async()=>{
  expect(spotifyState({state:'playing',title:'Song',duration:200,position:30})).toEqual({state:'playing',title:'Song',artist:'',album:'',duration:200,position:30})
  expect(spotifyState({state:'bogus',title:'a'.repeat(2000),duration:Infinity,position:-5})).toEqual({state:'offline',title:'a'.repeat(1000),artist:'',album:'',duration:0,position:0})
  expect(()=>spotifyState(null)).toThrow('invalid response')
  for(const action of ['__proto__','constructor','status; quit',{},null]) await expect(spotify(action)).rejects.toThrow('Invalid Spotify action')
})
