import { el } from './input'

const homepage = 'https://rootedai.tech/'

// Title is silent and the pause menu has already stopped sound and controls.
// Keep both intact under a native modal, including the active tab and scroll.
export function rootedWebsite() {
  const dialog = el<HTMLDialogElement>('rooted-website')
  const close = el<HTMLButtonElement>('rooted-close')
  const external = el<HTMLAnchorElement>('rooted-external')
  const page = el('rooted-page')
  let opener: HTMLButtonElement | undefined

  function dismiss() {
    if (!dialog.open) return
    page.replaceChildren()
    external.removeAttribute('href')
    dialog.close()
    opener?.focus({ preventScroll: true })
    opener = undefined
  }

  function open(button: HTMLButtonElement) {
    if (dialog.open) return
    opener = button
    // Make no connection, even a speculative one for the link, before activation.
    external.href = homepage
    dialog.showModal()
    close.focus({ preventScroll: true })
    const frame = document.createElement('iframe')
    frame.title = 'RootedAI'
    frame.referrerPolicy = 'no-referrer'
    frame.sandbox.add(
      'allow-same-origin',
      'allow-scripts',
      'allow-forms',
      'allow-popups',
      'allow-popups-to-escape-sandbox',
    )
    frame.src = homepage
    page.replaceChildren(frame)
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>('.rooted-badge')) {
    button.addEventListener('click', () => open(button))
  }
  close.addEventListener('click', dismiss)
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault()
    dismiss()
  })
  // Keep the game's document-level Tab trap and shortcuts out of the dialog.
  dialog.addEventListener('keydown', (event) => event.stopPropagation())
  dialog.addEventListener('keyup', (event) => event.stopPropagation())
  return dialog
}
