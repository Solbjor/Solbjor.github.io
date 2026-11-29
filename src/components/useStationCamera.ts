import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { H, W } from './roomLayout'

type Bay = { x: number; y: number; scale: number }
const spatialDuration = 950
const fadeDuration = 140
// At this breakpoint the overview uses an external entry key instead of a bay target.
const nonSpatial = '(prefers-reduced-motion: reduce), (max-width: 900px)'
const timing = { duration: spatialDuration, easing: 'cubic-bezier(.32,0,.24,1)', fill: 'both' } as const

function cameraTracks(scene: HTMLElement, modal: HTMLDialogElement, bay: Bay) {
  if (window.matchMedia(nonSpatial).matches) {
    return [modal.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fadeDuration, fill: 'both' })]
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
  const wall = sightline.querySelector('use[href="#flight-room-shell"]')?.parentElement as SVGGElement | null
  const rearRow = sightline.querySelector('.room-workstation')?.parentElement as SVGGElement | null
  const wallMatrix = wall?.getScreenCTM()
  const rearMatrix = rearRow?.getScreenCTM()
  const tracks: Animation[] = []

  for (const layer of scene.querySelectorAll<HTMLElement | SVGSVGElement>('[data-camera-depth]')) {
    const depth = Number(layer.dataset.cameraDepth)
    const local = layer.getBoundingClientRect()
    const target = depth <= .34 ? wallMatrix : depth < bay.scale ? rearMatrix : null
    const zoom = 1 + 1.4 * depth / bay.scale
    const sx = target ? target.a * W / art.width : zoom
    const sy = target ? target.d * H / art.height : zoom
    const endX = target ? target.e + (local.left - art.left) * sx : centerX + (local.left - lipX) * sx
    const endY = target ? target.f + (local.top - art.top) * sy : face.top + (local.top - lipY) * sy
    function pose(t: number, eyeLift = 0) {
      return `translate(${(endX - local.left) * t}px, ${(endY - local.top) * t + eyeLift}px) scale(${1 + (sx - 1) * t}, ${1 + (sy - 1) * t})`
    }
    // The camera lowers onto the seat in the last part of its travel.
    tracks.push(layer.animate([
      { transform: pose(0) },
      { transform: pose(.56, 26 * depth), offset: .56 },
      { transform: pose(1) },
    ], timing))
    if (depth === bay.scale) {
      tracks.push(layer.animate([
        { opacity: 1 }, { opacity: 1, offset: .55 }, { opacity: 0, offset: .69 }, { opacity: 0 },
      ], timing))
    }
  }

  for (const chrome of scene.querySelectorAll('[data-camera-chrome]')) {
    tracks.push(chrome.animate([{ opacity: 1 }, { opacity: 0, offset: .22 }, { opacity: 0 }], timing))
  }
  tracks.push(sightline.animate([
    { opacity: 0 }, { opacity: 0, offset: .82 }, { opacity: 1, offset: .96 }, { opacity: 1 },
  ], timing))
  // Register the cabinet's upper edge to the moving lip. Both follow the
  // same easing, scale pivot and intermediate eye height through the overlap.
  const rise = lipY - face.top
  tracks.push(cabinet.animate([
    { transform: `translateY(${rise}px)`, opacity: 0 },
    { transform: `translateY(${rise * .44 + 26 * bay.scale}px)`, opacity: 0, offset: .56 },
    { opacity: 1, offset: .66 },
    { transform: 'translateY(0px)', opacity: 1 },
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
      if (returning.current) dialog.current?.close()
      clearMotion()
    }
    preference.addEventListener('change', settle)
    return () => {
      preference.removeEventListener('change', settle)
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
    tracks.current[tracks.current.length - 1]!.onfinish = () => {
      if (!returning.current) clearMotion()
    }
  }

  function leave() {
    const modal = dialog.current
    if (!modal?.open || !scene.current || !visit.current || returning.current) return
    returning.current = true
    const startingFromSeat = tracks.current.length === 0
    if (startingFromSeat) {
      modal.scrollTop = 0
      tracks.current = cameraTracks(scene.current, modal, visit.current.bay)
    }
    const clock = tracks.current[tracks.current.length - 1]!
    const elapsed = startingFromSeat ? Number(clock.effect!.getTiming().duration) : Number(clock.currentTime)
    if (elapsed <= 0) {
      modal.close()
      return
    }
    clock.onfinish = () => modal.close()
    for (const track of tracks.current) {
      if (startingFromSeat) track.finish()
      track.reverse()
    }
  }

  function closed() {
    if (dialog.current?.open) return
    clearMotion()
    setOpen(false)
    visit.current?.button.focus({ preventScroll: true })
    visit.current = null
  }

  return { scene, dialog, open, enter, leave, closed }
}
