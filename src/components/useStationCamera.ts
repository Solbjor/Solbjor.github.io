import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { H, W } from './roomLayout'

type Bay = { x: number; y: number; scale: number }
const spatialDuration = 950
// At this breakpoint the overview uses an external entry key instead of a bay target.
const nonSpatial = '(prefers-reduced-motion: reduce), (max-width: 900px)'
const timing = { duration: spatialDuration, easing: 'cubic-bezier(.32,0,.24,1)', fill: 'both' } as const
const returnRate = 1.25

function playTogether(tracks: Animation[], from: number, rate: number) {
  const now = document.timeline.currentTime
  for (const track of tracks) {
    track.playbackRate = rate
    track.currentTime = from
    track.play()
    if (typeof now === 'number') track.startTime = now - from / rate
  }
}

function setTravelFocus(modal: HTMLDialogElement, travelling: boolean) {
  const cabinet = modal.querySelector<HTMLElement>('.station-closeup')!
  cabinet.inert = travelling
  const target = travelling
    ? modal
    : cabinet.querySelector<HTMLElement>('[data-return-to-room]')
  target?.focus({ preventScroll: true })
}

function cameraTracks(scene: HTMLElement, modal: HTMLDialogElement, bay: Bay) {
  if (window.matchMedia(nonSpatial).matches) {
    return []
  }

  modal.dataset.cameraTravel = ''
  const art = scene.querySelector<SVGSVGElement>('svg.scene-art')!.getBoundingClientRect()
  const sightline = modal.querySelector<HTMLElement>('.seated-sightline')!
  const cabinet = modal.querySelector<HTMLElement>('.station-closeup')!
  const face = cabinet.getBoundingClientRect()
  const lipX = art.left + art.width * bay.x / W
  const lipY = art.top + art.height * (bay.y + 39 * bay.scale) / H
  const centerX = face.left + face.width / 2
  // Read the rendered seat projection, including the sightline SVG's viewport crop.
  const wall = sightline.querySelector<SVGGElement>('[data-seat-depth="wall"]')
  const rearRow = sightline.querySelector<SVGGElement>('[data-seat-depth="rear"]')
  const wallMatrix = wall?.getScreenCTM()
  const rearMatrix = rearRow?.getScreenCTM()
  const tracks: Animation[] = []

  for (const layer of scene.querySelectorAll<HTMLElement | SVGSVGElement>('[data-camera-depth]')) {
    if (!layer.getClientRects().length) continue
    const depth = Number(layer.dataset.cameraDepth)
    const local = layer.getBoundingClientRect()
    const target = depth <= .34 ? wallMatrix : depth < bay.scale ? rearMatrix : null
    const zoom = 1 + 1.4 * depth / bay.scale
    const sx = target ? target.a * W / art.width : zoom
    const sy = target ? target.d * H / art.height : zoom
    const endX = target ? target.e + (local.left - art.left) * sx : centerX + (local.left - lipX) * sx
    const endY = target ? target.f + (local.top - art.top) * sy : modal.clientHeight + 100 + (local.top - lipY) * sy
    function pose(t: number, eyeLift = 0) {
      return `translate(${(endX - local.left) * t}px, ${(endY - local.top) * t + eyeLift}px) scale(${1 + (sx - 1) * t}, ${1 + (sy - 1) * t})`
    }
    // The camera lowers onto the seat in the last part of its travel.
    tracks.push(layer.animate([
      { transform: pose(0) },
      { transform: pose(.56, target ? 26 * depth : -105), offset: .56 },
      { transform: pose(1) },
    ], timing))
  }

  const chromeElements = scene.closest('.flight-viewport')?.querySelectorAll('[data-camera-chrome], .room-head') ?? []
  for (const chrome of chromeElements) {
    tracks.push(chrome.animate([{ opacity: 1 }, { opacity: 0, offset: .22 }, { opacity: 0 }], timing))
  }
  tracks.push(sightline.animate([
    { visibility: 'hidden' }, { visibility: 'visible', offset: .985 }, { visibility: 'visible' },
  ], { ...timing, easing: 'step-end' }))
  // The near bank passes below the viewing position. Its full-size desk
  // enters at the bottom of the frame and covers the miniature from there.
  const rise = modal.clientHeight - face.top
  tracks.push(cabinet.animate([
    { transform: `translateY(${rise}px)` },
    { transform: `translateY(${rise}px)`, offset: .12 },
    { transform: `translateY(${rise * .54}px)`, offset: .42 },
    { transform: 'translateY(0px)' },
  ], timing))
  return tracks
}

export function useStationCamera() {
  const scene = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const visit = useRef<{ bay: Bay; button: HTMLButtonElement } | null>(null)
  const tracks = useRef<Animation[]>([])
  const returning = useRef(false)
  const [open, setOpen] = useState(false)

  function clearMotion() {
    for (const track of tracks.current) {
      track.onfinish = null
      track.cancel()
    }
    tracks.current = []
    if (dialog.current) delete dialog.current.dataset.cameraTravel
  }

  useEffect(() => {
    const preference = window.matchMedia(nonSpatial)
    function settle() {
      const modal = dialog.current
      if (returning.current) modal?.close()
      else if (modal?.open && tracks.current.length) setTravelFocus(modal, false)
      clearMotion()
    }
    preference.addEventListener('change', settle)
    window.addEventListener('resize', settle)
    return () => {
      preference.removeEventListener('change', settle)
      window.removeEventListener('resize', settle)
      clearMotion()
    }
  }, [])

  function enter(bay: Bay, button: HTMLButtonElement) {
    const modal = dialog.current
    if (!modal || !scene.current || modal.open) return
    clearMotion()
    visit.current = { bay, button }
    returning.current = false
    flushSync(() => setOpen(true))
    modal.showModal()
    modal.scrollTop = 0
    tracks.current = cameraTracks(scene.current, modal, bay)
    const clock = tracks.current.at(-1)
    setTravelFocus(modal, Boolean(clock))
    if (!clock) return
    clock.onfinish = () => {
      if (!returning.current) {
        clearMotion()
        setTravelFocus(modal, false)
      }
    }
    playTogether(tracks.current, 0, 1)
  }

  function leave() {
    const modal = dialog.current
    if (!modal?.open || !scene.current || !visit.current || returning.current) return
    returning.current = true
    const startingFromSeat = tracks.current.length === 0
    if (startingFromSeat) {
      // A visitor reading lower on the desk can exit from that scroll position.
      if (modal.scrollTop > 1) {
        modal.close()
        return
      }
      tracks.current = cameraTracks(scene.current, modal, visit.current.bay)
    }
    const clock = tracks.current.at(-1)
    const elapsed = startingFromSeat ? spatialDuration : Number(clock?.currentTime)
    if (!clock || elapsed <= 0) {
      modal.close()
      return
    }
    clock.onfinish = () => modal.close()
    setTravelFocus(modal, true)
    playTogether(tracks.current, elapsed, -returnRate)
  }

  function closed() {
    if (dialog.current?.open) return
    clearMotion()
    const cabinet = dialog.current?.querySelector<HTMLElement>('.station-closeup')
    if (cabinet) cabinet.inert = false
    setOpen(false)
    const opener = visit.current?.button
    const fallback = dialog.current?.closest('.flight')?.querySelector<HTMLElement>(
      window.matchMedia('(max-width: 900px)').matches ? '.mobile-payload-station' : 'button.station-hit',
    )
    const target = opener?.getClientRects().length ? opener : fallback
    target?.focus({ preventScroll: true })
    visit.current = null
  }

  const isTravelling = useCallback(() => tracks.current.length > 0, [])
  return { scene, dialog, open, enter, leave, closed, isTravelling }
}
