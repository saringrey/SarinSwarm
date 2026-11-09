import {useState} from 'react'
import {Dialog,Heading,HStack,NumberInput,Selector,StackItem,StatusDot,Text,VStack} from '@astryxdesign/core'
import Button from './ui/code-button'
import ConnectPanel from './ConnectPanel'
import {setAutomation,useAutomation} from '../lib/automation'
import {useOrchestrator,type OrchestratorCatalog} from '../lib/orchestrator'
import {COORDINATORS,EFFORT_OPTIONS,coordinatorModels,type EffortChoice} from '../../shared/orchestrator-options'
import DialogHeader from './ui/dialog-header'

/** The orchestrator in use, as a quiet caret menu: every signed-in orchestrator and its models, plus setup. */
export function OrchestratorPicker({catalog,onSetup}:{catalog:OrchestratorCatalog;onSetup():void}) {
  const prefs=useAutomation()
  const value=catalog.ready?`${prefs.coordinator}::${prefs.model}`:'__setup'
  const options=[
    ...catalog.choices.map(choice=>({type:'section' as const,label:choice.label,options:coordinatorModels(choice.command,catalog.models).map(model=>({value:`${choice.command}::${model.value}`,label:model.value?`${choice.label} · ${model.label}`:`${choice.label} · default`}))})),
    {type:'section' as const,label:'More',options:[{value:'__setup',label:catalog.ready?'Configure orchestrator…':'Set up orchestrator…'}]}
  ]
  return <div data-orchestrator-picker data-ready={catalog.ready}>
    <Selector label="Orchestrator" isLabelHidden size="sm" width="auto" value={value} options={options} isDisabled={catalog.loading&&!catalog.choices.length} onChange={next=>{
      if(next==='__setup'){onSetup();return}
      const [coordinator,model]=String(next).split('::')
      setAutomation({coordinator,model})
    }}/>
  </div>
}

export function OrchestratorControl({catalog,onSetup,compact=false}:{catalog:OrchestratorCatalog;onSetup():void;compact?:boolean}) {
  return <HStack data-orchestrator-control gap={2} vAlign="center" wrap="wrap">
    <StatusDot variant={catalog.ready?'success':'neutral'} label={catalog.loading?'Checking orchestrator':catalog.ready?'Orchestrator configured':'Orchestrator not configured'}/>
    {!compact && <Text type="supporting" data-orchestrator-summary aria-label={catalog.label}>{catalog.loading?'Checking connections…':catalog.label}</Text>}
    <Button label={catalog.ready?'Configure orchestrator':'Setup orchestrator'} aria-label={catalog.ready?'Configure orchestrator':'Setup orchestrator'} tooltip={compact&&catalog.ready?'Configure orchestrator':undefined} size="sm" variant={catalog.ready?'ghost':'secondary'} onClick={onSetup}>{compact&&catalog.ready?<Text type="supporting" data-orchestrator-summary>{catalog.label}</Text>:undefined}</Button>
  </HStack>
}

export default function OrchestratorSetup({catalog,onClose,onOpenHarness}:{catalog:OrchestratorCatalog;onClose():void;onOpenHarness?(command:string):void}) {
  const prefs=useAutomation()
  const [step,setStep]=useState(0),[command,setCommand]=useState(prefs.coordinator),[model,setModel]=useState(prefs.model),[workers,setWorkers]=useState(prefs.concurrency),[effort,setEffort]=useState<EffortChoice>(prefs.effort),[error,setError]=useState('')
  const choice=catalog.choices.find(choice=>choice.command===command)
  const options=coordinatorModels(command,catalog.models)
  const valid=!!choice&&options.some(option=>option.value===model)
  const stages=['Connect access','Choose orchestrator','Review & finish']
  function next() {
    setError('')
    if(step===0) {
      const selected=catalog.choices.find(choice=>choice.command===command)??catalog.choices[0]
      if(!selected)return
      setCommand(selected.command)
      if(selected.command!==command||!coordinatorModels(selected.command,catalog.models).some(option=>option.value===model))setModel('')
    }
    setStep(step+1)
  }
  function save() {
    try {
      if(!valid||catalog.loading) throw Error('Refresh connections and choose an available orchestrator first.')
      setAutomation({coordinator:command,model,effort,concurrency:workers})
      onClose()
    } catch(failure) {setError(String(failure))}
  }
  return <Dialog data-spring-dialog data-orchestrator-setup isOpen aria-label="Setup orchestrator" width={760} maxHeight="90dvh" padding={0} onOpenChange={open=>{if(!open)onClose()}}>
    <VStack style={{maxHeight:'90dvh'}}>
      <DialogHeader title="Setup orchestrator" closeLabel="Close orchestrator setup" onClose={onClose} />
      <VStack paddingInline={5} gap={3}><HStack gap={3} wrap="wrap" aria-label="Setup progress">{stages.map((name,index)=><Text key={name} type="supporting" weight={step===index?'semibold':'normal'} color={step===index?'primary':'secondary'} aria-current={step===index?'step':undefined}>{index+1} · {name}</Text>)}</HStack></VStack>
      <StackItem size="fill" isScrollable><VStack padding={5} gap={4}>
        <Heading level={3}>{stages[step]}</Heading>
        {error&&<Text role="alert">{error}</Text>}
        {catalog.error&&<Text role="alert">{catalog.error}</Text>}
        {step===0&&<>
          <Text color="secondary">An orchestrator plans the work, delegates to your agents and checks their results. Connect an account below, or use an installed CLI you have already signed in to.</Text>
          <ConnectPanel compact/>
          {!catalog.choices.length&&!catalog.loading&&<Text>No compatible signed-in harness was found. Install and sign in to Codex, Claude Code, Gemini CLI, Qwen Code or OpenCode, then refresh.</Text>}
          {onOpenHarness&&<HStack gap={2} wrap="wrap">{catalog.scan.scan?.agents.filter(agent=>COORDINATORS.some(command=>command===agent.command)).map(agent=><Button key={agent.command} label={`Open ${agent.label}`} variant="ghost" onClick={()=>{onOpenHarness(agent.command);onClose()}}/>)}</HStack>}
          {onOpenHarness&&<Text type="supporting" color="secondary">CLI sign-in opens in an agent pane. Finish signing in there, then return to Setup orchestrator.</Text>}
          <Button label="Refresh connections and models" variant="ghost" isLoading={catalog.loading} onClick={catalog.refresh}/>
        </>}
        {step===1&&<>
          <Selector label="Orchestrator harness" value={command} options={catalog.choices.map(choice=>({value:choice.command,label:choice.label}))} onChange={value=>{setCommand(value);setModel('')}}/>
          <Selector label="Orchestrator model" value={model} hasSearch options={options} onChange={setModel}/>
          <Text type="supporting" color="secondary">Only models from your configured providers are listed. CLI default uses the model configured in that harness; a discovered catalog does not verify billing or subscription access.</Text>
          <HStack gap={2} wrap="wrap"><Button label="Set up more models or providers" variant="ghost" onClick={()=>setStep(0)}/><Button label="Refresh connections and models" variant="ghost" isLoading={catalog.loading} onClick={catalog.refresh}/></HStack>
        </>}
        {step===2&&<>
          <Text weight="semibold">{choice?.label??'Harness unavailable'} · {options.find(option=>option.value===model)?.label??'Model unavailable'}</Text>
          <NumberInput label="Parallel workers" value={workers} min={1} max={8} isIntegerOnly hasNumberSteppers onChange={setWorkers}/>
          <Selector label="Claude thinking effort" value={effort} options={EFFORT_OPTIONS} onChange={value=>setEffort(value as EffortChoice)}/>
          <Text type="supporting" color="secondary">Applies to Claude Code agents in a run. Auto uses low for scouts, high for planning and review, and extra high for long builds and integration.</Text>
          <Text color="secondary">The orchestrator will use your project and connected providers. Saving does not start agents or send a task.</Text>
          {!valid&&<Text role="alert">This selection is no longer available. Go back and refresh connections.</Text>}
        </>}
      </VStack></StackItem>
      <HStack padding={5} gap={2} hAlign="between" style={{borderTop:'var(--border-width) solid var(--color-spring-line)'}}><Button label={step?'Back':'Cancel'} variant="ghost" onClick={()=>step?setStep(step-1):onClose()}/>{step<2?<Button label={step===0?'Choose orchestrator':'Review setup'} variant="primary" isDisabled={catalog.loading||(step===0?!catalog.choices.length:!valid)} onClick={next}/>:<Button label="Save orchestrator" variant="primary" isDisabled={!valid||catalog.loading} onClick={save}/>}</HStack>
    </VStack>
  </Dialog>
}

export function OrchestratorSettings() {
  const catalog=useOrchestrator(),[open,setOpen]=useState(false)
  return <VStack gap={3}><OrchestratorControl catalog={catalog} onSetup={()=>setOpen(true)}/>{open&&<OrchestratorSetup catalog={catalog} onClose={()=>setOpen(false)}/>}</VStack>
}
