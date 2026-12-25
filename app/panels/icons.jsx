const PATHS = {
    play: <path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" />,
    pause: <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none" />,
    left: <path d="M15 5l-7 7 7 7" />,
    right: <path d="M9 5l7 7-7 7" />,
    down: <path d="M6 9.5l6 6 6-6" />,
    close: <path d="M6 6l12 12M18 6L6 18" />,
    search: <path d="M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20" />,
    layers: <path d="M12 4l9 5-9 5-9-5zM3 14l9 5 9-5" />,
    table: <path d="M4 5h16v14H4zM4 10h16M4 14.5h16M10 10v9" />,
    expand: <path d="M14 5h5v5M19 5l-6 6M10 19H5v-5M5 19l6-6" />,
    locate: <path d="M12 18a6 6 0 100-12 6 6 0 000 12zM12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5" />,
    download: <path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14" />,
    info: <path d="M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5.5M12 7.5v.01" />,
    list: <path d="M4 6h16M4 12h16M4 18h10" />,
}

export default function Icon({ name, className = "size-5" }) {
    return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>
}
