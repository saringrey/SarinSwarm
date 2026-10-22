import {describe,it,expect} from 'vitest'
import {parseResourceSample} from '../src/main/resource-sample'
describe('process resource visibility',()=>{
  it('measures only app descendants regardless of row order',()=>{
    const sample=parseResourceSample('30 20 12.5 100\n99 1 90 9999\n20 10 3.5 200\n10 1 1 300',10,123)
    expect(sample).toMatchObject({cpuPercent:17,memoryBytes:600*1024,measuredAt:123})
    expect(sample.scope).toContain('lifetime average')
  })
  it('does not turn unavailable or malformed measurements into zero usage',()=>{
    expect(parseResourceSample('bad\n10 1 NaN 1\n-5 1 10 1',10)).toMatchObject({cpuPercent:null,memoryBytes:null})
  })
})
