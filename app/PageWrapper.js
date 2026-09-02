"use client"

import Link from "next/link"
import Image from "next/image"
import React from "react"
import { IoMdMenu, IoMdClose } from "react-icons/io"

const NAV_ITEMS = [
    { href: "/", type: "summary", label: "Daily Summary" },
    { href: "/smoke", type: "smoke", label: "Smoke Monitoring" },
    { href: "/fetch", type: "fetch", label: "Fetch and Export" },
    { href: "/ai", type: "ai", label: "Analyze with AI" },
    { href: "/around", type: "around", label: "Around You" },
]

function NavLink({ href, label, active, onClick }) {
    return (
        <Link
            href={href}
            onClick={onClick}
            aria-current={active ? "page" : undefined}
            className={`rounded-lg px-3 py-2 text-base font-semibold transition-colors ${
                active
                    ? "bg-violet-500/15 text-violet-300"
                    : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
            }`}
        >
            {label}
        </Link>
    )
}

function Brand({ className = "" }) {
    return (
        <Link href="/" className={`flex items-center gap-2 font-semibold text-slate-200 ${className}`}>
            <Image src="/smoke-aware-logo.png" width={36} height={36} alt="Smoke Aware logo" />
            Smoke Aware
        </Link>
    )
}

export default function PageWrapper({ children, currType }) {
    const [menuOpen, setMenuOpen] = React.useState(false)
    const closeMenu = () => setMenuOpen(false)

    React.useEffect(() => {
        if (!menuOpen) return
        const onKey = (e) => { if (e.key === "Escape") setMenuOpen(false) }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [menuOpen])

    return (
        <div className="flex min-h-dvh flex-col lg:h-dvh lg:flex-row">
            {/* Mobile top bar */}
            <header className="sticky top-0 z-[1000] flex h-14 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950/90 px-4 backdrop-blur lg:hidden">
                <Brand className="text-lg" />
                <button
                    type="button"
                    aria-label="Open menu"
                    aria-expanded={menuOpen}
                    onClick={() => setMenuOpen(true)}
                    className="btn-icon text-2xl"
                >
                    <IoMdMenu />
                </button>
            </header>

            {/* Backdrop for the mobile drawer */}
            {menuOpen && (
                <div className="fixed inset-0 z-[1000] bg-black/60 lg:hidden" onClick={closeMenu} aria-hidden="true" />
            )}

            {/* Sidebar: drawer on small screens, static column on large */}
            <nav
                aria-label="Main"
                className={`fixed inset-y-0 left-0 z-[1001] flex w-72 shrink-0 flex-col justify-between border-r border-slate-800 bg-slate-950 p-5 pt-6 transition-transform duration-200 ease-out lg:static lg:h-dvh lg:translate-x-0 lg:bg-slate-950/50 lg:p-6 lg:pt-8 lg:backdrop-blur ${
                    menuOpen ? "translate-x-0" : "-translate-x-full"
                }`}
            >
                <div className="flex flex-col gap-1">
                    <div className="mb-6 flex items-center justify-between">
                        <Brand className="text-xl" />
                        <button type="button" aria-label="Close menu" onClick={closeMenu} className="btn-icon text-2xl lg:hidden">
                            <IoMdClose />
                        </button>
                    </div>
                    {NAV_ITEMS.map((item) => (
                        <NavLink key={item.href} {...item} active={currType == item.type} onClick={closeMenu} />
                    ))}
                </div>
                <NavLink href="/about" label="About Smoke Aware" active={currType == "about"} onClick={closeMenu} />
            </nav>

            {/* Page content */}
            <main className="relative flex w-full min-w-0 flex-1 flex-col gap-4 p-4 sm:p-6 lg:h-dvh lg:min-h-0 lg:p-8">
                {children}
            </main>
        </div>
    )
}
