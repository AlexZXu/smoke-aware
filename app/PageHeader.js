export default function PageHeader({ title, description, children }) {
    return (
        <div className="flex w-full shrink-0 flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div className="min-w-0">
                <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{title}</h1>
                {description && (
                    <p className="mt-0.5 text-sm text-slate-400 sm:text-base">{description}</p>
                )}
            </div>
            {children}
        </div>
    )
}
