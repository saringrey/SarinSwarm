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
    await expect(page.getByRole('dialog',{name:"Sarin's Swarm setup"})).toHaveCount(0)
    const firstId = await start(page,'FIRST-MISSION')
    const first = await completed(page,firstId)
    expect(await readFile(join(project,'first-artifact.txt'),'utf8')).toBe('FIRST-MISSION acceptance artifact')
    await expect.poll(() => readFile(join(home,'runs',`${firstId}.json`),'utf8').then(source => (JSON.parse(source) as SwarmRun).status).catch(() => '')).toBe('completed')
    const saved = JSON.parse(await readFile(join(home,'runs',`${firstId}.json`),'utf8')) as SwarmRun
    expect(saved.tasks[0].result).toEqual(first.tasks[0].result)
    expect(saved.events?.some(event => event.type === 'ownership')).toBe(true)
    const deck = page.locator('[data-mission-deck]')
    await expect(deck.getByRole('textbox',{name:'Task instructions'})).toHaveAttribute('rows','1')
    await deck.getByRole('button',{name:/^Runs/}).click()
    await deck.getByText('Fixture build artifact',{exact:true}).click()
    const inspector = page.locator('[aria-label="Selected task inspector"]')
    await expect(inspector).toContainText('FIRST-MISSION file contents verified')
    const resources = inspector.getByRole('button',{name:'Resources · not held',exact:true})
    await expect(resources).toHaveAttribute('aria-expanded','false')
    await resources.click()
    await expect(resources).toHaveAttribute('aria-expanded','true')
    await expect(inspector).toContainText('first-artifact.txt')
    await inspector.getByRole('button',{name:'Show raw output'}).click()
    await expect(inspector.locator('[aria-label="Task raw output"]')).toContainText('RAW-OUTPUT FIRST-MISSION')
    const firstPane = page.locator('[aria-label="Fixture build artifact assignment"]')
    await expect(firstPane).toContainText('FIRST-MISSION file contents verified')
    const secondId = await start(page,'SECOND-MISSION')
    await completed(page,secondId)
    await expect(firstPane).toContainText('FIRST-MISSION file contents verified')
    await deck.getByText('History',{exact:true}).click()
    await deck.getByRole('textbox',{name:'Search run history'}).fill('first-artifact.txt')
    await expect(deck.getByText(first.prompt,{exact:true})).toBeVisible()
    await expect(deck.getByText('SECOND-MISSION create and verify an acceptance artifact',{exact:true})).toHaveCount(0)
    await deck.getByText(first.prompt,{exact:true}).click()
    await deck.getByText('Fixture review artifact',{exact:true}).click()
    await expect(inspector).toContainText('FIRST-MISSION file contents verified')
    await inspector.getByRole('button',{name:'Dependencies · 1',exact:true}).click()
    await inspector.getByRole('button',{name:'Fixture build artifact · completed',exact:true}).click()
    await expect(inspector.locator('[data-inspected-task="build"]')).toBeVisible()
    await expect(firstPane).toHaveCount(1)
    await app.close();app = undefined
    app = await launch();page = await app.firstWindow();watch(page)
    await page.waitForFunction(() => Boolean(window.swarm))
    await expect.poll(async () => (await page.evaluate(() => window.swarm!.runs.history())).map(run => run.id)).toEqual([secondId,firstId])
    const reopened = page.locator('[data-mission-deck]')
    await reopened.getByRole('button',{name:/^Runs/}).click()
    await reopened.getByText('History',{exact:true}).click()
    await reopened.getByRole('textbox',{name:'Search run history'}).fill('FIRST-MISSION file contents verified')
    await reopened.getByText(first.prompt,{exact:true}).click()
    await reopened.getByText('Fixture build artifact',{exact:true}).click()
    await expect(page.locator('[aria-label="Selected task inspector"]')).toContainText('FIRST-MISSION file contents verified')
    expect(errors).toEqual([])
  } finally {
    await app?.close()
    await rm(home,{recursive:true,force:true})
  }
})
