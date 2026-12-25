"use client"

import { METRICS } from "../map/scales"

export default function Legend({ metric }) {
    const { steps, label, unit } = METRICS[metric]
    const names = [steps[0][2], steps.at(-1)[2]]
    return (
        <div role="img" aria-label={`Colors for ${label}, ${steps.map(([low, , name]) => name ?? low).join(", ")} ${unit}`} className="px-4 pt-3 text-xs">
            <div className="flex h-2">
                {steps.map(([low, color, name]) => <div key={low} title={name} className="flex-1" style={{ background: color }} />)}
            </div>
            <div className="relative mt-1 h-4 text-[11px]">
                {steps.slice(1).map(([low], i) => <span key={low} className="absolute -translate-x-1/2" style={{ left: `${(i + 1) / steps.length * 100}%` }}>{String(low).replace("-", "−")}</span>)}
            </div>
            <div className="flex justify-between text-[11px] text-dim"><span>{names[0] ?? "Low"}</span><span>{unit}</span><span>{names[1] ?? "High"}</span></div>
        </div>
    )
}
