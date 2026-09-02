export default function Toggle({ label, checked, onChange }) {
    return (
        <label className="inline-flex cursor-pointer select-none items-center gap-2">
            <span className="text-sm font-medium text-slate-300">{label}</span>
            <span className="relative inline-flex">
                <input
                    type="checkbox"
                    className="peer sr-only"
                    checked={checked}
                    onChange={(e) => onChange(e.target.checked)}
                />
                <span className="h-5 w-9 rounded-full bg-slate-700 transition-colors peer-checked:bg-sky-600 peer-focus-visible:ring-2 peer-focus-visible:ring-sky-500/60" />
                <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform peer-checked:translate-x-4" />
            </span>
        </label>
    )
}
