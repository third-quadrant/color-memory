import type { CSSProperties } from "react";
import { CHANNELS, MODES, channelDifferencePercent, sliderTrack, type Channel, type Hsl, type ModeId } from "../lib/color-game";

const comparisonOrder: readonly Channel[] = ["h", "l", "s"];
const formatDifference = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1, signDisplay: "exceptZero" }).format;

function Gauge({ target, guess, channel }: { target: number; guess: number; channel: Channel }) {
  const position = (value: number) => `${channel === "h" ? (value / 360) * 100 : value}%`;
  const unit = CHANNELS[channel].unit;
  return (
    <div className="cm-detail-gauge">
      <span className="cm-detail-track" aria-hidden="true">
        <span className="cm-detail-marker cm-detail-marker--target" style={{ insetInlineStart: position(target) }} />
        <span className="cm-detail-marker cm-detail-marker--guess" style={{ insetInlineStart: position(guess) }} />
      </span>
      <div className="cm-detail-values">
        <span><i className="cm-detail-pointer cm-detail-marker--target" aria-hidden="true" />목표색 <strong>{target}{unit}</strong></span>
        <span><i className="cm-detail-pointer cm-detail-marker--guess" aria-hidden="true" />선택색 <strong>{guess}{unit}</strong></span>
      </div>
    </div>
  );
}

type ColorDetailProps = { target: Hsl; guess: Hsl; mode: ModeId };

export function ColorGauges({ target, guess, mode, heading: Heading = "h2" }: ColorDetailProps & { heading?: "h2" | "h3" }) {
  const active = MODES.find(entry => entry.id === mode)!.channels;
  return (
      <div className="cm-detail-grid">
        {comparisonOrder.filter(channel => active.some(value => value === channel)).map(channel => (
          <section key={channel} className="cm-detail-channel" style={{ "--cm-detail-track": sliderTrack(channel, target) } as CSSProperties}>
            <header>
              <Heading>{CHANNELS[channel].name}</Heading>
              <span className="cm-detail-difference">차이
                <strong>{formatDifference(channelDifferencePercent(channel, target[channel], guess[channel]))}%</strong>
              </span>
            </header>
            <Gauge target={target[channel]} guess={guess[channel]} channel={channel} />
          </section>
        ))}
      </div>
  );
}

export default function ColorDetails(props: ColorDetailProps) {
  return (
    <details className="cm-color-details">
      <summary>자세히<span aria-hidden="true" /></summary>
      <ColorGauges {...props} />
    </details>
  );
}
