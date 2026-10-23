import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SwarmRun } from '../src/shared/bridge'

test('executed workflow evidence remains inspectable across missions and app restarts', async () => {
  test.setTimeout(90000)
  const home = await mkdtemp(join(tmpdir(),'swarm-history-'))
  const bin = join(home,'bin'), project = join(home,'project')
  await mkdir(bin);await mkdir(project)
  const executable = join(bin,'codex')
  await writeFile(executable,`#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const prompt = process.argv.at(-1) || '';
const marker = prompt.includes('FIRST-MISSION') ? 'FIRST-MISSION' : 'SECOND-MISSION';
const file = marker === 'FIRST-MISSION' ? 'first-artifact.txt' : 'second-artifact.txt';
const result = {outcome:'completed',files:[file],evidence:[],tests:[],limitations:[],remainingWork:[]};
if (prompt.includes('Act as the controller')) {
  console.log(JSON.stringify({tasks:[
    {id:'build',title:'Fixture build artifact',role:'builder',targetId:'fixture-agent',prompt:marker+' write an artifact',resources:[file],dependsOn:[]},
    {id:'review',title:'Fixture review artifact',role:'reviewer',targetId:'fixture-agent',prompt:marker+' verify the artifact',resources:[file],dependsOn:['build']}
  ]}));
} else if (prompt.includes('Your assigned scope')) {
  if (prompt.includes('write an artifact')) fs.writeFileSync(path.join(process.cwd(),file),marker+' acceptance artifact');
  const content = fs.readFileSync(path.join(process.cwd(),file),'utf8');
  if (content !== marker+' acceptance artifact') throw new Error('Artifact verification failed');
  result.evidence = [marker+' file contents verified'];
  result.tests = ['Read artifact from disk and matched the mission marker'];
  if (prompt.includes('Your assigned role: REVIEWER.')) console.log('REVIEW: PASS');
  console.log('RAW-OUTPUT '+marker+' '+file);
  console.log('TASK_RESULT: '+JSON.stringify(result));
} else if (prompt.startsWith('You are the controller for a ')) {
  const content = fs.readFileSync(path.join(process.cwd(),file),'utf8');
  result.evidence = [content+' verified during consolidation'];
  console.log(marker+' consolidated verified artifact');
  console.log('TASK_RESULT: '+JSON.stringify(result));
} else if (process.argv.includes('--version')) console.log('codex fixture 1.0');
else throw new Error('Unexpected fixture request: '+prompt.slice(0,120));
`)
  await chmod(executable,0o755)
  const env: Record<string,string> = {...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string,string] => entry[1] !== undefined)),PATH:`${bin}:${process.env.PATH ?? ''}`,SWARM_TEST_USER_DATA:home}
  delete env.ELECTRON_RUN_AS_NODE
  const launch = () => electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE ? {executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  let app: ElectronApplication | undefined
  const errors: string[] = []
  const watch = (page: Page) => page.on('pageerror',error => errors.push(error.message))
  const start = (page: Page,marker: string) => page.evaluate(({project,marker}) => window.swarm!.runs.start({prompt:marker+' create and verify an acceptance artifact',cwd:project,targets:[{id:'fixture-agent',name:'Fixture Codex',harness:'codex'}],providerIds:[],skillIds:[],coordinator:'codex',model:'',concurrency:2,retries:0,timeoutMinutes:1}),{project,marker})
  const completed = async (page: Page,id: string): Promise<SwarmRun> => {
    await expect.poll(async () => {const current = await page.evaluate(() => window.swarm!.runs.current());return current?.id === id && ['completed','failed','cancelled'].includes(current.status)},{timeout:20000}).toBe(true)
    const run = (await page.evaluate(() => window.swarm!.runs.history())).find(run => run.id === id)!
    expect(run.status,run.error).toBe('completed')
    expect(run.tasks.map(task => task.status)).toEqual(['completed','completed'])
    expect(run.tasks[0].result?.evidence).toHaveLength(1)
    expect(run.tasks[1].dependsOn).toEqual(['build'])
    return run
  }
  try {
    app = await launch()
    let page = await app.firstWindow();watch(page)
    await page.waitForFunction(() => Boolean(window.swarm))
    await page.evaluate(project => {
      const current = {name:'Workflow fixture',path:project,agents:[{preset:'zsh',task:'',custom:''}],updatedAt:1}
      localStorage.setItem('swarm.v1.projects',JSON.stringify({completed:true,current,recent:[current]}))
      localStorage.setItem('swarm.v1.preferences',JSON.stringify({startup:'project',startupVersion:1,navigation:'expanded',inspector:true,spectrumExpanded:false}))
    },project)
    await page.reload()
    await page.waitForFunction(() => Boolean(window.swarm))
    await expect(page.getByRole('dialog',{name:'Launch Workspace'})).toHaveCount(0)
    const firstId = await start(page,'FIRST-MISSION')
    const first = await completed(page,firstId)
    expect(await readFile(join(project,'first-artifact.txt'),'utf8')).toBe('FIRST-MISSION acceptance artifact')
    await expect.poll(() => readFile(join(home,'runs',`${firstId}.json`),'utf8').then(source => (JSON.parse(source) as SwarmRun).status).catch(() => '')).toBe('completed')
    const saved = JSON.parse(await readFile(join(home,'runs',`${firstId}.json`),'utf8')) as SwarmRun
    expect(saved.tasks[0].result).toEqual(first.tasks[0].result)
    expect(saved.events?.some(event => event.type === 'ownership')).toBe(true)
    const deck = page.locator('[data-mission-deck]')
    await expect(deck.getByRole('textbox',{name:'Task instructions'})).toHaveAttribute('rows','1')
    // The run inspector (InfoSidebar) is not mounted in this workspace, and runs started
    // through the API open no assignment panes, so evidence is checked in persisted history.
    const evidence = async (id: string) => JSON.stringify((await page.evaluate(() => window.swarm!.runs.history())).find(run => run.id === id)?.tasks.map(task => task.result))
    expect(await evidence(firstId)).toContain('FIRST-MISSION file contents verified')
    const secondId = await start(page,'SECOND-MISSION')
    await completed(page,secondId)
    expect(await evidence(firstId)).toContain('FIRST-MISSION file contents verified')
    await app.close();app = undefined
    app = await launch();page = await app.firstWindow();watch(page)
    await page.waitForFunction(() => Boolean(window.swarm))
    await expect.poll(async () => (await page.evaluate(() => window.swarm!.runs.history())).map(run => run.id)).toEqual([secondId,firstId])
    expect(errors).toEqual([])
  } finally {
    await app?.close()
    await rm(home,{recursive:true,force:true})
  }
})
