"use client"

import { METRICS } from "../map/scales"

export default function Legend({ metric, plain }) {
    const { steps, label, unit } = METRICS[metric]
    const names = [steps[0][2], steps.at(-1)[2]]
    return (
        <section aria-label={`Colors for ${label}`} className={plain ? "px-5 pb-4" : "panel px-5 py-3.5"}>
            <div className="mb-2 flex items-baseline justify-between gap-4 text-sm"><span className="font-medium">{label}</span><span className="text-dim">{unit}</span></div>
            <div className="flex h-2.5 overflow-hidden rounded-sm">
                {steps.map(([low, color, name]) => <div key={low} title={name} className="flex-1" style={{ background: color }} />)}
            </div>
            <div className="relative mt-1.5 h-4 text-xs text-white/85" aria-hidden="true">
                {steps.slice(1).map(([low], i) => <span key={low} className="absolute -translate-x-1/2" style={{ left: `${(i + 1) / steps.length * 100}%` }}>{String(low).replace("-", "−")}</span>)}
            </div>
            {names[0] && <div className="mt-1 flex justify-between text-xs text-dim"><span>{names[0]}</span><span>{names[1]}</span></div>}
        </section>
    )
}
