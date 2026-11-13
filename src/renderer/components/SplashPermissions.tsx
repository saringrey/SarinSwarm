import { useEffect, useRef, useState } from 'react'
import { HStack, Text, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import { Icons } from '../lib/icons'
import type { NativePermissions } from '../../shared/bridge'
const { Check, RotateCcw } = Icons

/**
 * The two macOS grants app panes need, asked for here so nobody has to leave a
 * running swarm to find them later. Gone once both are on; never shown where
 * there is nothing to grant.
 */
export default function SplashPermissions() {
  const [access, setAccess] = useState<NativePermissions | null>(null)
  const screenWasOff = useRef(false)
  const missing = !access || access.screen !== 'granted' || !access.accessibility
  useEffect(() => {
    if (!window.swarm) return
    const check = () => void window.swarm!.native.permissions().then(next => {
      if (next.screen !== 'granted') screenWasOff.current = true
      setAccess(next)
    }).catch(() => undefined)
    check()
    window.addEventListener('focus', check)
    // System Settings does not always hand focus back, so keep looking while something is off.
    const watch = missing ? setInterval(check, 2500) : undefined
    return () => { window.removeEventListener('focus', check); clearInterval(watch) }
  }, [missing])
  if (!access || access.screen === 'unavailable') return null
  const screen = access.screen === 'granted'
  if (screen && access.accessibility && !screenWasOff.current) return null
  const allow = (kind: 'screen' | 'accessibility') => void window.swarm?.native.settings(kind).catch(() => undefined)
  return (
    <VStack data-splash-field data-splash-permissions gap={1}>
      <Text data-splash-label>MAC ACCESS</Text>
      <HStack data-splash-chips gap={1} wrap="wrap" vAlign="center">
        <Button label={screen ? 'Screen Recording' : 'Allow Screen Recording'} icon={screen ? <Check /> : undefined} size="sm" variant="ghost" aria-pressed={screen} isDisabled={screen} onClick={() => allow('screen')} />
        <Button label={access.accessibility ? 'Accessibility' : 'Allow Accessibility'} icon={access.accessibility ? <Check /> : undefined} size="sm" variant="ghost" aria-pressed={access.accessibility} isDisabled={access.accessibility} onClick={() => allow('accessibility')} />
        {screen && screenWasOff.current && <Button label="Relaunch to apply" icon={<RotateCcw />} size="sm" variant="ghost" onClick={() => void window.swarm?.native.relaunch()} />}
      </HStack>
      {access.signed === false
        ? <Text type="supporting" color="secondary" role="alert">This copy of SarinSwarm is not fully signed, so macOS will not keep these permissions. Install a finished build again.</Text>
        : <Text type="supporting" color="secondary">Lets you show and control Mac apps inside panes. Optional, and you only do it once.</Text>}
    </VStack>
  )
}
