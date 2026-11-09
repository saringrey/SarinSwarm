import {useEffect,useState} from 'react'
import type {ModelRecord} from '../../shared/bridge'
import {coordinatorChoices,coordinatorModels} from '../../shared/orchestrator-options'
import {connectedProviders,useProviderScan} from './providers'
import {setAutomation,useAutomation} from './automation'

export function useOrchestrator() {
  const scan=useProviderScan(),prefs=useAutomation()
  const [models,setModels]=useState<ModelRecord[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState('')
  useEffect(()=>{
    if(scan.status!=='ready') {setLoading(false);return}
    let active=true
    setLoading(true);setError('');setModels([])
    void window.swarm?.providers.models(connectedProviders()).then(value=>{if(active)setModels(value)}).catch(failure=>{if(active)setError(String(failure))}).finally(()=>{if(active)setLoading(false)})
    if(!window.swarm) setLoading(false)
    return()=>{active=false}
  },[scan.scan?.scannedAt,scan.status])
  const choices=scan.scan?coordinatorChoices(scan.scan,connectedProviders()):[]
  const selected=choices.find(choice=>choice.command===prefs.coordinator)
  const ready=scan.status==='ready'&&!loading&&!!selected&&coordinatorModels(prefs.coordinator,models).some(model=>model.value===prefs.model)
  // Tasking should work without a setup step: when the saved orchestrator is not usable on this
  // machine, take the first signed-in CLI that can coordinate, on its own default model.
  const settled=scan.status==='ready'&&!loading&&!error,fallback=selected?.command??choices[0]?.command
  useEffect(()=>{ if(settled&&!ready&&fallback) setAutomation({coordinator:fallback,model:''}) },[settled,ready,fallback])
  return {scan,models,choices,ready,loading:scan.status==='idle'||scan.busy||loading,error:scan.error||error,label:ready?`${selected!.label} · ${prefs.model||'CLI default'}`:'Not configured',refresh:scan.rescan}
}
export type OrchestratorCatalog=ReturnType<typeof useOrchestrator>
