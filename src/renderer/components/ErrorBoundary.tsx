import { Component, type ErrorInfo, type ReactNode } from 'react'
import { HStack, Text, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import { Icons } from '../lib/icons'
const {RotateCcw, TriangleAlert} = Icons

interface Props {
  /** What resetting costs the user, phrased for a person rather than a stack. */
  label: string
  children: ReactNode
}

interface State { failure: Error | null }

/**
 * Keeps one bad pane from taking the swarm down with it.
 *
 * A pane is a live PTY, a WebGL context and a canvas, and any of the three can
 * throw on a machine that has run out of something. Without a boundary that
 * throw unmounts the whole window: every other agent dies with it, and the
 * layout the user spent the session arranging goes with them. This is scoped to
 * a single pane, so the fallback costs one agent — and says plainly what it
 * costs — instead of costing all of them.
 *
 * Resetting is a remount, not a retry: React has already torn the failed subtree
 * down, so the next mount starts clean. The rest of the dock is untouched.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { failure: null }

  static getDerivedStateFromError(failure: Error): State { return { failure } }

  componentDidCatch(failure: Error, info: ErrorInfo): void {
    // Electron keeps this in the main log rather than the devtools console the
    // user never opens, which is the only place it is still reachable.
    console.error(`[swarm] ${this.props.label} failed`, failure, info.componentStack)
  }

  reset = (): void => this.setState({ failure: null })

  render(): ReactNode {
    const { failure } = this.state
    if (!failure) return this.props.children
    return <VStack as="section" aria-label={`${this.props.label} failed`} height="100%" minHeight={120} padding={4} gap={3} hAlign="center" vAlign="center">
      <TriangleAlert size={18} aria-hidden="true" />
      <Text weight="medium">{this.props.label} stopped</Text>
      <Text type="supporting" color="secondary" style={{ textAlign: 'center' }}>
        This pane failed and was closed off. Every other agent is untouched.
      </Text>
      <HStack gap={2}>
        <Button label={`Restart ${this.props.label}`} size="sm" icon={<RotateCcw />} onClick={this.reset} />
        <Button label={`Copy the error`} size="sm" variant="ghost" onClick={() => void navigator.clipboard?.writeText(String(failure.stack ?? failure))} />
      </HStack>
    </VStack>
  }
}
