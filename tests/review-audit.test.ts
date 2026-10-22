import { afterEach, describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { ChangeReview } from '../src/main/change-review'
import type { SwarmRun } from '../src/shared/bridge'

const execute = promisify(execFile), directories: string[] = []
afterEach(async () => { await Promise.all(directories.splice(0).map(directory => rm(directory,{recursive:true,force:true}))) })
const run = (): SwarmRun => ({id:'audit-run',cwd:'',prompt:'Fix selected file',status:'completed',startedAt:1,summary:'',targets:[],tasks:[{id:'fix',title:'Fix',targetId:'a',role:'builder',prompt:'Fix file',dependsOn:[],resources:['owned.txt'],status:'completed',output:'',attempts:1,result:{outcome:'completed',files:['owned.txt'],evidence:['Checked'],tests:[],limitations:[],remainingWork:[]}}]})
async function fixture() {
  const directory = await mkdtemp(join(tmpdir(),'swarm-review-audit-')); directories.push(directory)
  const project = join(directory,'project'); await mkdir(project)
  await execute('git',['-C',project,'init'])
  await writeFile(join(project,'owned.txt'),'original\n')
  return {directory,project}
}

describe('independent review mutation guards',() => {
  it('stages only the selected literal filename when it contains a Git wildcard',async () => {
    const {directory,project} = await fixture(), reportRun = run()
    const literal = '*.txt', other = 'other.txt'
    await writeFile(join(project,literal),'before literal\n'); await writeFile(join(project,other),'before other\n')
    const review = new ChangeReview(join(directory,'reviews'))
    await review.begin(project,reportRun.id)
    await writeFile(join(project,literal),'after literal\n'); await writeFile(join(project,other),'after other\n')
    const report = await review.capture(project,reportRun)
    await review.apply({runId:reportRun.id,cwd:project,revision:report.revision,paths:[literal],action:'accept'},reportRun)
    const staged = (await execute('git',['-C',project,'diff','--cached','--name-only','-z'])).stdout.split('\0').filter(Boolean)
    expect(staged).toEqual([literal])
  })
  it('rejects a file changed after the apply operation captured its reviewed revision',async () => {
    const {directory,project} = await fixture(), reportRun = run()
    let editDuringApply = false
    class ConcurrentEditReview extends ChangeReview {
      override async capture(cwd: string, report: SwarmRun) {
        const result = await super.capture(cwd,report)
        if (editDuringApply) { editDuringApply = false; await writeFile(join(project,'owned.txt'),'later user edit never reviewed\n') }
        return result
      }
    }
    const review = new ConcurrentEditReview(join(directory,'reviews'))
    await review.begin(project,reportRun.id); await writeFile(join(project,'owned.txt'),'reviewed agent change\n')
    const report = await review.capture(project,reportRun)
    editDuringApply = true
    await expect(review.apply({runId:reportRun.id,cwd:project,revision:report.revision,paths:['owned.txt'],action:'accept'},reportRun)).rejects.toThrow(/changed/i)
    expect((await execute('git',['-C',project,'diff','--cached','--name-only'])).stdout).toBe('')
    expect(await readFile(join(project,'owned.txt'),'utf8')).toBe('later user edit never reviewed\n')
  })
})
