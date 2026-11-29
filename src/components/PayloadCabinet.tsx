import { useId } from 'react'
import { cabinet, mounts, payloadRack } from './equipmentLayout'
import { CabinetCRT, CabinetPaintDefs, ChannelInstrument, SeatedCabinetBody, SeatedCabinetDeck } from './SeatedCabinetArt'

export function PayloadCabinet() {
  const id = useId()
  const paint = (name: string) => `url(#${id}-${name})`
  return <svg aria-hidden="true" focusable="false" className="payload-cabinet-art"
    width="100%" height="100%" viewBox={`0 0 ${cabinet.width} ${cabinet.height}`} preserveAspectRatio="none">
    <CabinetPaintDefs id={id} />
    <SeatedCabinetBody paint={paint} />
    {payloadRack.map(slot => slot !== 'channels' && (
      <CabinetCRT key={slot} mount={mounts[slot]} paint={paint}
        label={slot === 'readout' ? 'PROJECT DATA' : 'VIDEO DOWNLINK'} />
    ))}
    <ChannelInstrument mount={mounts.channels} />
    <SeatedCabinetDeck paint={paint} />
  </svg>
}
