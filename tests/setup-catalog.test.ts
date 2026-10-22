import {describe,it,expect} from 'vitest'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scanAgents} from '../src/main/provider-scan'
import {normalizePreferences} from '../src/renderer/lib/preferences'
import {validProject} from '../src/renderer/lib/projects'

describe('setup startup and harness discovery',()=>{
 it('normalizes saved setup artwork controls without losing motion preferences',()=>{
  expect(normalizePreferences({})).toMatchObject({setupAnimation:true,setupSpeed:1,setupDetail:36})
  expect(normalizePreferences({setupAnimation:false,setupSpeed:99,setupDetail:0,reducedMotion:true})).toMatchObject({setupAnimation:false,setupSpeed:2,setupDetail:20,reducedMotion:true})
 })
 it('shows setup for legacy profiles and respects an explicit new startup choice',()=>{
  expect(normalizePreferences({startup:'project'}).startup).toBe('setup')
  expect(normalizePreferences({startup:'project',startupVersion:1}).startup).toBe('project')
 })
 it('discovers the requested command line agents on PATH',()=>{
  const home=mkdtempSync(join(tmpdir(),'swarm-catalog-'))
  try {
   for(const command of ['hermes','freebuff','cline']) writeFileSync(join(home,command),'#!/bin/sh\n',{mode:0o755})
   expect(scanAgents({PATH:home},'darwin').map(agent=>agent.command)).toEqual(expect.arrayContaining(['hermes','freebuff','cline']))
  } finally {rmSync(home,{recursive:true,force:true})}
 })
 it('validates pane arrangements while accepting existing projects',()=>{
  const base={name:'demo',path:'/tmp/demo',agents:[{preset:'zsh',custom:'',task:''}],updatedAt:1}
  expect(validProject(base)).toBe(true)
  expect(validProject({...base,arrangement:'rows'})).toBe(true)
  expect(validProject({...base,arrangement:'bogus'})).toBe(false)
 })
})
