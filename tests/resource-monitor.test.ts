import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ResourceMonitor } from '../src/main/resource-monitor'

describe('ResourceMonitor', () => {
  let monitor: ResourceMonitor
  const mockPtyManager = {
    sessions: new Map<string, any>(),
    getProcesses: () => ({})
  }

  beforeEach(() => {
    monitor = new ResourceMonitor(mockPtyManager)
  })

  afterEach(() => {
    monitor.stop()
  })

  it('should start and stop polling', () => {
    const startSpy = vi.spyOn(monitor as any, 'poll')
    monitor.start(100)
    expect(startSpy).toHaveBeenCalled()
    monitor.stop()
  })

  it('should start polling with default interval', () => {
    const startSpy = vi.spyOn(monitor as any, 'poll')
    monitor.start()
    expect(startSpy).toHaveBeenCalled()
    monitor.stop()
  })

  it('should not start polling twice', () => {
    const startSpy = vi.spyOn(monitor as any, 'poll')
    monitor.start(100)
    monitor.start(200)
    // Should only have one interval set
    expect(startSpy).toHaveBeenCalledTimes(1)
    monitor.stop()
  })

  it('should collect metrics from mock processes', () => {
    // Add a mock process to the PTY manager
    const mockProcess = {
      pid: 12345,
      _startTime: Date.now() - 10000
    }
    mockPtyManager.sessions.set('panel-1', { process: mockProcess })
    
    // Start the monitor to trigger polling
    monitor.start()
    
    // Wait a bit for polling
    return new Promise(resolve => {
      setTimeout(() => {
        const metrics = monitor.getMetrics('panel-1')
        expect(metrics).toBeDefined()
        if (metrics) {
          expect(metrics).toHaveProperty('cpu')
          expect(metrics).toHaveProperty('memory')
          expect(metrics).toHaveProperty('uptime')
        }
        monitor.stop()
        resolve(null)
      }, 150)
    })
  })

  it('should return undefined for unknown panel', () => {
    const metrics = monitor.getMetrics('unknown-panel')
    expect(metrics).toBeUndefined()
  })

  it('should allow subscription to updates', () => {
    const callback = vi.fn()
    const unsubscribe = monitor.subscribe(callback)
    
    // Trigger an update
    const mockProcess = { pid: 12345, _startTime: Date.now() }
    mockPtyManager.sessions.set('panel-1', { process: mockProcess })
    monitor.start()
    
    return new Promise(resolve => {
      setTimeout(() => {
        expect(callback).toHaveBeenCalled()
        unsubscribe()
        monitor.stop()
        resolve(null)
      }, 150)
    })
  })

  it('should allow unsubscription', () => {
    const callback = vi.fn()
    const unsubscribe = monitor.subscribe(callback)
    unsubscribe()
    
    // Trigger an update
    const mockProcess = { pid: 12345, _startTime: Date.now() }
    mockPtyManager.sessions.set('panel-1', { process: mockProcess })
    monitor.start()
    
    return new Promise(resolve => {
      setTimeout(() => {
        // Callback should not have been called
        expect(callback).not.toHaveBeenCalled()
        monitor.stop()
        resolve(null)
      }, 150)
    })
  })

  it('should get all metrics', () => {
    const mockProcess1 = { pid: 12345, _startTime: Date.now() }
    const mockProcess2 = { pid: 12346, _startTime: Date.now() }
    mockPtyManager.sessions.set('panel-1', { process: mockProcess1 })
    mockPtyManager.sessions.set('panel-2', { process: mockProcess2 })
    
    monitor.start()
    
    return new Promise(resolve => {
      setTimeout(() => {
        const allMetrics = monitor.getAllMetrics()
        expect(allMetrics).toHaveProperty('panel-1')
        expect(allMetrics).toHaveProperty('panel-2')
        monitor.stop()
        resolve(null)
      }, 150)
    })
  })

  it('should extract agent index from panel ID', () => {
    const monitorAny = monitor as any
    expect(monitorAny.extractAgentIndex('panel-1')).toBe(1)
    expect(monitorAny.extractAgentIndex('panel-10')).toBe(10)
    expect(monitorAny.extractAgentIndex('panel-0')).toBe(0)
    expect(monitorAny.extractAgentIndex('panel')).toBe(0)
    expect(monitorAny.extractAgentIndex('other-5')).toBe(5)
  })
})
