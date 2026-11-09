import { app, Menu, nativeImage, Notification, Tray, type BrowserWindow, type MenuItemConstructorOptions, type NativeImage } from 'electron'
import { ATTENTION, NOTIFY_ON, WORKING, type StatusReport, type TrayCommand } from '../shared/status'
import { TRAY_ICON_1X, TRAY_ICON_2X } from './tray-icon'

/**
 * The swarm's presence outside its window: a menu-bar icon with live agent
 * statuses, a Dock badge counting agents waiting on you, and a notification
 * when an agent finishes, fails or needs approval while you are elsewhere.
 */
export class StatusSurface {
  private tray: Tray | null = null
  private previous = new Map<string, string>()

  constructor(private readonly window: () => BrowserWindow | null, private readonly send: (command: TrayCommand) => void) {}

  update(report: StatusReport): void {
    const focused = this.window()?.isFocused() ?? false
    if (report.notifications && !focused && Notification.isSupported()) {
      for (const agent of report.agents) {
        const before = this.previous.get(agent.id)
        if (before !== undefined && before !== agent.status && (NOTIFY_ON as readonly string[]).includes(agent.status)) this.notify(agent.label, agent.status, agent.panel)
      }
    }
    this.previous = new Map(report.agents.map(agent => [agent.id, agent.status]))
    const attention = report.agents.filter(agent => (ATTENTION as readonly string[]).includes(agent.status)).length
    if (process.platform === 'darwin') app.dock?.setBadge(attention ? String(attention) : '')
    if (report.menuBar) this.renderTray(report)
    else this.destroyTray()
  }

  private notify(label: string, status: string, panel: string): void {
    const note = new Notification({ title: `${label} · ${status}`, body: status === 'Needs approval' ? 'A plan is waiting for your approval.' : status === 'Finished' ? 'The agent has finished its task.' : 'Open the workspace to see what happened.', silent: false })
    note.on('click', () => { this.show(); this.send({ kind: 'reveal', panel }) })
    note.show()
  }

  private show(): void {
    const target = this.window()
    if (!target) return
    if (target.isMinimized()) target.restore()
    target.show(); target.focus()
  }

  private renderTray(report: StatusReport): void {
    if (!this.tray) {
      const icon = nativeImage.createFromDataURL(TRAY_ICON_1X)
      icon.addRepresentation({ scaleFactor: 2, dataURL: TRAY_ICON_2X })
      icon.setTemplateImage(true)
      this.tray = new Tray(process.platform === 'win32' ? lightGlyph(icon) : icon)
      this.tray.setToolTip("SarinSwarm")
    }
    const working = report.agents.filter(agent => (WORKING as readonly string[]).includes(agent.status)).length
    this.tray.setTitle(working ? String(working) : '')
    const run = report.run
    const items: MenuItemConstructorOptions[] = [
      { label: report.agents.length ? `${working} of ${report.agents.length} agents working` : 'No agents yet', enabled: false },
      ...(report.agents.length ? [{ type: 'separator' as const }] : []),
      ...report.agents.map(agent => ({ label: `${agent.label} · ${agent.status}`, click: () => { this.show(); this.send({ kind: 'reveal', panel: agent.panel }) } })),
      ...(run ? [
        { type: 'separator' as const },
        run.status === 'paused'
          ? { label: 'Resume run', click: () => this.send({ kind: 'run', action: 'resume', id: run.id }) }
          : { label: 'Pause run', click: () => this.send({ kind: 'run', action: 'pause', id: run.id }) },
        { label: 'Stop run', click: () => this.send({ kind: 'run', action: 'cancel', id: run.id }) }
      ] : []),
      { type: 'separator' },
      { label: "Show SarinSwarm", click: () => this.show() },
      { label: 'Quit', role: 'quit' }
    ]
    this.tray.setContextMenu(Menu.buildFromTemplate(items))
  }

  private destroyTray(): void { this.tray?.destroy(); this.tray = null }

  dispose(): void { this.destroyTray(); if (process.platform === 'darwin') app.dock?.setBadge('') }
}

/** Paint every pixel white and keep its alpha (BGRA). Template tinting is macOS-only. */
export function whitenBgra(pixels: Buffer): Buffer {
  const out = Buffer.from(pixels)
  for (let i = 0; i + 3 < out.length; i += 4) out[i] = out[i + 1] = out[i + 2] = 255
  return out
}

/** Windows draws a tray glyph as-is, and the black template mark vanishes on the dark taskbar. */
function lightGlyph(icon: NativeImage): NativeImage {
  const light = nativeImage.createEmpty()
  for (const scaleFactor of [1, 2]) {
    const { width, height } = icon.getSize(scaleFactor)
    light.addRepresentation({ scaleFactor, width: width * scaleFactor, height: height * scaleFactor, buffer: whitenBgra(icon.toBitmap({ scaleFactor })) })
  }
  return light
}
